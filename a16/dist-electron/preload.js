"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
electron_1.contextBridge.exposeInMainWorld('electronAPI', {
    selectFile: () => electron_1.ipcRenderer.invoke('select-file'),
    extractSchema: (filePath) => electron_1.ipcRenderer.invoke('extract-schema', filePath),
    diffSchemas: (sourcePath, targetPath) => electron_1.ipcRenderer.invoke('diff-schemas', sourcePath, targetPath),
    generateMigration: (diff) => electron_1.ipcRenderer.invoke('generate-migration', diff),
    saveMigration: (sql) => electron_1.ipcRenderer.invoke('save-migration', sql),
    getMigrationHistory: (filePath) => electron_1.ipcRenderer.invoke('get-migration-history', filePath),
    generateRollbackScripts: (diff, scripts) => electron_1.ipcRenderer.invoke('generate-rollback-scripts', diff, scripts),
    applyMigrations: (targetPath, scripts, sourcePath) => electron_1.ipcRenderer.invoke('apply-migrations', targetPath, scripts, sourcePath),
    rollbackMigration: (targetPath) => electron_1.ipcRenderer.invoke('rollback-migration', targetPath),
});
