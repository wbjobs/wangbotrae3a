import { create } from 'zustand';
import axios from 'axios';

const API_BASE = '/api';

export const useAppStore = create((set, get) => ({
  uploadedFiles: [],
  uploadedImages: [],
  jobId: null,
  taskId: null,
  taskStatus: null,
  taskProgress: 0,
  taskMessage: '',
  results: null,
  comparisonData: null,
  error: null,
  isUploading: false,
  isEstimating: false,

  currentViewIndex: 0,
  brushConstraints: [],

  setUploadedFiles: (files) => {
    const imageUrls = files.map(f => URL.createObjectURL(f));
    set({ uploadedFiles: files, uploadedImages: imageUrls });
  },
  setJobId: (jobId) => set({ jobId }),
  setTaskId: (taskId) => set({ taskId }),
  setError: (error) => set({ error }),
  setCurrentViewIndex: (index) => set({ currentViewIndex: index }),
  addBrushConstraint: (constraint) => set(state => ({
    brushConstraints: [...state.brushConstraints, constraint]
  })),
  clearBrushConstraints: () => set({ brushConstraints: [] }),
  submitConstraints: async (jobId, constraints) => {
    try {
      const response = await axios.post(`${API_BASE}/constraint/${jobId}`, constraints);
      set({ brushConstraints: constraints });
      return response.data;
    } catch (error) {
      set({ error: error.response?.data?.detail || '提交约束失败' });
      throw error;
    }
  },

  uploadImages: async (files) => {
    set({ isUploading: true, error: null });
    try {
      const formData = new FormData();
      files.forEach((file, index) => {
        formData.append('files', file, file.name);
      });

      const response = await axios.post(`${API_BASE}/upload`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      set({
        jobId: response.data.job_id,
        uploadedFiles: files,
        isUploading: false
      });

      return response.data;
    } catch (error) {
      set({
        error: error.response?.data?.detail || '上传失败',
        isUploading: false
      });
      throw error;
    }
  },

  startEstimation: async (params = {}) => {
    const { jobId } = get();
    if (!jobId) {
      throw new Error('请先上传图片');
    }

    set({ isEstimating: true, error: null });
    try {
      const formData = new FormData();
      formData.append('job_id', jobId);
      formData.append('brdf_type', params.brdf_type || 'ggx');
      formData.append('num_iterations', params.num_iterations || 500);
      formData.append('learning_rate', params.learning_rate || 0.01);
      formData.append('optimize_lights', params.optimize_lights || true);
      formData.append('use_multimaterial', params.use_multimaterial || false);
      formData.append('num_materials', params.num_materials || 3);
      formData.append('use_clustering', params.use_clustering !== false);
      formData.append('use_multiscale', params.use_multiscale !== false);

      const exportFormats = params.export_formats || ['materialx', 'json'];
      exportFormats.forEach(f => formData.append('export_formats', f));

      const response = await axios.post(`${API_BASE}/estimate`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      set({
        taskId: response.data.task_id,
        taskStatus: 'started',
        isEstimating: false
      });

      return response.data;
    } catch (error) {
      set({
        error: error.response?.data?.detail || '启动任务失败',
        isEstimating: false
      });
      throw error;
    }
  },

  fetchTaskStatus: async (taskId) => {
    try {
      const response = await axios.get(`${API_BASE}/status/${taskId}`);
      const data = response.data;

      set({
        taskStatus: data.status,
        taskProgress: data.progress,
        taskMessage: data.message
      });

      if (data.status === 'completed' && data.result) {
        set({ results: data.result });
        await get().fetchComparisonData(taskId);
      }

      return data;
    } catch (error) {
      set({ error: '获取任务状态失败' });
      throw error;
    }
  },

  fetchResults: async (taskId) => {
    try {
      const response = await axios.get(`${API_BASE}/results/${taskId}`);
      set({ results: response.data });
      return response.data;
    } catch (error) {
      set({ error: '获取结果失败' });
      throw error;
    }
  },

  fetchComparisonData: async (taskId) => {
    try {
      const response = await axios.get(`${API_BASE}/compare/${taskId}`);
      set({ comparisonData: response.data });
      return response.data;
    } catch (error) {
      set({ error: '获取对比数据失败' });
      throw error;
    }
  },

  fetchTasks: async (limit = 10) => {
    try {
      const response = await axios.get(`${API_BASE}/tasks`, { params: { limit } });
      return response.data;
    } catch (error) {
      set({ error: '获取任务列表失败' });
      throw error;
    }
  },

  reset: () => set({
    uploadedFiles: [],
    jobId: null,
    taskId: null,
    taskStatus: null,
    taskProgress: 0,
    taskMessage: '',
    results: null,
    comparisonData: null,
    error: null
  })
}));
