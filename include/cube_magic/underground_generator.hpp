#pragma once

#include "cube_magic/region.hpp"

#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

namespace cube_magic {

/// A notable place, with a voxel a character could stand in.
struct MapArea {
    std::string name_;
    GridVector position_;
};

struct UndergroundMap {
    Region region_;
    /// Every cavern and dungeon room.
    std::vector<MapArea> areas_;
    /// Highest level to show at first. It cuts through the dungeon's upper floor.
    std::size_t starting_level_{0};
};

/// Generates a full-size underground test map: natural caverns in the west (low x) and a two-floor
/// dungeon in the east, joined where the dungeon's walls have collapsed. The seed changes the
/// caverns, while the dungeon's layout is fixed. The same seed always gives the same map.
[[nodiscard]] UndergroundMap generateUnderground(std::uint32_t seed);

}  // namespace cube_magic
