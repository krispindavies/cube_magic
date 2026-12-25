#include "cube_magic/protocol.hpp"
#include "cube_magic/terrain_generator.hpp"

#include <gtest/gtest.h>

#include <map>

namespace cube_magic {
namespace {

TEST(TerrainGeneratorTest, SameSeedGivesSameRegion) {
    const GridVector size{40, 30, 60};
    EXPECT_EQ(encodeRegion(generateTerrain(size, 7), 0), encodeRegion(generateTerrain(size, 7), 0));
}

TEST(TerrainGeneratorTest, DifferentSeedsGiveDifferentRegions) {
    const GridVector size{40, 30, 60};
    EXPECT_NE(encodeRegion(generateTerrain(size, 7), 0), encodeRegion(generateTerrain(size, 8), 0));
}

TEST(TerrainGeneratorTest, FullRegionHasEveryMaterialAndNoFloatingGround) {
    const Region region = generateTerrain(FULL_REGION_SIZE, 1);
    ASSERT_EQ(region.size(), (GridVector{240, 240, 60}));
    std::map<VoxelType, std::size_t> counts;
    for (std::size_t y = 0; y < region.size().y_; y++) {
        for (std::size_t x = 0; x < region.size().x_; x++) {
            ASSERT_NE(region.at({x, y, 0}), VoxelType::AIR);
            for (std::size_t z = 0; z < region.size().z_; z++) {
                const VoxelType type = region.at({x, y, z});
                counts[type]++;
                if (z > 0 && type != VoxelType::AIR) {
                    ASSERT_NE(region.at({x, y, z - 1}), VoxelType::AIR);
                }
            }
        }
    }
    EXPECT_GT(counts[VoxelType::AIR], 0U);
    EXPECT_GT(counts[VoxelType::STONE], 0U);
    EXPECT_GT(counts[VoxelType::DIRT], 0U);
    EXPECT_GT(counts[VoxelType::GRASS], 0U);
    EXPECT_GT(counts[VoxelType::WATER], 0U);
}

TEST(TerrainGeneratorTest, HandlesTinyRegions) {
    EXPECT_NO_THROW((void)generateTerrain({1, 1, 1}, 1));
}

}  // namespace
}  // namespace cube_magic
