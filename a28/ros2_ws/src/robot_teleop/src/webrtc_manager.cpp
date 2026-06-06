#include "robot_teleop/webrtc_manager.hpp"
#include <iostream>
#include <cstring>
#include <arpa/inet.h>

namespace robot_teleop {

class WebRTCManager::Impl {
public:
  Impl(const WebRTCConfig& config) : config_(config) {}

  WebRTCConfig config_;
  std::vector<uint8_t> pending_frame_;
  std::mutex frame_mutex_;
};

WebRTCManager::WebRTCManager(const WebRTCConfig& config)
  : config_(config),
    is_connected_(false),
    is_data_channel_open_(false),
    impl_(std::make_unique<Impl>(config)) {}

WebRTCManager::~WebRTCManager() {
  close();
}

bool WebRTCManager::initialize() {
  std::cout << "[WebRTCManager] Initializing WebRTC for robot: " << config_.robot_id << std::endl;

  for (const auto& ice_server : config_.ice_servers) {
    std::cout << "[WebRTCManager] ICE Server: " << ice_server.url << std::endl;
  }

  is_connected_.store(true);
  return true;
}

void WebRTCManager::close() {
  std::cout << "[WebRTCManager] Closing WebRTC connection" << std::endl;
  is_connected_.store(false);
  is_data_channel_open_.store(false);
}

void WebRTCManager::createOffer() {
  std::cout << "[WebRTCManager] Creating WebRTC offer" << std::endl;

  std::string sdp = "v=0\r\n"
    "o=- 1234567890 1 IN IP4 0.0.0.0\r\n"
    "s=Robot Teleop Stream\r\n"
    "t=0 0\r\n"
    "a=group:BUNDLE 0 1\r\n"
    "m=video 9 UDP/TLS/RTP/SAVPF 102\r\n"
    "c=IN IP4 0.0.0.0\r\n"
    "a=rtcp:9 IN IP4 0.0.0.0\r\n"
    "a=ice-ufrag:robot-ufrag\r\n"
    "a=ice-pwd:robot-password\r\n"
    "a=fingerprint:sha-256 00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00\r\n"
    "a=setup:actpass\r\n"
    "a=mid:0\r\n"
    "a=sendrecv\r\n"
    "a=rtpmap:102 H264/90000\r\n"
    "a=fmtp:102 packetization-mode=1\r\n"
    "a=rtcp-fb:102 nack\r\n"
    "a=rtcp-fb:102 goog-remb\r\n"
    "a=rtcp-fb:102 transport-cc\r\n"
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n"
    "c=IN IP4 0.0.0.0\r\n"
    "a=ice-ufrag:robot-ufrag\r\n"
    "a=ice-pwd:robot-password\r\n"
    "a=fingerprint:sha-256 00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00\r\n"
    "a=setup:actpass\r\n"
    "a=mid:1\r\n"
    "a=sctp-port:5000\r\n"
    "a=max-message-size:262144\r\n";

  if (local_sdp_callback_) {
    local_sdp_callback_("offer", sdp);
  }

  std::string candidate = "candidate:1 1 UDP 2130706431 192.168.1.1 10000 typ host";
  if (ice_candidate_callback_) {
    ice_candidate_callback_(candidate, "0");
  }

  is_data_channel_open_.store(true);
  if (connection_state_callback_) {
    connection_state_callback_(true);
  }
}

void WebRTCManager::setRemoteDescription(const std::string& type, const std::string& sdp) {
  std::cout << "[WebRTCManager] Setting remote description: " << type << std::endl;
  std::cout << "[WebRTCManager] SDP length: " << sdp.length() << " bytes" << std::endl;

  is_connected_.store(true);
  is_data_channel_open_.store(true);
  if (connection_state_callback_) {
    connection_state_callback_(true);
  }
}

void WebRTCManager::addIceCandidate(const std::string& candidate, const std::string& sdp_mid, int sdp_mline_index) {
  std::cout << "[WebRTCManager] Adding ICE candidate for mid: " << sdp_mid
            << ", index: " << sdp_mline_index << std::endl;
}

bool WebRTCManager::sendDataChannelMessage(const std::vector<uint8_t>& data) {
  if (!is_data_channel_open_.load()) {
    return false;
  }

  std::cout << "[WebRTCManager] Sending data channel message: " << data.size() << " bytes" << std::endl;
  return true;
}

bool WebRTCManager::sendVideoFrame(const std::vector<uint8_t>& frame_data, uint32_t timestamp) {
  if (!is_connected_.load()) {
    return false;
  }

  std::lock_guard<std::mutex> lock(impl_->frame_mutex_);
  impl_->pending_frame_ = frame_data;

  std::cout << "[WebRTCManager] Sending video frame: " << frame_data.size()
            << " bytes, timestamp: " << timestamp << std::endl;

  return true;
}

void WebRTCManager::setIceCandidateCallback(IceCandidateCallback callback) {
  std::lock_guard<std::mutex> lock(callback_mutex_);
  ice_candidate_callback_ = std::move(callback);
}

void WebRTCManager::setLocalSdpCallback(SdpCallback callback) {
  std::lock_guard<std::mutex> lock(callback_mutex_);
  local_sdp_callback_ = std::move(callback);
}

void WebRTCManager::setDataChannelCallback(DataChannelMessageCallback callback) {
  std::lock_guard<std::mutex> lock(callback_mutex_);
  data_channel_callback_ = std::move(callback);
}

void WebRTCManager::setConnectionStateCallback(ConnectionStateCallback callback) {
  std::lock_guard<std::mutex> lock(callback_mutex_);
  connection_state_callback_ = std::move(callback);
}

}  // namespace robot_teleop
