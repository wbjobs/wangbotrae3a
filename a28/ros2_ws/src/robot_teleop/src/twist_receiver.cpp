#include "robot_teleop/twist_receiver.hpp"
#include <chrono>
#include <cmath>
#include <cstring>
#include <algorithm>
#include <numeric>

namespace robot_teleop {

TwistReceiver::TwistReceiver()
: Node("twist_receiver"),
  last_command_time_(0.0),
  emergency_stop_(false) {

  this->declare_parameter("cmd_vel_topic", "/cmd_vel");
  this->declare_parameter("publish_rate", 50.0);
  this->declare_parameter("watchdog_timeout", 0.5);
  this->declare_parameter("max_linear_speed", 1.0);
  this->declare_parameter("max_angular_speed", 1.5);
  this->declare_parameter("linear_deadzone", 0.05);
  this->declare_parameter("angular_deadzone", 0.05);
  this->declare_parameter("smoothing_alpha", 0.3);
  this->declare_parameter("max_command_history", 10);
  this->declare_parameter("stable_command_threshold", 0.02);

  cmd_vel_topic_ = this->get_parameter("cmd_vel_topic").as_string();
  publish_rate_ = this->get_parameter("publish_rate").as_double();
  watchdog_timeout_ = this->get_parameter("watchdog_timeout").as_double();
  max_linear_speed_ = this->get_parameter("max_linear_speed").as_double();
  max_angular_speed_ = this->get_parameter("max_angular_speed").as_double();
  linear_deadzone_ = this->get_parameter("linear_deadzone").as_double();
  angular_deadzone_ = this->get_parameter("angular_deadzone").as_double();
  smoothing_alpha_ = this->get_parameter("smoothing_alpha").as_double();
  max_command_history_ = this->get_parameter("max_command_history").as_int();

  RCLCPP_INFO(this->get_logger(), "Twist Receiver starting");
  RCLCPP_INFO(this->get_logger(), "Publish rate: %.1f Hz", publish_rate_);
  RCLCPP_INFO(this->get_logger(), "Watchdog timeout: %.2f s", watchdog_timeout_);
  RCLCPP_INFO(this->get_logger(), "Max linear speed: %.2f m/s", max_linear_speed_);
  RCLCPP_INFO(this->get_logger(), "Max angular speed: %.2f rad/s", max_angular_speed_);
  RCLCPP_INFO(this->get_logger(), "Linear deadzone: %.3f", linear_deadzone_);
  RCLCPP_INFO(this->get_logger(), "Angular deadzone: %.3f", angular_deadzone_);
  RCLCPP_INFO(this->get_logger(), "Smoothing alpha: %.2f", smoothing_alpha_);

  cmd_vel_pub_ = this->create_publisher<geometry_msgs::msg::Twist>(cmd_vel_topic_, 10);

  cmd_vel_timer_ = this->create_wall_timer(
    std::chrono::milliseconds(static_cast<int>(1000.0 / publish_rate_)),
    std::bind(&TwistReceiver::cmdVelTimerCallback, this));

  watchdog_timer_ = this->create_wall_timer(
    std::chrono::milliseconds(100),
    std::bind(&TwistReceiver::watchdogTimerCallback, this));

  current_twist_.linear.x = 0.0;
  current_twist_.linear.y = 0.0;
  current_twist_.linear.z = 0.0;
  current_twist_.angular.x = 0.0;
  current_twist_.angular.y = 0.0;
  current_twist_.angular.z = 0.0;

  smoothed_twist_ = current_twist_;
  target_twist_ = current_twist_;
}

TwistReceiver::~TwistReceiver() {
  auto zero_twist = geometry_msgs::msg::Twist();
  cmd_vel_pub_->publish(zero_twist);
  RCLCPP_INFO(this->get_logger(), "Twist Receiver shutdown - sent zero velocity command");
}

void TwistReceiver::onControlCommand(double linear_x, double angular_z) {
  if (emergency_stop_.load()) {
    RCLCPP_WARN_THROTTLE(this->get_logger(), *this->get_clock(), 1000,
      "Emergency stop active - ignoring command");
    return;
  }

  double deadzone_linear = applyDeadzone(linear_x, linear_deadzone_);
  double deadzone_angular = applyDeadzone(angular_z, angular_deadzone_);

  if (!isCommandStable(deadzone_linear, deadzone_angular)) {
    RCLCPP_DEBUG(this->get_logger(),
      "Command unstable - filtering noise: [%.3f, %.3f] -> [%.3f, %.3f]",
      linear_x, angular_z, deadzone_linear, deadzone_angular);
  }

  updateCommandHistory(deadzone_linear, deadzone_angular);

  double avg_linear = 0.0, avg_angular = 0.0;
  if (!command_history_.empty()) {
    for (const auto& cmd : command_history_) {
      avg_linear += cmd.first;
      avg_angular += cmd.second;
    }
    avg_linear /= command_history_.size();
    avg_angular /= command_history_.size();
  }

  double clamped_linear = clamp(avg_linear, -max_linear_speed_, max_linear_speed_);
  double clamped_angular = clamp(avg_angular, -max_angular_speed_, max_angular_speed_);

  {
    std::lock_guard<std::mutex> lock(twist_mutex_);
    target_twist_.linear.x = clamped_linear;
    target_twist_.angular.z = clamped_angular;
    current_twist_.linear.x = clamped_linear;
    current_twist_.angular.z = clamped_angular;
  }

  auto now = std::chrono::duration_cast<std::chrono::seconds>(
    std::chrono::system_clock::now().time_since_epoch()).count();
  last_command_time_.store(now);
}

void TwistReceiver::onEmergencyStopRelease() {
  RCLCPP_INFO(this->get_logger(), "Emergency stop released");
  emergency_stop_.store(false);
  std::lock_guard<std::mutex> lock(twist_mutex_);
  command_history_.clear();
  target_twist_ = geometry_msgs::msg::Twist();
  smoothed_twist_ = geometry_msgs::msg::Twist();
}

void TwistReceiver::onEmergencyStop() {
  RCLCPP_WARN(this->get_logger(), "EMERGENCY STOP ACTIVATED");
  emergency_stop_.store(true);

  std::lock_guard<std::mutex> lock(twist_mutex_);
  current_twist_.linear.x = 0.0;
  current_twist_.angular.z = 0.0;

  auto zero_twist = geometry_msgs::msg::Twist();
  for (int i = 0; i < 5; ++i) {
    cmd_vel_pub_->publish(zero_twist);
  }
}

void TwistReceiver::cmdVelTimerCallback() {
  if (emergency_stop_.load()) {
    auto zero_twist = geometry_msgs::msg::Twist();
    cmd_vel_pub_->publish(zero_twist);
    return;
  }

  {
    std::lock_guard<std::mutex> lock(twist_mutex_);
    smoothed_twist_.linear.x = applySmoothing(
      smoothed_twist_.linear.x, target_twist_.linear.x, smoothing_alpha_);
    smoothed_twist_.angular.z = applySmoothing(
      smoothed_twist_.angular.z, target_twist_.angular.z, smoothing_alpha_);

    if (std::abs(smoothed_twist_.linear.x) < 0.001) {
      smoothed_twist_.linear.x = 0.0;
    }
    if (std::abs(smoothed_twist_.angular.z) < 0.001) {
      smoothed_twist_.angular.z = 0.0;
    }

    cmd_vel_pub_->publish(smoothed_twist_);
  }
}

double TwistReceiver::applyDeadzone(double value, double deadzone) {
  if (std::abs(value) < deadzone) {
    return 0.0;
  }
  double sign = value > 0 ? 1.0 : -1.0;
  return sign * (std::abs(value) - deadzone) / (1.0 - deadzone);
}

double TwistReceiver::applySmoothing(double current, double target, double alpha) {
  return current + alpha * (target - current);
}

void TwistReceiver::updateCommandHistory(double linear_x, double angular_z) {
  std::lock_guard<std::mutex> lock(twist_mutex_);
  command_history_.push_back({linear_x, angular_z});
  while (static_cast<int>(command_history_.size()) > max_command_history_) {
    command_history_.pop_front();
  }
}

bool TwistReceiver::isCommandStable(double linear_x, double angular_z) {
  double threshold = this->get_parameter("stable_command_threshold").as_double();
  if (command_history_.size() < 3) {
    return true;
  }

  double sum_linear = 0.0, sum_angular = 0.0;
  double sum_sq_linear = 0.0, sum_sq_angular = 0.0;
  int count = 0;

  auto it = command_history_.rbegin();
  for (int i = 0; i < 3 && it != command_history_.rend(); ++i, ++it) {
    sum_linear += it->first;
    sum_angular += it->second;
    sum_sq_linear += it->first * it->first;
    sum_sq_angular += it->second * it->second;
    count++;
  }

  if (count == 0) return true;

  double var_linear = (sum_sq_linear / count) - (sum_linear / count) * (sum_linear / count);
  double var_angular = (sum_sq_angular / count) - (sum_angular / count) * (sum_angular / count);

  return (std::sqrt(std::abs(var_linear)) < threshold) &&
         (std::sqrt(std::abs(var_angular)) < threshold);
}

void TwistReceiver::watchdogTimerCallback() {
  if (emergency_stop_.load()) {
    return;
  }

  auto now = std::chrono::duration_cast<std::chrono::seconds>(
    std::chrono::system_clock::now().time_since_epoch()).count();

  double time_since_last_command = now - last_command_time_.load();

  if (time_since_last_command > watchdog_timeout_ && last_command_time_.load() > 0) {
    RCLCPP_WARN_THROTTLE(
      this->get_logger(),
      *this->get_clock(),
      1000,
      "Watchdog timeout (%.2fs > %.2fs) - stopping robot",
      time_since_last_command, watchdog_timeout_);

    std::lock_guard<std::mutex> lock(twist_mutex_);
    current_twist_.linear.x = 0.0;
    current_twist_.angular.z = 0.0;
  }
}

void TwistReceiver::parseTwistMessage(const std::vector<uint8_t>& data) {
  if (data.size() < 16) {
    RCLCPP_ERROR(this->get_logger(), "Invalid twist message size: %zu", data.size());
    return;
  }

  double linear_x = 0.0;
  double angular_z = 0.0;

  std::memcpy(&linear_x, data.data(), 8);
  std::memcpy(&angular_z, data.data() + 8, 8);

  onControlCommand(linear_x, angular_z);
}

double TwistReceiver::clamp(double value, double min, double max) {
  return std::max(min, std::min(max, value));
}

}  // namespace robot_teleop

int main(int argc, char* argv[]) {
  rclcpp::init(argc, argv);
  auto node = std::make_shared<robot_teleop::TwistReceiver>();
  rclcpp::spin(node);
  rclcpp::shutdown();
  return 0;
}
