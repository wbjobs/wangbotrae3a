<script setup lang="ts">
import { ref, onMounted, computed, onUnmounted } from 'vue';
import { invoke } from '@tauri-apps/api/tauri';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { authService, type VideoInfo } from './services/authService';
import { generateDeviceFingerprint, getDeviceName, getOS } from './services/deviceFingerprint';
import { videoDecryptor } from './services/videoDecryptor';

const isLoading = ref(true);
const isRegistered = ref(false);
const deviceFingerprint = ref('');
const deviceName = ref('');
const osName = ref('');
const videoList = ref<VideoInfo[]>([]);
const selectedVideo = ref<VideoInfo | null>(null);
const isPlaying = ref(false);
const currentTime = ref(0);
const duration = ref(0);
const volume = ref(1);
const isOnline = ref(navigator.onLine);
const isDrmProtected = ref(true);
const showAuthModal = ref(false);
const videoUrl = ref<string | null>(null);
const remainingOfflineHours = ref(0);
const streamingProgress = ref(0);
const isStreaming = ref(false);
const showMigrationModal = ref(false);
const migrationPhoneNumber = ref('');
const migrationCode = ref('');
const migrationOldFingerprint = ref('');
const migrationStep = ref<'phone' | 'code'>('phone');
const migrationMessage = ref('');
const migrationLoading = ref(false);

const videoElement = ref<HTMLVideoElement | null>(null);

const progressPercent = computed(() => {
  return duration.value > 0 ? (currentTime.value / duration.value) * 100 : 0;
});

const formatTime = (seconds: number): string => {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

onMounted(async () => {
  await initializeDevice();
  await checkRegistration();
  setupNetworkListeners();
});

onUnmounted(() => {
  if (videoUrl.value) {
    URL.revokeObjectURL(videoUrl.value);
  }
});

async function initializeDevice() {
  deviceFingerprint.value = await generateDeviceFingerprint();
  deviceName.value = getDeviceName();
  osName.value = getOS();
}

async function checkRegistration() {
  try {
    if (authService.isOnline()) {
      await authService.registerDevice({
        fingerprint: deviceFingerprint.value,
        deviceName: deviceName.value,
        os: osName.value,
      });
      isRegistered.value = true;
      await loadVideoList();
    } else {
      const storedKey = await videoDecryptor.getKey('offline_access');
      isRegistered.value = !!storedKey;
    }
  } catch (error) {
    console.error('Registration check failed:', error);
    showAuthModal.value = true;
  } finally {
    isLoading.value = false;
  }
}

async function registerDevice() {
  try {
    await authService.registerDevice({
      fingerprint: deviceFingerprint.value,
      deviceName: deviceName.value,
      os: osName.value,
    });
    isRegistered.value = true;
    showAuthModal.value = false;
    await loadVideoList();
  } catch (error) {
    alert('设备注册失败，请检查网络连接');
  }
}

async function loadVideoList() {
  try {
    const response = await authService.getVideoList();
    if (response.success) {
      videoList.value = response.data;
    }
  } catch (error) {
    console.error('Failed to load video list:', error);
  }
}

async function selectVideo(video: VideoInfo) {
  selectedVideo.value = video;
  await requestAndPlayVideo(video.videoId);
}

async function requestAndPlayVideo(videoId: string) {
  try {
    let keyData = await videoDecryptor.getKey(videoId);

    if (!keyData && authService.isOnline()) {
      const response = await authService.requestVideoKey(videoId, deviceFingerprint.value);
      if (response.success && response.data) {
        keyData = { key: response.data.key, iv: response.data.iv };
        await videoDecryptor.storeKey(videoId, response.data.key, response.data.iv);
        remainingOfflineHours.value = response.data.remainingHours;
      }
    }

    if (keyData) {
      await loadEncryptedVideoStreamed(videoId, keyData);
    } else {
      alert('无法获取解密密钥，请检查网络连接');
    }
  } catch (error) {
    console.error('Failed to request video key:', error);
    alert('视频授权失败');
  }
}

async function loadEncryptedVideoStreamed(videoId: string, keyData: { key: string; iv: string }) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.enc,.mp4';
  input.onchange = async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;

    isStreaming.value = true;
    streamingProgress.value = 0;

    try {
      const decryptedBlob = await videoDecryptor.decryptFileStreamed(
        file,
        keyData.key,
        keyData.iv,
        (percent) => {
          streamingProgress.value = percent;
        },
      );

      if (videoUrl.value) {
        URL.revokeObjectURL(videoUrl.value);
      }
      videoUrl.value = URL.createObjectURL(decryptedBlob);

      setTimeout(() => {
        videoElement.value?.play();
        isPlaying.value = true;
        isStreaming.value = false;
      }, 100);
    } catch (error) {
      console.error('Streamed decryption failed:', error);
      isStreaming.value = false;
      alert('视频流式解密失败');
    }
  };
  input.click();
}

