#ifndef ROBOT_TELEOP__OCTOMAP_COMPRESSOR_HPP_
#define ROBOT_TELEOP__OCTOMAP_COMPRESSOR_HPP_

#include <pcl/point_cloud.h>
#include <pcl/point_types.h>
#include <Eigen/Core>
#include <unordered_map>
#include <vector>
#include <mutex>
#include <cstdint>
#include <cmath>

namespace robot_teleop {

struct VoxelKey {
  int32_t ix;
  int32_t iy;
  int32_t iz;

  bool operator==(const VoxelKey& other) const {
    return ix == other.ix && iy == other.iy && iz == other.iz;
  }
};

struct VoxelKeyHash {
  size_t operator()(const VoxelKey& k) const {
    size_t h1 = std::hash<int32_t>()(k.ix);
    size_t h2 = std::hash<int32_t>()(k.iy);
    size_t h3 = std::hash<int32_t>()(k.iz);
    return h1 ^ (h2 << 1) ^ (h3 << 2);
  }
};

struct VoxelData {
  float occupancy;
  float cx;
  float cy;
  float cz;
  uint32_t last_update_frame;
};

struct VoxelUpdate {
  std::vector<VoxelData> added;
  std::vector<VoxelKey> removed;
  float resolution;
  float origin_x;
  float origin_y;
  float origin_z;
  uint32_t total_voxels;
  bool is_full_update;
};

class OctomapCompressor {
public:
  OctomapCompressor();

  void setResolution(double resolution);
  double getResolution() const;

  void setMaxRange(double max_range);
  double getMaxRange() const;

  void setOccupancyThreshold(double threshold);
  double getOccupancyThreshold() const;

  void setClampingThresholds(double prob_hit, double prob_miss);
  void setDecayTime(double decay_seconds);

  void setDownsampleFactor(int factor);
  int getDownsampleFactor() const;

  VoxelUpdate compress(
    const pcl::PointCloud<pcl::PointXYZ>::Ptr& cloud,
    uint32_t frame_id,
    bool force_full_update = false);

  VoxelUpdate getFullUpdate() const;

  void clear();

  size_t getVoxelCount() const;

  void applyBitrateFeedback(double target_bitrate_ratio);

private:
  VoxelKey pointToKey(const pcl::PointXYZ& point) const;
  Eigen::Vector3f keyToCenter(const VoxelKey& key) const;

  void updateOccupancy(const VoxelKey& key, bool hit, uint32_t frame_id);
  void decayOldVoxels(uint32_t current_frame);

  double resolution_;
  double resolution_inv_;
  double max_range_;
  double occ_threshold_;
  double prob_hit_log_;
  double prob_miss_log_;
  double occ_clamp_max_log_;
  double occ_clamp_min_log_;
  double decay_frames_;

  int downsample_factor_;
  int downsample_counter_;

  std::unordered_map<VoxelKey, VoxelData, VoxelKeyHash> voxels_;
  mutable std::mutex voxel_mutex_;

  uint32_t current_frame_;
  float origin_x_;
  float origin_y_;
  float origin_z_;
  bool origin_set_;
};

}  // namespace robot_teleop

#endif  // ROBOT_TELEOP__OCTOMAP_COMPRESSOR_HPP_
