#include "cube_magic/underground_generator.hpp"

#include "cube_magic/noise.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <string_view>
#include <utility>

namespace cube_magic {
namespace {

// The lowest open voxel of each dungeon floor, which is where characters stand.
constexpr std::size_t UPPER_FLOOR = 32;
constexpr std::size_t LOWER_FLOOR = 14;

constexpr std::size_t CORRIDOR_WIDTH = 2;
constexpr std::size_t CORRIDOR_HEIGHT = 4;
constexpr std::size_t STAIR_HEADROOM = 5;
constexpr std::size_t DOOR_HEIGHT = 3;

/// An open box of voxels from start_ up to, but not including, end_.
struct Box {
    GridVector start_;
    GridVector end_;
};

struct Room {
    std::string_view name_;
    Box box_;
};

struct Point {
    double x_{0.0};
    double y_{0.0};
};

template <typename Visitor>
void forEachVoxel(const Box& box, const Visitor& visit) {
    for (std::size_t z = box.start_.z_; z < box.end_.z_; z++) {
        for (std::size_t y = box.start_.y_; y < box.end_.y_; y++) {
            for (std::size_t x = box.start_.x_; x < box.end_.x_; x++) {
                visit(GridVector{x, y, z});
            }
        }
    }
}

void fill(Region& region, const Box& box, const VoxelType type) {
    forEachVoxel(box, [&](const GridVector& position) { region.set(position, type); });
}

constexpr Room makeRoom(const std::string_view name, const std::size_t start_x,
                        const std::size_t start_y, const std::size_t end_x, const std::size_t end_y,
                        const std::size_t floor, const std::size_t height) {
    return {name, {{start_x, start_y, floor}, {end_x, end_y, floor + height}}};
}

constexpr Room GREAT_HALL = makeRoom("Great hall", 150, 100, 182, 148, UPPER_FLOOR, 10);
constexpr Room ENTRANCE_HALL = makeRoom("Entrance hall", 156, 60, 176, 80, UPPER_FLOOR, 6);
constexpr Room CRYPT = makeRoom("Crypt", 196, 60, 226, 90, LOWER_FLOOR, 6);
constexpr Room CISTERN = makeRoom("Cistern", 190, 120, 222, 152, LOWER_FLOOR, 8);
constexpr Room VAULT = makeRoom("Vault", 150, 130, 162, 142, LOWER_FLOOR, 5);
constexpr Room SHRINE = makeRoom("Shrine", 150, 180, 170, 204, LOWER_FLOOR, 8);
constexpr Room CELL_BLOCK = makeRoom("Cell block", 170, 60, 173, 109, LOWER_FLOOR, 5);

constexpr std::array ROOMS{
    GREAT_HALL,
    ENTRANCE_HALL,
    makeRoom("Guard room", 196, 100, 212, 116, UPPER_FLOOR, 5),
    makeRoom("Barracks", 150, 170, 174, 190, UPPER_FLOOR, 5),
    makeRoom("Armory", 196, 130, 206, 140, UPPER_FLOOR, 5),
    makeRoom("Pantry", 196, 146, 206, 156, UPPER_FLOOR, 5),
    makeRoom("Wine cellar", 214, 130, 224, 140, UPPER_FLOOR, 5),
    makeRoom("Lumber store", 214, 146, 224, 156, UPPER_FLOOR, 5),
    CRYPT,
    CISTERN,
    VAULT,
    SHRINE,
    CELL_BLOCK,
};

/// Builds the dungeon in two passes, so that the walls of one space never block another.
class DungeonBuilder {
public:
    void addSpace(const Box& box) {
        spaces_.push_back(box);
    }

    /// Adds a straight corridor between the low corners of its two ends, which must share x or y.
    void addCorridor(const GridVector& first, const GridVector& second) {
        const auto [low_x, high_x] = std::minmax(first.x_, second.x_);
        const auto [low_y, high_y] = std::minmax(first.y_, second.y_);
        addSpace({{low_x, low_y, first.z_},
                  {high_x + CORRIDOR_WIDTH, high_y + CORRIDOR_WIDTH, first.z_ + CORRIDOR_HEIGHT}});
    }

