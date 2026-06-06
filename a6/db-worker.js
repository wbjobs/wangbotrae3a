const { parentPort } = require('worker_threads');
const Database = require('better-sqlite3');
const fs = require('fs');

let db = null;
let currentStmt = null;

const IMAGE_MAGIC = [
  { mime: 'image/png', magic: [0x89, 0x50, 0x4E, 0x47] },
  { mime: 'image/jpeg', magic: [0xFF, 0xD8, 0xFF] },
  { mime: 'image/gif', magic: [0x47, 0x49, 0x46, 0x38] },
  { mime: 'image/bmp', magic: [0x42, 0x4D] },
  { mime: 'image/webp', magic: [0x52, 0x49, 0x46, 0x46], offset: 0, webp: true }
];

function detectImageFormat(buffer) {
  if (!buffer || buffer.length < 4) return null;
  for (const fmt of IMAGE_MAGIC) {
    const offset = fmt.offset || 0;
    let match = true;
    for (let i = 0; i < fmt.magic.length; i++) {
      if (buffer[offset + i] !== fmt.magic[i]) {
        match = false;
        break;
      }
    }
    if (match) {
      if (fmt.webp) {
        if (buffer.length >= 12 &&
            buffer[8] === 0x57 && buffer[9] === 0x45 &&
            buffer[10] === 0x42 && buffer[11] === 0x50) {
          return fmt.mime;
        }
        continue;
      }
      return fmt.mime;
    }
  }
  return null;
}

function formatValue(val) {
  if (val === null || val === undefined) return val;
  if (Buffer.isBuffer(val)) {
    const mime = detectImageFormat(val);
    const size = val.length;
    if (mime && size < 5 * 1024 * 1024) {
      return {
        __type: 'blob',
        subtype: 'image',
        mime,
        size,
        data: 'data:' + mime + ';base64,' + val.toString('base64')
      };
    }
    return {
      __type: 'blob',
      subtype: 'binary',
      size,
      preview: val.length > 16 ? val.slice(0, 16).toString('hex') + '...' : val.toString('hex')
    };
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) ||
        (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        const parsed = JSON.parse(trimmed);
        return {
          __type: 'json',
          value: val,
          parsed
        };
      } catch (_) {
        // not valid JSON, return as string
      }
    }
  }
  return val;
}

function processRows(rows) {
  if (!rows || rows.length === 0) return rows;
  return rows.map(row => {
    const processed = {};
    for (const key of Object.keys(row)) {
      processed[key] = formatValue(row[key]);
    }
    return processed;
  });
}

function openDb(dbPath) {
  try {
    if (db) {
      db.close();
      db = null;
    }
    db = new Database(dbPath, { readonly: true });
    return { success: true, path: dbPath };
  } catch (err) {
    db = null;
    return { success: false, error: err.message };
  }
}

function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

function runSql(sql) {
  if (!db) {
    return { success: false, error: 'No database opened' };
  }

  try {
    currentStmt = db.prepare(sql);
    const isSelect = /^\s*(SELECT|PRAGMA)\s/i.test(sql);

    if (isSelect) {
      const rows = currentStmt.all();
      currentStmt = null;
      return { success: true, data: processRows(rows) };
    } else {
      const info = currentStmt.run();
      currentStmt = null;
      return { success: true, data: [{ changes: info.changes, lastInsertRowid: info.lastInsertRowid }] };
    }
  } catch (err) {
    currentStmt = null;
    return { success: false, error: err.message };
  }
}

function getTables() {
  if (!db) {
    return { success: false, error: 'No database opened' };
  }

  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
    const result = [];
    for (const t of tables) {
      const tableName = t.name;
      const columns = db.pragma(`table_info("${tableName}")`);
      result.push({ name: tableName, columns });
    }
    return { success: true, data: result };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function exportCsv(sql, savePath) {
  if (!db) {
    return { success: false, error: 'No database opened' };
  }

  try {
    const rows = db.prepare(sql).all();
    if (rows.length === 0) {
      return { success: false, error: 'No data to export' };
    }

    const headers = Object.keys(rows[0]);
    const csvLines = [headers.join(',')];

    for (const row of rows) {
      const values = headers.map(h => {
        const val = row[h];
        if (val === null || val === undefined) return '';
        const str = String(val);
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
          return '"' + str.replace(/"/g, '""') + '"';
        }
        return str;
      });
      csvLines.push(values.join(','));
    }

    fs.writeFileSync(savePath, '\uFEFF' + csvLines.join('\n'), 'utf-8');
    return { success: true, path: savePath };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

parentPort.on('message', (message) => {
  const { id, action, payload } = message;
  let result;

  switch (action) {
    case 'open-db':
      result = openDb(payload.path);
      break;
    case 'run-sql':
      result = runSql(payload.sql);
      break;
    case 'get-tables':
      result = getTables();
      break;
    case 'export-csv':
      result = exportCsv(payload.sql, payload.savePath);
      break;
    case 'close-db':
      closeDb();
      result = { success: true };
      break;
    case 'cancel':
      if (db) {
        db.interrupt();
      }
      result = { success: true };
      break;
    default:
      result = { success: false, error: `Unknown action: ${action}` };
  }

  parentPort.postMessage({ id, result });
});

process.on('SIGTERM', () => {
  closeDb();
  process.exit(0);
});

process.on('SIGINT', () => {
  closeDb();
  process.exit(0);
});
