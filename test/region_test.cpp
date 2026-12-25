#include "cube_magic/region.hpp"

#include <gtest/gtest.h>

#include <stdexcept>

namespace cube_magic {
namespace {

TEST(RegionTest, StartsAsAir) {
    const Region region{{3, 4, 5}};
    EXPECT_EQ(region.at({2, 3, 4}), VoxelType::AIR);
}

TEST(RegionTest, SetChangesOnlyTheGivenVoxel) {
    const GridVector size{3, 4, 5};
    const GridVector target{1, 2, 3};
    Region region{size};
    region.set(target, VoxelType::STONE);
    for (std::size_t z = 0; z < size.z_; z++) {
        for (std::size_t y = 0; y < size.y_; y++) {
            for (std::size_t x = 0; x < size.x_; x++) {
                const GridVector position{x, y, z};
                EXPECT_EQ(region.at(position), position == target ? VoxelType::STONE : VoxelType::AIR);
            }
        }
    }
}

TEST(RegionTest, RejectsPositionsOutsideTheRegion) {
    Region region{{3, 4, 5}};
    EXPECT_THROW((void)region.at({3, 0, 0}), std::out_of_range);
    EXPECT_THROW((void)region.at({0, 4, 0}), std::out_of_range);
    EXPECT_THROW(region.set({0, 0, 5}, VoxelType::DIRT), std::out_of_range);
}

TEST(RegionTest, RejectsEmptyDimensions) {
    EXPECT_THROW((Region{{0, 1, 1}}), std::invalid_argument);
}

}  // namespace
}  // namespace cube_magic