function togglePlay() {
  if (videoElement.value) {
    if (isPlaying.value) {
      videoElement.value.pause();
    } else {
      videoElement.value.play();
    }
    isPlaying.value = !isPlaying.value;
  }
}

function handleTimeUpdate() {
  if (videoElement.value) {
    currentTime.value = videoElement.value.currentTime;
  }
}

function handleLoadedMetadata() {
  if (videoElement.value) {
    duration.value = videoElement.value.duration;
  }
}

function seekVideo(e: MouseEvent) {
  if (videoElement.value && duration.value > 0) {
    const rect = (e.target as HTMLElement).getBoundingClientRect();
    const percent = (e.clientX - rect.left) / rect.width;
    videoElement.value.currentTime = percent * duration.value;
  }
}

function setVolume(e: Event) {
  const value = parseFloat((e.target as HTMLInputElement).value);
  volume.value = value;
  if (videoElement.value) {
    videoElement.value.volume = value;
  }
}

function setupNetworkListeners() {
  window.addEventListener('online', () => {
    isOnline.value = true;
    checkRegistration();
  });
  window.addEventListener('offline', () => {
    isOnline.value = false;
  });
}

async function toggleDrmProtection() {
  try {
    if (isDrmProtected.value) {
      await invoke('disable_screen_protection');
      isDrmProtected.value = false;
    } else {
      await invoke('enable_screen_protection');
      isDrmProtected.value = true;
    }
  } catch (error) {
    console.error('DRM protection toggle failed:', error);
  }
}

async function requestMigrationCode() {
  if (!migrationPhoneNumber.value || !migrationOldFingerprint.value) {
    migrationMessage.value = '请填写手机号和旧设备指纹';
    return;
  }

  migrationLoading.value = true;
  migrationMessage.value = '';

  const result = await authService.requestMigrationCode(
    migrationOldFingerprint.value,
    deviceFingerprint.value,
    migrationPhoneNumber.value,
  );

  migrationLoading.value = false;

  if (result.success) {
    migrationStep.value = 'code';
    migrationMessage.value = '验证码已发送到您的手机';
  } else {
    migrationMessage.value = result.message;
  }
}

async function verifyMigration() {
  if (!migrationCode.value) {
    migrationMessage.value = '请输入验证码';
    return;
  }

  migrationLoading.value = true;
  migrationMessage.value = '';

  const result = await authService.verifyMigrationCode(
    migrationOldFingerprint.value,
    deviceFingerprint.value,
    migrationPhoneNumber.value,
    migrationCode.value,
  );

  migrationLoading.value = false;

  if (result.success) {
    migrationMessage.value = '设备迁移成功！';
    isRegistered.value = true;
    setTimeout(() => {
      showMigrationModal.value = false;
      migrationStep.value = 'phone';
      migrationMessage.value = '';
    }, 2000);
    await loadVideoList();
  } else {
    migrationMessage.value = result.message;
  }
}
</script>

