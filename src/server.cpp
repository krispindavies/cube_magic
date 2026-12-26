#include "cube_magic/server.hpp"

#include "cube_magic/game_messages.hpp"
#include "cube_magic/static_files.hpp"

#include <boost/asio/awaitable.hpp>
#include <boost/asio/co_spawn.hpp>
#include <boost/asio/detached.hpp>
#include <boost/asio/io_context.hpp>
#include <boost/asio/ip/tcp.hpp>
#include <boost/asio/redirect_error.hpp>
#include <boost/asio/signal_set.hpp>
#include <boost/asio/steady_timer.hpp>
#include <boost/asio/use_awaitable.hpp>
#include <boost/beast/core.hpp>
#include <boost/beast/http.hpp>
#include <boost/beast/websocket.hpp>

#include <chrono>
#include <csignal>
#include <deque>
#include <exception>
#include <iostream>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <unordered_set>
#include <utility>

namespace cube_magic {
namespace {

namespace asio = boost::asio;
namespace beast = boost::beast;
namespace http = beast::http;
namespace websocket = beast::websocket;
using Tcp = asio::ip::tcp;
using Request = http::request<http::string_body>;
using Response = http::response<http::string_body>;

constexpr std::string_view WEBSOCKET_PATH = "/ws";
constexpr std::string_view IMAGE_PATH = "/images/";
constexpr std::size_t MAX_CLIENT_MESSAGE_BYTES = Game::MAX_IMAGE_BYTES + IMAGE_UPLOAD_HEADER_BYTES;
constexpr std::size_t MAX_WAITING_ERRORS = 16;
constexpr std::size_t MAX_REQUEST_BODY_BYTES = 1024;
constexpr std::chrono::seconds HTTP_TIMEOUT{30};
/// Clients that stop answering for this long are disconnected, so that their users can rejoin.
constexpr std::chrono::seconds IDLE_TIMEOUT{20};
constexpr std::chrono::milliseconds ACCEPT_RETRY_DELAY{100};

using WebSocket = websocket::stream<beast::tcp_stream>;

/// A connected web client. Rather than queuing messages, it notes what still has to be sent, so a
/// slow client only ever receives the newest state.
struct Client {
    explicit Client(beast::tcp_stream stream) : socket_{std::move(stream)}, wake_{socket_.get_executor()} {}

    WebSocket socket_;
    /// Canceled to wake the sending coroutine when there is something new to send.
    asio::steady_timer wake_;
    std::optional<UserId> user_;
    std::deque<std::string> errors_;
    std::size_t next_region_message_{0};
    bool needs_state_{true};
    bool is_closed_{false};
};

/// Whether a WebSocket request comes from a page served by this program. Browsers let any website
/// connect to any WebSocket, so without this a malicious page could join a user's game.
bool isSameOrigin(const Request& request) {
    const auto origin = request.find(http::field::origin);
    if (origin == request.end()) {
        return true;  // Not a browser.
    }
    const std::string_view value{origin->value().data(), origin->value().size()};
    const std::size_t scheme_end = value.find("://");
    const auto host = request[http::field::host];
    return scheme_end != std::string_view::npos &&
           value.substr(scheme_end + 3) == std::string_view{host.data(), host.size()};
}

/// Runs on one thread, so handlers never run at the same time and need no locking.
class Server {
public:
    Server(const ServerConfig& config, const std::vector<Message>& region_messages, Game& game)
        : config_{config}, region_messages_{region_messages}, game_{game}, acceptor_{io_context_} {
        const Tcp::endpoint endpoint{asio::ip::make_address(config.address_), config.port_};
        acceptor_.open(endpoint.protocol());
        acceptor_.set_option(asio::socket_base::reuse_address{true});
        acceptor_.bind(endpoint);
        acceptor_.listen();
    }

