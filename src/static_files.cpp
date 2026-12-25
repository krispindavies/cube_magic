#include "cube_magic/static_files.hpp"

#include <algorithm>
#include <array>
#include <fstream>
#include <iterator>
#include <system_error>
#include <utility>

namespace cube_magic {

std::optional<std::filesystem::path> resolveStaticPath(const std::filesystem::path& web_root,
                                                       std::string_view target) {
    target = target.substr(0, target.find_first_of("?#"));
    // The web client's own file names never need percent-encoding, so reject it outright.
    constexpr std::string_view FORBIDDEN_CHARACTERS{"%\\\0", 3};
    if (!target.starts_with('/') ||
        target.find_first_of(FORBIDDEN_CHARACTERS) != std::string_view::npos) {
        return std::nullopt;
    }
    target.remove_prefix(1);
    const std::filesystem::path relative{target.empty() ? std::string_view{"index.html"} : target};
    if (relative.is_absolute()) {
        return std::nullopt;
    }

    std::error_code error;
    const std::filesystem::path root = std::filesystem::canonical(web_root, error);
    if (error) {
        return std::nullopt;
    }
    const std::filesystem::path candidate = std::filesystem::canonical(root / relative, error);
    if (error || !std::filesystem::is_regular_file(candidate, error)) {
        return std::nullopt;
    }
    const auto mismatch = std::ranges::mismatch(root, candidate);
    if (mismatch.in1 != root.end()) {
        return std::nullopt;
    }
    return candidate;
}

std::string_view mimeTypeFor(const std::filesystem::path& path) {
    using Entry = std::pair<std::string_view, std::string_view>;
    constexpr std::array<Entry, 9> MIME_TYPES{{
        {".html", "text/html; charset=utf-8"},
        {".js", "text/javascript; charset=utf-8"},
        {".css", "text/css; charset=utf-8"},
        {".json", "application/json"},
        {".svg", "image/svg+xml"},
        {".png", "image/png"},
        {".ico", "image/x-icon"},
        {".wasm", "application/wasm"},
        {".woff2", "font/woff2"},
    }};
    const std::string extension = path.extension().string();
    const auto* const match = std::ranges::find(MIME_TYPES, extension, &Entry::first);
    return match != MIME_TYPES.end() ? match->second : "application/octet-stream";
}

std::optional<StaticFile> loadStaticFile(const std::filesystem::path& web_root,
                                         const std::string_view target) {
    const auto path = resolveStaticPath(web_root, target);
    if (!path) {
        return std::nullopt;
    }
    std::ifstream stream{*path, std::ios::binary};
    if (!stream) {
        return std::nullopt;
    }
    return StaticFile{std::string{std::istreambuf_iterator<char>{stream}, {}}, mimeTypeFor(*path)};
}

}  // namespace cube_magic
