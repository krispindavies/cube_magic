#include "cube_magic/noise.hpp"

#include <cmath>

namespace cube_magic {
namespace {

double smoothStep(const double t) {
    return t * t * (3.0 - 2.0 * t);
}

}  // namespace

double latticeValue(const std::uint32_t x, const std::uint32_t y, const std::uint32_t seed) {
    std::uint32_t hash = seed;
    hash ^= x * 0x9E3779B1U;
    hash = (hash ^ (hash >> 15U)) * 0x85EBCA77U;
    hash ^= y * 0xC2B2AE3DU;
    hash = (hash ^ (hash >> 13U)) * 0x27D4EB2FU;
    hash ^= hash >> 16U;
    return static_cast<double>(hash) / 4294967295.0;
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

}  // namespace cube_magic
