import os
from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument
from launch_ros.actions import Node
from launch.substitutions import LaunchConfiguration

def generate_launch_description():
    share_dir = get_package_share_directory('robot_teleop')
    config_file = os.path.join(share_dir, 'config', 'params.yaml')

    sfu_signaling_url_arg = DeclareLaunchArgument(
        'sfu_signaling_url',
        default_value=os.environ.get('SFU_SIGNALING_URL', 'ws://localhost:8080'),
        description='SFU signaling server URL'
    )

    robot_id_arg = DeclareLaunchArgument(
        'robot_id',
        default_value='robot_001',
        description='Robot identifier'
    )

    use_laser_scan_arg = DeclareLaunchArgument(
        'use_laser_scan',
        default_value='true',
        description='Use LaserScan instead of PointCloud2'
    )

    lidar_topic_arg = DeclareLaunchArgument(
        'lidar_topic',
        default_value='/scan',
        description='LaserScan topic name'
    )

    pointcloud_topic_arg = DeclareLaunchArgument(
        'pointcloud_topic',
        default_value='/points2',
        description='PointCloud2 topic name'
    )

    odom_topic_arg = DeclareLaunchArgument(
        'odom_topic',
        default_value='/odom',
        description='Odometry topic name'
    )

    cmd_vel_topic_arg = DeclareLaunchArgument(
        'cmd_vel_topic',
        default_value='/cmd_vel',
        description='Command velocity topic name'
    )

    max_linear_speed_arg = DeclareLaunchArgument(
        'max_linear_speed',
        default_value='1.0',
        description='Maximum linear speed (m/s)'
    )

    max_angular_speed_arg = DeclareLaunchArgument(
        'max_angular_speed',
        default_value='1.5',
        description='Maximum angular speed (rad/s)'
    )

    lidar_streamer_node = Node(
        package='robot_teleop',
        executable='lidar_streamer',
        name='lidar_streamer',
        output='screen',
        parameters=[
            config_file,
            {
                'sfu_signaling_url': LaunchConfiguration('sfu_signaling_url'),
                'robot_id': LaunchConfiguration('robot_id'),
                'use_laser_scan': LaunchConfiguration('use_laser_scan'),
                'lidar_topic': LaunchConfiguration('lidar_topic'),
                'pointcloud_topic': LaunchConfiguration('pointcloud_topic'),
                'odom_topic': LaunchConfiguration('odom_topic'),
                'cmd_vel_topic': LaunchConfiguration('cmd_vel_topic'),
            }
        ],
        emulate_tty=True,
    )

    twist_receiver_node = Node(
        package='robot_teleop',
        executable='twist_receiver',
        name='twist_receiver',
        output='screen',
        parameters=[
            config_file,
            {
                'cmd_vel_topic': LaunchConfiguration('cmd_vel_topic'),
                'max_linear_speed': LaunchConfiguration('max_linear_speed'),
                'max_angular_speed': LaunchConfiguration('max_angular_speed'),
                'publish_rate': 50.0,
                'watchdog_timeout': 0.5,
            }
        ],
        emulate_tty=True,
    )

    ld = LaunchDescription()

    ld.add_action(sfu_signaling_url_arg)
    ld.add_action(robot_id_arg)
    ld.add_action(use_laser_scan_arg)
    ld.add_action(lidar_topic_arg)
    ld.add_action(pointcloud_topic_arg)
    ld.add_action(odom_topic_arg)
    ld.add_action(cmd_vel_topic_arg)
    ld.add_action(max_linear_speed_arg)
    ld.add_action(max_angular_speed_arg)

    ld.add_action(lidar_streamer_node)
    ld.add_action(twist_receiver_node)

    return ld
