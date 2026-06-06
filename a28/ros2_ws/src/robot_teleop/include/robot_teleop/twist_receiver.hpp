#ifndef ROBOT_TELEOP__TWIST_RECEIVER_HPP_
#define ROBOT_TELEOP__TWIST_RECEIVER_HPP_

#include <rclcpp/rclcpp.hpp>
#include <geometry_msgs/msg/twist.hpp>
#include <std_msgs/msg/header.hpp>
#include <string>
#include <mutex>
#include <atomic>
#include <deque>

namespace robot_teleop {

class TwistReceiver : public rclcpp::Node {
public:
  TwistReceiver();
  ~TwistReceiver();

  void onControlCommand(double linear_x, double angular_z);
  void onEmergencyStop();
  void onEmergencyStopRelease();

private:
  void cmdVelTimerCallback();
  void watchdogTimerCallback();
  void parseTwistMessage(const std::vector<uint8_t>& data);

  rclcpp::Publisher<geometry_msgs::msg::Twist>::SharedPtr cmd_vel_pub_;
  rclcpp::TimerBase::SharedPtr cmd_vel_timer_;
  rclcpp::TimerBase::SharedPtr watchdog_timer_;

  std::string cmd_vel_topic_;
  double publish_rate_;
  double watchdog_timeout_;
  double max_linear_speed_;
  double max_angular_speed_;
  double linear_deadzone_;
  double angular_deadzone_;
  double smoothing_alpha_;
  int max_command_history_;

  geometry_msgs::msg::Twist current_twist_;
  geometry_msgs::msg::Twist smoothed_twist_;
  geometry_msgs::msg::Twist target_twist_;
  std::mutex twist_mutex_;

  std::deque<std::pair<double, double>> command_history_;

  std::atomic<double> last_command_time_;
  std::atomic<bool> emergency_stop_;

  double clamp(double value, double min, double max);
  double applyDeadzone(double value, double deadzone);
  double applySmoothing(double current, double target, double alpha);
  void updateCommandHistory(double linear_x, double angular_z);
  bool isCommandStable(double linear_x, double angular_z);
};

}  // namespace robot_teleop

#endif  // ROBOT_TELEOP__TWIST_RECEIVER_HPP_
