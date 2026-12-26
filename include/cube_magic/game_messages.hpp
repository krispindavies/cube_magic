#pragma once

#include "cube_magic/game.hpp"

#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <string_view>

/// JSON text messages about the game, exchanged with web clients. web/src/gameState.ts and
/// web/src/connection.ts hold the matching types.
///
/// Images are uploaded as binary messages instead: u8 type (3), u8 reserved (zero), u32 character
/// id, then the image file. Numbers are little-endian. Images are downloaded over HTTP from
/// /images/<image id>.
namespace cube_magic {

inline constexpr std::uint8_t IMAGE_UPLOAD_TYPE = 3;
inline constexpr std::size_t IMAGE_UPLOAD_HEADER_BYTES = 6;

/// Carries out one text message. Joining sets the user, who must be set for everything else.
[[nodiscard]] Result handleTextMessage(Game& game, std::optional<UserId>& user, std::string_view message);

/// Carries out one binary message.
[[nodiscard]] Result handleBinaryMessage(Game& game, const std::optional<UserId>& user, std::string_view message);

/// Describes the game as one user may see it. Without a user, only describes who is in the game.
[[nodiscard]] std::string encodeState(const Game& game, const std::optional<UserId>& user);

[[nodiscard]] std::string encodeError(std::string_view error);

}  // namespace cube_magic