    /// Adds stairs from the upper floor to the lower one, one voxel down per step along y.
    void addStairs(const std::size_t x, const std::size_t top_y, const bool toward_high_y) {
        for (std::size_t step = 0; step < UPPER_FLOOR - LOWER_FLOOR; step++) {
            const std::size_t y = toward_high_y ? top_y + step : top_y - step;
            const std::size_t floor = UPPER_FLOOR - 1 - step;
            addSpace({{x, y, floor}, {x + CORRIDOR_WIDTH, y + 1, floor + STAIR_HEADROOM}});
        }
    }

    void build(Region& region) const {
        for (const Box& space : spaces_) {
            fill(region,
                 {{space.start_.x_ - 1, space.start_.y_ - 1, space.start_.z_ - 1},
                  {space.end_.x_ + 1, space.end_.y_ + 1, space.end_.z_ + 1}},
                 VoxelType::BRICK);
        }
        for (const Box& space : spaces_) {
            Box floor = space;
            floor.start_.z_ = space.start_.z_ - 1;
            floor.end_.z_ = space.start_.z_;
            fill(region, floor, VoxelType::FLAGSTONE);
        }
        for (const Box& space : spaces_) {
            fill(region, space, VoxelType::AIR);
        }
    }

private:
    std::vector<Box> spaces_;
};

/// Adds 2 x 2 pillars in a grid, starting inset from the room's walls.
void addPillars(Region& region, const Box& room, const std::size_t inset, const std::size_t spacing) {
    for (std::size_t y = room.start_.y_ + inset; y + 2 + inset <= room.end_.y_; y += spacing) {
        for (std::size_t x = room.start_.x_ + inset; x + 2 + inset <= room.end_.x_; x += spacing) {
            fill(region, {{x, y, room.start_.z_}, {x + 2, y + 2, room.end_.z_}}, VoxelType::BRICK);
        }
    }
}

void addCells(DungeonBuilder& builder) {
    constexpr std::size_t CELL_SIZE = 6;
    constexpr std::size_t CELL_HEIGHT = 4;
    const Box& aisle = CELL_BLOCK.box_;
    const std::size_t west_wall = aisle.start_.x_ - 1;
    const std::size_t east_wall = aisle.end_.x_;
    for (std::size_t y = aisle.start_.y_; y + CELL_SIZE <= aisle.end_.y_; y += CELL_SIZE + 1) {
        const auto add_cell = [&](const std::size_t start_x, const std::size_t door_x) {
            builder.addSpace({{start_x, y, LOWER_FLOOR},
                              {start_x + CELL_SIZE, y + CELL_SIZE, LOWER_FLOOR + CELL_HEIGHT}});
            const std::size_t door_y = y + CELL_SIZE / 2;
            builder.addSpace({{door_x, door_y, LOWER_FLOOR},
                              {door_x + 1, door_y + 1, LOWER_FLOOR + DOOR_HEIGHT}});
        };
        add_cell(west_wall - CELL_SIZE, west_wall);
        add_cell(east_wall + 1, east_wall);
    }
}

void addSarcophagi(Region& region) {
    const Box& room = CRYPT.box_;
    for (std::size_t y = room.start_.y_ + 4; y + 5 <= room.end_.y_; y += 6) {
        for (std::size_t x = room.start_.x_ + 4; x + 5 <= room.end_.x_; x += 5) {
            fill(region, {{x, y, LOWER_FLOOR}, {x + 1, y + 2, LOWER_FLOOR + 1}}, VoxelType::STONE);
        }
    }
}

void floodCistern(Region& region) {
    constexpr std::size_t WALKWAY = 4;
    constexpr std::size_t DEPTH = 5;
    const Box& room = CISTERN.box_;
    const Box basin{
        {room.start_.x_ + WALKWAY, room.start_.y_ + WALKWAY, LOWER_FLOOR - DEPTH},
        {room.end_.x_ - WALKWAY, room.end_.y_ - WALKWAY, LOWER_FLOOR},
    };
    fill(region,
         {{basin.start_.x_ - 1, basin.start_.y_ - 1, basin.start_.z_ - 1},
          {basin.end_.x_ + 1, basin.end_.y_ + 1, LOWER_FLOOR - 1}},
         VoxelType::BRICK);
    fill(region, basin, VoxelType::AIR);
    fill(region, {basin.start_, {basin.end_.x_, basin.end_.y_, LOWER_FLOOR - 1}}, VoxelType::WATER);
    addPillars(region, {basin.start_, {basin.end_.x_, basin.end_.y_, room.end_.z_}}, 3, 8);
}

void buildDungeon(Region& region) {
    DungeonBuilder builder;
    for (const Room& room : ROOMS) {
        builder.addSpace(room.box_);
    }
    addCells(builder);

    // Upper floor.
    builder.addCorridor({165, 80, UPPER_FLOOR}, {165, 98, UPPER_FLOOR});    // Entrance to great hall
    builder.addCorridor({182, 107, UPPER_FLOOR}, {194, 107, UPPER_FLOOR});  // Great hall to guards
    builder.addCorridor({209, 116, UPPER_FLOOR}, {209, 158, UPPER_FLOOR});  // Guards to stores
    for (const std::size_t y : {std::size_t{134}, std::size_t{150}}) {
        builder.addCorridor({206, y, UPPER_FLOOR}, {212, y, UPPER_FLOOR});  // Stores on both sides
    }
    builder.addCorridor({162, 148, UPPER_FLOOR}, {162, 168, UPPER_FLOOR});  // Great hall to barracks

    // Stairs from the entrance hall and from the barracks.
    builder.addCorridor({176, 70, UPPER_FLOOR}, {186, 70, UPPER_FLOOR});
    builder.addStairs(186, 72, true);
    builder.addCorridor({174, 179, UPPER_FLOOR}, {184, 179, UPPER_FLOOR});
    builder.addStairs(184, 178, false);

    // Lower floor.
    builder.addCorridor({186, 90, LOWER_FLOOR}, {186, 140, LOWER_FLOOR});
    builder.addCorridor({186, 92, LOWER_FLOOR}, {198, 92, LOWER_FLOOR});
    builder.addCorridor({198, 90, LOWER_FLOOR}, {198, 92, LOWER_FLOOR});    // To the crypt
    builder.addCorridor({170, 113, LOWER_FLOOR}, {186, 113, LOWER_FLOOR});
    builder.addCorridor({170, 109, LOWER_FLOOR}, {170, 113, LOWER_FLOOR});  // To the cell block
    builder.addCorridor({184, 140, LOWER_FLOOR}, {188, 140, LOWER_FLOOR});  // To the cistern
    builder.addCorridor({184, 140, LOWER_FLOOR}, {184, 160, LOWER_FLOOR});
    builder.addCorridor({156, 159, LOWER_FLOOR}, {184, 159, LOWER_FLOOR});
    builder.addCorridor({156, 142, LOWER_FLOOR}, {156, 159, LOWER_FLOOR});  // To the vault
    builder.addCorridor({160, 159, LOWER_FLOOR}, {160, 178, LOWER_FLOOR});  // To the shrine
    builder.build(region);

    addPillars(region, GREAT_HALL.box_, 5, 10);
    addPillars(region, SHRINE.box_, 3, 6);
    addSarcophagi(region);
    floodCistern(region);
}

/// Carves the natural caverns. Must run after the dungeon is built, so that it can break into it.
class CavernCarver {
public:
    CavernCarver(Region& region, const std::uint32_t seed)
        : region_{region},
          seed_{seed},
          is_path_(region.size().x_ * region.size().y_, false) {
        placeCaverns();
    }

