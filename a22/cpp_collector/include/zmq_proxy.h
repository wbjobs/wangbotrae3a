#pragma once

#include <string>
#include <functional>
#include <memory>
#include <vector>
#include <atomic>

namespace zmq {
class context_t;
class socket_t;
}

namespace industrial {

class HeartbeatPublisher;

struct ProxyConfig {
    std::string xsub_endpoint;
    std::string xpub_endpoint;
    std::string heartbeat_pub_endpoint;
    std::string node_id;
    std::string node_type;
    int io_threads = 2;
    int sndhwm = 1000;
    int rcvhwm = 1000;
    int linger = 100;
    int tcp_keepalive = 1;
    int tcp_keepalive_idle = 300;
    int tcp_keepalive_intvl = 60;
    uint32_t heartbeat_interval_ms = 1000;
    bool enable_heartbeat = true;
};

class ZmqProxy {
public:
    explicit ZmqProxy(const ProxyConfig& config);
    ~ZmqProxy();

    void start();
    void stop();

    ZmqProxy(const ZmqProxy&) = delete;
    ZmqProxy& operator=(const ZmqProxy&) = delete;

private:
    void proxy_loop();
    void on_message_forwarded(bool success);

    ProxyConfig config_;
    std::unique_ptr<zmq::context_t> context_;
    std::unique_ptr<zmq::socket_t> xsub_;
    std::unique_ptr<zmq::socket_t> xpub_;
    std::unique_ptr<HeartbeatPublisher> heartbeat_;
    std::atomic<bool> running_{false};
    std::atomic<uint64_t> messages_forwarded_{0};
    std::atomic<uint64_t> messages_dropped_{0};
    std::unique_ptr<std::thread> proxy_thread_;
};

} // namespace industrial
