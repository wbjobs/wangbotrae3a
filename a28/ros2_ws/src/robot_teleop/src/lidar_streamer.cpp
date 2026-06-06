#include "robot_teleop/lidar_streamer.hpp"
#include "robot_teleop/webrtc_manager.hpp"
#include "robot_teleop/twist_receiver.hpp"
#include <sensor_msgs/point_cloud2_iterator.hpp>
#include <tf2/LinearMath/Quaternion.hpp>
#include <tf2/LinearMath/Matrix3x3.hpp>
#include <tf2/LinearMath/Transform.hpp>
#include <tf2_geometry_msgs/tf2_geometry_msgs.hpp>
#include <cmath>
#include <cstring>
#include <chrono>

namespace robot_teleop {

LidarStreamer::LidarStreamer()
: Node("lidar_streamer"),
  is_connected_(false),
  is_streaming_(false),
  emergency_stop_(false),
  current_cloud_(new pcl::PointCloud<pcl::PointXYZ>()),
  frame_counter_(0),
  wsi_(nullptr) {

  this->declare_parameter("sfu_signaling_url", "ws://localhost:8080");
  this->declare_parameter("robot_id", "robot_001");
  this->declare_parameter("max_point_count", 10000);
  this->declare_parameter("min_range", 0.1f);
  this->declare_parameter("max_range", 30.0f);
  this->declare_parameter("lidar_topic", "/scan");
  this->declare_parameter("pointcloud_topic", "/points2");
  this->declare_parameter("odom_topic", "/odom");
  this->declare_parameter("cmd_vel_topic", "/cmd_vel");
  this->declare_parameter("use_laser_scan", true);
  this->declare_parameter("odom_frame", "odom");
  this->declare_parameter("base_frame", "base_link");
  this->declare_parameter("transform_points_to_odom", true);
  this->declare_parameter("tf_timeout", 0.1);
  this->declare_parameter("enable_voxel_compression", true);
  this->declare_parameter("voxel_resolution", 0.1);

  sfu_signaling_url_ = this->get_parameter("sfu_signaling_url").as_string();
  robot_id_ = this->get_parameter("robot_id").as_string();
  max_point_count_ = this->get_parameter("max_point_count").as_int();
  min_range_ = this->get_parameter("min_range").as_double();
  max_range_ = this->get_parameter("max_range").as_double();
  odom_frame_ = this->get_parameter("odom_frame").as_string();
  base_frame_ = this->get_parameter("base_frame").as_string();
  transform_points_to_odom_ = this->get_parameter("transform_points_to_odom").as_bool();
  enable_voxel_compression_ = this->get_parameter("enable_voxel_compression").as_bool();
  voxel_resolution_ = this->get_parameter("voxel_resolution").as_double();

  octomap_compressor_ = std::make_unique<OctomapCompressor>();
  octomap_compressor_->setResolution(voxel_resolution_);
  octomap_compressor_->setMaxRange(max_range_);
  octomap_compressor_->setOccupancyThreshold(0.7);
  octomap_compressor_->setClampingThresholds(0.7, 0.4);
  octomap_compressor_->setDecayTime(30.0);

  tf_buffer_ = std::make_shared<tf2_ros::Buffer>(this->get_clock());
  tf_listener_ = std::make_shared<tf2_ros::TransformListener>(*tf_buffer_);

  RCLCPP_INFO(this->get_logger(), "Lidar Streamer starting with robot_id: %s", robot_id_.c_str());
  RCLCPP_INFO(this->get_logger(), "Voxel compression: %s (resolution: %.3fm)",
    enable_voxel_compression_ ? "ON" : "OFF", voxel_resolution_);

  auto qos = rclcpp::QoS(rclcpp::SensorDataQoS()).keep_last(5);

  bool use_laser_scan = this->get_parameter("use_laser_scan").as_bool();
  std::string lidar_topic = this->get_parameter("lidar_topic").as_string();
  std::string pointcloud_topic = this->get_parameter("pointcloud_topic").as_string();
  std::string odom_topic = this->get_parameter("odom_topic").as_string();
  std::string cmd_vel_topic = this->get_parameter("cmd_vel_topic").as_string();

  if (use_laser_scan) {
    lidar_sub_ = this->create_subscription<sensor_msgs::msg::LaserScan>(
      lidar_topic, qos,
      std::bind(&LidarStreamer::lidarCallback, this, std::placeholders::_1));
  } else {
    pointcloud_sub_ = this->create_subscription<sensor_msgs::msg::PointCloud2>(
      pointcloud_topic, qos,
      std::bind(&LidarStreamer::pointCloudCallback, this, std::placeholders::_1));
  }

  odom_sub_ = this->create_subscription<nav_msgs::msg::Odometry>(
    odom_topic, qos,
    std::bind(&LidarStreamer::odomCallback, this, std::placeholders::_1));

  cmd_vel_pub_ = this->create_publisher<geometry_msgs::msg::Twist>(cmd_vel_topic, 10);

  timer_ = this->create_wall_timer(
    std::chrono::milliseconds(100),
    std::bind(&LidarStreamer::startStreaming, this));

  initializeWebRTC();
}

LidarStreamer::~LidarStreamer() {
  is_streaming_.store(false);
  is_connected_.store(false);
  if (signaling_thread_.joinable()) {
    signaling_thread_.join();
  }
}

void LidarStreamer::initializeWebRTC() {
  connectSignalingServer();
}

void LidarStreamer::connectSignalingServer() {
  signaling_thread_ = std::thread([this]() {
    RCLCPP_INFO(this->get_logger(), "Connecting to signaling server...");

    struct lws_context_creation_info info;
    memset(&info, 0, sizeof(info));

    info.port = CONTEXT_PORT_NO_LISTEN;
    info.gid = -1;
    info.uid = -1;

    struct lws_protocols protocols[] = {
      {
        "teleop-signaling",
        lwsCallbackStatic,
        0,
        65536,
        0,
        this,
        0
      },
      { NULL, NULL, 0, 0, 0, NULL, 0 }
    };

    info.protocols = protocols;

    auto context = lws_create_context(&info);
    if (!context) {
      RCLCPP_ERROR(this->get_logger(), "Failed to create libwebsockets context");
      return;
    }

    std::string url = sfu_signaling_url_;
    std::string path = "/signaling?robot_id=" + robot_id_;
    std::string host = "localhost";
    int port = 8080;

    size_t proto_pos = url.find("://");
    if (proto_pos != std::string::npos) {
      url = url.substr(proto_pos + 3);
    }

    size_t port_pos = url.find(":");
    if (port_pos != std::string::npos) {
      host = url.substr(0, port_pos);
      std::string port_str = url.substr(port_pos + 1);
      size_t path_pos = port_str.find("/");
      if (path_pos != std::string::npos) {
        port = std::stoi(port_str.substr(0, path_pos));
      } else {
        port = std::stoi(port_str);
      }
    }

    struct lws_client_connect_info ccinfo;
    memset(&ccinfo, 0, sizeof(ccinfo));
    ccinfo.context = context;
    ccinfo.address = host.c_str();
    ccinfo.port = port;
    ccinfo.path = path.c_str();
    ccinfo.host = host.c_str();
    ccinfo.origin = host.c_str();
    ccinfo.ietf_version_or_minus_one = -1;
    ccinfo.userdata = this;

    wsi_ = lws_client_connect_via_info(&ccinfo);
    if (!wsi_) {
      RCLCPP_ERROR(this->get_logger(), "Failed to connect to signaling server");
      lws_context_destroy(context);
      return;
    }

    while (rclcpp::ok() && is_connected_.load() || wsi_) {
      lws_service(context, 100);
    }

    lws_context_destroy(context);
  });
}

int LidarStreamer::lwsCallbackStatic(struct lws* wsi, enum lws_callback_reasons reason,
                                      void* user, void* in, size_t len) {
  auto* streamer = static_cast<LidarStreamer*>(user);
  if (streamer) {
    return streamer->lwsCallback(wsi, reason, user, in, len);
  }
  return 0;
}

int LidarStreamer::lwsCallback(struct lws* wsi, enum lws_callback_reasons reason,
                               void* user, void* in, size_t len) {
  switch (reason) {
    case LWS_CALLBACK_CLIENT_ESTABLISHED:
      RCLCPP_INFO(this->get_logger(), "Connected to signaling server");
      is_connected_.store(true);
      {
        nlohmann::json msg;
        msg["type"] = "register";
        msg["robot_id"] = robot_id_;
        msg["capabilities"] = {
          {"lidar_stream", true},
          {"pointcloud", true},
          {"odometry", true},
          {"twist_control", true},
          {"voxel_compression", enable_voxel_compression_}
        };
        std::string msg_str = msg.dump();
        std::vector<uint8_t> buf(LWS_PRE + msg_str.size());
        std::copy(msg_str.begin(), msg_str.end(), buf.begin() + LWS_PRE);
        std::lock_guard<std::mutex> lock(websocket_mutex_);
        lws_write(wsi, buf.data() + LWS_PRE, msg_str.size(), LWS_WRITE_TEXT);
      }
      break;

    case LWS_CALLBACK_CLIENT_RECEIVE:
      if (in && len > 0) {
        std::string message(static_cast<char*>(in), len);
        handleSignalingMessage(message);
      }
      break;

    case LWS_CALLBACK_CLIENT_CLOSED:
      RCLCPP_WARN(this->get_logger(), "Disconnected from signaling server");
      is_connected_.store(false);
      wsi_ = nullptr;
      break;

    case LWS_CALLBACK_CLIENT_CONNECTION_ERROR:
      RCLCPP_ERROR(this->get_logger(), "Signaling connection error");
      is_connected_.store(false);
      wsi_ = nullptr;
      break;

    default:
      break;
  }
  return 0;
}

void LidarStreamer::handleSignalingMessage(const std::string& message) {
  try {
    auto msg = nlohmann::json::parse(message);
    std::string type = msg["type"];

    if (type == "offer") {
      RCLCPP_INFO(this->get_logger(), "Received WebRTC offer");
    } else if (type == "answer") {
      RCLCPP_INFO(this->get_logger(), "Received WebRTC answer");
    } else if (type == "ice_candidate") {
      RCLCPP_INFO(this->get_logger(), "Received ICE candidate");
    } else if (type == "start_stream") {
      RCLCPP_INFO(this->get_logger(), "Starting stream as requested");
      is_streaming_.store(true);
    } else if (type == "stop_stream") {
      RCLCPP_INFO(this->get_logger(), "Stopping stream as requested");
      is_streaming_.store(false);
    } else if (type == "twist_command") {
      if (emergency_stop_.load()) {
        RCLCPP_WARN_THROTTLE(this->get_logger(), *this->get_clock(), 1000,
          "Emergency stop active - ignoring twist command");
        return;
      }
      auto twist_msg = geometry_msgs::msg::Twist();
      twist_msg.linear.x = msg["linear_x"].get<double>();
      twist_msg.linear.y = msg["linear_y"].get<double>();
      twist_msg.linear.z = msg["linear_z"].get<double>();
      twist_msg.angular.x = msg["angular_x"].get<double>();
      twist_msg.angular.y = msg["angular_y"].get<double>();
      twist_msg.angular.z = msg["angular_z"].get<double>();
      cmd_vel_pub_->publish(twist_msg);
    } else if (type == "emergency_stop") {
      RCLCPP_WARN(this->get_logger(), "EMERGENCY STOP received from WebRTC");
      emergency_stop_.store(true);
      auto zero_twist = geometry_msgs::msg::Twist();
      for (int i = 0; i < 5; ++i) {
        cmd_vel_pub_->publish(zero_twist);
      }
    } else if (type == "emergency_stop_release") {
      RCLCPP_INFO(this->get_logger(), "Emergency stop released");
      emergency_stop_.store(false);
    } else if (type == "adjust_bitrate") {
      double ratio = msg.value("ratio", 1.0);
      RCLCPP_INFO(this->get_logger(), "Bitrate adjustment: ratio=%.2f", ratio);
      if (octomap_compressor_) {
        octomap_compressor_->applyBitrateFeedback(ratio);
      }
    } else if (type == "set_voxel_resolution") {
      double res = msg.value("resolution", voxel_resolution_);
      RCLCPP_INFO(this->get_logger(), "Voxel resolution change: %.3f -> %.3f", voxel_resolution_, res);
      voxel_resolution_ = res;
      if (octomap_compressor_) {
        octomap_compressor_->setResolution(res);
        octomap_compressor_->clear();
      }
    }
  } catch (const std::exception& e) {
    RCLCPP_ERROR(this->get_logger(), "Error parsing signaling message: %s", e.what());
  }
}

void LidarStreamer::lidarCallback(const sensor_msgs::msg::LaserScan::SharedPtr msg) {
  pcl::PointCloud<pcl::PointXYZ>::Ptr cloud(new pcl::PointCloud<pcl::PointXYZ>());
  cloud->header.frame_id = msg->header.frame_id;
  cloud->header.stamp = msg->header.stamp.sec * 1000 + msg->header.stamp.nanosec / 1000000;

  float angle = msg->angle_min;
  for (size_t i = 0; i < msg->ranges.size(); ++i) {
    float range = msg->ranges[i];
    if (range >= min_range_ && range <= max_range_) {
      pcl::PointXYZ point;
      point.x = range * cos(angle);
      point.y = range * sin(angle);
      point.z = 0.0f;
      cloud->push_back(point);
    }
    angle += msg->angle_increment;
  }

  if (transform_points_to_odom_) {
    transformPointsToOdomFrame(cloud, msg->header.frame_id);
  }

  {
    std::lock_guard<std::mutex> lock(cloud_mutex_);
    current_cloud_ = cloud;
  }

  if (is_streaming_.load() && is_connected_.load()) {
    processAndStream(cloud);
  }
}

void LidarStreamer::pointCloudCallback(const sensor_msgs::msg::PointCloud2::SharedPtr msg) {
  pcl::PointCloud<pcl::PointXYZ>::Ptr cloud(new pcl::PointCloud<pcl::PointXYZ>());
  cloud->header.frame_id = msg->header.frame_id;
  cloud->header.stamp = msg->header.stamp.sec * 1000 + msg->header.stamp.nanosec / 1000000;

  sensor_msgs::PointCloud2Iterator<float> iter_x(*msg, "x");
  sensor_msgs::PointCloud2Iterator<float> iter_y(*msg, "y");
  sensor_msgs::PointCloud2Iterator<float> iter_z(*msg, "z");

  int step = std::max(1, static_cast<int>(msg->width / static_cast<uint32_t>(max_point_count_)));

  for (size_t i = 0; i < msg->width; i += step, ++iter_x, ++iter_y, ++iter_z) {
    float x = *iter_x;
    float y = *iter_y;
    float z = *iter_z;
    float range = sqrt(x * x + y * y + z * z);

    if (range >= min_range_ && range <= max_range_ && !std::isnan(x) && !std::isnan(y) && !std::isnan(z)) {
      pcl::PointXYZ point;
      point.x = x;
      point.y = y;
      point.z = z;
      cloud->push_back(point);
    }
  }

  if (transform_points_to_odom_) {
    transformPointsToOdomFrame(cloud, msg->header.frame_id);
  }

  {
    std::lock_guard<std::mutex> lock(cloud_mutex_);
    current_cloud_ = cloud;
  }

  if (is_streaming_.load() && is_connected_.load()) {
    processAndStream(cloud);
  }
}

void LidarStreamer::odomCallback(const nav_msgs::msg::Odometry::SharedPtr msg) {
  std::lock_guard<std::mutex> lock(odom_mutex_);
  current_odom_ = msg;
}

void LidarStreamer::twistCallback(const geometry_msgs::msg::Twist::SharedPtr msg) {
  cmd_vel_pub_->publish(*msg);
}

void LidarStreamer::transformPointsToOdomFrame(
  pcl::PointCloud<pcl::PointXYZ>::Ptr& cloud,
  const std::string& cloud_frame_id) {

  geometry_msgs::msg::TransformStamped transform;
  try {
    transform = tf_buffer_->lookupTransform(
      odom_frame_, cloud_frame_id,
      tf2::TimePointZero,
      tf2::durationFromSec(this->get_parameter("tf_timeout").as_double()));
  } catch (const tf2::TransformException& ex) {
    RCLCPP_WARN_THROTTLE(this->get_logger(), *this->get_clock(), 1000,
      "Could not transform %s to %s: %s",
      cloud_frame_id.c_str(), odom_frame_.c_str(), ex.what());
    return;
  }

  tf2::Transform tf_transform;
  tf2::fromMsg(transform.transform, tf_transform);

  for (auto& point : *cloud) {
    tf2::Vector3 p(point.x, point.y, point.z);
    tf2::Vector3 p_transformed = tf_transform * p;
    point.x = static_cast<float>(p_transformed.x());
    point.y = static_cast<float>(p_transformed.y());
    point.z = static_cast<float>(p_transformed.z());
  }

  cloud->header.frame_id = odom_frame_;
}

bool LidarStreamer::getRobotPose(RobotPose& pose) {
  geometry_msgs::msg::TransformStamped transform;
  try {
    transform = tf_buffer_->lookupTransform(
      odom_frame_, base_frame_,
      tf2::TimePointZero,
      tf2::durationFromSec(this->get_parameter("tf_timeout").as_double()));
  } catch (const tf2::TransformException& ex) {
    RCLCPP_DEBUG_THROTTLE(this->get_logger(), *this->get_clock(), 500,
      "Could not get robot pose %s -> %s: %s",
      base_frame_.c_str(), odom_frame_.c_str(), ex.what());

    std::lock_guard<std::mutex> lock(odom_mutex_);
    if (current_odom_) {
      pose.x = current_odom_->pose.pose.position.x;
      pose.y = current_odom_->pose.pose.position.y;
      pose.z = current_odom_->pose.pose.position.z;
      pose.qx = current_odom_->pose.pose.orientation.x;
      pose.qy = current_odom_->pose.pose.orientation.y;
      pose.qz = current_odom_->pose.pose.orientation.z;
      pose.qw = current_odom_->pose.pose.orientation.w;
      pose.frame_id = current_odom_->header.frame_id;
      pose.child_frame_id = current_odom_->child_frame_id;

      tf2::Quaternion q(pose.qx, pose.qy, pose.qz, pose.qw);
      tf2::Matrix3x3(q).getRPY(pose.roll, pose.pitch, pose.yaw);
      return true;
    }
    return false;
  }

  pose.x = transform.transform.translation.x;
  pose.y = transform.transform.translation.y;
  pose.z = transform.transform.translation.z;
  pose.qx = transform.transform.rotation.x;
  pose.qy = transform.transform.rotation.y;
  pose.qz = transform.transform.rotation.z;
  pose.qw = transform.transform.rotation.w;
  pose.frame_id = transform.header.frame_id;
  pose.child_frame_id = transform.child_frame_id;

  tf2::Quaternion q(pose.qx, pose.qy, pose.qz, pose.qw);
  tf2::Matrix3x3(q).getRPY(pose.roll, pose.pitch, pose.yaw);
  return true;
}

void LidarStreamer::processAndStream(const pcl::PointCloud<pcl::PointXYZ>::Ptr& cloud) {
  RobotPose pose;
  if (!getRobotPose(pose)) {
    RCLCPP_DEBUG_THROTTLE(this->get_logger(), *this->get_clock(), 500,
      "Skipping frame: could not get robot pose");
    return;
  }

  frame_counter_++;

  if (enable_voxel_compression_ && octomap_compressor_) {
    bool force_full = (frame_counter_ % 100 == 1);
    VoxelUpdate voxel_update = octomap_compressor_->compress(cloud, frame_counter_, force_full);

    if (voxel_update.added.empty() && voxel_update.removed.empty() && !voxel_update.is_full_update) {
      return;
    }

    auto binary_data = encodeBinaryFrameV3(voxel_update, pose);

    PointCloudFrame frame;
    frame.data = std::move(binary_data);
    frame.width = static_cast<int>(voxel_update.added.size());
    frame.height = static_cast<int>(voxel_update.total_voxels);
    frame.timestamp = cloud->header.stamp;

    sendFrameToSFU(frame);
  } else {
    auto binary_data = encodeBinaryFrameV2(cloud, pose);

    PointCloudFrame frame;
    frame.data = std::move(binary_data);
    frame.width = static_cast<int>(cloud->width);
    frame.height = static_cast<int>(cloud->height);
    frame.timestamp = cloud->header.stamp;

    sendFrameToSFU(frame);
  }
}

void LidarStreamer::encodePointCloudToBinary(const pcl::PointCloud<pcl::PointXYZ>::Ptr& cloud) {
  processAndStream(cloud);
}

std::vector<uint8_t> LidarStreamer::encodeBinaryFrameV2(
    const pcl::PointCloud<pcl::PointXYZ>::Ptr& cloud,
    const RobotPose& pose) {

  uint32_t point_count = static_cast<uint32_t>(cloud->size());
  uint8_t frame_id_len = static_cast<uint8_t>(std::min(pose.frame_id.size(), size_t(255)));
  uint32_t header_size = 68 + frame_id_len;
  uint32_t payload_size = point_count * 12;
  uint32_t total_size = header_size + payload_size;

  std::vector<uint8_t> buffer(total_size);
  uint8_t* ptr = buffer.data();

  uint32_t magic = 0x52544F50;
  memcpy(ptr, &magic, 4); ptr += 4;

  uint8_t version = 2;
  memcpy(ptr, &version, 1); ptr += 1;

  uint8_t type = 1;
  memcpy(ptr, &type, 1); ptr += 1;

  memcpy(ptr, &frame_id_len, 1); ptr += 1;
  memcpy(ptr, pose.frame_id.data(), frame_id_len); ptr += frame_id_len;

  uint64_t timestamp = std::chrono::duration_cast<std::chrono::milliseconds>(
    std::chrono::system_clock::now().time_since_epoch()).count();
  memcpy(ptr, &timestamp, 8); ptr += 8;

  memcpy(ptr, &point_count, 4); ptr += 4;

  memcpy(ptr, &pose.x, 8); ptr += 8;
  memcpy(ptr, &pose.y, 8); ptr += 8;
  memcpy(ptr, &pose.z, 8); ptr += 8;
  memcpy(ptr, &pose.qx, 8); ptr += 8;
  memcpy(ptr, &pose.qy, 8); ptr += 8;
  memcpy(ptr, &pose.qz, 8); ptr += 8;
  memcpy(ptr, &pose.qw, 8); ptr += 8;
  memcpy(ptr, &pose.roll, 8); ptr += 8;
  memcpy(ptr, &pose.pitch, 8); ptr += 8;
  memcpy(ptr, &pose.yaw, 8); ptr += 8;

  for (const auto& point : *cloud) {
    memcpy(ptr, &point.x, 4); ptr += 4;
    memcpy(ptr, &point.y, 4); ptr += 4;
    memcpy(ptr, &point.z, 4); ptr += 4;
  }

  return buffer;
}

std::vector<uint8_t> LidarStreamer::encodeBinaryFrameV3(
    const VoxelUpdate& voxel_update,
    const RobotPose& pose) {

  uint8_t frame_id_len = static_cast<uint8_t>(std::min(pose.frame_id.size(), size_t(255)));
  uint32_t added_count = static_cast<uint32_t>(voxel_update.added.size());
  uint16_t removed_count = static_cast<uint16_t>(
    std::min(voxel_update.removed.size(), static_cast<size_t>(65535)));

  uint32_t header_size = 4 + 1 + 1 + 1 + frame_id_len + 8 + 4 + 4 +
    4 + 4 + 4 + 8 * 8 + 8 + 1 + 2;
  uint32_t added_payload = added_count * 16;
  uint32_t removed_payload = removed_count * 6;
  uint32_t total_size = header_size + added_payload + removed_payload;

  std::vector<uint8_t> buffer(total_size);
  uint8_t* ptr = buffer.data();

  uint32_t magic = 0x52544F50;
  memcpy(ptr, &magic, 4); ptr += 4;

  uint8_t version = 3;
  memcpy(ptr, &version, 1); ptr += 1;

  uint8_t type = 2;
  memcpy(ptr, &type, 1); ptr += 1;

  memcpy(ptr, &frame_id_len, 1); ptr += 1;
  memcpy(ptr, pose.frame_id.data(), frame_id_len); ptr += frame_id_len;

  uint64_t timestamp = std::chrono::duration_cast<std::chrono::milliseconds>(
    std::chrono::system_clock::now().time_since_epoch()).count();
  memcpy(ptr, &timestamp, 8); ptr += 8;

  memcpy(ptr, &added_count, 4); ptr += 4;

  float resolution = voxel_update.resolution;
  memcpy(ptr, &resolution, 4); ptr += 4;

  float origin_x = voxel_update.origin_x;
  float origin_y = voxel_update.origin_y;
  float origin_z = voxel_update.origin_z;
  memcpy(ptr, &origin_x, 4); ptr += 4;
  memcpy(ptr, &origin_y, 4); ptr += 4;
  memcpy(ptr, &origin_z, 4); ptr += 4;

  memcpy(ptr, &pose.x, 8); ptr += 8;
  memcpy(ptr, &pose.y, 8); ptr += 8;
  memcpy(ptr, &pose.z, 8); ptr += 8;
  memcpy(ptr, &pose.qx, 8); ptr += 8;
  memcpy(ptr, &pose.qy, 8); ptr += 8;
  memcpy(ptr, &pose.qz, 8); ptr += 8;
  memcpy(ptr, &pose.qw, 8); ptr += 8;
  memcpy(ptr, &pose.roll, 8); ptr += 8;
  memcpy(ptr, &pose.pitch, 8); ptr += 8;
  memcpy(ptr, &pose.yaw, 8); ptr += 8;

  uint8_t update_flag = voxel_update.is_full_update ? 1 : 0;
  memcpy(ptr, &update_flag, 1); ptr += 1;

  uint32_t total_voxels = voxel_update.total_voxels;
  memcpy(ptr, &total_voxels, 4); ptr += 4;

  memcpy(ptr, &removed_count, 2); ptr += 2;

  for (const auto& voxel : voxel_update.added) {
    memcpy(ptr, &voxel.cx, 4); ptr += 4;
    memcpy(ptr, &voxel.cy, 4); ptr += 4;
    memcpy(ptr, &voxel.cz, 4); ptr += 4;
    memcpy(ptr, &voxel.occupancy, 4); ptr += 4;
  }

  for (const auto& key : voxel_update.removed) {
    int16_t ix = static_cast<int16_t>(key.ix);
    int16_t iy = static_cast<int16_t>(key.iy);
    int16_t iz = static_cast<int16_t>(key.iz);
    memcpy(ptr, &ix, 2); ptr += 2;
    memcpy(ptr, &iy, 2); ptr += 2;
    memcpy(ptr, &iz, 2); ptr += 2;
  }

  return buffer;
}

void LidarStreamer::sendFrameToSFU(const PointCloudFrame& frame) {
  if (!wsi_ || !is_connected_.load()) return;

  std::lock_guard<std::mutex> lock(websocket_mutex_);

  std::vector<uint8_t> send_buf(LWS_PRE + frame.data.size());
  std::copy(frame.data.begin(), frame.data.end(), send_buf.begin() + LWS_PRE);

  int written = lws_write(wsi_, send_buf.data() + LWS_PRE, frame.data.size(), LWS_WRITE_BINARY);
  if (written < 0) {
    RCLCPP_ERROR(this->get_logger(), "Failed to send frame to SFU");
  }
}

void LidarStreamer::startStreaming() {
  if (!is_streaming_.load()) {
    RCLCPP_INFO(this->get_logger(), "Streaming started");
    is_streaming_.store(true);
  }
}

void LidarStreamer::stopStreaming() {
  if (is_streaming_.load()) {
    RCLCPP_INFO(this->get_logger(), "Streaming stopped");
    is_streaming_.store(false);
  }
}

}  // namespace robot_teleop

int main(int argc, char* argv[]) {
  rclcpp::init(argc, argv);
  auto node = std::make_shared<robot_teleop::LidarStreamer>();
  rclcpp::spin(node);
  rclcpp::shutdown();
  return 0;
}
