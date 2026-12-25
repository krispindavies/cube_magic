#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

namespace cube_magic {

/// Material of one voxel. The values are part of the wire protocol.
enum class VoxelType : std::uint16_t {
    AIR = 0,
    STONE = 1,
    DIRT = 2,
    GRASS = 3,
    WATER = 4,
    CAVE_ROCK = 5,
    BRICK = 6,
    FLAGSTONE = 7,
};

/// A size or position measured in voxels (or in chunks, where noted).
struct GridVector {
    std::size_t x_{0};
    std::size_t y_{0};
    std::size_t z_{0};

    bool operator==(const GridVector&) const = default;
};

/// Voxel edge lengths in feet.
inline constexpr float VOXEL_SIZE_X_FT = 5.0F;
inline constexpr float VOXEL_SIZE_Y_FT = 5.0F;
inline constexpr float VOXEL_SIZE_Z_FT = 2.5F;

/// The largest region the design calls for: 1200 ft x 1200 ft x 150 ft.
inline constexpr GridVector FULL_REGION_SIZE{240, 240, 60};

/// A dense box of voxels. Z is up.
class Region {
public:
    /// Creates a region filled with air. Throws std::invalid_argument if any dimension is zero.
    explicit Region(const GridVector& size);

    [[nodiscard]] const GridVector& size() const noexcept;
    [[nodiscard]] bool contains(const GridVector& position) const noexcept;

    /// Both throw std::out_of_range if the position is outside the region.
    [[nodiscard]] VoxelType at(const GridVector& position) const;
    void set(const GridVector& position, VoxelType type);

private:
    [[nodiscard]] std::size_t indexOf(const GridVector& position) const;

    GridVector size_;
    std::vector<VoxelType> voxels_;
};

}  // namespace cube_magic
