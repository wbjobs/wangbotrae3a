<template>
  <div class="block-properties">
    <h3>⚙️ 积木属性</h3>

    <div v-if="!levelStore.selectedBlock" class="empty-properties">
      <div class="empty-icon">📝</div>
      <p>选择一个积木以编辑属性</p>
    </div>

    <div v-else class="properties-form">
      <div class="property-group">
        <label>积木类型</label>
        <select v-model="localBlock.type" @change="updateProperty('type', localBlock.type)">
          <option value="box">方块 (box)</option>
          <option value="circle">圆形 (circle)</option>
          <option value="triangle">三角形 (triangle)</option>
          <option value="platform">平台 (platform)</option>
          <option value="ramp">斜坡 (ramp)</option>
        </select>
      </div>

      <div class="property-group">
        <label>颜色</label>
        <div class="color-input-wrapper">
          <input
            type="color"
            v-model="localBlock.color"
            @change="updateProperty('color', localBlock.color)"
            class="color-picker"
          />
          <input
            type="text"
            v-model="localBlock.color"
            @change="updateProperty('color', localBlock.color)"
            class="color-text"
          />
        </div>
      </div>

      <div class="property-row">
        <div class="property-group">
          <label>X 位置</label>
          <input
            type="number"
            :value="localBlock.x"
            @input="updateProperty('x', parseFloat($event.target.value) || 0)"
          />
        </div>
        <div class="property-group">
          <label>Y 位置</label>
          <input
            type="number"
            :value="localBlock.y"
            @input="updateProperty('y', parseFloat($event.target.value) || 0)"
          />
        </div>
      </div>

      <div class="property-group">
        <label>旋转角度 (°)</label>
        <input
          type="range"
          min="0"
          max="360"
          :value="localBlock.rotation"
          @input="updateProperty('rotation', parseInt($event.target.value))"
          class="slider"
        />
        <span class="slider-value">{{ localBlock.rotation }}°</span>
      </div>

      <div class="property-row">
        <div class="property-group">
          <label>宽度</label>
          <input
            type="number"
            min="10"
            max="500"
            :value="localBlock.width"
            @input="updateProperty('width', parseInt($event.target.value) || 50)"
          />
        </div>
        <div class="property-group">
          <label>高度</label>
          <input
            type="number"
            min="10"
            max="500"
            :value="localBlock.height"
            @input="updateProperty('height', parseInt($event.target.value) || 50)"
          />
        </div>
      </div>

      <div class="property-group">
        <label>质量</label>
        <input
          type="range"
          min="0.1"
          max="10"
          step="0.1"
          :value="localBlock.mass"
          @input="updateProperty('mass', parseFloat($event.target.value))"
          class="slider"
        />
        <span class="slider-value">{{ localBlock.mass.toFixed(1) }}</span>
      </div>

      <div class="property-group checkbox-group">
        <label class="checkbox-label">
          <input
            type="checkbox"
            :checked="localBlock.isStatic"
            @change="updateProperty('isStatic', $event.target.checked)"
          />
          <span class="checkbox-custom"></span>
          静态物体 (不受物理影响)
        </label>
      </div>

      <div class="property-actions">
        <button class="btn btn-danger" @click="deleteBlock">
          🗑️ 删除此积木
        </button>
        <button class="btn btn-secondary" @click="duplicateBlock">
          📋 复制积木
        </button>
      </div>
    </div>

    <div v-if="levelStore.currentLevel" class="level-summary">
      <h4>📊 关卡统计</h4>
      <div class="summary-item">
        <span>积木总数:</span>
        <strong>{{ levelStore.currentLevel.blocks.length }}</strong>
      </div>
      <div class="summary-item">
        <span>静态物体:</span>
        <strong>{{ staticBlockCount }}</strong>
      </div>
      <div class="summary-item">
        <span>动态物体:</span>
        <strong>{{ dynamicBlockCount }}</strong>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, reactive } from 'vue';
import { useLevelStore } from '../stores/level';

const levelStore = useLevelStore();

const localBlock = reactive({
  id: null,
  type: 'box',
  x: 0,
  y: 0,
  rotation: 0,
  width: 50,
  height: 50,
  mass: 1,
  isStatic: false,
  color: '#4CAF50'
});

