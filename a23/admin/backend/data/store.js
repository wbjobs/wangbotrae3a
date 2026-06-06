const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const DATA_DIR = path.join(__dirname, '..', 'data');
const LEVELS_FILE = path.join(DATA_DIR, 'levels.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

if (!fs.existsSync(LEVELS_FILE)) {
  fs.writeFileSync(LEVELS_FILE, JSON.stringify([], null, 2));
}

function readLevels() {
  try {
    const data = fs.readFileSync(LEVELS_FILE, 'utf8');
    return JSON.parse(data);
  } catch (err) {
    console.error('读取关卡数据失败:', err);
    return [];
  }
}

function writeLevels(levels) {
  try {
    fs.writeFileSync(LEVELS_FILE, JSON.stringify(levels, null, 2));
    return true;
  } catch (err) {
    console.error('写入关卡数据失败:', err);
    return false;
  }
}

function getAllLevels() {
  return readLevels();
}

function getLevelById(id) {
  const levels = readLevels();
  return levels.find(level => level.id === id) || null;
}

function sanitizeLevel(level) {
  return {
    id: level.id,
    name: level.name || '未命名关卡',
    description: level.description || '',
    gravity: level.gravity || 980,
    width: level.width || 1200,
    height: level.height || 800,
    blocks: level.blocks || [],
    createdAt: level.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function createLevel(levelData) {
  const levels = readLevels();
  const newLevel = sanitizeLevel({
    id: uuidv4(),
    ...levelData
  });
  levels.push(newLevel);
  writeLevels(levels);
  return newLevel;
}

function updateLevel(id, levelData) {
  const levels = readLevels();
  const index = levels.findIndex(level => level.id === id);
  
  if (index === -1) return null;
  
  levels[index] = sanitizeLevel({
    ...levels[index],
    ...levelData,
    id: levels[index].id,
    createdAt: levels[index].createdAt
  });
  
  writeLevels(levels);
  return levels[index];
}

function deleteLevel(id) {
  const levels = readLevels();
  const index = levels.findIndex(level => level.id === id);
  
  if (index === -1) return false;
  
  levels.splice(index, 1);
  writeLevels(levels);
  return true;
}

module.exports = {
  getAllLevels,
  getLevelById,
  createLevel,
  updateLevel,
  deleteLevel
};
