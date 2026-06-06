import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
  timeout: 10000
});

const gameServerApi = axios.create({
  baseURL: 'http://localhost:8080/api',
  timeout: 5000
});

export const levelApi = {
  getAllLevels() {
    return api.get('/levels');
  },

  getLevelById(id) {
    return api.get(`/levels/${id}`);
  },

  createLevel(levelData) {
    return api.post('/levels', levelData);
  },

  updateLevel(id, levelData) {
    return api.put(`/levels/${id}`, levelData);
  },

  deleteLevel(id) {
    return api.delete(`/levels/${id}`);
  }
};

export const gameServerApi = {
  getServerConfig() {
    return gameServerApi.get('/config');
  },

  updateServerConfig(config) {
    return gameServerApi.post('/config', config);
  },

  reloadLevel(levelId) {
    return gameServerApi.post('/level/reload', { levelId });
  },

  getServerStatus() {
    return gameServerApi.get('/config').then(() => ({ online: true })).catch(() => ({ online: false }));
  }
};

export default api;
