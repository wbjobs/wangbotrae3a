#pragma once

#include <string>
#include <memory>
#include <atomic>
#include <thread>
#include <chrono>
#include <cstdint>

namespace zmq {
class context_t;
class socket_t;
}

namespace industrial {

struct HeartbeatConfig {
    std::string pub_endpoint;
    std::string node_id;
    std::string node_type;
    uint32_t interval_ms = 1000;
    uint32_t history_size = 1000;
};

struct HeartbeatStats {
    uint64_t heartbeat_id;
    uint64_t messages_forwarded;
    uint64_t messages_dropped;
    double cpu_usage_percent;
    double memory_usage_mb;
    uint64_t uptime_ms;
};

class HeartbeatPublisher {
public:
    explicit HeartbeatPublisher(const HeartbeatConfig& config);
    ~HeartbeatPublisher();

    void start();
    void stop();
    bool is_running() const;

    void increment_forwarded(uint64_t count = 1);
    void increment_dropped(uint64_t count = 1);

    HeartbeatPublisher(const HeartbeatPublisher&) = delete;
    HeartbeatPublisher& operator=(const HeartbeatPublisher&) = delete;

private:
    void run_loop();
    HeartbeatStats collect_stats();
    double get_cpu_usage();
    double get_memory_usage_mb();
    uint64_t get_uptime_ms();
    bool send_heartbeat(const HeartbeatStats& stats);

    HeartbeatConfig config_;
    std::unique_ptr<zmq::context_t> context_;
    std::unique_ptr<zmq::socket_t> pub_socket_;
    std::atomic<bool> running_{false};
    std::atomic<uint64_t> heartbeat_id_{0};
    std::atomic<uint64_t> messages_forwarded_{0};
    std::atomic<uint64_t> messages_dropped_{0};
    std::atomic<uint64_t> last_forwarded_{0};
    std::atomic<uint64_t> last_dropped_{0};
    std::chrono::steady_clock::time_point start_time_;
    std::thread heartbeat_thread_;
};

} // namespace industrial
