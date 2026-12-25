#include "cube_magic/terrain_generator.hpp"

#include <algorithm>
#include <cmath>

namespace cube_magic {
namespace {

constexpr std::size_t OCTAVE_COUNT = 4;
constexpr double BASE_WAVELENGTH_VOXELS = 80.0;
constexpr std::size_t DIRT_DEPTH = 3;

// Heights as fractions of the region's height.
constexpr double WATER_LEVEL = 0.30;
constexpr double ROCK_LEVEL = 0.66;
constexpr double MIN_GROUND = 0.05;
constexpr double MAX_GROUND = 0.95;

/// Hashes a lattice point to [0, 1]. Used instead of <random> distributions, whose output
/// differs between standard libraries.
double latticeValue(const std::uint32_t x, const std::uint32_t y, const std::uint32_t seed) {
    std::uint32_t hash = seed;
    hash ^= x * 0x9E3779B1U;
    hash = (hash ^ (hash >> 15U)) * 0x85EBCA77U;
    hash ^= y * 0xC2B2AE3DU;
    hash = (hash ^ (hash >> 13U)) * 0x27D4EB2FU;
    hash ^= hash >> 16U;
    return static_cast<double>(hash) / 4294967295.0;
}

double smoothStep(const double t) {
    return t * t * (3.0 - 2.0 * t);
}

double valueNoise(const double x, const double y, const std::uint32_t seed) {
    const auto cell_x = static_cast<std::uint32_t>(x);
    const auto cell_y = static_cast<std::uint32_t>(y);
    const double blend_x = smoothStep(x - std::floor(x));
    const double blend_y = smoothStep(y - std::floor(y));
    const double near_edge = std::lerp(latticeValue(cell_x, cell_y, seed),
                                       latticeValue(cell_x + 1, cell_y, seed), blend_x);
    const double far_edge = std::lerp(latticeValue(cell_x, cell_y + 1, seed),
                                      latticeValue(cell_x + 1, cell_y + 1, seed), blend_x);
    return std::lerp(near_edge, far_edge, blend_y);
}

/// Sums octaves of noise, normalized to [0, 1].
double layeredNoise(const std::size_t x, const std::size_t y, const std::uint32_t seed) {
    double total = 0.0;
    double total_amplitude = 0.0;
    double amplitude = 1.0;
    double frequency = 1.0 / BASE_WAVELENGTH_VOXELS;
    for (std::size_t octave = 0; octave < OCTAVE_COUNT; octave++) {
        const auto octave_seed = seed + static_cast<std::uint32_t>(octave) * 1013U;
        total += amplitude * valueNoise(static_cast<double>(x) * frequency,
                                        static_cast<double>(y) * frequency, octave_seed);
        total_amplitude += amplitude;
        amplitude *= 0.4;
        frequency *= 2.0;
    }
    return total / total_amplitude;
}

VoxelType groundTypeAt(const std::size_t z, const std::size_t ground_height,
                       const std::size_t water_height, const std::size_t rock_height) {
    if (ground_height > rock_height || z + DIRT_DEPTH < ground_height) {
        return VoxelType::STONE;
    }
    const bool is_surface = z + 1 == ground_height;
    if (is_surface && ground_height >= water_height) {
        return VoxelType::GRASS;
    }
    return VoxelType::DIRT;
}

}  // namespace

Region generateTerrain(const GridVector& size, const std::uint32_t seed) {
    Region region{size};
    const auto region_height = static_cast<double>(size.z_);
    const auto water_height = static_cast<std::size_t>(region_height * WATER_LEVEL);
    const auto rock_height = static_cast<std::size_t>(region_height * ROCK_LEVEL);

    for (std::size_t y = 0; y < size.y_; y++) {
        for (std::size_t x = 0; x < size.x_; x++) {
            // Layered noise clusters around 0.5, so stretch it to use more of the height.
            const double noise = std::clamp((layeredNoise(x, y, seed) - 0.5) * 1.5 + 0.5, 0.0, 1.0);
            const double fraction = std::lerp(MIN_GROUND, MAX_GROUND, noise);
            const auto ground_height = std::clamp<std::size_t>(
                static_cast<std::size_t>(std::lround(region_height * fraction)), 1, size.z_);

            for (std::size_t z = 0; z < ground_height; z++) {
                region.set({x, y, z}, groundTypeAt(z, ground_height, water_height, rock_height));
            }
            for (std::size_t z = ground_height; z < water_height; z++) {
                region.set({x, y, z}, VoxelType::WATER);
            }
        }
    }
    return region;
}

}  // namespace cube_magic