    void carve() {
        for (std::size_t i = 0; i < caverns_.size(); i++) {
            carveCavern(caverns_[i], i);
        }
        // Tunnels between neighbors in the grid cannot cross each other.
        for (std::size_t row = 0; row < ROWS; row++) {
            for (std::size_t column = 0; column < COLUMNS; column++) {
                const std::size_t index = row * COLUMNS + column;
                // Joining every row through its first column guarantees that nothing is cut off.
                if (column + 1 < COLUMNS) {
                    carveTunnel(caverns_[index], caverns_[index + 1]);
                }
                if (row + 1 < ROWS && (column == 0 || random(index, 20) < 0.6)) {
                    carveTunnel(caverns_[index], caverns_[index + COLUMNS]);
                }
            }
        }
        breakIntoDungeon();
        for (std::size_t i = 0; i < caverns_.size(); i++) {
            // Paths are known by now, so these cannot block them.
            if (i % 4 == 1) {
                floodCavern(caverns_[i]);
            }
            decorateCavern(caverns_[i], i);
        }
    }

    [[nodiscard]] std::vector<MapArea> areas() const {
        std::vector<MapArea> areas;
        for (std::size_t i = 0; i < caverns_.size(); i++) {
            areas.push_back({"Cavern " + std::to_string(i + 1), caverns_[i].center_});
        }
        return areas;
    }

private:
    struct Cavern {
        /// The voxel above the middle of the floor.
        GridVector center_;
        double radius_x_{0.0};
        double radius_y_{0.0};
        double height_{0.0};
        std::uint32_t shape_seed_{0};
    };

