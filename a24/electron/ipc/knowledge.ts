import { ipcMain, dialog } from 'electron';
import { pythonBridge } from '../services/pythonBridge.js';

export function setupKnowledgeIPC(mainWindow: any): void {
  ipcMain.handle('knowledge:getDocuments', () => {
    return pythonBridge.getDocuments();
  });

  ipcMain.handle('knowledge:uploadDocument', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: [
        { name: '文档', extensions: ['pdf', 'docx', 'txt', 'md'] },
        { name: '所有文件', extensions: ['*'] }
      ]
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    const filePath = result.filePaths[0];
    return pythonBridge.uploadDocument(filePath, (status) => {
      mainWindow.webContents.send('knowledge:uploadStatus', status);
    });
  });

  ipcMain.handle('knowledge:deleteDocument', (_, docId: string) => {
    return pythonBridge.deleteDocument(docId);
  });

  ipcMain.handle('knowledge:search', (_, query: string, topK: number = 5) => {
    return pythonBridge.searchKnowledge(query, topK);
  });
}
