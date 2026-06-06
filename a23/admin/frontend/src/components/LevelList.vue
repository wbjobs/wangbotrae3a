<template>
  <div class="level-list">
    <h3>📋 关卡列表</h3>
    
    <div class="level-items">
      <div
        v-for="level in levelStore.levels"
        :key="level.id"
        class="level-item"
        :class="{ active: levelStore.currentLevel?.id === level.id }"
        @click="loadLevel(level.id)"
      >
        <div class="level-info">
          <h4>{{ level.name }}</h4>
          <p class="level-desc">{{ level.description || '无描述' }}</p>
          <p class="level-meta">
            🧱 {{ level.blocks.length }} 个积木
          </p>
        </div>
        <button
          class="delete-btn"
          @click.stop="deleteLevel(level.id)"
          title="删除关卡"
        >
          🗑️
        </button>
      </div>
      
      <div v-if="levelStore.levels.length === 0" class="empty-list">
        <p>暂无关卡，点击右上角"新建关卡"开始创建</p>
      </div>
    </div>
  </div>
</template>

<script setup>
import { useLevelStore } from '../stores/level';

const levelStore = useLevelStore();

async function loadLevel(id) {
  try {
    await levelStore.loadLevel(id);
  } catch (error) {
    alert('加载关卡失败');
  }
}

async function deleteLevel(id) {
  if (confirm('确定要删除这个关卡吗？此操作不可撤销。')) {
    try {
      await levelStore.deleteLevel(id);
    } catch (error) {
      alert('删除关卡失败');
    }
  }
}
</script>

<style scoped>
.level-list {
  padding: 20px;
}

.level-list h3 {
  font-size: 18px;
  color: #333;
  margin-bottom: 16px;
  padding-bottom: 12px;
  border-bottom: 2px solid #eee;
}

.level-items {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.level-item {
  background: white;
  border-radius: 8px;
  padding: 12px;
  cursor: pointer;
  transition: all 0.2s ease;
  border: 2px solid transparent;
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
}

.level-item:hover {
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
  transform: translateX(4px);
}

.level-item.active {
  border-color: #667eea;
  background: linear-gradient(135deg, rgba(102, 126, 234, 0.1) 0%, rgba(118, 75, 162, 0.1) 100%);
}

.level-info h4 {
  font-size: 16px;
  color: #333;
  margin-bottom: 4px;
}

.level-desc {
  font-size: 13px;
  color: #666;
  margin-bottom: 6px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 200px;
}

.level-meta {
  font-size: 12px;
  color: #999;
}

.delete-btn {
  background: #ffebee;
  border: none;
  border-radius: 4px;
  padding: 6px 10px;
  cursor: pointer;
  font-size: 14px;
  transition: all 0.2s ease;
}

.delete-btn:hover {
  background: #ef5350;
  color: white;
}

.empty-list {
  text-align: center;
  padding: 40px 20px;
  color: #999;
  font-size: 14px;
}
</style>