    static constexpr std::size_t COLUMNS = 3;
    static constexpr std::size_t ROWS = 5;
    static constexpr std::size_t MAX_X = 138;
    static constexpr std::size_t MARGIN = 3;
    static constexpr std::size_t TUNNEL_HEIGHT = 5;
    /// Level distance at each end of a path. Must exceed the widest path's radius.
    static constexpr double LANDING = 5.0;
    static constexpr std::size_t BRIDGE_THICKNESS = 3;
    static constexpr std::size_t LAKE_DEPTH = 4;

    /// A value in [0, 1] for one property of one item.
    [[nodiscard]] double random(const std::size_t item, const std::uint32_t property) const {
        return latticeValue(static_cast<std::uint32_t>(item), property, seed_);
    }

    void placeCaverns() {
        for (std::size_t row = 0; row < ROWS; row++) {
            for (std::size_t column = 0; column < COLUMNS; column++) {
                const std::size_t i = row * COLUMNS + column;
                const double x = 23.0 + 38.0 * static_cast<double>(column) + 10.0 * (random(i, 0) - 0.5);
                const double y = 25.0 + 47.0 * static_cast<double>(row) + 14.0 * (random(i, 1) - 0.5);
                const double floor = 10.0 + 22.0 * random(i, 2);
                caverns_.push_back({
                    .center_ = {static_cast<std::size_t>(x), static_cast<std::size_t>(y),
                                static_cast<std::size_t>(floor)},
                    .radius_x_ = 12.0 + 7.0 * random(i, 3),
                    .radius_y_ = 14.0 + 9.0 * random(i, 4),
                    .height_ = 7.0 + 8.0 * random(i, 5),
                    .shape_seed_ = seed_ + 100U + static_cast<std::uint32_t>(i),
                });
            }
        }
    }

    /// Calls visit(x, y, openness) for each column inside the cavern's uneven outline. Openness
    /// falls from about 1 in the middle to 0 at the edge.
    template <typename Visitor>
    void forEachColumn(const Cavern& cavern, const Visitor& visit) const {
        const std::size_t end_y = region_.size().y_ - MARGIN;
        for (std::size_t y = MARGIN; y < end_y; y++) {
            for (std::size_t x = MARGIN; x < MAX_X; x++) {
                const auto column_x = static_cast<double>(x);
                const auto column_y = static_cast<double>(y);
                const double offset_x =
                    (column_x - static_cast<double>(cavern.center_.x_)) / cavern.radius_x_;
                const double offset_y =
                    (column_y - static_cast<double>(cavern.center_.y_)) / cavern.radius_y_;
                const double distance = std::hypot(offset_x, offset_y);
                if (distance > 1.5) {
                    continue;
                }
                const double roughness = 0.7 * valueNoise(column_x / 9.0, column_y / 9.0, cavern.shape_seed_) +
                                         0.3 * valueNoise(column_x / 3.5, column_y / 3.5, cavern.shape_seed_ + 1);
                const double openness = 1.0 - distance + (roughness - 0.5) * 0.9;
                if (openness > 0.0) {
                    visit(x, y, std::min(openness, 1.0));
                }
            }
        }
    }

