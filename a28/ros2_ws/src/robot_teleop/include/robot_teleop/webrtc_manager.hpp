#ifndef ROBOT_TELEOP__WEBRTC_MANAGER_HPP_
#define ROBOT_TELEOP__WEBRTC_MANAGER_HPP_

#include <string>
#include <vector>
#include <memory>
#include <functional>
#include <mutex>
#include <atomic>

namespace robot_teleop {

struct IceServer {
  std::string url;
  std::string username;
  std::string credential;
};

struct WebRTCConfig {
  std::vector<IceServer> ice_servers;
  std::string robot_id;
  std::string signaling_url;
};

class WebRTCManager {
public:
  using IceCandidateCallback = std::function<void(const std::string& candidate, const std::string& sdp_mid)>;
  using SdpCallback = std::function<void(const std::string& type, const std::string& sdp)>;
  using DataChannelMessageCallback = std::function<void(const std::vector<uint8_t>& data)>;
  using ConnectionStateCallback = std::function<void(bool connected)>;

  WebRTCManager(const WebRTCConfig& config);
  ~WebRTCManager();

  bool initialize();
  void close();

  void createOffer();
  void setRemoteDescription(const std::string& type, const std::string& sdp);
  void addIceCandidate(const std::string& candidate, const std::string& sdp_mid, int sdp_mline_index);

  bool sendDataChannelMessage(const std::vector<uint8_t>& data);
  bool sendVideoFrame(const std::vector<uint8_t>& frame_data, uint32_t timestamp);

  void setIceCandidateCallback(IceCandidateCallback callback);
  void setLocalSdpCallback(SdpCallback callback);
  void setDataChannelCallback(DataChannelMessageCallback callback);
  void setConnectionStateCallback(ConnectionStateCallback callback);

  bool isConnected() const { return is_connected_.load(); }
  bool isDataChannelOpen() const { return is_data_channel_open_.load(); }

private:
  WebRTCConfig config_;

  IceCandidateCallback ice_candidate_callback_;
  SdpCallback local_sdp_callback_;
  DataChannelMessageCallback data_channel_callback_;
  ConnectionStateCallback connection_state_callback_;

  std::atomic<bool> is_connected_;
  std::atomic<bool> is_data_channel_open_;
  std::mutex callback_mutex_;

  class Impl;
  std::unique_ptr<Impl> impl_;
};

}  // namespace robot_teleop

#endif  // ROBOT_TELEOP__WEBRTC_MANAGER_HPP_
