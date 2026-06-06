<template>
  <div class="block-toolbar">
    <h3>🧱 添加积木</h3>
    
    <div class="block-types">
      <button
        v-for="blockType in blockTypes"
        :key="blockType.type"
        class="block-type-btn"
        :class="{ active: selectedType === blockType.type }"
        @click="addBlock(blockType.type)"
      >
        <div class="block-preview" :style="{ background: blockType.color }">
          {{ blockType.icon }}
        </div>
        <span>{{ blockType.name }}</span>
      </button>
    </div>

    <div class="toolbar-section">
      <h4>快捷操作</h4>
      <div class="action-buttons">
        <button class="action-btn" @click="deleteSelectedBlock" :disabled="!levelStore.selectedBlockId">
          🗑️ 删除选中
        </button>
        <button class="action-btn" @click="clearAllBlocks" :disabled="levelStore.currentLevel.blocks.length === 0">
          🧹 清空所有
        </button>
      </div>
    </div>

    <div class="toolbar-section">
      <h4>积木列表</h4>
      <div class="blockList">
        <div
          v-for="block in levelStore.currentLevel.blocks"
          :key="block.id"
          class="blockList-item"
          :class="{ active: levelStore.selectedBlockId === block.id }"
          @click="levelStore.selectBlock(block.id)"
        >
          <div class="block-color" :style="{ background: block.color }"></div>
          <span>{{ block.type }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useLevelStore } from '../stores/level';

const levelStore = useLevelStore();
const selectedType = ref(null);

const blockTypes = [
  { type: 'box', name: '方块', icon: '⬜', color: '#4CAF50' },
  { type: 'circle', name: '圆形', icon: '⚪', color: '#2196F3' },
  { type: 'triangle', name: '三角形', icon: '🔺', color: '#FF9800' },
  { type: 'platform', name: '平台', icon: '▬', color: '#9C27B0' },
  { type: 'ramp', name: '斜坡', icon: '📐', color: '#F44336' }
];

function addBlock(type) {
  selectedType.value = type;
  levelStore.addBlock({
    type,
    x: 200,
    y: 200
  });
}

function deleteSelectedBlock() {
  if (levelStore.selectedBlockId) {
    levelStore.deleteBlock(levelStore.selectedBlockId);
  }
}

function clearAllBlocks() {
  if (confirm('确定要清空所有积木吗？')) {
    levelStore.currentLevel.blocks = [];
    levelStore.clearSelection();
  }
}
</script>

<style scoped>
.block-toolbar {
  padding: 16px;
}

.block-toolbar h3 {
  font-size: 16px;
  color: #333;
  margin-bottom: 16px;
}

.block-types {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-bottom: 20px;
}

.block-type-btn {
  background: white;
  border: 2px solid #eee;
  border-radius: 8px;
  padding: 12px 8px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  transition: all 0.2s ease;
}

.block-type-btn:hover {
  border-color: #667eea;
  background: #f0f4ff;
}

.block-type-btn.active {
  border-color: #667eea;
  background: linear-gradient(135deg, rgba(102, 126, 234, 0.1) 0%, rgba(118, 75, 162, 0.1) 100%);
}

.block-preview {
  width: 40px;
  height: 40px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  color: white;
}

.block-type-btn span {
  font-size: 12px;
  color: #333;
}

.toolbar-section {
  margin-bottom: 20px;
  padding-top: 16px;
  border-top: 1px solid #eee;
}

.toolbar-section h4 {
  font-size: 14px;
  color: #666;
  margin-bottom: 12px;
}

.action-buttons {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.action-btn {
  padding: 10px;
  background: white;
  border: 1px solid #ddd;
  border-radius: 6px;
  font-size: 13px;
  color: #333;
  cursor: pointer;
  transition: all 0.2s ease;
}

.action-btn:hover:not(:disabled) {
  background: #f5f5f5;
  border-color: #667eea;
}

.action-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.blockList {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 200px;
  overflow-y: auto;
}

.blockList-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  background: white;
  border: 1px solid #eee;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.blockList-item:hover {
  background: #f5f5f5;
}

.blockList-item.active {
  border-color: #667eea;
  background: linear-gradient(135deg, rgba(102, 126, 234, 0.1) 0%, rgba(118, 75, 162, 0.1) 100%);
}

.block-color {
  width: 16px;
  height: 16px;
  border-radius: 3px;
}

.blockList-item span {
  font-size: 13px;
  color: #333;
}
</style>
