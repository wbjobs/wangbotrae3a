const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const { Worker } = require('worker_threads');

let worker = null;
const pendingRequests = new Map();
let requestIdCounter = 0;

function createWorker() {
  worker = new Worker(path.join(__dirname, 'db-worker.js'));

  worker.on('message', (message) => {
    const { id, result } = message;
    const resolver = pendingRequests.get(id);
    if (resolver) {
      pendingRequests.delete(id);
      resolver.resolve(result);
    }
  });

  worker.on('error', (err) => {
    console.error('Worker error:', err);
    for (const [id, resolver] of pendingRequests) {
      resolver.resolve({ success: false, error: `Worker error: ${err.message}` });
    }
    pendingRequests.clear();
    worker = null;
  });

  worker.on('exit', (code) => {
    if (code !== 0) {
      console.error(`Worker stopped with exit code ${code}`);
    }
    for (const [id, resolver] of pendingRequests) {
      resolver.resolve({ success: false, error: 'Worker terminated' });
    }
    pendingRequests.clear();
    worker = null;
  });
}

function sendToWorker(action, payload) {
  return new Promise((resolve) => {
    if (!worker) {
      createWorker();
    }
    const id = ++requestIdCounter;
    pendingRequests.set(id, { resolve });
    worker.postMessage({ id, action, payload });
  });
}

function terminateWorker() {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  for (const [id, resolver] of pendingRequests) {
    resolver.resolve({ success: false, error: 'Operation cancelled' });
  }
  pendingRequests.clear();
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile('index.html');
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  terminateWorker();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

ipcMain.handle('open-db', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite', 'sqlite3'] }]
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { success: false, error: 'No file selected' };
  }

  return sendToWorker('open-db', { path: result.filePaths[0] });
});

ipcMain.handle('run-sql', async (_event, sql) => {
  return sendToWorker('run-sql', { sql });
});

ipcMain.handle('get-tables', async () => {
  return sendToWorker('get-tables');
});

ipcMain.handle('export-csv', async (_event, sql) => {
  const saveResult = await dialog.showSaveDialog({
    filters: [{ name: 'CSV File', extensions: ['csv'] }],
    defaultPath: 'export.csv'
  });

  if (saveResult.canceled) {
    return { success: false, error: 'Export cancelled' };
  }

  return sendToWorker('export-csv', { sql, savePath: saveResult.filePath });
});

ipcMain.handle('cancel-query', async () => {
  if (worker) {
    return sendToWorker('cancel');
  }
  return { success: true };
});
