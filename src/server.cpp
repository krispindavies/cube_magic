#include "cube_magic/server.hpp"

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
#include <exception>
#include <iostream>
#include <string_view>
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
constexpr std::size_t MAX_CLIENT_MESSAGE_BYTES = 64 * 1024;
constexpr std::size_t MAX_REQUEST_BODY_BYTES = 1024;
constexpr std::chrono::seconds HTTP_TIMEOUT{30};
constexpr std::chrono::milliseconds ACCEPT_RETRY_DELAY{100};

/// Runs on one thread, so handlers never run at the same time and need no locking.
class Server {
public:
    Server(const ServerConfig& config, const std::vector<Message>& region_messages)
        : config_{config}, region_messages_{region_messages}, acceptor_{io_context_} {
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
                code == asio::error::broken_pipe || code == asio::error::not_connected ||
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

            if (websocket::is_upgrade(request) && request.target() == WEBSOCKET_PATH) {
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
        websocket::stream<beast::tcp_stream> client{std::move(stream)};
        auto timeouts = websocket::stream_base::timeout::suggested(beast::role_type::server);
        timeouts.keep_alive_pings = true;
        client.set_option(timeouts);
        client.read_message_max(MAX_CLIENT_MESSAGE_BYTES);
        co_await client.async_accept(request, asio::use_awaitable);

        client.binary(true);
        for (const Message& message : region_messages_) {
            co_await client.async_write(asio::buffer(message), asio::use_awaitable);
        }

        // Clients send nothing yet, but reading is what handles pings and disconnection.
        beast::flat_buffer buffer;
        while (true) {
            co_await client.async_read(buffer, asio::use_awaitable);
            buffer.clear();
        }
    }

    const ServerConfig& config_;
    const std::vector<Message>& region_messages_;
    asio::io_context io_context_{1};
    Tcp::acceptor acceptor_;
};

}  // namespace

void runServer(const ServerConfig& config, const std::vector<Message>& region_messages) {
    Server server{config, region_messages};
    server.run();
}

}  // namespace cube_magic
