#include "cube_magic/protocol.hpp"

#include <gtest/gtest.h>

#include <stdexcept>

namespace cube_magic {
namespace {

// web/test/protocol.test.ts decodes these same bytes, which keeps both sides in agreement.
TEST(ProtocolTest, EncodesRegionInfo) {
    const Region region{{240, 240, 60}};
    const Message expected{
        1,    2,                 // type, version
        16,   0,                 // chunk edge
        240,  0, 240, 0, 60, 0,  // region size
        33,   0,                 // starting level
        0,    0, 0xA0, 0x40,     // 5.0
        0,    0, 0xA0, 0x40,     // 5.0
        0,    0, 0x20, 0x40,     // 2.5
        0x84, 3, 0,    0,        // 900 chunks
    };
    EXPECT_EQ(encodeRegionInfo(region, 33), expected);
}

TEST(ProtocolTest, EncodesChunkAsRuns) {
    Region region{{32, 16, 16}};
    region.set({17, 0, 0}, VoxelType::STONE);
    region.set({18, 0, 0}, VoxelType::STONE);
    const Message expected{
        2,    0,                 // type, reserved
        1,    0,    0, 0, 0, 0,  // chunk position
        1,    0,    0, 0,        // 1 air
        2,    0,    1, 0,        // 2 stone
        0xFD, 0x0F, 0, 0,        // 4093 air
    };
    EXPECT_EQ(encodeChunk(region, {1, 0, 0}), expected);
}

TEST(ProtocolTest, PadsPartialChunksWithAir) {
    Region region{{1, 1, 1}};
    region.set({0, 0, 0}, VoxelType::GRASS);
    const Message expected{2, 0, 0, 0, 0, 0, 0, 0, 1, 0, 3, 0, 0xFF, 0x0F, 0, 0};
    EXPECT_EQ(encodeChunk(region, {0, 0, 0}), expected);
}

TEST(ProtocolTest, EncodesEveryChunkOnce) {
    const Region region{{17, 16, 33}};
    EXPECT_EQ(chunkCounts(region.size()), (GridVector{2, 1, 3}));
    EXPECT_EQ(encodeRegion(region, 0).size(), 1U + 6U);
}

TEST(ProtocolTest, RejectsInvalidInput) {
    EXPECT_THROW((void)encodeChunk(Region{{16, 16, 16}}, {1, 0, 0}), std::out_of_range);
    EXPECT_THROW((void)encodeRegionInfo(Region{{65536, 1, 1}}, 0), std::length_error);
    EXPECT_THROW((void)encodeRegionInfo(Region{{1, 1, 5}}, 5), std::out_of_range);
}

}  // namespace
}  // namespace cube_magic
