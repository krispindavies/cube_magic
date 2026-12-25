#include "cube_magic/protocol.hpp"

#include <bit>
#include <limits>
#include <stdexcept>
#include <utility>

namespace cube_magic {
namespace {

void appendU16(Message& message, const std::size_t value) {
    message.push_back(static_cast<std::uint8_t>(value & 0xFFU));
    message.push_back(static_cast<std::uint8_t>((value >> 8U) & 0xFFU));
}

void appendU32(Message& message, const std::uint32_t value) {
    appendU16(message, value & 0xFFFFU);
    appendU16(message, value >> 16U);
}

void appendF32(Message& message, const float value) {
    static_assert(std::numeric_limits<float>::is_iec559);
    appendU32(message, std::bit_cast<std::uint32_t>(value));
}

void appendVector(Message& message, const GridVector& vector) {
    appendU16(message, vector.x_);
    appendU16(message, vector.y_);
    appendU16(message, vector.z_);
}

}  // namespace

GridVector chunkCounts(const GridVector& region_size) noexcept {
    const auto count = [](const std::size_t length) { return (length + CHUNK_EDGE - 1) / CHUNK_EDGE; };
    return {count(region_size.x_), count(region_size.y_), count(region_size.z_)};
}

Message encodeRegionInfo(const Region& region, const std::size_t starting_level) {
    constexpr std::size_t MAX_LENGTH = std::numeric_limits<std::uint16_t>::max();
    const GridVector& size = region.size();
    if (size.x_ > MAX_LENGTH || size.y_ > MAX_LENGTH || size.z_ > MAX_LENGTH) {
        throw std::length_error{"Region is too large for the protocol"};
    }
    if (starting_level >= size.z_) {
        throw std::out_of_range{"Starting level is outside the region"};
    }
    const GridVector counts = chunkCounts(size);
    const std::size_t chunk_count = counts.x_ * counts.y_ * counts.z_;
    if (chunk_count > std::numeric_limits<std::uint32_t>::max()) {
        throw std::length_error{"Region has too many chunks for the protocol"};
    }

    Message message;
    message.push_back(std::to_underlying(MessageType::REGION_INFO));
    message.push_back(PROTOCOL_VERSION);
    appendU16(message, CHUNK_EDGE);
    appendVector(message, size);
    appendU16(message, starting_level);
    appendF32(message, VOXEL_SIZE_X_FT);
    appendF32(message, VOXEL_SIZE_Y_FT);
    appendF32(message, VOXEL_SIZE_Z_FT);
    appendU32(message, static_cast<std::uint32_t>(chunk_count));
    return message;
}

Message encodeChunk(const Region& region, const GridVector& chunk_position) {
    const GridVector counts = chunkCounts(region.size());
    if (chunk_position.x_ >= counts.x_ || chunk_position.y_ >= counts.y_ ||
        chunk_position.z_ >= counts.z_) {
        throw std::out_of_range{"Chunk position is outside the region"};
    }

    Message message;
    message.push_back(std::to_underlying(MessageType::CHUNK));
    message.push_back(0);
    appendVector(message, chunk_position);

    static_assert(CHUNK_EDGE * CHUNK_EDGE * CHUNK_EDGE <= std::numeric_limits<std::uint16_t>::max());
    std::size_t run_length = 0;
    VoxelType run_type = VoxelType::AIR;
    const auto flush_run = [&] {
        if (run_length > 0) {
            appendU16(message, run_length);
            appendU16(message, std::to_underlying(run_type));
        }
    };

    for (std::size_t z = 0; z < CHUNK_EDGE; z++) {
        for (std::size_t y = 0; y < CHUNK_EDGE; y++) {
            for (std::size_t x = 0; x < CHUNK_EDGE; x++) {
                const GridVector position{chunk_position.x_ * CHUNK_EDGE + x,
                                          chunk_position.y_ * CHUNK_EDGE + y,
                                          chunk_position.z_ * CHUNK_EDGE + z};
                const VoxelType type = region.contains(position) ? region.at(position) : VoxelType::AIR;
                if (type != run_type) {
                    flush_run();
                    run_type = type;
                    run_length = 0;
                }
                run_length++;
            }
        }
    }
    flush_run();
    return message;
}

std::vector<Message> encodeRegion(const Region& region, const std::size_t starting_level) {
    const GridVector counts = chunkCounts(region.size());
    std::vector<Message> messages;
    messages.reserve(1 + counts.x_ * counts.y_ * counts.z_);
    messages.push_back(encodeRegionInfo(region, starting_level));
    for (std::size_t z = 0; z < counts.z_; z++) {
        for (std::size_t y = 0; y < counts.y_; y++) {
            for (std::size_t x = 0; x < counts.x_; x++) {
                messages.push_back(encodeChunk(region, {x, y, z}));
            }
        }
    }
    return messages;
}

}  // namespace cube_magic
