#include "heartbeat_publisher.h"
#include "plc_data.pb.h"
#include "encoding_utils.h"

#include <zmq.hpp>
#include <iostream>
#include <chrono>
#include <cstring>
#include <sstream>
#include <iomanip>

#ifdef _WIN32
#include <windows.h>
#include <psapi.h>
#else
#include <sys/resource.h>
#include <sys/times.h>
#include <unistd.h>
#endif

namespace industrial {

HeartbeatPublisher::HeartbeatPublisher(const HeartbeatConfig& config)
    : config_(config)
    , start_time_(std::chrono::steady_clock::now()) {
}

HeartbeatPublisher::~HeartbeatPublisher() {
    stop();
}

bool HeartbeatPublisher::is_running() const {
    return running_.load();
}

void HeartbeatPublisher::increment_forwarded(uint64_t count) {
    messages_forwarded_.fetch_add(count, std::memory_order_relaxed);
}

void HeartbeatPublisher::increment_dropped(uint64_t count) {
    messages_dropped_.fetch_add(count, std::memory_order_relaxed);
}

void HeartbeatPublisher::start() {
    if (running_.load()) return;

    context_ = std::make_unique<zmq::context_t>(1);
    pub_socket_ = std::make_unique<zmq::socket_t>(*context_, zmq::socket_type::pub);

    try {
        pub_socket_->set(zmq::sockopt::sndhwm, 100);
        pub_socket_->set(zmq::sockopt::linger, 0);
        pub_socket_->connect(config_.pub_endpoint);
    } catch (const zmq::error_t& e) {
        std::cerr << "[Heartbeat] Failed to connect to " << config_.pub_endpoint
                  << ": " << e.what() << std::endl;
        return;
    }

    running_.store(true);
    heartbeat_thread_ = std::thread(&HeartbeatPublisher::run_loop, this);

    std::cout << "[Heartbeat] Started for node '" << config_.node_id
              << "' (type=" << config_.node_type
              << ", interval=" << config_.interval_ms << "ms)" << std::endl;
}

void HeartbeatPublisher::stop() {
    if (!running_.load()) return;

    running_.store(false);

    if (heartbeat_thread_.joinable()) {
        heartbeat_thread_.join();
    }

    if (pub_socket_) {
        try {
            pub_socket_->set(zmq::sockopt::linger, 0);
        } catch (...) {}
    }

    pub_socket_.reset();
    context_.reset();

    std::cout << "[Heartbeat] Stopped node '" << config_.node_id << "'" << std::endl;
}

void HeartbeatPublisher::run_loop() {
    uint64_t interval_ms = config_.interval_ms;

    while (running_.load()) {
        try {
            HeartbeatStats stats = collect_stats();
            send_heartbeat(stats);

            last_forwarded_.store(stats.messages_forwarded, std::memory_order_relaxed);
            last_dropped_.store(stats.messages_dropped, std::memory_order_relaxed);
        } catch (const std::exception& e) {
            std::cerr << "[Heartbeat] Error in run loop: " << e.what() << std::endl;
        }

        auto start = std::chrono::steady_clock::now();
        while (running_.load()) {
            auto elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(
                std::chrono::steady_clock::now() - start
            ).count();
            if (elapsed >= static_cast<int64_t>(interval_ms)) {
                break;
            }
            std::this_thread::sleep_for(std::chrono::milliseconds(10));
        }
    }
}

HeartbeatStats HeartbeatPublisher::collect_stats() {
    HeartbeatStats stats{};
    stats.heartbeat_id = heartbeat_id_.fetch_add(1, std::memory_order_relaxed);
    stats.messages_forwarded = messages_forwarded_.load(std::memory_order_relaxed);
    stats.messages_dropped = messages_dropped_.load(std::memory_order_relaxed);
    stats.cpu_usage_percent = get_cpu_usage();
    stats.memory_usage_mb = get_memory_usage_mb();
    stats.uptime_ms = get_uptime_ms();
    return stats;
}

double HeartbeatPublisher::get_cpu_usage() {
    static std::chrono::steady_clock::time_point last_time = std::chrono::steady_clock::now();
    static uint64_t last_process_time = 0;

#ifdef _WIN32
    FILETIME creation_time, exit_time, kernel_time, user_time;
    GetProcessTimes(GetCurrentProcess(), &creation_time, &exit_time, &kernel_time, &user_time);

    ULARGE_INTEGER k, u;
    k.LowPart = kernel_time.dwLowDateTime;
    k.HighPart = kernel_time.dwHighDateTime;
    u.LowPart = user_time.dwLowDateTime;
    u.HighPart = user_time.dwHighDateTime;

    uint64_t total = (k.QuadPart + u.QuadPart) / 10000;
#else
    struct tms t;
    clock_t clk = times(&t);
    uint64_t total = static_cast<uint64_t>(t.tms_utime + t.tms_stime) * 1000 / sysconf(_SC_CLK_TCK);
#endif

    auto now = std::chrono::steady_clock::now();
    uint64_t elapsed_ms = std::chrono::duration_cast<std::chrono::milliseconds>(
        now - last_time
    ).count();

    double usage = 0.0;
    if (elapsed_ms > 0 && last_process_time > 0) {
        uint64_t process_diff = total - last_process_time;
        usage = (static_cast<double>(process_diff) / elapsed_ms) * 100.0;
    }

    last_time = now;
    last_process_time = total;

    return usage;
}

double HeartbeatPublisher::get_memory_usage_mb() {
#ifdef _WIN32
    PROCESS_MEMORY_COUNTERS_EX pmc;
    if (GetProcessMemoryInfo(GetCurrentProcess(), (PROCESS_MEMORY_COUNTERS*)&pmc, sizeof(pmc))) {
        return static_cast<double>(pmc.WorkingSetSize) / (1024.0 * 1024.0);
    }
#else
    struct rusage usage;
    if (getrusage(RUSAGE_SELF, &usage) == 0) {
        return static_cast<double>(usage.ru_maxrss) / 1024.0;
    }
#endif
    return 0.0;
}

uint64_t HeartbeatPublisher::get_uptime_ms() {
    return static_cast<uint64_t>(std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::steady_clock::now() - start_time_
    ).count());
}

