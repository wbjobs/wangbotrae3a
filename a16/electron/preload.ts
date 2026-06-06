import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  selectFile: () => ipcRenderer.invoke('select-file'),
  extractSchema: (filePath: string) => ipcRenderer.invoke('extract-schema', filePath),
  diffSchemas: (sourcePath: string, targetPath: string) => ipcRenderer.invoke('diff-schemas', sourcePath, targetPath),
  generateMigration: (diff: any) => ipcRenderer.invoke('generate-migration', diff),
  saveMigration: (sql: string) => ipcRenderer.invoke('save-migration', sql),
  getMigrationHistory: (filePath: string) => ipcRenderer.invoke('get-migration-history', filePath),
  generateRollbackScripts: (diff: any, scripts: any) => ipcRenderer.invoke('generate-rollback-scripts', diff, scripts),
  applyMigrations: (targetPath: string, scripts: any, sourcePath: string) => ipcRenderer.invoke('apply-migrations', targetPath, scripts, sourcePath),
  rollbackMigration: (targetPath: string) => ipcRenderer.invoke('rollback-migration', targetPath),
});
