import { ipcMain } from 'electron';
import { cudaInference } from '../ffi/cudaInference.js';

export function setupModelIPC(): void {
  ipcMain.handle('model:getList', async () => {
    return cudaInference.getModelList();
  });

  ipcMain.handle('model:load', async (_, modelId: string) => {
    const models = await cudaInference.getModelList();
    const model = (await models).find((m: any) => m.id === modelId);
    if (model) {
      return cudaInference.loadModel(model.path);
    }
    return false;
  });

  ipcMain.handle('model:unload', async () => {
    await cudaInference.unloadModel();
    return true;
  });

  ipcMain.handle('model:getGPUStatus', () => {
    return cudaInference.getGPUStatus();
  });

  ipcMain.handle('model:getGPUCount', () => {
    return cudaInference.getGPUCount();
  });
}
