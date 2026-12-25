#pragma once

#include <filesystem>
#include <optional>
#include <string>
#include <string_view>

namespace cube_magic {

struct StaticFile {
    std::string content_;
    std::string_view mime_type_;
};

/// Finds the file for a URL path. "/" maps to index.html. Returns nothing if the file does not
/// exist or is outside web_root, including through ".." or symbolic links.
[[nodiscard]] std::optional<std::filesystem::path> resolveStaticPath(
    const std::filesystem::path& web_root, std::string_view target);

[[nodiscard]] std::string_view mimeTypeFor(const std::filesystem::path& path);

/// Resolves and reads the file for a URL path.
[[nodiscard]] std::optional<StaticFile> loadStaticFile(const std::filesystem::path& web_root,
                                                       std::string_view target);

}  // namespace cube_magic
