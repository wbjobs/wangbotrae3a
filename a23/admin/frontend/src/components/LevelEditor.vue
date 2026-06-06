<template>
  <div class="level-editor">
    <div class="editor-header">
      <div class="level-info-input">
        <input
          v-model="levelStore.currentLevel.name"
          type="text"
          class="level-name-input"
          placeholder="关卡名称"
        />
        <input
          v-model="levelStore.currentLevel.description"
          type="text"
          class="level-desc-input"
          placeholder="关卡描述"
        />
      </div>
      <div class="world-settings">
        <div class="setting-item">
          <label>重力:</label>
          <input
            v-model.number="levelStore.currentLevel.gravity"
            type="number"
            class="setting-input"
            step="10"
            min="0"
          />
        </div>
        <div class="setting-item">
          <label>宽度:</label>
          <input
            v-model.number="levelStore.currentLevel.width"
            type="number"
            class="setting-input"
            step="100"
            min="500"
          />
        </div>
        <div class="setting-item">
          <label>高度:</label>
          <input
            v-model.number="levelStore.currentLevel.height"
            type="number"
            class="setting-input"
            step="100"
            min="300"
          />
        </div>
      </div>
      <div class="editor-actions">
        <span class="server-status" :class="{ online: serverOnline }">
          {{ serverOnline ? '🟢 服务器在线' : '🔴 服务器离线' }}
        </span>
        <button class="btn btn-secondary" @click="showImportModal = true">
          📥 导入 JSON
        </button>
        <button class="btn btn-secondary" @click="exportJson">
          📤 导出 JSON
        </button>
        <button class="btn btn-success" @click="applyToServer" :disabled="!serverOnline || applying">
          {{ applying ? '应用中...' : '🚀 应用到服务器' }}
        </button>
      </div>
    </div>

    <div class="editor-body">
      <div class="editor-toolbar">
        <BlockToolbar />
      </div>

      <div class="editor-canvas">
        <BlockCanvas />
      </div>

      <div class="editor-properties">
        <BlockProperties />
      </div>
    </div>

    <div v-if="showImportModal" class="modal-overlay" @click.self="showImportModal = false">
      <div class="modal">
        <h3>导入 JSON 配置</h3>
        <textarea
          v-model="importJsonText"
          placeholder="粘贴 JSON 配置内容..."
          rows="15"
        ></textarea>
        <div class="modal-actions">
          <button class="btn btn-secondary" @click="showImportModal = false">取消</button>
          <button class="btn btn-primary" @click="importJson">导入</button>
        </div>
      </div>
    </div>

    <div v-if="showApplySuccess" class="toast toast-success">
      ✅ 配置已成功应用到服务器！
    </div>
    <div v-if="showApplyError" class="toast toast-error">
      ❌ 应用失败：{{ applyErrorMsg }}
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { useLevelStore } from '../stores/level';
import { gameServerApi } from '../utils/api';
import BlockToolbar from './BlockToolbar.vue';
import BlockCanvas from './BlockCanvas.vue';
import BlockProperties from './BlockProperties.vue';

const levelStore = useLevelStore();
const showImportModal = ref(false);
const importJsonText = ref('');
const serverOnline = ref(false);
const applying = ref(false);
const showApplySuccess = ref(false);
const showApplyError = ref(false);
const applyErrorMsg = ref('');

async function checkServerStatus() {
  try {
    const status = await gameServerApi.getServerStatus();
    serverOnline.value = status.online;
  } catch {
    serverOnline.value = false;
  }
}

async function applyToServer() {
  if (!serverOnline.value || applying.value) return;
  
  applying.value = true;
  showApplySuccess.value = false;
  showApplyError.value = false;
  
  try {
    const level = levelStore.currentLevel;
    await gameServerApi.updateServerConfig({
      gravity: level.gravity,
      width: level.width,
      height: level.height
    });
    
    if (level.id) {
      await gameServerApi.reloadLevel(level.id);
    }
    
    showApplySuccess.value = true;
    setTimeout(() => {
      showApplySuccess.value = false;
    }, 3000);
  } catch (error) {
    applyErrorMsg.value = error.response?.data?.message || error.message;
    showApplyError.value = true;
    setTimeout(() => {
      showApplyError.value = false;
    }, 5000);
  } finally {
    applying.value = false;
  }
}

