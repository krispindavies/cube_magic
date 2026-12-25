#pragma once

#include "cube_magic/region.hpp"

#include <cstddef>
#include <cstdint>
#include <vector>

/// Binary messages sent from the backend to web clients.
///
/// All numbers are little-endian. Every message starts with a one-byte MessageType.
///
/// REGION_INFO: u8 type, u8 protocol version, u16 chunk edge length in voxels,
///              u16 region size x, y, z in voxels, u16 starting level,
///              f32 voxel size x, y, z in feet, u32 chunk count
/// CHUNK:       u8 type, u8 reserved (zero), u16 chunk position x, y, z in chunks,
///              then runs of (u16 length, u16 voxel type) covering the whole chunk,
///              ordered by x, then y, then z
///
/// A level is one layer of voxels, counted from 0 at the bottom. The starting level is the highest
/// one the web client shows at first.
///
/// Chunks reaching past the edge of the region are padded with air.
/// web/src/protocol.ts holds the matching decoder.
namespace cube_magic {

using Message = std::vector<std::uint8_t>;

inline constexpr std::uint8_t PROTOCOL_VERSION = 2;
inline constexpr std::size_t CHUNK_EDGE = 16;

enum class MessageType : std::uint8_t {
    REGION_INFO = 1,
    CHUNK = 2,
};

/// Number of chunks needed along each axis.
[[nodiscard]] GridVector chunkCounts(const GridVector& region_size) noexcept;

/// Throws std::length_error if the region is too large for the format, and std::out_of_range if the
/// starting level is outside the region.
[[nodiscard]] Message encodeRegionInfo(const Region& region, std::size_t starting_level);

/// Throws std::out_of_range if the chunk is entirely outside the region.
[[nodiscard]] Message encodeChunk(const Region& region, const GridVector& chunk_position);

/// Encodes the region info followed by every chunk.
[[nodiscard]] std::vector<Message> encodeRegion(const Region& region,
                                                std::size_t starting_level);

}  // namespace cube_magic
