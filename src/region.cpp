#include "cube_magic/region.hpp"

#include <stdexcept>

namespace cube_magic {

Region::Region(const GridVector& size) : size_{size} {
    if (size.x_ == 0 || size.y_ == 0 || size.z_ == 0) {
        throw std::invalid_argument{"Region dimensions must be greater than zero"};
    }
    voxels_.resize(size.x_ * size.y_ * size.z_, VoxelType::AIR);
}

const GridVector& Region::size() const noexcept {
    return size_;
}

bool Region::contains(const GridVector& position) const noexcept {
    return position.x_ < size_.x_ && position.y_ < size_.y_ && position.z_ < size_.z_;
}

VoxelType Region::at(const GridVector& position) const {
    return voxels_[indexOf(position)];
}

void Region::set(const GridVector& position, const VoxelType type) {
    voxels_[indexOf(position)] = type;
}

std::size_t Region::indexOf(const GridVector& position) const {
    if (!contains(position)) {
        throw std::out_of_range{"Voxel position is outside the region"};
    }
    return position.x_ + size_.x_ * (position.y_ + size_.y_ * position.z_);
}

}  // namespace cube_magic