    void carveCavern(const Cavern& cavern, const std::size_t index) {
        forEachColumn(cavern, [&](const std::size_t x, const std::size_t y, const double openness) {
            const auto column_x = static_cast<double>(x);
            const auto column_y = static_cast<double>(y);
            const double bumps = 2.0 * valueNoise(column_x / 8.0, column_y / 8.0, cavern.shape_seed_ + 2);
            const bool is_ledge =
                valueNoise(column_x / 13.0, column_y / 13.0, cavern.shape_seed_ + 3) > 0.62 + 0.1 * random(index, 6);
            const std::size_t floor =
                cavern.center_.z_ + static_cast<std::size_t>(bumps) + (is_ledge ? 3 : 0);
            const double roof = 2.0 * valueNoise(column_x / 4.0, column_y / 4.0, cavern.shape_seed_ + 4);
            const auto height = static_cast<std::size_t>(3.0 + cavern.height_ * std::sqrt(openness) + roof);
            clear(x, y, floor, cavern.center_.z_ + height);
        });
    }

    void carveTunnel(const Cavern& from, const Cavern& to) {
        const Point start{static_cast<double>(from.center_.x_), static_cast<double>(from.center_.y_)};
        const Point end{static_cast<double>(to.center_.x_), static_cast<double>(to.center_.y_)};
        carvePath(start, from.center_.z_, end, to.center_.z_, 5.0);
    }

    /// Carves a winding tunnel. The floor changes height evenly along the way, so that it never
    /// has a step too high to walk up.
    void carvePath(const Point& start, const std::size_t start_floor, const Point& end,
                   const std::size_t end_floor, const double winding) {
        const double length = std::hypot(end.x_ - start.x_, end.y_ - start.y_);
        const Point sideways{-(end.y_ - start.y_) / length, (end.x_ - start.x_) / length};
        const auto step_count = static_cast<std::size_t>(length * 2.0);
        const auto path_seed = static_cast<std::uint32_t>(start.x_ * 31.0 + start.y_ * 17.0 + end.x_ * 7.0 + end.y_);
        for (std::size_t step = 0; step <= step_count; step++) {
            const double progress = static_cast<double>(step) / static_cast<double>(step_count);
            // The bend fades out at both ends, so that the tunnel meets them exactly.
            const double fade = std::min(1.0, 4.0 * std::min(progress, 1.0 - progress));
            const double noise = valueNoise(progress * length / 14.0, 0.0, seed_ ^ path_seed) - 0.5;
            const double bend = 2.0 * winding * noise * fade;
            const Point center{std::lerp(start.x_, end.x_, progress) + sideways.x_ * bend,
                               std::lerp(start.y_, end.y_, progress) + sideways.y_ * bend};
            // Both ends stay level, so that paths meeting there do not change each other's floors.
            const double climb =
                std::clamp((progress * length - LANDING) / (length - 2.0 * LANDING), 0.0, 1.0);
            const auto floor = static_cast<std::size_t>(std::lround(
                std::lerp(static_cast<double>(start_floor), static_cast<double>(end_floor), climb)));
            const double width_noise = valueNoise(progress * length / 6.0, 5.0, seed_ ^ path_seed);
            carveDisc(center, floor, 1.8 + 1.8 * width_noise);
        }
    }

    void carveDisc(const Point& center, const std::size_t floor, const double radius) {
        const auto reach = static_cast<std::size_t>(std::ceil(radius));
        const auto center_x = static_cast<std::size_t>(std::lround(center.x_));
        const auto center_y = static_cast<std::size_t>(std::lround(center.y_));
        for (std::size_t y = center_y - reach; y <= center_y + reach; y++) {
            for (std::size_t x = center_x - reach; x <= center_x + reach; x++) {
                const double distance =
                    std::hypot(static_cast<double>(x) - center.x_, static_cast<double>(y) - center.y_);
                if (distance > radius) {
                    continue;
                }
                const auto arch = static_cast<std::size_t>(2.0 * (1.0 - distance / radius));
                clear(x, y, floor, floor + TUNNEL_HEIGHT + arch);
                // Where another cavern has removed the ground, this leaves a bridge of rock.
                for (std::size_t z = floor - BRIDGE_THICKNESS; z < floor; z++) {
                    if (region_.at({x, y, z}) == VoxelType::AIR) {
                        region_.set({x, y, z}, VoxelType::CAVE_ROCK);
                    }
                }
                is_path_[x + region_.size().x_ * y] = true;
            }
        }
    }

