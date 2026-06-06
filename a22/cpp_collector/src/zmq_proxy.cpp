#include "zmq_proxy.h"
#include "heartbeat_publisher.h"

#include <zmq.hpp>
#include <iostream>
#include <thread>
#include <cstring>

namespace industrial {

ZmqProxy::ZmqProxy(const ProxyConfig& config)
    : config_(config) {}

ZmqProxy::~ZmqProxy() {
    stop();
}

void ZmqProxy::start() {
    if (running_.load()) return;

    context_ = std::make_unique<zmq::context_t>(config_.io_threads);

    xsub_ = std::make_unique<zmq::socket_t>(*context_, zmq::socket_type::xsub);
    xsub_->set(zmq::sockopt::rcvhwm, config_.rcvhwm);
    xsub_->set(zmq::sockopt::sndhwm, config_.sndhwm);
    xsub_->set(zmq::sockopt::linger, config_.linger);
#ifdef ZMQ_TCP_KEEPALIVE
    xsub_->set(zmq::sockopt::tcp_keepalive, config_.tcp_keepalive);
    xsub_->set(zmq::sockopt::tcp_keepalive_idle, config_.tcp_keepalive_idle);
    xsub_->set(zmq::sockopt::tcp_keepalive_intvl, config_.tcp_keepalive_intvl);
#endif
    xsub_->bind(config_.xsub_endpoint);

    xpub_ = std::make_unique<zmq::socket_t>(*context_, zmq::socket_type::xpub);
    xpub_->set(zmq::sockopt::sndhwm, config_.sndhwm);
    xpub_->set(zmq::sockopt::rcvhwm, config_.rcvhwm);
    xpub_->set(zmq::sockopt::linger, config_.linger);
#ifdef ZMQ_TCP_KEEPALIVE
    xpub_->set(zmq::sockopt::tcp_keepalive, config_.tcp_keepalive);
    xpub_->set(zmq::sockopt::tcp_keepalive_idle, config_.tcp_keepalive_idle);
    xpub_->set(zmq::sockopt::tcp_keepalive_intvl, config_.tcp_keepalive_intvl);
#endif
#ifdef ZMQ_XPUB_NODROP
    xpub_->set(zmq::sockopt::xpub_nodrop, 0);
#endif
    xpub_->set(zmq::sockopt::xpub_verbose, 1);
    xpub_->bind(config_.xpub_endpoint);

    uint8_t subscribe_all[1] = {0x01};
    xsub_->send(zmq::const_buffer(subscribe_all, 1), zmq::send_flags::none);

    if (config_.enable_heartbeat && !config_.heartbeat_pub_endpoint.empty()) {
        HeartbeatConfig hb_config;
        hb_config.pub_endpoint = config_.heartbeat_pub_endpoint;
        hb_config.node_id = config_.node_id;
        hb_config.node_type = config_.node_type;
        hb_config.interval_ms = config_.heartbeat_interval_ms;

        heartbeat_ = std::make_unique<HeartbeatPublisher>(hb_config);
        heartbeat_->start();
    }

    running_.store(true);
    proxy_thread_ = std::make_unique<std::thread>(&ZmqProxy::proxy_loop, this);

    std::cout << "[ZmqProxy] XSUB at " << config_.xsub_endpoint
              << " | XPUB at " << config_.xpub_endpoint << std::endl;
    if (heartbeat_) {
        std::cout << "[ZmqProxy] Heartbeat enabled, publishing to "
                  << config_.heartbeat_pub_endpoint
                  << " as '" << config_.node_id << "'" << std::endl;
    }
    std::cout << "[ZmqProxy] Proxy started, forwarding messages..." << std::endl;
}

void ZmqProxy::stop() {
    if (!running_.load()) return;
    running_.store(false);

    if (heartbeat_) {
        heartbeat_->stop();
        heartbeat_.reset();
    }

    if (proxy_thread_) {
        if (context_) {
            context_->shutdown();
        }
        if (proxy_thread_->joinable()) {
            proxy_thread_->join();
        }
        proxy_thread_.reset();
    }

    xsub_.reset();
    xpub_.reset();
    context_.reset();

    std::cout << "[ZmqProxy] Proxy stopped. Forwarded="
              << messages_forwarded_.load() << ", Dropped="
              << messages_dropped_.load() << std::endl;
}

void ZmqProxy::proxy_loop() {
    zmq::pollitem_t items[2] = {
        { static_cast<void*>(*xsub_), 0, ZMQ_POLLIN, 0 },
        { static_cast<void*>(*xpub_), 0, ZMQ_POLLIN, 0 }
    };

    while (running_.load()) {
        try {
            int rc = zmq::poll(&items[0], 2, std::chrono::milliseconds(100));
            if (rc < 0) {
                if (errno == EINTR && running_.load()) continue;
                break;
            }

            if (items[0].revents & ZMQ_POLLIN) {
                while (true) {
                    zmq::message_t msg;
                    auto recv_result = xsub_->recv(msg, zmq::recv_flags::dontwait);
                    if (!recv_result.has_value()) break;

                    bool more = msg.more();
                    auto send_result = xpub_->send(msg, more ? zmq::send_flags::sndmore | zmq::send_flags::dontwait
                                                     : zmq::send_flags::dontwait);

                    if (!more) {
                        on_message_forwarded(send_result.has_value());
                    }

                    if (!send_result.has_value()) {
                        while (more) {
                            zmq::message_t discard;
                            xsub_->recv(discard, zmq::recv_flags::dontwait);
                            more = discard.more();
                        }
                        break;
                    }
                }
            }

            if (items[1].revents & ZMQ_POLLIN) {
                while (true) {
                    zmq::message_t msg;
                    auto recv_result = xpub_->recv(msg, zmq::recv_flags::dontwait);
                    if (!recv_result.has_value()) break;

                    bool more = msg.more();
                    xsub_->send(msg, more ? zmq::send_flags::sndmore | zmq::send_flags::dontwait
                                         : zmq::send_flags::dontwait);

                    if (!more) break;
                }
            }

        } catch (const zmq::error_t& e) {
            if (e.num() == ETERM) {
                break;
            }
            if (running_.load()) {
                std::cerr << "[ZmqProxy] Error: " << e.what() << std::endl;
            }
        }
    }
}

void ZmqProxy::on_message_forwarded(bool success) {
    if (success) {
        messages_forwarded_.fetch_add(1, std::memory_order_relaxed);
    } else {
        messages_dropped_.fetch_add(1, std::memory_order_relaxed);
    }

    if (heartbeat_) {
        heartbeat_->increment_forwarded(success ? 1 : 0);
        if (!success) {
            heartbeat_->increment_dropped(1);
        }
    }
}

} // namespace industrial
