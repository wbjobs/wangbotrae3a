import { app, BrowserWindow } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';
import { setupChatIPC } from './ipc/chat.js';
import { setupKnowledgeIPC } from './ipc/knowledge.js';
import { setupModelIPC } from './ipc/model.js';
import { cudaInference } from './ffi/cudaInference.js';
import { pythonBridge } from './services/pythonBridge.js';
import type { GPUStatus } from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow: BrowserWindow | null = null;
let gpuStatusPollInterval: NodeJS.Timeout | null = null;
let modelWarmupInProgress = false;
const GPU_STATUS_POLL_INTERVAL = 2000; // 2秒轮询一次

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;

interface WarmupConfig {
  autoWarmup: boolean;
  defaultModelId: string | null;
}

const warmupConfig: WarmupConfig = {
  autoWarmup: true,
  defaultModelId: null
};

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 768,
    titleBarStyle: 'default',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    },
    backgroundColor: '#1D2129'
  });

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  setupChatIPC(mainWindow);
  setupKnowledgeIPC(mainWindow);
  setupModelIPC();

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function startGPUStatusPolling(): void {
  if (gpuStatusPollInterval) {
    return;
  }

  console.log('[GPU] Starting GPU status polling');
  
  gpuStatusPollInterval = setInterval(() => {
    if (!mainWindow) return;
    
    try {
      const status = cudaInference.getGPUStatus();
      mainWindow.webContents.send('model:gpuStatus', status);
    } catch (err) {
      console.error('[GPU] Failed to get GPU status:', err);
    }
  }, GPU_STATUS_POLL_INTERVAL);
}

function stopGPUStatusPolling(): void {
  if (gpuStatusPollInterval) {
    clearInterval(gpuStatusPollInterval);
    gpuStatusPollInterval = null;
    console.log('[GPU] Stopped GPU status polling');
  }
}

async function warmupModel(modelId?: string): Promise<boolean> {
  if (modelWarmupInProgress) {
    console.log('[Warmup] Warmup already in progress');
    return false;
  }

  modelWarmupInProgress = true;

  try {
    console.log('[Warmup] Starting model warmup...');
    
    if (mainWindow) {
      mainWindow.webContents.send('model:warmupStatus', {
        status: 'starting',
        progress: 0,
        message: '正在初始化推理引擎...'
      });
    }

    await cudaInference.initialize();

    if (mainWindow) {
      mainWindow.webContents.send('model:warmupStatus', {
        status: 'loading',
        progress: 20,
        message: '正在加载模型到显存...'
      });
    }

    const models = await cudaInference.getModelList();
    const targetModelId = modelId || warmupConfig.defaultModelId || models[0]?.id;
    
    if (!targetModelId) {
      throw new Error('No model available for warmup');
    }

    const targetModel = models.find(m => m.id === targetModelId);
    if (!targetModel) {
      throw new Error(`Model ${targetModelId} not found`);
    }

    console.log(`[Warmup] Loading model: ${targetModel.name}`);

    let loadProgress = 20;
    const progressInterval = setInterval(() => {
      loadProgress = Math.min(loadProgress + 5, 90);
      if (mainWindow) {
        mainWindow.webContents.send('model:warmupStatus', {
          status: 'loading',
          progress: loadProgress,
          message: `正在加载模型到显存... ${loadProgress}%`
        });
      }
    }, 500);

    const loaded = await cudaInference.loadModel(targetModel.path);
    
    clearInterval(progressInterval);

    if (!loaded) {
      throw new Error('Failed to load model');
    }

    if (mainWindow) {
      mainWindow.webContents.send('model:warmupStatus', {
        status: 'verifying',
        progress: 95,
        message: '正在验证模型...'
      });
    }

    await new Promise(resolve => setTimeout(resolve, 1000));

    const gpuStatus = cudaInference.getGPUStatus();

    if (mainWindow) {
      mainWindow.webContents.send('model:warmupStatus', {
        status: 'completed',
        progress: 100,
        message: '模型预热完成',
        modelId: targetModelId,
        modelName: targetModel.name,
        gpuStatus
      });
    }

    console.log('[Warmup] Model warmup completed successfully');
    return true;

  } catch (err) {
    console.error('[Warmup] Model warmup failed:', err);
    
    if (mainWindow) {
      mainWindow.webContents.send('model:warmupStatus', {
        status: 'error',
        progress: 0,
        message: err instanceof Error ? err.message : '未知错误'
      });
    }
    
    return false;

  } finally {
    modelWarmupInProgress = false;
  }
}

function setupModelWarmupIPC(mainWindow: BrowserWindow): void {
  const { ipcMain } = require('electron');

  ipcMain.handle('model:warmup', async (_, modelId?: string) => {
    return await warmupModel(modelId);
  });

  ipcMain.handle('model:getWarmupStatus', () => {
    return {
      inProgress: modelWarmupInProgress,
      config: warmupConfig
    };
  });

  ipcMain.handle('model:setWarmupConfig', (_, config: Partial<WarmupConfig>) => {
    Object.assign(warmupConfig, config);
    return warmupConfig;
  });

  ipcMain.handle('model:getDetailedGPUStatus', () => {
    const status = cudaInference.getGPUStatus();
    const gpuCount = cudaInference.getGPUCount();
    return {
      ...status,
      gpuCount,
      modelLoaded: cudaInference['currentModel'] !== null,
      timestamp: Date.now()
    };
  });
}

app.whenReady().then(async () => {
  try {
    await cudaInference.initialize();
  } catch (err) {
    console.error('Failed to initialize CUDA inference:', err);
  }

  try {
    await pythonBridge.start();
  } catch (err) {
    console.warn('Python RAG service not available, running without RAG:', err);
  }

  createWindow();

  if (mainWindow) {
    setupModelWarmupIPC(mainWindow);
  }

  startGPUStatusPolling();

  if (warmupConfig.autoWarmup) {
    setTimeout(() => {
      warmupModel();
    }, 3000);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  stopGPUStatusPolling();
  pythonBridge.stop();
  cudaInference.cancelAllInferences();
  
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  stopGPUStatusPolling();
  cudaInference.cancelAllInferences();
});
