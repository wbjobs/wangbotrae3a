#include "plc_collector.h"
#include "plc_data.pb.h"
#include "encoding_utils.h"

#include <zmq.hpp>
#include <iostream>
#include <chrono>
#include <cstring>
#include <sstream>
#include <unordered_map>

#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
#pragma comment(lib, "ws2_32.lib")
#else
#include <sys/socket.h>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <unistd.h>
#endif

namespace industrial {

struct PlcCollector::PlcSocket {
    std::string plc_id;
    int sockfd = -1;
    bool connected = false;

    ~PlcSocket() {
        if (sockfd >= 0) {
#ifdef _WIN32
            closesocket(sockfd);
#else
            close(sockfd);
#endif
        }
    }
};

PlcCollector::PlcCollector(const CollectorConfig& config)
    : config_(config) {
    zmq_ctx_ = std::make_unique<zmq::context_t>(config_.io_threads);
    zmq_pub_ = std::make_unique<zmq::socket_t>(*zmq_ctx_, zmq::socket_type::pub);
    zmq_pub_->set(zmq::sockopt::sndhwm, 1000);
    zmq_pub_->set(zmq::sockopt::rcvhwm, 1000);
    zmq_pub_->set(zmq::sockopt::linger, 100);
#ifdef ZMQ_TCP_KEEPALIVE
    zmq_pub_->set(zmq::sockopt::tcp_keepalive, 1);
    zmq_pub_->set(zmq::sockopt::tcp_keepalive_idle, 300);
    zmq_pub_->set(zmq::sockopt::tcp_keepalive_intvl, 60);
#endif
    zmq_pub_->connect(config_.zmq_pub_endpoint);
}

PlcCollector::~PlcCollector() {
    stop();
}

bool PlcCollector::is_running() const {
    return running_.load();
}

void PlcCollector::start() {
    if (running_.load()) return;
    running_.store(true);

    std::cout << "[PlcCollector] Starting collection for "
              << config_.plc_connections.size() << " PLC(s)" << std::endl;

    for (const auto& plc_cfg : config_.plc_connections) {
        poll_threads_.emplace_back(&PlcCollector::poll_loop, this, plc_cfg);
    }
}

void PlcCollector::stop() {
    if (!running_.load()) return;
    running_.store(false);

    for (auto& t : poll_threads_) {
        if (t.joinable()) t.join();
    }
    poll_threads_.clear();

    for (auto& kv : plc_sockets_) {
        kv.second->connected = false;
    }
    plc_sockets_.clear();

    zmq_pub_.reset();
    zmq_ctx_.reset();

    std::cout << "[PlcCollector] Stopped." << std::endl;
}

void PlcCollector::connect_plc(const PlcConnectionConfig& plc) {
    auto sock = std::make_unique<PlcSocket>();
    sock->plc_id = plc.plc_id;

#ifdef _WIN32
    WSADATA wsa_data;
    WSAStartup(MAKEWORD(2, 2), &wsa_data);
#endif

    sock->sockfd = static_cast<int>(socket(AF_INET, SOCK_STREAM, 0));
    if (sock->sockfd < 0) {
        std::cerr << "[PlcCollector] Failed to create socket for " << plc.plc_id << std::endl;
        return;
    }

    struct sockaddr_in addr;
    std::memset(&addr, 0, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_port = htons(plc.port);
    inet_pton(AF_INET, plc.ip_address.c_str(), &addr.sin_addr);

    if (::connect(sock->sockfd, reinterpret_cast<struct sockaddr*>(&addr), sizeof(addr)) < 0) {
        std::cerr << "[PlcCollector] Connect failed to " << plc.ip_address << std::endl;
        return;
    }

    uint8_t cr[22] = {
        0x03, 0x00, 0x00, 0x16,
        0x11, 0xD0, 0x00, 0x00, 0x00, 0x01, 0x00, 0xC0,
        0x01, 0x0A, 0xC1, 0x02, 0x01, 0x00,
        0xC2, 0x02, static_cast<uint8_t>(plc.rack), static_cast<uint8_t>(plc.slot)
    };
    cr[2] = 0x00;
    cr[3] = 0x16;

    send(sock->sockfd, reinterpret_cast<const char*>(cr), sizeof(cr), 0);

    uint8_t resp[256];
    int n = recv(sock->sockfd, reinterpret_cast<char*>(resp), sizeof(resp), 0);
    if (n <= 0) {
        std::cerr << "[PlcCollector] COTP CR rejected for " << plc.plc_id << std::endl;
        return;
    }

    uint8_t s7_setup[25] = {
        0x03, 0x00, 0x00, 0x19,
        0x02, 0xF0, 0x80,
        0x32, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x08,
        0x00, 0x00, 0x00, 0x00, 0xF0,
        0x00, 0x00, 0x01, 0x00, 0x01
    };
    s7_setup[2] = 0x00;
    s7_setup[3] = 0x19;

    send(sock->sockfd, reinterpret_cast<const char*>(s7_setup), sizeof(s7_setup), 0);
    n = recv(sock->sockfd, reinterpret_cast<char*>(resp), sizeof(resp), 0);
    if (n <= 0) {
        std::cerr << "[PlcCollector] S7 setup failed for " << plc.plc_id << std::endl;
        return;
    }

    sock->connected = true;
    std::cout << "[PlcCollector] Connected to " << plc.plc_id
              << " at " << plc.ip_address << std::endl;

    plc_sockets_[plc.plc_id] = std::move(sock);
}

void PlcCollector::disconnect_plc(const std::string& plc_id) {
    auto it = plc_sockets_.find(plc_id);
    if (it != plc_sockets_.end()) {
        it->second->connected = false;
        plc_sockets_.erase(it);
    }
}

std::vector<uint8_t> PlcCollector::read_from_plc(
    const PlcConnectionConfig& plc,
    const TagSubscription& tag
) {
    auto it = plc_sockets_.find(plc.plc_id);
    if (it == plc_sockets_.end() || !it->second->connected) {
        return {};
    }

    int sockfd = it->second->sockfd;

    uint8_t area_code = 0x84;
    std::vector<uint8_t> req = {
        0x03, 0x00, 0x00, 0x1F,
        0x02, 0xF0, 0x80,
        0x32, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0E,
        0x00, 0x00, 0x04,
        0x01,
        0x12, 0x0A, 0x10,
        0x02,
        0x00, static_cast<uint8_t>(tag.size),
        0x00, static_cast<uint8_t>((tag.db_number >> 8) & 0xFF),
        static_cast<uint8_t>(tag.db_number & 0xFF),
        area_code,
        0x00, 0x00, 0x00
    };

    uint16_t total_len = static_cast<uint16_t>(req.size());
    req[2] = static_cast<uint8_t>((total_len >> 8) & 0xFF);
    req[3] = static_cast<uint8_t>(total_len & 0xFF);

    send(sockfd, reinterpret_cast<const char*>(req.data()), req.size(), 0);

    uint8_t resp[2048];
    int n = recv(sockfd, reinterpret_cast<char*>(resp), sizeof(resp), 0);
    if (n <= 0) {
        it->second->connected = false;
        return {};
    }

    S7ProtocolParser parser;
    S7TpktHeader tpkt;
    if (!parser.parse_tpkt(resp, n, tpkt)) return {};

    size_t s7_start = 4 + 3;
    if (static_cast<size_t>(n) < s7_start + 14) return {};

    size_t param_start = s7_start + 10 + 2;
    if (param_start >= static_cast<size_t>(n)) return {};

    uint8_t func_code = resp[s7_start + 10];
    if (func_code != 0x04) return {};

    size_t data_start = param_start + 1;
    if (data_start + 4 > static_cast<size_t>(n)) return {};

    uint8_t item_count = resp[data_start];
    if (data_start + 4 >= static_cast<size_t>(n)) return {};

    uint8_t return_code = resp[data_start + 1];
    uint8_t transport_size = resp[data_start + 2];
    uint16_t item_len = (static_cast<uint16_t>(resp[data_start + 3]) << 8) |
                         static_cast<uint16_t>(resp[data_start + 4]);

    size_t val_start = data_start + 5;
    if (val_start + item_len > static_cast<size_t>(n)) return {};

    return std::vector<uint8_t>(resp + val_start, resp + val_start + item_len);
}

void PlcCollector::publish_frame(
    const std::string& plc_id,
    const std::vector<UnpackedTag>& tags
) {
    if (tags.empty()) return;

    PlcDataFrame frame;

    std::string safe_plc_id = encoding::ensure_utf8(plc_id);

    frame.set_frame_id(
        encoding::ensure_utf8(
            safe_plc_id + "_" + std::to_string(sequence_.load())
        )
    );
    frame.set_plc_id(safe_plc_id);
    frame.set_collect_timestamp_ns(
        std::chrono::duration_cast<std::chrono::nanoseconds>(
            std::chrono::system_clock::now().time_since_epoch()
        ).count()
    );
    frame.set_sequence_number(sequence_.fetch_add(1));

    auto* s7_hdr = frame.mutable_s7_header();
    s7_hdr->set_protocol_id(0x32);
    s7_hdr->set_msg_type(3);

    for (const auto& tag : tags) {
        auto* dp = frame.add_data_points();
        dp->set_plc_id(safe_plc_id);
        dp->set_tag_name(encoding::ensure_utf8(tag.tag_name));
        dp->set_db_number(tag.db_number);
        dp->set_offset(tag.offset);
        dp->set_area(tag.area);

        switch (tag.data_type) {
            case 1:
                dp->set_data_type(DataType::DATA_TYPE_BOOL);
                dp->set_bool_val(tag.raw_value.empty() ? false : tag.raw_value[0] != 0);
                break;
            case 5:
                dp->set_data_type(DataType::DATA_TYPE_UINT16);
                if (tag.raw_value.size() >= 2)
                    dp->set_uint_val(S7ProtocolParser::to_uint16_be(tag.raw_value.data()));
                break;
            case 7:
                dp->set_data_type(DataType::DATA_TYPE_UINT32);
                if (tag.raw_value.size() >= 4)
                    dp->set_uint_val(S7ProtocolParser::to_uint32_be(tag.raw_value.data()));
                break;
            case 8:
                dp->set_data_type(DataType::DATA_TYPE_FLOAT32);
                if (tag.raw_value.size() >= 4)
                    dp->set_float_val(S7ProtocolParser::to_float32_be(tag.raw_value.data()));
                break;
            case 9:
                dp->set_data_type(DataType::DATA_TYPE_FLOAT64);
                if (tag.raw_value.size() >= 8)
                    dp->set_double_val(S7ProtocolParser::to_float64_be(tag.raw_value.data()));
                break;
            default:
                dp->set_data_type(DataType::DATA_TYPE_UNKNOWN);
                break;
        }

        dp->set_quality(Quality::QUALITY_GOOD);
        dp->set_timestamp_ns(
            std::chrono::duration_cast<std::chrono::nanoseconds>(
                std::chrono::system_clock::now().time_since_epoch()
            ).count()
        );
    }

    std::string topic = encoding::sanitize_topic("plc." + safe_plc_id);

    std::string serialized;
    if (!frame.SerializeToString(&serialized)) {
        std::cerr << "[PlcCollector] Failed to serialize Protobuf frame for "
                  << safe_plc_id << std::endl;
        return;
    }

    zmq::message_t topic_msg(topic.data(), topic.size());
    zmq::message_t data_msg(serialized.data(), serialized.size());

    try {
        auto result = zmq_pub_->send(
            topic_msg, zmq::send_flags::sndmore | zmq::send_flags::dontwait
        );
        if (!result.has_value()) {
            std::cerr << "[PlcCollector] Failed to send topic, HWM likely reached"
                      << std::endl;
            return;
        }
        result = zmq_pub_->send(data_msg, zmq::send_flags::dontwait);
        if (!result.has_value()) {
            std::cerr << "[PlcCollector] Failed to send data, HWM likely reached"
                      << std::endl;
        }
    } catch (const zmq::error_t& e) {
        if (e.num() != EAGAIN) {
            std::cerr << "[PlcCollector] ZMQ send error: " << e.what() << std::endl;
        }
    }
}

void PlcCollector::poll_loop(const PlcConnectionConfig& plc) {
    S7ProtocolParser parser;

    while (running_.load()) {
        if (plc_sockets_.find(plc.plc_id) == plc_sockets_.end() ||
            !plc_sockets_[plc.plc_id]->connected) {
            connect_plc(plc);
            if (plc_sockets_.find(plc.plc_id) == plc_sockets_.end() ||
                !plc_sockets_[plc.plc_id]->connected) {
                std::this_thread::sleep_for(std::chrono::seconds(5));
                continue;
            }
        }

        std::vector<UnpackedTag> all_tags;
        for (const auto& sub : config_.subscriptions) {
            auto raw = read_from_plc(plc, sub);
            if (!raw.empty()) {
                auto tags = parser.unpack_data_block(
                    plc.plc_id, sub.db_number, sub.offset, sub.size,
                    raw.data(), raw.size()
                );
                for (auto& t : tags) {
                    t.tag_name = sub.tag_name;
                    t.data_type = sub.data_type;
                }
                all_tags.insert(all_tags.end(),
                    std::make_move_iterator(tags.begin()),
                    std::make_move_iterator(tags.end()));
            }
        }

        if (!all_tags.empty()) {
            publish_frame(plc.plc_id, all_tags);
        }

        std::this_thread::sleep_for(
            std::chrono::milliseconds(plc.poll_interval_ms));
    }

    disconnect_plc(plc.plc_id);
}

} // namespace industrial
