#pragma once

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

/// Serves the web client's files, and sends region_messages to each client that opens a
/// WebSocket on /ws. Blocks until SIGINT or SIGTERM. Throws boost::system::system_error if the
/// address cannot be used.
void runServer(const ServerConfig& config, const std::vector<Message>& region_messages);

}  // namespace cube_magic
