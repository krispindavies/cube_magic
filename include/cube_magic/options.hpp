#pragma once

#include <cstdint>
#include <expected>
#include <filesystem>
#include <span>
#include <string>
#include <string_view>

namespace cube_magic {

enum class MapType {
    SURFACE,
    UNDERGROUND,
};

struct Options {
    /// Only this computer can connect by default.
    std::string address_{"127.0.0.1"};
    std::uint16_t port_{8080};
    std::filesystem::path web_root_{"web/dist"};
    MapType map_{MapType::SURFACE};
    std::uint32_t seed_{1};
    bool show_help_{false};
};

inline constexpr std::string_view USAGE =
    "Usage: cube_magic_server [options]\n"
    "  --address <ip>     Address to listen on (default 127.0.0.1)\n"
    "  --port <number>    Port to listen on (default 8080)\n"
    "  --web-root <path>  Folder holding the built web client (default web/dist)\n"
    "  --map <name>       Test map: surface or underground (default surface)\n"
    "  --seed <number>    Map seed (default 1)\n"
    "  --help             Show this message\n";

/// Parses the arguments after the program name. The error is a message for the user.
[[nodiscard]] std::expected<Options, std::string> parseOptions(
    std::span<const std::string_view> arguments);

}  // namespace cube_magic
