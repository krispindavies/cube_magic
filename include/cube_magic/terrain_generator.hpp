#pragma once

#include "cube_magic/region.hpp"

#include <cstdint>

namespace cube_magic {

/// Generates rolling hills with lakes. The same size and seed always give the same region.
[[nodiscard]] Region generateTerrain(const GridVector& size, std::uint32_t seed);

}  // namespace cube_magic