bool HeartbeatPublisher::send_heartbeat(const HeartbeatStats& stats) {
    if (!pub_socket_) return false;

    HeartbeatMessage hb;
    hb.set_heartbeat_id(stats.heartbeat_id);
    hb.set_timestamp_ns(
        std::chrono::duration_cast<std::chrono::nanoseconds>(
            std::chrono::system_clock::now().time_since_epoch()
        ).count()
    );
    hb.set_source_node(encoding::ensure_utf8(config_.node_id));
    hb.set_node_type(encoding::ensure_utf8(config_.node_type));
    hb.set_cpu_usage_percent(stats.cpu_usage_percent);
    hb.set_memory_usage_mb(stats.memory_usage_mb);
    hb.set_messages_forwarded(stats.messages_forwarded);
    hb.set_messages_dropped(stats.messages_dropped);
    hb.set_uptime_ms(stats.uptime_ms);
    hb.set_status("running");

    std::string topic = encoding::sanitize_topic("heartbeat." + config_.node_id);
    std::string serialized;

    if (!hb.SerializeToString(&serialized)) {
        std::cerr << "[Heartbeat] Failed to serialize heartbeat" << std::endl;
        return false;
    }

    try {
        zmq::message_t topic_msg(topic.data(), topic.size());
        zmq::message_t data_msg(serialized.data(), serialized.size());

        auto result = pub_socket_->send(
            topic_msg, zmq::send_flags::sndmore | zmq::send_flags::dontwait
        );
        if (!result.has_value()) {
            return false;
        }

        result = pub_socket_->send(data_msg, zmq::send_flags::dontwait);
        if (!result.has_value()) {
            return false;
        }

        return true;
    } catch (const zmq::error_t& e) {
        if (e.num() != EAGAIN) {
            std::cerr << "[Heartbeat] ZMQ send error: " << e.what() << std::endl;
        }
        return false;
    }
}

} // namespace industrial
