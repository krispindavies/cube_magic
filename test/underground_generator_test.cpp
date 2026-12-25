#include "cube_magic/protocol.hpp"
#include "cube_magic/underground_generator.hpp"

#include <gtest/gtest.h>

#include <array>
#include <map>
#include <queue>
#include <vector>

namespace cube_magic {
namespace {

constexpr std::size_t HEADROOM = 3;

bool canStandAt(const Region& region, const GridVector& position) {
    if (position.z_ == 0 || position.z_ + HEADROOM > region.size().z_) {
        return false;
    }
    for (std::size_t i = 0; i < HEADROOM; i++) {
        if (region.at({position.x_, position.y_, position.z_ + i}) != VoxelType::AIR) {
            return false;
        }
    }
    const VoxelType ground = region.at({position.x_, position.y_, position.z_ - 1});
    return ground != VoxelType::AIR && ground != VoxelType::WATER;
}

/// Marks every voxel a character can walk to, climbing or dropping at most one voxel (2.5 ft) at
/// a time and not moving diagonally.
std::vector<bool> findReachable(const Region& region, const GridVector& start) {
    const GridVector& size = region.size();
    const auto index_of = [&](const GridVector& position) {
        return position.x_ + size.x_ * (position.y_ + size.y_ * position.z_);
    };
    std::vector<bool> is_reached(size.x_ * size.y_ * size.z_, false);
    std::queue<GridVector> pending;
    pending.push(start);
    is_reached[index_of(start)] = true;
    while (!pending.empty()) {
        const GridVector current = pending.front();
        pending.pop();
        // Subtracting one from zero wraps around, which contains() then rejects.
        const std::array neighbors{
            GridVector{current.x_ + 1, current.y_, current.z_},
            GridVector{current.x_ - 1, current.y_, current.z_},
            GridVector{current.x_, current.y_ + 1, current.z_},
            GridVector{current.x_, current.y_ - 1, current.z_},
        };
        for (const GridVector& neighbor : neighbors) {
            for (const std::size_t z : {neighbor.z_ - 1, neighbor.z_, neighbor.z_ + 1}) {
                const GridVector next{neighbor.x_, neighbor.y_, z};
                if (region.contains(next) && !is_reached[index_of(next)] && canStandAt(region, next)) {
                    is_reached[index_of(next)] = true;
                    pending.push(next);
                }
            }
        }
    }
    return is_reached;
}

TEST(UndergroundGeneratorTest, SameSeedGivesSameMap) {
    const UndergroundMap first = generateUnderground(7);
    const UndergroundMap second = generateUnderground(7);
    const UndergroundMap other = generateUnderground(8);
    EXPECT_EQ(encodeRegion(first.region_, 0), encodeRegion(second.region_, 0));
    EXPECT_NE(encodeRegion(first.region_, 0), encodeRegion(other.region_, 0));
}

TEST(UndergroundGeneratorTest, EveryAreaCanBeWalkedTo) {
    for (std::uint32_t seed = 0; seed < 40; seed++) {
        const UndergroundMap map = generateUnderground(seed);
        const GridVector& size = map.region_.size();
        ASSERT_EQ(map.areas_.size(), 15U + 13U);
        const std::vector<bool> is_reached = findReachable(map.region_, map.areas_.front().position_);
        for (const MapArea& area : map.areas_) {
            const GridVector& position = area.position_;
            EXPECT_TRUE(canStandAt(map.region_, position)) << area.name_ << ", seed " << seed;
            EXPECT_TRUE(is_reached[position.x_ + size.x_ * (position.y_ + size.y_ * position.z_)])
                << area.name_ << ", seed " << seed;
        }
    }
}

TEST(UndergroundGeneratorTest, HasCavernsInTheWestAndDungeonInTheEast) {
    const UndergroundMap map = generateUnderground(1);
    const GridVector& size = map.region_.size();
    std::map<VoxelType, std::size_t> west;
    std::map<VoxelType, std::size_t> east;
    for (std::size_t z = 0; z < size.z_; z++) {
        for (std::size_t y = 0; y < size.y_; y++) {
            for (std::size_t x = 0; x < size.x_; x++) {
                auto& counts = x < size.x_ / 2 ? west : east;
                counts[map.region_.at({x, y, z})]++;
            }
        }
    }
    EXPECT_GT(west[VoxelType::AIR], 20'000U);
    EXPECT_GT(west[VoxelType::WATER], 500U);
    EXPECT_GT(west[VoxelType::STONE], 100U);
    EXPECT_EQ(west[VoxelType::BRICK], 0U);
    EXPECT_GT(east[VoxelType::AIR], 20'000U);
    EXPECT_GT(east[VoxelType::WATER], 500U);
    EXPECT_GT(east[VoxelType::BRICK], 5'000U);
    EXPECT_GT(east[VoxelType::FLAGSTONE], 3'000U);
}

TEST(UndergroundGeneratorTest, IsSealedInRock) {
    const UndergroundMap map = generateUnderground(1);
    const GridVector& size = map.region_.size();
    for (std::size_t y = 0; y < size.y_; y++) {
        for (std::size_t x = 0; x < size.x_; x++) {
            ASSERT_EQ(map.region_.at({x, y, 0}), VoxelType::CAVE_ROCK);
            ASSERT_EQ(map.region_.at({x, y, size.z_ - 1}), VoxelType::CAVE_ROCK);
        }
    }
    EXPECT_LT(map.starting_level_, size.z_);
}

}  // namespace
}  // namespace cube_magic