function exportJson() {
  const json = levelStore.exportLevelToJson();
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${levelStore.currentLevel.name || 'level'}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function importJson() {
  if (!importJsonText.value.trim()) {
    alert('请输入 JSON 内容');
    return;
  }
  
  const success = levelStore.importLevelFromJson(importJsonText.value);
  if (success) {
    alert('导入成功！');
    showImportModal.value = false;
    importJsonText.value = '';
  } else {
    alert('导入失败，请检查 JSON 格式是否正确');
  }
}

onMounted(() => {
  checkServerStatus();
  setInterval(checkServerStatus, 5000);
});
</script>

<style scoped>
.level-editor {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: rgba(255, 255, 255, 0.95);
  backdrop-filter: blur(10px);
}

.editor-header {
  padding: 16px 24px;
  background: white;
  border-bottom: 1px solid #eee;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 20px;
}

.level-info-input {
  display: flex;
  gap: 12px;
  flex: 1;
}

.level-name-input {
  font-size: 18px;
  font-weight: 600;
  padding: 10px 16px;
  border: 2px solid #eee;
  border-radius: 8px;
  flex: 1;
  max-width: 300px;
}

.level-desc-input {
  font-size: 14px;
  padding: 10px 16px;
  border: 2px solid #eee;
  border-radius: 8px;
  flex: 2;
}

.level-name-input:focus,
.level-desc-input:focus {
  border-color: #667eea;
}

.editor-actions {
  display: flex;
  gap: 12px;
}

.btn {
  padding: 10px 20px;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 500;
}

.btn-primary {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: white;
}

.btn-secondary {
  background: #f0f0f0;
  color: #333;
}

.editor-body {
  flex: 1;
  display: flex;
  overflow: hidden;
}

.editor-toolbar {
  width: 200px;
  background: #f8f9fa;
  border-right: 1px solid #eee;
  overflow-y: auto;
}

.editor-canvas {
  flex: 1;
  overflow: auto;
  background: #2c3e50;
  position: relative;
}

.editor-properties {
  width: 300px;
  background: white;
  border-left: 1px solid #eee;
  overflow-y: auto;
}

.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.modal {
  background: white;
  border-radius: 12px;
  padding: 24px;
  width: 600px;
  max-width: 90%;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.modal h3 {
  font-size: 20px;
  color: #333;
  margin-bottom: 8px;
}

.modal textarea {
  width: 100%;
  padding: 12px;
  border: 2px solid #eee;
  border-radius: 8px;
  font-family: monospace;
  font-size: 13px;
  resize: vertical;
}

.modal textarea:focus {
  border-color: #667eea;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
}

.world-settings {
  display: flex;
  gap: 20px;
  align-items: center;
  padding: 8px 16px;
  background: #f8f9fa;
  border-radius: 8px;
}

.setting-item {
  display: flex;
  align-items: center;
  gap: 8px;
}

.setting-item label {
  font-size: 13px;
  color: #666;
  font-weight: 500;
  white-space: nowrap;
}

.setting-input {
  width: 80px;
  padding: 6px 10px;
  border: 2px solid #e0e0e0;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 600;
  text-align: center;
}

.setting-input:focus {
  border-color: #667eea;
  outline: none;
}

.server-status {
  font-size: 13px;
  padding: 6px 12px;
  background: #f0f0f0;
  border-radius: 20px;
  color: #666;
}

.server-status.online {
  background: #e8f5e9;
  color: #2e7d32;
}

.btn-success {
  background: linear-gradient(135deg, #11998e 0%, #38ef7d 100%);
  color: white;
}

.btn-success:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.toast {
  position: fixed;
  top: 20px;
  right: 20px;
  padding: 14px 24px;
  border-radius: 8px;
  font-weight: 500;
  z-index: 2000;
  animation: slideIn 0.3s ease;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
}

.toast-success {
  background: #4caf50;
  color: white;
}

.toast-error {
  background: #f44336;
  color: white;
}

@keyframes slideIn {
  from {
    transform: translateX(100%);
    opacity: 0;
  }
  to {
    transform: translateX(0);
    opacity: 1;
  }
}
</style>