<template>
  <div class="container">
    <div class="header">
      <h1>🔒 DRM 视频播放器</h1>
      <div class="status-bar">
        <div class="status-item">
          <span class="status-indicator" :class="isOnline ? 'online' : 'offline'"></span>
          <span>{{ isOnline ? '在线' : '离线' }}</span>
        </div>
        <div class="status-item">
          <span class="status-indicator protected"></span>
          <span>DRM 保护</span>
        </div>
        <div v-if="!isOnline && remainingOfflineHours > 0" class="status-item">
          <span>离线剩余: {{ remainingOfflineHours }}h</span>
        </div>
        <div v-if="isStreaming" class="status-item">
          <span>解密中: {{ streamingProgress }}%</span>
        </div>
        <button class="btn" style="padding: 4px 12px; font-size: 0.8rem;" @click="showMigrationModal = true">
          🔄 设备迁移
        </button>
      </div>
    </div>

    <div class="main-content">
      <div class="sidebar">
        <div class="sidebar-header">
          <h2>视频列表</h2>
          <button class="btn btn-primary" @click="loadVideoList" :disabled="!isOnline">
            刷新
          </button>
        </div>
        <div class="video-list">
          <div
            v-for="video in videoList"
            :key="video.videoId"
            class="video-item"
            :class="{ active: selectedVideo?.videoId === video.videoId }"
            @click="selectVideo(video)"
          >
            <div class="video-item-title">{{ video.title }}</div>
            <div class="video-item-id">{{ video.videoId }}</div>
          </div>
          <div v-if="videoList.length === 0" class="placeholder">
            <p>暂无视频</p>
          </div>
        </div>
      </div>

      <div class="player-area">
        <div class="video-container">
          <div v-if="!isOnline" class="offline-banner">
            ⚠️ 离线模式 - 剩余 {{ remainingOfflineHours }} 小时播放权限
          </div>
          
          <div v-if="isLoading || isStreaming" class="loading">
            <div class="spinner"></div>
            <p v-if="isStreaming" style="margin-top: 12px; font-size: 0.9rem;">
              流式解密进度: {{ streamingProgress }}%
            </p>
          </div>
          
          <video
            v-else
            ref="videoElement"
            :src="videoUrl"
            @timeupdate="handleTimeUpdate"
            @loadedmetadata="handleLoadedMetadata"
            @play="isPlaying = true"
            @pause="isPlaying = false"
          ></video>
          
          <div v-if="!videoUrl && !isLoading && !isStreaming" class="placeholder">
            <div class="placeholder-icon">🎬</div>
            <p>选择左侧视频开始播放</p>
            <p style="font-size: 0.85rem; margin-top: 8px; color: #888;">
              流式解密 · 边解边播 · 内存优化
            </p>
          </div>
        </div>

        <div class="controls">
          <div class="progress-bar" @click="seekVideo">
            <div class="progress-fill" :style="{ width: progressPercent + '%' }"></div>
          </div>
          <div class="control-buttons">
            <div class="left-controls">
              <button class="btn" @click="togglePlay" :disabled="isStreaming">
                {{ isPlaying ? '⏸ 暂停' : '▶ 播放' }}
              </button>
              <span class="time-display">
                {{ formatTime(currentTime) }} / {{ formatTime(duration) }}
              </span>
            </div>
            <div class="right-controls">
              <div class="volume-control">
                <span>🔊</span>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.1"
                  :value="volume"
                  @input="setVolume"
                />
              </div>
              <button class="btn" @click="toggleDrmProtection">
                {{ isDrmProtected ? '🔒 DRM' : '🔓 DRM' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div v-if="showAuthModal" class="auth-overlay">
      <div class="auth-modal">
        <h2>设备授权</h2>
        <p style="text-align: center; margin-bottom: 20px; color: #aaa;">
          请先注册您的设备以获取播放权限
        </p>
        <div class="form-group">
          <label>设备名称</label>
          <input v-model="deviceName" type="text" placeholder="输入设备名称" />
        </div>
        <div class="device-info">
          <strong>设备指纹:</strong>
          <code>{{ deviceFingerprint }}</code>
          <strong style="margin-top: 8px; display: block;">操作系统:</strong>
          <code>{{ osName }}</code>
        </div>
        <div class="auth-actions">
          <button class="btn btn-primary" @click="registerDevice">
            注册设备
          </button>
        </div>
      </div>
    </div>

    <div v-if="showMigrationModal" class="auth-overlay" @click.self="showMigrationModal = false">
      <div class="auth-modal" style="width: 440px;">
        <h2>🔄 设备迁移</h2>
        <p style="text-align: center; margin-bottom: 20px; color: #aaa;">
          通过短信验证码将旧设备授权迁移到新设备
        </p>

        <div v-if="migrationStep === 'phone'">
          <div class="form-group">
            <label>旧设备指纹</label>
            <input v-model="migrationOldFingerprint" type="text" placeholder="输入旧设备指纹" />
          </div>
          <div class="form-group">
            <label>手机号</label>
            <input v-model="migrationPhoneNumber" type="tel" placeholder="输入绑定手机号" />
          </div>
          <div class="device-info">
            <strong>当前设备指纹:</strong>
            <code>{{ deviceFingerprint }}</code>
          </div>
          <div class="auth-actions">
            <button class="btn btn-primary" @click="requestMigrationCode" :disabled="migrationLoading">
              {{ migrationLoading ? '发送中...' : '获取验证码' }}
            </button>
          </div>
        </div>

        <div v-if="migrationStep === 'code'">
          <div class="form-group">
            <label>验证码</label>
            <input v-model="migrationCode" type="text" placeholder="输入6位验证码" maxlength="6" />
          </div>
          <p style="font-size: 0.85rem; color: #888; margin-bottom: 16px;">
            验证码已发送至 {{ migrationPhoneNumber }}
          </p>
          <div class="auth-actions">
            <button class="btn" @click="migrationStep = 'phone'">返回</button>
            <button class="btn btn-primary" @click="verifyMigration" :disabled="migrationLoading">
              {{ migrationLoading ? '验证中...' : '确认迁移' }}
            </button>
          </div>
        </div>

        <p v-if="migrationMessage" style="text-align: center; margin-top: 16px; font-size: 0.9rem;"
          :style="{ color: migrationMessage.includes('成功') ? '#4caf50' : '#f44336' }">
          {{ migrationMessage }}
        </p>
      </div>
    </div>
  </div>
</template>
