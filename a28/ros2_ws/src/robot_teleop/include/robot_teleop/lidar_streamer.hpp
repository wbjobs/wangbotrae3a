#ifndef ROBOT_TELEOP__LIDAR_STREAMER_HPP_
#define ROBOT_TELEOP__LIDAR_STREAMER_HPP_

#include <rclcpp/rclcpp.hpp>
#include <sensor_msgs/msg/laser_scan.hpp>
#include <sensor_msgs/msg/point_cloud2.hpp>
#include <nav_msgs/msg/odometry.hpp>
#include <geometry_msgs/msg/twist.hpp>
#include <tf2_ros/transform_listener.h>
#include <tf2_ros/buffer.h>
#include <pcl/point_cloud.h>
#include <pcl/point_types.h>
#include <libwebsockets.h>
#include <nlohmann/json.hpp>
#include <string>
#include <vector>
#include <mutex>
#include <thread>
#include <atomic>
#include "robot_teleop/octomap_compressor.hpp"

namespace robot_teleop {

struct PointCloudFrame {
  std::vector<uint8_t> data;
  int width;
  int height;
  uint64_t timestamp;
};

struct RobotPose {
  double x;
  double y;
  double z;
  double qx;
  double qy;
  double qz;
  double qw;
  double yaw;
  double roll;
  double pitch;
  std::string frame_id;
  std::string child_frame_id;
};

class LidarStreamer : public rclcpp::Node {
public:
  LidarStreamer();
  ~LidarStreamer();

private:
  void initializeWebRTC();
  void connectSignalingServer();
  void lidarCallback(const sensor_msgs::msg::LaserScan::SharedPtr msg);
  void pointCloudCallback(const sensor_msgs::msg::PointCloud2::SharedPtr msg);
  void odomCallback(const nav_msgs::msg::Odometry::SharedPtr msg);
  void twistCallback(const geometry_msgs::msg::Twist::SharedPtr msg);
  void transformPointsToOdomFrame(
    pcl::PointCloud<pcl::PointXYZ>::Ptr& cloud,
    const std::string& cloud_frame_id);
  void encodePointCloudToBinary(const pcl::PointCloud<pcl::PointXYZ>::Ptr& cloud);
  void sendFrameToSFU(const PointCloudFrame& frame);
  void handleSignalingMessage(const std::string& message);
  void startStreaming();
  void stopStreaming();
  bool getRobotPose(RobotPose& pose);

  std::vector<uint8_t> encodeBinaryFrameV2(
    const pcl::PointCloud<pcl::PointXYZ>::Ptr& cloud,
    const RobotPose& pose);

  std::vector<uint8_t> encodeBinaryFrameV3(
    const VoxelUpdate& voxel_update,
    const RobotPose& pose);

  void processAndStream(const pcl::PointCloud<pcl::PointXYZ>::Ptr& cloud);

  rclcpp::Subscription<sensor_msgs::msg::LaserScan>::SharedPtr lidar_sub_;
  rclcpp::Subscription<sensor_msgs::msg::PointCloud2>::SharedPtr pointcloud_sub_;
  rclcpp::Subscription<nav_msgs::msg::Odometry>::SharedPtr odom_sub_;
  rclcpp::Publisher<geometry_msgs::msg::Twist>::SharedPtr cmd_vel_pub_;
  rclcpp::TimerBase::SharedPtr timer_;

  std::shared_ptr<tf2_ros::Buffer> tf_buffer_;
  std::shared_ptr<tf2_ros::TransformListener> tf_listener_;

  std::unique_ptr<OctomapCompressor> octomap_compressor_;

  std::string sfu_signaling_url_;
  std::string robot_id_;
  std::string odom_frame_;
  std::string base_frame_;
  int max_point_count_;
  float min_range_;
  float max_range_;
  bool transform_points_to_odom_;
  bool enable_voxel_compression_;
  double voxel_resolution_;
  uint32_t frame_counter_;

  pcl::PointCloud<pcl::PointXYZ>::Ptr current_cloud_;
  std::mutex cloud_mutex_;
  std::mutex websocket_mutex_;

  struct lws* wsi_;
  std::thread signaling_thread_;
  std::atomic<bool> is_connected_;
  std::atomic<bool> is_streaming_;
  std::atomic<bool> emergency_stop_;

  nav_msgs::msg::Odometry::SharedPtr current_odom_;
  std::mutex odom_mutex_;

  static int lwsCallbackStatic(struct lws* wsi, enum lws_callback_reasons reason,
                               void* user, void* in, size_t len);
  int lwsCallback(struct lws* wsi, enum lws_callback_reasons reason,
                  void* user, void* in, size_t len);
};

}  // namespace robot_teleop

#endif  // ROBOT_TELEOP__LIDAR_STREAMER_HPP_
