#include "robot_teleop/octomap_compressor.hpp"
#include <algorithm>
#include <limits>

namespace robot_teleop {

static inline double logodds(double p) {
  return std::log(p / (1.0 - p));
}

static inline double probability(double logodds_val) {
  return 1.0 - 1.0 / (1.0 + std::exp(logodds_val));
}

OctomapCompressor::OctomapCompressor()
: resolution_(0.1),
  resolution_inv_(10.0),
  max_range_(30.0),
  occ_threshold_(0.7),
  prob_hit_log_(logodds(0.7)),
  prob_miss_log_(logodds(0.4)),
  occ_clamp_max_log_(logodds(0.97)),
  occ_clamp_min_log_(logodds(0.03)),
  decay_frames_(300.0),
  downsample_factor_(1),
  downsample_counter_(0),
  current_frame_(0),
  origin_x_(0.0f),
  origin_y_(0.0f),
  origin_z_(0.0f),
  origin_set_(false) {
}

void OctomapCompressor::setResolution(double resolution) {
  resolution_ = std::max(0.01, resolution);
  resolution_inv_ = 1.0 / resolution_;
}

double OctomapCompressor::getResolution() const {
  return resolution_;
}

void OctomapCompressor::setMaxRange(double max_range) {
  max_range_ = std::max(0.1, max_range);
}

double OctomapCompressor::getMaxRange() const {
  return max_range_;
}

void OctomapCompressor::setOccupancyThreshold(double threshold) {
  occ_threshold_ = std::max(0.5, std::min(0.99, threshold));
}

double OctomapCompressor::getOccupancyThreshold() const {
  return occ_threshold_;
}

void OctomapCompressor::setClampingThresholds(double prob_hit, double prob_miss) {
  prob_hit_log_ = logodds(std::max(0.5, std::min(0.99, prob_hit)));
  prob_miss_log_ = logodds(std::max(0.01, std::min(0.5, prob_miss)));
  occ_clamp_max_log_ = logodds(0.97);
  occ_clamp_min_log_ = logodds(0.03);
}

void OctomapCompressor::setDecayTime(double decay_seconds) {
  decay_frames_ = decay_seconds * 10.0;
}

void OctomapCompressor::setDownsampleFactor(int factor) {
  downsample_factor_ = std::max(1, std::min(8, factor));
}

int OctomapCompressor::getDownsampleFactor() const {
  return downsample_factor_;
}

OctomapCompressor::VoxelKey OctomapCompressor::pointToKey(const pcl::PointXYZ& point) const {
  VoxelKey key;
  key.ix = static_cast<int32_t>(std::floor(point.x * resolution_inv_));
  key.iy = static_cast<int32_t>(std::floor(point.y * resolution_inv_));
  key.iz = static_cast<int32_t>(std::floor(point.z * resolution_inv_));
  return key;
}

Eigen::Vector3f OctomapCompressor::keyToCenter(const VoxelKey& key) const {
  return Eigen::Vector3f(
    (static_cast<float>(key.ix) + 0.5f) * static_cast<float>(resolution_),
    (static_cast<float>(key.iy) + 0.5f) * static_cast<float>(resolution_),
    (static_cast<float>(key.iz) + 0.5f) * static_cast<float>(resolution_)
  );
}

void OctomapCompressor::updateOccupancy(const VoxelKey& key, bool hit, uint32_t frame_id) {
  auto it = voxels_.find(key);
  if (it == voxels_.end()) {
    VoxelData data;
    data.occupancy = hit ? prob_hit_log_ : prob_miss_log_;
    Eigen::Vector3f center = keyToCenter(key);
    data.cx = center.x();
    data.cy = center.y();
    data.cz = center.z();
    data.last_update_frame = frame_id;

    if (probability(data.occupancy) >= occ_threshold_) {
      voxels_[key] = data;
    }
    return;
  }

  it->second.occupancy += hit ? prob_hit_log_ : prob_miss_log_;
  it->second.occupancy = std::max(occ_clamp_min_log_, std::min(occ_clamp_max_log_, it->second.occupancy));
  it->second.last_update_frame = frame_id;
}

void OctomapCompressor::decayOldVoxels(uint32_t current_frame) {
  if (decay_frames_ <= 0) return;

  auto it = voxels_.begin();
  while (it != voxels_.end()) {
    uint32_t age = current_frame - it->second.last_update_frame;
    if (age > static_cast<uint32_t>(decay_frames_)) {
      it->second.occupancy += prob_miss_log_ * (age / 10.0);
      if (probability(it->second.occupancy) < 0.1) {
        it = voxels_.erase(it);
        continue;
      }
    }
    ++it;
  }
}

VoxelUpdate OctomapCompressor::compress(
  const pcl::PointCloud<pcl::PointXYZ>::Ptr& cloud,
  uint32_t frame_id,
  bool force_full_update) {
  std::lock_guard<std::mutex> lock(voxel_mutex_);

  downsample_counter_++;
  if (downsample_counter_ < downsample_factor_) {
    VoxelUpdate empty;
    empty.is_full_update = false;
    empty.total_voxels = static_cast<uint32_t>(voxels_.size());
    return empty;
  }
  downsample_counter_ = 0;

  current_frame_ = frame_id;

  if (!origin_set_ && cloud && !cloud->empty()) {
    origin_x_ = 0.0f;
    origin_y_ = 0.0f;
    origin_z_ = 0.0f;
    origin_set_ = true;
  }

  std::unordered_map<VoxelKey, bool, VoxelKeyHash> observed_hits;

  if (cloud) {
    for (const auto& point : *cloud) {
      float range = std::sqrt(point.x * point.x + point.y * point.y + point.z * point.z);
      if (range > max_range_ || std::isnan(point.x) || std::isnan(point.y) || std::isnan(point.z)) {
        continue;
      }

      VoxelKey key = pointToKey(point);
      observed_hits[key] = true;
      updateOccupancy(key, true, frame_id);
    }
  }

  decayOldVoxels(frame_id);

  VoxelUpdate update;
  update.resolution = static_cast<float>(resolution_);
  update.origin_x = origin_x_;
  update.origin_y = origin_y_;
  update.origin_z = origin_z_;
  update.is_full_update = force_full_update || (frame_id % 100 == 0);

  if (update.is_full_update) {
    for (const auto& [key, data] : voxels_) {
      if (probability(data.occupancy) >= occ_threshold_) {
        VoxelData vd;
        vd.cx = data.cx;
        vd.cy = data.cy;
        vd.cz = data.cz;
        vd.occupancy = static_cast<float>(probability(data.occupancy));
        vd.last_update_frame = data.last_update_frame;
        update.added.push_back(vd);
      }
    }
    update.removed.clear();
  } else {
    std::unordered_set<VoxelKey, VoxelKeyHash> prev_occupied;
    for (const auto& [key, data] : voxels_) {
      if (probability(data.occupancy) >= occ_threshold_ ||
          probability(data.occupancy + prob_hit_log_) >= occ_threshold_) {
        prev_occupied.insert(key);
      }
    }

    for (const auto& [key, data] : voxels_) {
      double prob = probability(data.occupancy);
      bool now_occupied = prob >= occ_threshold_;
      bool was_occupied = (data.last_update_frame == frame_id) && !now_occupied;

      if (now_occupied && data.last_update_frame >= frame_id - 3) {
        VoxelData vd;
        vd.cx = data.cx;
        vd.cy = data.cy;
        vd.cz = data.cz;
        vd.occupancy = static_cast<float>(prob);
        vd.last_update_frame = data.last_update_frame;
        update.added.push_back(vd);
      }

      if (!now_occupied && was_occupied) {
        update.removed.push_back(key);
      }
    }
  }

  update.total_voxels = 0;
  for (const auto& [key, data] : voxels_) {
    if (probability(data.occupancy) >= occ_threshold_) {
      update.total_voxels++;
    }
  }

  return update;
}

VoxelUpdate OctomapCompressor::getFullUpdate() const {
  std::lock_guard<std::mutex> lock(voxel_mutex_);

  VoxelUpdate update;
  update.resolution = static_cast<float>(resolution_);
  update.origin_x = origin_x_;
  update.origin_y = origin_y_;
  update.origin_z = origin_z_;
  update.is_full_update = true;

  for (const auto& [key, data] : voxels_) {
    if (probability(data.occupancy) >= occ_threshold_) {
      VoxelData vd;
      vd.cx = data.cx;
      vd.cy = data.cy;
      vd.cz = data.cz;
      vd.occupancy = static_cast<float>(probability(data.occupancy));
      vd.last_update_frame = data.last_update_frame;
      update.added.push_back(vd);
    }
  }

  update.total_voxels = static_cast<uint32_t>(update.added.size());
  return update;
}

void OctomapCompressor::clear() {
  std::lock_guard<std::mutex> lock(voxel_mutex_);
  voxels_.clear();
  current_frame_ = 0;
  origin_set_ = false;
}

size_t OctomapCompressor::getVoxelCount() const {
  std::lock_guard<std::mutex> lock(voxel_mutex_);
  return voxels_.size();
}

void OctomapCompressor::applyBitrateFeedback(double target_bitrate_ratio) {
  target_bitrate_ratio = std::max(0.1, std::min(1.0, target_bitrate_ratio));

  int new_factor;
  if (target_bitrate_ratio > 0.85) {
    new_factor = 1;
  } else if (target_bitrate_ratio > 0.7) {
    new_factor = 2;
  } else if (target_bitrate_ratio > 0.5) {
    new_factor = 3;
  } else if (target_bitrate_ratio > 0.35) {
    new_factor = 4;
  } else if (target_bitrate_ratio > 0.2) {
    new_factor = 6;
  } else {
    new_factor = 8;
  }

  if (new_factor != downsample_factor_) {
    downsample_factor_ = new_factor;
  }
}

}  // namespace robot_teleop
