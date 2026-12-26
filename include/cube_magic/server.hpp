#pragma once

#include "cube_magic/game.hpp"
#include "cube_magic/protocol.hpp"

#include <cstdint>
#include <filesystem>
#include <string>
#include <vector>

namespace cube_magic {

struct ServerConfig {
    std::string address_;
    std::uint16_t port_{0};
    std::filesystem::path web_root_;
};

/// Serves the web client's files and character images. Clients that open a WebSocket on /ws receive
/// region_messages, can take part in the game, and are told whenever it changes. Blocks until SIGINT
/// or SIGTERM. Throws boost::system::system_error if the
/// address cannot be used.
void runServer(const ServerConfig& config, const std::vector<Message>& region_messages, Game& game);

}  // namespace cube_magic