    void run() {
        asio::signal_set signals{io_context_, SIGINT, SIGTERM};
        signals.async_wait([this](const boost::system::error_code&, int) { io_context_.stop(); });
        asio::co_spawn(io_context_, acceptConnections(), asio::detached);
        std::cout << "Listening on http://" << acceptor_.local_endpoint() << std::endl;
        io_context_.run();
        std::cout << "Stopped" << std::endl;
    }

private:
    asio::awaitable<void> acceptConnections() {
        while (true) {
            boost::system::error_code error;
            Tcp::socket socket = co_await acceptor_.async_accept(
                asio::redirect_error(asio::use_awaitable, error));
            if (error) {
                // For example, too many open files. Wait rather than spinning.
                std::cerr << "Accept failed: " << error.message() << std::endl;
                asio::steady_timer timer{io_context_, ACCEPT_RETRY_DELAY};
                co_await timer.async_wait(asio::use_awaitable);
                continue;
            }
            asio::co_spawn(io_context_, serveConnection(std::move(socket)), &Server::logFailure);
        }
    }

    static void logFailure(const std::exception_ptr failure) {
        if (!failure) {
            return;
        }
        try {
            std::rethrow_exception(failure);
        } catch (const boost::system::system_error& error) {
            const auto code = error.code();
            const bool is_ordinary_disconnect =
                code == websocket::error::closed || code == http::error::end_of_stream ||
                code == asio::error::eof || code == asio::error::connection_reset ||
                code == asio::error::broken_pipe || code == asio::error::operation_aborted || code == asio::error::not_connected ||
                code == beast::error::timeout;
            if (!is_ordinary_disconnect) {
                std::cerr << "Connection failed: " << code.message() << std::endl;
            }
        } catch (const std::exception& error) {
            std::cerr << "Connection failed: " << error.what() << std::endl;
        }
    }

    asio::awaitable<void> serveConnection(Tcp::socket socket) {
        socket.set_option(Tcp::no_delay{true});
        beast::tcp_stream stream{std::move(socket)};
        beast::flat_buffer buffer;
        while (true) {
            http::request_parser<http::string_body> parser;
            parser.body_limit(MAX_REQUEST_BODY_BYTES);
            stream.expires_after(HTTP_TIMEOUT);
            co_await http::async_read(stream, buffer, parser, asio::use_awaitable);
            const Request request = parser.release();

            if (websocket::is_upgrade(request) && request.target() == WEBSOCKET_PATH && isSameOrigin(request)) {
                co_await serveWebSocket(std::move(stream), request);
                co_return;
            }

            const Response response = makeResponse(request);
            stream.expires_after(HTTP_TIMEOUT);
            co_await http::async_write(stream, response, asio::use_awaitable);
            if (!response.keep_alive()) {
                boost::system::error_code ignored;
                stream.socket().shutdown(Tcp::socket::shutdown_send, ignored);
                co_return;
            }
        }
    }

    [[nodiscard]] Response makeResponse(const Request& request) const {
        Response response{http::status::ok, request.version()};
        response.keep_alive(request.keep_alive());
        response.set("X-Content-Type-Options", "nosniff");

        const bool is_head = request.method() == http::verb::head;
        if (request.method() != http::verb::get && !is_head) {
            response.result(http::status::method_not_allowed);
            response.set(http::field::allow, "GET, HEAD");
            response.prepare_payload();
            return response;
        }

        const std::string_view target{request.target().data(), request.target().size()};
        if (target.starts_with(IMAGE_PATH)) {
            const auto image = game_.findImage(target.substr(IMAGE_PATH.size()));
            response.result(image ? http::status::ok : http::status::not_found);
            if (image) {
                response.set(http::field::content_type,
                             beast::string_view{image->mime_type_.data(), image->mime_type_.size()});
                response.set(http::field::cache_control, "private, max-age=31536000, immutable");
                response.body() = image->content_;
            }
            response.prepare_payload();
            if (is_head) {
                response.body().clear();
            }
            return response;
        }

        auto file = loadStaticFile(config_.web_root_, target);
        if (!file) {
            response.result(http::status::not_found);
            response.set(http::field::content_type, "text/plain; charset=utf-8");
            response.body() = "Not found\n";
        } else {
            response.set(http::field::content_type,
                         beast::string_view{file->mime_type_.data(), file->mime_type_.size()});
            // Built files under /assets/ have a content hash in their name, so they never change.
            response.set(http::field::cache_control, target.starts_with("/assets/")
                                                         ? "public, max-age=31536000, immutable"
                                                         : "no-cache");
            response.body() = std::move(file->content_);
        }
        response.prepare_payload();
        if (is_head) {
            response.body().clear();
        }
        return response;
    }

