"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const path = __importStar(require("path"));
const database_1 = require("./database");
const diff_1 = require("./diff");
const migration_1 = require("./migration");
const migrationRunner_1 = require("./migrationRunner");
let mainWindow = null;
function createWindow() {
    mainWindow = new electron_1.BrowserWindow({
        width: 1400,
        height: 900,
        minWidth: 1000,
        minHeight: 700,
        title: 'SQLite Schema Sync',
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
        },
        backgroundColor: '#1a1b26',
        show: false,
    });
    const isDev = process.env.ELECTRON_DEV === '1';
    if (isDev) {
        mainWindow.loadURL('http://localhost:5173');
    }
    else {
        mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
    }
    mainWindow.once('ready-to-show', () => {
        mainWindow.show();
    });
    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}
electron_1.app.whenReady().then(() => {
    createWindow();
    electron_1.app.on('activate', () => {
        if (electron_1.BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});
electron_1.app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        electron_1.app.quit();
    }
});
const schemaCache = new Map();
electron_1.ipcMain.handle('select-file', async () => {
    const result = await electron_1.dialog.showOpenDialog(mainWindow, {
        properties: ['openFile'],
        filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite', 'sqlite3'] }],
    });
    if (result.canceled || result.filePaths.length === 0)
        return null;
    return result.filePaths[0];
});
electron_1.ipcMain.handle('extract-schema', async (_event, filePath) => {
    try {
        const schema = await (0, database_1.extractSchema)(filePath);
        schemaCache.set(filePath, schema);
        return { success: true, data: schema };
    }
    catch (err) {
        const isFileLock = err.name === 'FileLockError'
            || (err.code && ['EBUSY', 'EACCES', 'EPERM'].includes(err.code));
        return {
            success: false,
            error: isFileLock ? `🔒 ${err.message}` : err.message,
            errorType: isFileLock ? 'FILE_LOCKED' : 'UNKNOWN',
        };
    }
});
electron_1.ipcMain.handle('diff-schemas', async (_event, sourcePath, targetPath) => {
    try {
        let source = schemaCache.get(sourcePath);
        let target = schemaCache.get(targetPath);
        if (!source) {
            source = await (0, database_1.extractSchema)(sourcePath);
            schemaCache.set(sourcePath, source);
        }
        if (!target) {
            target = await (0, database_1.extractSchema)(targetPath);
            schemaCache.set(targetPath, target);
        }
        const diff = (0, diff_1.diffSchemas)(source, target);
        return { success: true, data: diff };
    }
    catch (err) {
        const isFileLock = err.name === 'FileLockError'
            || (err.code && ['EBUSY', 'EACCES', 'EPERM'].includes(err.code));
        return {
            success: false,
            error: isFileLock ? `🔒 ${err.message}` : err.message,
            errorType: isFileLock ? 'FILE_LOCKED' : 'UNKNOWN',
        };
    }
});
electron_1.ipcMain.handle('generate-migration', async (_event, diff) => {
    try {
        const scripts = (0, migration_1.generateMigrationScripts)(diff);
        return { success: true, data: scripts };
    }
    catch (err) {
        return { success: false, error: err.message };
    }
});
electron_1.ipcMain.handle('save-migration', async (_event, sql) => {
    const result = await electron_1.dialog.showSaveDialog(mainWindow, {
        filters: [{ name: 'SQL Script', extensions: ['sql'] }],
        defaultPath: 'migration.sql',
    });
    if (result.canceled)
        return { success: false, error: 'Cancelled' };
    const fs = await Promise.resolve().then(() => __importStar(require('fs')));
    fs.writeFileSync(result.filePath, sql, 'utf-8');
    return { success: true };
});
electron_1.ipcMain.handle('get-migration-history', async (_event, filePath) => {
    try {
        const history = await (0, migrationRunner_1.getMigrationHistory)(filePath);
        return { success: true, data: history };
    }
    catch (err) {
        return { success: false, error: err.message };
    }
});
electron_1.ipcMain.handle('generate-rollback-scripts', async (_event, diff, scripts) => {
    try {
        const scriptsWithRollback = await (0, migrationRunner_1.generateRollbackScripts)(diff, scripts);
        return { success: true, data: scriptsWithRollback };
    }
    catch (err) {
        return { success: false, error: err.message };
    }
});
electron_1.ipcMain.handle('apply-migrations', async (_event, targetPath, scripts, sourcePath) => {
    try {
        const result = await (0, migrationRunner_1.applyMigrations)(targetPath, scripts, sourcePath);
        return result;
    }
    catch (err) {
        return { success: false, error: err.message };
    }
});
electron_1.ipcMain.handle('rollback-migration', async (_event, targetPath) => {
    try {
        const result = await (0, migrationRunner_1.rollbackLastMigration)(targetPath);
        return result;
    }
    catch (err) {
        return { success: false, error: err.message };
    }
});
