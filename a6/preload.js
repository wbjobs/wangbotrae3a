const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dbApi', {
  openDb: () => ipcRenderer.invoke('open-db'),
  runSql: (sql) => ipcRenderer.invoke('run-sql', sql),
  getTables: () => ipcRenderer.invoke('get-tables'),
  exportCsv: (sql) => ipcRenderer.invoke('export-csv', sql),
  cancelQuery: () => ipcRenderer.invoke('cancel-query')
});
