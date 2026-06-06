#include "zmq_proxy.h"
#include "plc_collector.h"

#include <iostream>
#include <csignal>
#include <fstream>
#include <string>

static std::atomic<bool> g_running{true};

void signal_handler(int signum) {
    std::cout << "\n[Main] Signal " << signum << " received, shutting down..." << std::endl;
    g_running.store(false);
}

int main(int argc, char* argv[]) {
    std::signal(SIGINT, signal_handler);
    std::signal(SIGTERM, signal_handler);

    industrial::ProxyConfig proxy_config;
    proxy_config.xsub_endpoint = "tcp://*:5555";
    proxy_config.xpub_endpoint = "tcp://*:5556";
    proxy_config.heartbeat_pub_endpoint = "tcp://localhost:5555";
    proxy_config.node_id = "zmq-proxy-01";
    proxy_config.node_type = "zmq_xpub_xsub_proxy";
    proxy_config.io_threads = 2;
    proxy_config.sndhwm = 2000;
    proxy_config.rcvhwm = 2000;
    proxy_config.enable_heartbeat = true;
    proxy_config.heartbeat_interval_ms = 1000;

    industrial::CollectorConfig collector_config;
    collector_config.zmq_pub_endpoint = "tcp://localhost:5555";
    collector_config.io_threads = 1;

    industrial::PlcConnectionConfig plc1;
    plc1.plc_id = "plc-line-01";
    plc1.ip_address = "192.168.1.10";
    plc1.port = 102;
    plc1.rack = 0;
    plc1.slot = 1;
    plc1.poll_interval_ms = 100;
    collector_config.plc_connections.push_back(plc1);

    industrial::PlcConnectionConfig plc2;
    plc2.plc_id = "plc-line-02";
    plc2.ip_address = "192.168.1.11";
    plc2.port = 102;
    plc2.rack = 0;
    plc2.slot = 1;
    plc2.poll_interval_ms = 100;
    collector_config.plc_connections.push_back(plc2);

    industrial::TagSubscription temp_tag;
    temp_tag.tag_name = "temperature_sensor_01";
    temp_tag.db_number = 1;
    temp_tag.offset = 0;
    temp_tag.size = 4;
    temp_tag.data_type = 8;
    collector_config.subscriptions.push_back(temp_tag);

    industrial::TagSubscription pressure_tag;
    pressure_tag.tag_name = "pressure_sensor_01";
    pressure_tag.db_number = 1;
    pressure_tag.offset = 4;
    pressure_tag.size = 4;
    pressure_tag.data_type = 8;
    collector_config.subscriptions.push_back(pressure_tag);

    industrial::TagSubscription speed_tag;
    speed_tag.tag_name = "motor_speed_rpm";
    speed_tag.db_number = 1;
    speed_tag.offset = 8;
    speed_tag.size = 2;
    speed_tag.data_type = 5;
    collector_config.subscriptions.push_back(speed_tag);

    std::cout << "========================================" << std::endl;
    std::cout << "  Industrial PLC Data Collection Agent  " << std::endl;
    std::cout << "========================================" << std::endl;

    industrial::ZmqProxy proxy(proxy_config);
    std::thread proxy_thread([&proxy]() { proxy.start(); });

    std::this_thread::sleep_for(std::chrono::milliseconds(500));

    industrial::PlcCollector collector(collector_config);
    collector.start();

    while (g_running.load()) {
        std::this_thread::sleep_for(std::chrono::seconds(1));
    }

    std::cout << "[Main] Shutting down..." << std::endl;
    collector.stop();
    proxy.stop();

    if (proxy_thread.joinable()) {
        proxy_thread.join();
    }

    std::cout << "[Main] Exit." << std::endl;
    return 0;
}
