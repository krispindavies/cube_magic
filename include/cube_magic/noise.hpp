#pragma once

#include <cstdint>

namespace cube_magic {

/// Hashes a lattice point to [0, 1]. Used instead of <random> distributions, whose output
/// differs between standard libraries.
[[nodiscard]] double latticeValue(std::uint32_t x, std::uint32_t y, std::uint32_t seed);

/// Smooth noise in [0, 1] that varies over a distance of about 1. Coordinates must not be negative.
[[nodiscard]] double valueNoise(double x, double y, std::uint32_t seed);

}  // namespace cube_magic
