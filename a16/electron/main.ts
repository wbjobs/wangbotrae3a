import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import * as path from 'path';
import { extractSchema } from './database';
import { diffSchemas } from './diff';
import { generateMigrationScripts } from './migration';
import { generateRollbackScripts, getMigrationHistory, applyMigrations, rollbackLastMigration } from './migrationRunner';
import { DatabaseSchema, SchemaDiffResult, MigrationScript, MigrationHistory, MigrationRecord } from './types';

let mainWindow: BrowserWindow | null = null;

function createWindow() {
  mainWindow = new BrowserWindow({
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
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow!.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

const schemaCache = new Map<string, DatabaseSchema>();

ipcMain.handle('select-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    properties: ['openFile'],
    filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite', 'sqlite3'] }],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

ipcMain.handle('extract-schema', async (_event, filePath: string) => {
  try {
    const schema = await extractSchema(filePath);
    schemaCache.set(filePath, schema);
    return { success: true, data: schema };
  } catch (err: any) {
    const isFileLock = err.name === 'FileLockError'
      || (err.code && ['EBUSY', 'EACCES', 'EPERM'].includes(err.code));
    return {
      success: false,
      error: isFileLock ? `🔒 ${err.message}` : err.message,
      errorType: isFileLock ? 'FILE_LOCKED' : 'UNKNOWN',
    };
  }
});

ipcMain.handle('diff-schemas', async (_event, sourcePath: string, targetPath: string) => {
  try {
    let source = schemaCache.get(sourcePath);
    let target = schemaCache.get(targetPath);

    if (!source) {
      source = await extractSchema(sourcePath);
      schemaCache.set(sourcePath, source);
    }
    if (!target) {
      target = await extractSchema(targetPath);
      schemaCache.set(targetPath, target);
    }

    const diff = diffSchemas(source, target);
    return { success: true, data: diff };
  } catch (err: any) {
    const isFileLock = err.name === 'FileLockError'
      || (err.code && ['EBUSY', 'EACCES', 'EPERM'].includes(err.code));
    return {
      success: false,
      error: isFileLock ? `🔒 ${err.message}` : err.message,
      errorType: isFileLock ? 'FILE_LOCKED' : 'UNKNOWN',
    };
  }
});

ipcMain.handle('generate-migration', async (_event, diff: SchemaDiffResult) => {
  try {
    const scripts = generateMigrationScripts(diff);
    return { success: true, data: scripts };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('save-migration', async (_event, sql: string) => {
  const result = await dialog.showSaveDialog(mainWindow!, {
    filters: [{ name: 'SQL Script', extensions: ['sql'] }],
    defaultPath: 'migration.sql',
  });
  if (result.canceled) return { success: false, error: 'Cancelled' };

  const fs = await import('fs');
  fs.writeFileSync(result.filePath!, sql, 'utf-8');
  return { success: true };
});

ipcMain.handle('get-migration-history', async (_event, filePath: string) => {
  try {
    const history = await getMigrationHistory(filePath);
    return { success: true, data: history };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('generate-rollback-scripts', async (_event, diff: SchemaDiffResult, scripts: MigrationScript[]) => {
  try {
    const scriptsWithRollback = await generateRollbackScripts(diff, scripts);
    return { success: true, data: scriptsWithRollback };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('apply-migrations', async (_event, targetPath: string, scripts: MigrationScript[], sourcePath: string) => {
  try {
    const result = await applyMigrations(targetPath, scripts, sourcePath);
    return result;
  } catch (err: any) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('rollback-migration', async (_event, targetPath: string) => {
  try {
    const result = await rollbackLastMigration(targetPath);
    return result;
  } catch (err: any) {
    return { success: false, error: err.message };
  }
});