    asio::awaitable<void> serveWebSocket(beast::tcp_stream stream, const Request& request) {
        // The WebSocket stream has its own timeouts.
        stream.expires_never();
        const auto client = std::make_shared<Client>(std::move(stream));
        auto timeouts = websocket::stream_base::timeout::suggested(beast::role_type::server);
        timeouts.idle_timeout = IDLE_TIMEOUT;
        timeouts.keep_alive_pings = true;
        client->socket_.set_option(timeouts);
        client->socket_.read_message_max(MAX_CLIENT_MESSAGE_BYTES);
        co_await client->socket_.async_accept(request, asio::use_awaitable);

        clients_.insert(client);
        asio::co_spawn(io_context_, sendMessages(client), [client](const std::exception_ptr failure) {
            logFailure(failure);
            // Also ends the receiving coroutine, if it is still running.
            beast::get_lowest_layer(client->socket_).close();
        });

        std::exception_ptr failure;
        try {
            co_await receiveMessages(client);
        } catch (...) {
            failure = std::current_exception();
        }
        clients_.erase(client);
        client->is_closed_ = true;
        client->wake_.cancel();
        if (client->user_) {
            game_.leave(*client->user_);
            announceChange();
        }
        std::rethrow_exception(failure);
    }

    /// Runs until the connection fails or closes, which throws.
    asio::awaitable<void> receiveMessages(const std::shared_ptr<Client> client) {
        beast::flat_buffer buffer;
        while (true) {
            co_await client->socket_.async_read(buffer, asio::use_awaitable);
            const std::string_view message{static_cast<const char*>(buffer.cdata().data()), buffer.size()};
            const Result result = client->socket_.got_text()
                                      ? handleTextMessage(game_, client->user_, message)
                                      : handleBinaryMessage(game_, client->user_, message);
            buffer.clear();
            if (result) {
                announceChange();
            } else if (client->errors_.size() < MAX_WAITING_ERRORS) {
                client->errors_.push_back(encodeError(result.error()));
                client->wake_.cancel();
            }
        }
    }

    asio::awaitable<void> sendMessages(const std::shared_ptr<Client> client) {
        while (!client->is_closed_) {
            if (!client->errors_.empty()) {
                const std::string error = std::move(client->errors_.front());
                client->errors_.pop_front();
                client->socket_.text(true);
                co_await client->socket_.async_write(asio::buffer(error), asio::use_awaitable);
            } else if (client->needs_state_) {
                client->needs_state_ = false;
                const std::string state = encodeState(game_, client->user_);
                client->socket_.text(true);
                co_await client->socket_.async_write(asio::buffer(state), asio::use_awaitable);
            } else if (client->next_region_message_ < region_messages_.size()) {
                const Message& message = region_messages_[client->next_region_message_];
                client->next_region_message_++;
                client->socket_.binary(true);
                co_await client->socket_.async_write(asio::buffer(message), asio::use_awaitable);
            } else {
                client->wake_.expires_at(asio::steady_timer::time_point::max());
                boost::system::error_code canceled;
                co_await client->wake_.async_wait(asio::redirect_error(asio::use_awaitable, canceled));
            }
        }
    }

    /// Has every client sent the game's newest state.
    void announceChange() {
        for (const auto& client : clients_) {
            client->needs_state_ = true;
            client->wake_.cancel();
        }
    }

    const ServerConfig& config_;
    const std::vector<Message>& region_messages_;
    Game& game_;
    asio::io_context io_context_{1};
    Tcp::acceptor acceptor_;
    std::unordered_set<std::shared_ptr<Client>> clients_;
};

}  // namespace

void runServer(const ServerConfig& config, const std::vector<Message>& region_messages, Game& game) {
    Server server{config, region_messages, game};
    server.run();
}

}  // namespace cube_magic
