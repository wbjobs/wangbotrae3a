<template>
  <div class="app-container">
    <header class="app-header">
      <h1>🎮 关卡配置管理后台</h1>
      <div class="header-actions">
        <button v-if="levelStore.currentLevel" class="btn btn-primary" @click="saveLevel">
          💾 保存关卡
        </button>
        <button class="btn btn-secondary" @click="levelStore.createNewLevel">
          ➕ 新建关卡
        </button>
      </div>
    </header>

    <main class="main-content">
      <aside class="sidebar">
        <LevelList />
      </aside>

      <section class="editor-area">
        <LevelEditor v-if="levelStore.currentLevel" />
        <div v-else class="empty-state">
          <div class="empty-icon">🏗️</div>
          <h2>选择或创建一个关卡</h2>
          <p>从左侧列表选择一个关卡，或点击"新建关卡"开始创建</p>
        </div>
      </section>
    </main>
  </div>
</template>

<script setup>
import { onMounted } from 'vue';
import { useLevelStore } from './stores/level';
import LevelList from './components/LevelList.vue';
import LevelEditor from './components/LevelEditor.vue';

const levelStore = useLevelStore();

onMounted(async () => {
  await levelStore.fetchAllLevels();
});

async function saveLevel() {
  try {
    await levelStore.saveCurrentLevel();
    alert('关卡保存成功！');
  } catch (error) {
    alert('保存失败，请重试');
  }
}
</script>

<style scoped>
.app-container {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
}

.app-header {
  background: rgba(255, 255, 255, 0.95);
  backdrop-filter: blur(10px);
  padding: 16px 32px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  box-shadow: 0 2px 20px rgba(0, 0, 0, 0.1);
}

.app-header h1 {
  font-size: 24px;
  color: #333;
}

.header-actions {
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

.main-content {
  display: flex;
  flex: 1;
  overflow: hidden;
}

.sidebar {
  width: 300px;
  background: rgba(255, 255, 255, 0.9);
  backdrop-filter: blur(10px);
  border-right: 1px solid rgba(0, 0, 0, 0.1);
  overflow-y: auto;
}

.editor-area {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.empty-state {
  text-align: center;
  color: white;
  padding: 40px;
}

.empty-icon {
  font-size: 80px;
  margin-bottom: 20px;
}

.empty-state h2 {
  font-size: 28px;
  margin-bottom: 12px;
}

.empty-state p {
  font-size: 16px;
  opacity: 0.9;
}
</style>
