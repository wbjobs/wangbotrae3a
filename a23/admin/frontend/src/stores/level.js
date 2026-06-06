import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { levelApi } from '../utils/api';

export const useLevelStore = defineStore('level', () => {
  const levels = ref([]);
  const currentLevel = ref(null);
  const selectedBlockId = ref(null);
  const isLoading = ref(false);

  const selectedBlock = computed(() => {
    if (!currentLevel.value || !selectedBlockId.value) return null;
    return currentLevel.value.blocks.find(b => b.id === selectedBlockId.value);
  });

  async function fetchAllLevels() {
    isLoading.value = true;
    try {
      const response = await levelApi.getAllLevels();
      levels.value = response.data.data;
    } catch (error) {
      console.error('获取关卡列表失败:', error);
      throw error;
    } finally {
      isLoading.value = false;
    }
  }

  async function loadLevel(id) {
    isLoading.value = true;
    try {
      const response = await levelApi.getLevelById(id);
      currentLevel.value = response.data.data;
      selectedBlockId.value = null;
    } catch (error) {
      console.error('加载关卡失败:', error);
      throw error;
    } finally {
      isLoading.value = false;
    }
  }

  function createNewLevel() {
    currentLevel.value = {
      id: null,
      name: '新关卡',
      description: '',
      gravity: 980,
      width: 1200,
      height: 800,
      blocks: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    selectedBlockId.value = null;
  }

  async function saveCurrentLevel() {
    if (!currentLevel.value) return null;
    
    isLoading.value = true;
    try {
      const levelData = {
        name: currentLevel.value.name,
        description: currentLevel.value.description,
        gravity: currentLevel.value.gravity,
        width: currentLevel.value.width,
        height: currentLevel.value.height,
        blocks: currentLevel.value.blocks
      };

      let response;
      if (currentLevel.value.id) {
        response = await levelApi.updateLevel(currentLevel.value.id, levelData);
      } else {
        response = await levelApi.createLevel(levelData);
      }
      
      currentLevel.value = response.data.data;
      await fetchAllLevels();
      return response.data.data;
    } catch (error) {
      console.error('保存关卡失败:', error);
      throw error;
    } finally {
      isLoading.value = false;
    }
  }

  async function deleteLevel(id) {
    isLoading.value = true;
    try {
      await levelApi.deleteLevel(id);
      if (currentLevel.value && currentLevel.value.id === id) {
        currentLevel.value = null;
        selectedBlockId.value = null;
      }
      await fetchAllLevels();
    } catch (error) {
      console.error('删除关卡失败:', error);
      throw error;
    } finally {
      isLoading.value = false;
    }
  }

  function addBlock(blockData) {
    if (!currentLevel.value) return;
    
    const newBlock = {
      id: `block-${Date.now()}`,
      type: blockData.type || 'box',
      x: blockData.x || 0,
      y: blockData.y || 0,
      rotation: blockData.rotation || 0,
      width: blockData.width || 50,
      height: blockData.height || 50,
      mass: blockData.mass || 1,
      isStatic: blockData.isStatic || false,
      color: blockData.color || getRandomColor()
    };
    
    currentLevel.value.blocks.push(newBlock);
    selectedBlockId.value = newBlock.id;
  }

  function updateBlock(blockId, updates) {
    if (!currentLevel.value) return;
    
    const block = currentLevel.value.blocks.find(b => b.id === blockId);
    if (block) {
      Object.assign(block, updates);
    }
  }

  function deleteBlock(blockId) {
    if (!currentLevel.value) return;
    
    const index = currentLevel.value.blocks.findIndex(b => b.id === blockId);
    if (index !== -1) {
      currentLevel.value.blocks.splice(index, 1);
      if (selectedBlockId.value === blockId) {
        selectedBlockId.value = null;
      }
    }
  }

  function selectBlock(blockId) {
    selectedBlockId.value = blockId;
  }

  function clearSelection() {
    selectedBlockId.value = null;
  }

  function exportLevelToJson() {
    if (!currentLevel.value) return '';
    return JSON.stringify(currentLevel.value, null, 2);
  }

  function importLevelFromJson(jsonString) {
    try {
      const data = JSON.parse(jsonString);
      currentLevel.value = {
        ...data,
        gravity: data.gravity || 980,
        width: data.width || 1200,
        height: data.height || 800,
        id: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      selectedBlockId.value = null;
      return true;
    } catch (error) {
      console.error('导入 JSON 失败:', error);
      return false;
    }
  }

  function getRandomColor() {
    const colors = ['#4CAF50', '#2196F3', '#FF9800', '#F44336', '#9C27B0', '#00BCD4', '#E91E63', '#3F51B5'];
    return colors[Math.floor(Math.random() * colors.length)];
  }

  return {
    levels,
    currentLevel,
    selectedBlockId,
    selectedBlock,
    isLoading,
    fetchAllLevels,
    loadLevel,
    createNewLevel,
    saveCurrentLevel,
    deleteLevel,
    addBlock,
    updateBlock,
    deleteBlock,
    selectBlock,
    clearSelection,
    exportLevelToJson,
    importLevelFromJson
  };
});
