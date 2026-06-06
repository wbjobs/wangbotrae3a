cmake_minimum_required(VERSION 3.8)
project(robot_teleop)

if(CMAKE_COMPILER_IS_GNUCXX OR CMAKE_CXX_COMPILER_ID MATCHES "Clang")
  add_compile_options(-Wall -Wextra -Wpedantic)
endif()

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

find_package(ament_cmake REQUIRED)
find_package(ament_cmake_auto REQUIRED)

ament_auto_find_build_dependencies()

find_package(rclcpp REQUIRED)
find_package(sensor_msgs REQUIRED)
find_package(geometry_msgs REQUIRED)
find_package(nav_msgs REQUIRED)
find_package(std_msgs REQUIRED)
find_package(PCL REQUIRED)
find_package(pcl_conversions REQUIRED)
find_package(pcl_ros REQUIRED)
find_package(libwebsockets REQUIRED)
find_package(nlohmann_json REQUIRED)
find_package(tf2 REQUIRED)
find_package(tf2_ros REQUIRED)
find_package(tf2_geometry_msgs REQUIRED)

include_directories(include)
include_directories(${PCL_INCLUDE_DIRS})
link_directories(${PCL_LIBRARY_DIRS})
add_definitions(${PCL_DEFINITIONS})

ament_auto_add_executable(lidar_streamer
  src/lidar_streamer.cpp
  src/webrtc_manager.cpp
  src/octomap_compressor.cpp
)

target_link_libraries(lidar_streamer
  ${rclcpp_LIBRARIES}
  ${sensor_msgs_LIBRARIES}
  ${geometry_msgs_LIBRARIES}
  ${nav_msgs_LIBRARIES}
  ${PCL_LIBRARIES}
  pcl_conversions::pcl_conversions
  pcl_ros::pcl_ros
  websockets
  nlohmann_json::nlohmann_json
)

ament_target_dependencies(lidar_streamer
  rclcpp
  sensor_msgs
  geometry_msgs
  nav_msgs
  std_msgs
  pcl_conversions
  pcl_ros
  tf2
  tf2_ros
  tf2_geometry_msgs
)

ament_auto_add_executable(twist_receiver
  src/twist_receiver.cpp
)

target_link_libraries(twist_receiver
  ${rclcpp_LIBRARIES}
  ${geometry_msgs_LIBRARIES}
)

ament_target_dependencies(twist_receiver
  rclcpp
  geometry_msgs
  std_msgs
)

install(TARGETS
  lidar_streamer
  twist_receiver
  DESTINATION lib/${PROJECT_NAME}
)

install(DIRECTORY
  launch
  config
  DESTINATION share/${PROJECT_NAME}
)

ament_package()