    void breakIntoDungeon() {
        struct Breach {
            std::size_t row_;
            const Room& room_;
        };
        const std::array breaches{
            Breach{1, ENTRANCE_HALL},
            Breach{2, VAULT},
            Breach{4, SHRINE},
        };
        for (const Breach& breach : breaches) {
            const Cavern& cavern = caverns_[breach.row_ * COLUMNS + COLUMNS - 1];
            const Box& room = breach.room_.box_;
            const Point start{static_cast<double>(cavern.center_.x_), static_cast<double>(cavern.center_.y_)};
            // Stop just inside the wall, near one corner of the room.
            const Point end{static_cast<double>(room.start_.x_), static_cast<double>(room.start_.y_ + 6)};
            carvePath(start, cavern.center_.z_, end, room.start_.z_, 3.0);
        }
    }

    /// Digs a lake into the cavern's floor, leaving paths as causeways.
    void floodCavern(const Cavern& cavern) {
        forEachColumn(cavern, [&](const std::size_t x, const std::size_t y, const double openness) {
            if (openness < 0.35 || isPath(x, y)) {
                return;
            }
            const std::size_t bottom = cavern.center_.z_ - LAKE_DEPTH;
            clear(x, y, bottom, cavern.center_.z_ + 5);
            for (std::size_t z = bottom; z + 1 < cavern.center_.z_; z++) {
                region_.set({x, y, z}, VoxelType::WATER);
            }
        });
    }

    /// Adds stalagmites, stalactites, and columns where the two meet.
    void decorateCavern(const Cavern& cavern, const std::size_t index) {
        const std::uint32_t decoration_seed = seed_ + 500U + static_cast<std::uint32_t>(index);
        forEachColumn(cavern, [&](const std::size_t x, const std::size_t y, double) {
            const double roll =
                latticeValue(static_cast<std::uint32_t>(x), static_cast<std::uint32_t>(y), decoration_seed);
            if (isPath(x, y) || roll > 0.05) {
                return;
            }
            const auto length = 1 + static_cast<std::size_t>(roll * 100.0);
            std::size_t floor = cavern.center_.z_;
            while (floor < region_.size().z_ && region_.at({x, y, floor}) != VoxelType::AIR) {
                floor++;
            }
            std::size_t roof = floor;
            while (roof < region_.size().z_ && region_.at({x, y, roof}) == VoxelType::AIR) {
                roof++;
            }
            const bool is_over_water = region_.at({x, y, floor - 1}) == VoxelType::WATER;
            for (std::size_t i = 0; i < std::min(length, roof - floor); i++) {
                if (!is_over_water) {
                    region_.set({x, y, floor + i}, VoxelType::STONE);
                }
                region_.set({x, y, roof - 1 - i}, VoxelType::STONE);
            }
        });
    }

    [[nodiscard]] bool isPath(const std::size_t x, const std::size_t y) const {
        return is_path_[x + region_.size().x_ * y];
    }

    void clear(const std::size_t x, const std::size_t y, const std::size_t start_z, const std::size_t end_z) {
        const std::size_t limit = std::min(end_z, region_.size().z_ - MARGIN);
        for (std::size_t z = start_z; z < limit; z++) {
            region_.set({x, y, z}, VoxelType::AIR);
        }
    }

    Region& region_;
    std::uint32_t seed_;
    std::vector<Cavern> caverns_;
    /// Columns that must stay walkable.
    std::vector<bool> is_path_;
};

}  // namespace

UndergroundMap generateUnderground(const std::uint32_t seed) {
    Region region{FULL_REGION_SIZE};
    fill(region, {{0, 0, 0}, region.size()}, VoxelType::CAVE_ROCK);
    buildDungeon(region);
    CavernCarver carver{region, seed};
    carver.carve();

    std::vector<MapArea> areas = carver.areas();
    for (const Room& room : ROOMS) {
        // Just inside a corner, which is always clear of pillars, coffins, and water.
        const GridVector& corner = room.box_.start_;
        areas.push_back({std::string{room.name_}, {corner.x_ + 1, corner.y_ + 1, corner.z_}});
    }
    return {std::move(region), std::move(areas), UPPER_FLOOR + 1};
}

}  // namespace cube_magic