const staticBlockCount = computed(() => {
  return levelStore.currentLevel?.blocks.filter(b => b.isStatic).length || 0;
});

const dynamicBlockCount = computed(() => {
  return levelStore.currentLevel?.blocks.filter(b => !b.isStatic).length || 0;
});

watch(
  () => levelStore.selectedBlock,
  (newBlock) => {
    if (newBlock) {
      Object.assign(localBlock, newBlock);
    }
  },
  { immediate: true, deep: true }
);

function updateProperty(key, value) {
  if (!levelStore.selectedBlockId) return;
  levelStore.updateBlock(levelStore.selectedBlockId, { [key]: value });
  localBlock[key] = value;
}

function deleteBlock() {
  if (confirm('确定要删除这个积木吗？')) {
    levelStore.deleteBlock(levelStore.selectedBlockId);
  }
}

function duplicateBlock() {
  if (!levelStore.selectedBlock) return;
  
  const original = levelStore.selectedBlock;
  levelStore.addBlock({
    type: original.type,
    x: original.x + 30,
    y: original.y + 30,
    rotation: original.rotation,
    width: original.width,
    height: original.height,
    mass: original.mass,
    isStatic: original.isStatic,
    color: original.color
  });
}
</script>

<style scoped>
.block-properties {
  padding: 20px;
}

.block-properties h3 {
  font-size: 16px;
  color: #333;
  margin-bottom: 20px;
  padding-bottom: 12px;
  border-bottom: 2px solid #eee;
}

.empty-properties {
  text-align: center;
  padding: 40px 20px;
  color: #999;
}

.empty-icon {
  font-size: 48px;
  margin-bottom: 12px;
}

.empty-properties p {
  font-size: 14px;
}

.properties-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.property-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.property-group label {
  font-size: 13px;
  font-weight: 500;
  color: #555;
}

.property-group input,
.property-group select {
  padding: 10px 12px;
  border: 1px solid #ddd;
  border-radius: 6px;
  font-size: 14px;
}

.property-group input:focus,
.property-group select:focus {
  border-color: #667eea;
}

.property-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.color-input-wrapper {
  display: flex;
  gap: 8px;
}

.color-picker {
  width: 50px;
  height: 40px;
  padding: 2px !important;
  cursor: pointer;
}

.color-text {
  flex: 1;
}

.slider {
  width: 100%;
  margin-top: 4px;
}

.slider-value {
  text-align: center;
  font-size: 13px;
  color: #666;
  margin-top: -4px;
}

.checkbox-group {
  flex-direction: row;
  align-items: center;
  gap: 10px;
}

.checkbox-label {
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
  font-size: 14px;
  color: #333;
}

.checkbox-label input[type="checkbox"] {
  display: none;
}

.checkbox-custom {
  width: 20px;
  height: 20px;
  border: 2px solid #ddd;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s ease;
}

.checkbox-label input[type="checkbox"]:checked + .checkbox-custom {
  background: #667eea;
  border-color: #667eea;
}

.checkbox-label input[type="checkbox"]:checked + .checkbox-custom::after {
  content: '✓';
  color: white;
  font-size: 14px;
  font-weight: bold;
}

.property-actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 12px;
  padding-top: 16px;
  border-top: 1px solid #eee;
}

.btn {
  padding: 12px;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 500;
}

.btn-danger {
  background: #ffebee;
  color: #c62828;
  border: 1px solid #ef9a9a;
}

.btn-danger:hover {
  background: #c62828;
  color: white;
}

.btn-secondary {
  background: #f5f5f5;
  color: #333;
}

.btn-secondary:hover {
  background: #e0e0e0;
}

.level-summary {
  margin-top: 24px;
  padding-top: 20px;
  border-top: 2px solid #eee;
}

.level-summary h4 {
  font-size: 14px;
  color: #666;
  margin-bottom: 12px;
}

.summary-item {
  display: flex;
  justify-content: space-between;
  padding: 8px 0;
  font-size: 13px;
  border-bottom: 1px solid #f0f0f0;
}

.summary-item span {
  color: #666;
}

.summary-item strong {
  color: #333;
}
</style>
