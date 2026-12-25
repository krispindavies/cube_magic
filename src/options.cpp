#include "cube_magic/options.hpp"

#include <charconv>
#include <optional>
#include <system_error>

namespace cube_magic {
namespace {

template <typename Number>
std::optional<Number> parseNumber(const std::string_view text) {
    Number value{};
    const char* const end = text.data() + text.size();
    const auto result = std::from_chars(text.data(), end, value);
    if (result.ec != std::errc{} || result.ptr != end) {
        return std::nullopt;
    }
    return value;
}

}  // namespace

std::expected<Options, std::string> parseOptions(const std::span<const std::string_view> arguments) {
    Options options;
    for (std::size_t i = 0; i < arguments.size(); i++) {
        const std::string_view name = arguments[i];
        if (name == "--help") {
            options.show_help_ = true;
            return options;
        }
        if (name != "--address" && name != "--port" && name != "--web-root" && name != "--map" &&
            name != "--seed") {
            return std::unexpected{"Unknown option: " + std::string{name}};
        }
        if (i + 1 == arguments.size()) {
            return std::unexpected{"Missing value for " + std::string{name}};
        }
        i++;
        const std::string_view value = arguments[i];
        if (name == "--address") {
            options.address_ = value;
        } else if (name == "--web-root") {
            options.web_root_ = value;
        } else if (name == "--map") {
            if (value == "surface") {
                options.map_ = MapType::SURFACE;
            } else if (value == "underground") {
                options.map_ = MapType::UNDERGROUND;
            } else {
                return std::unexpected{"Unknown map: " + std::string{value}};
            }
        } else if (name == "--port") {
            const auto port = parseNumber<std::uint16_t>(value);
            if (!port) {
                return std::unexpected{"Invalid port: " + std::string{value}};
            }
            options.port_ = *port;
        } else {
            const auto seed = parseNumber<std::uint32_t>(value);
            if (!seed) {
                return std::unexpected{"Invalid seed: " + std::string{value}};
            }
            options.seed_ = *seed;
        }
    }
    return options;
}

}  // namespace cube_magic
