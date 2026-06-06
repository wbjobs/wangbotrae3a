#pragma once

#include <string>
#include <vector>
#include <memory>
#include <functional>
#include <chrono>
#include <atomic>
#include <thread>

#include "s7_protocol.h"

namespace zmq {
class context_t;
class socket_t;
}

namespace industrial {

struct PlcConnectionConfig {
    std::string plc_id;
    std::string ip_address;
    uint16_t port = 102;
    int rack = 0;
    int slot = 1;
    uint32_t poll_interval_ms = 100;
};

struct TagSubscription {
    std::string tag_name;
    uint32_t db_number;
    uint32_t offset;
    uint32_t size;
    uint8_t data_type;
};

struct CollectorConfig {
    std::string zmq_pub_endpoint;
    std::vector<PlcConnectionConfig> plc_connections;
    std::vector<TagSubscription> subscriptions;
    int io_threads = 1;
};

class PlcCollector {
public:
    explicit PlcCollector(const CollectorConfig& config);
    ~PlcCollector();

    void start();
    void stop();
    bool is_running() const;

    PlcCollector(const PlcCollector&) = delete;
    PlcCollector& operator=(const PlcCollector&) = delete;

private:
    void poll_loop(const PlcConnectionConfig& plc);
    void connect_plc(const PlcConnectionConfig& plc);
    void disconnect_plc(const std::string& plc_id);
    std::vector<uint8_t> read_from_plc(
        const PlcConnectionConfig& plc,
        const TagSubscription& tag
    );
    void publish_frame(const std::string& plc_id, const std::vector<UnpackedTag>& tags);

    CollectorConfig config_;
    std::unique_ptr<zmq::context_t> zmq_ctx_;
    std::unique_ptr<zmq::socket_t> zmq_pub_;
    std::atomic<bool> running_{false};
    std::vector<std::thread> poll_threads_;
    std::atomic<uint32_t> sequence_{0};

    struct PlcSocket;
    std::unordered_map<std::string, std::unique_ptr<PlcSocket>> plc_sockets_;
};

} // namespace industrial
