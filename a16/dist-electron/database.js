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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.extractSchema = extractSchema;
const sql_js_1 = __importDefault(require("sql.js"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
class FileLockError extends Error {
    constructor(filePath, reason) {
        super(`Cannot access database file "${filePath}": ${reason}. The file may be locked by another process (e.g., SQLite browser, another application). Please close the other process and try again.`);
        this.name = 'FileLockError';
    }
}
function checkFileAccess(filePath) {
    if (!fs.existsSync(filePath)) {
        throw new FileLockError(filePath, 'file does not exist');
    }
    try {
        fs.accessSync(filePath, fs.constants.R_OK);
    }
    catch (err) {
        if (err.code === 'EBUSY' || err.code === 'EACCES' || err.code === 'EPERM') {
            throw new FileLockError(filePath, 'file is locked or access denied');
        }
        throw new FileLockError(filePath, err.message);
    }
    try {
        const fd = fs.openSync(filePath, 'r');
        fs.closeSync(fd);
    }
    catch (err) {
        if (err.code === 'EBUSY' || err.code === 'EACCES' || err.code === 'EPERM') {
            throw new FileLockError(filePath, 'file is locked by another process');
        }
        throw new FileLockError(filePath, err.message);
    }
}
let SQL = null;
async function getSqlJs() {
    if (!SQL) {
        const searchPaths = [
            path.join(__dirname, 'sql-wasm.wasm'),
            path.join(__dirname, '../node_modules/sql.js/dist/sql-wasm.wasm'),
            path.join(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm'),
        ];
        const wasmPath = searchPaths.find((p) => fs.existsSync(p)) || searchPaths[0];
        SQL = await (0, sql_js_1.default)({
            locateFile: () => wasmPath,
        });
    }
    return SQL;
}
async function extractSchema(filePath) {
    checkFileAccess(filePath);
    const SqlJs = await getSqlJs();
    let fileBuffer;
    try {
        fileBuffer = fs.readFileSync(filePath);
    }
    catch (err) {
        if (err.code === 'EBUSY' || err.code === 'EACCES' || err.code === 'EPERM') {
            throw new FileLockError(filePath, 'file is locked by another process');
        }
        throw err;
    }
    const db = new SqlJs.Database(fileBuffer);
    try {
        const tables = extractTables(db);
        const indexes = extractIndexes(db);
        const triggers = extractTriggers(db);
        return { filePath, tables, indexes, triggers };
    }
    finally {
        db.close();
    }
}
function queryAll(db, sql, params) {
    const stmt = db.prepare(sql);
    if (params)
        stmt.bind(params);
    const rows = [];
    while (stmt.step()) {
        rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
}
function extractTables(db) {
    const tableRows = queryAll(db, "SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
    return tableRows.map((row) => {
        const columns = extractColumns(db, row.name);
        const foreignKeys = extractForeignKeys(db, row.name);
        return { name: row.name, sql: row.sql, columns, foreignKeys };
    });
}
function extractColumns(db, tableName) {
    const rows = queryAll(db, `PRAGMA table_info("${tableName}")`);
    return rows.map((row) => ({
        name: row.name,
        type: row.type,
        notNull: row.notnull === 1,
        defaultValue: row.dflt_value,
        primaryKey: row.pk > 0,
    }));
}
function extractForeignKeys(db, tableName) {
    try {
        const rows = queryAll(db, `PRAGMA foreign_key_list("${tableName}")`);
        return rows.map((row) => ({
            from: row.from,
            table: row.table,
            to: row.to,
        }));
    }
    catch {
        return [];
    }
}
function extractIndexes(db) {
    const rows = queryAll(db, "SELECT name, tbl_name, sql, [unique] FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY name");
    return rows.map((row) => {
        const columns = extractIndexColumns(db, row.name);
        return {
            name: row.name,
            tableName: row.tbl_name,
            sql: row.sql,
            unique: row.unique === 1,
            columns,
        };
    });
}
function extractIndexColumns(db, indexName) {
    try {
        const rows = queryAll(db, `PRAGMA index_info("${indexName}")`);
        return rows.map((r) => r.name);
    }
    catch {
        return [];
    }
}
function extractTriggers(db) {
    const rows = queryAll(db, "SELECT name, tbl_name, sql FROM sqlite_master WHERE type='trigger' ORDER BY name");
    return rows.map((row) => {
        const parsed = parseTriggerSql(row.sql);
        return {
            name: row.name,
            tableName: row.tbl_name,
            sql: row.sql,
            event: parsed.event,
            timing: parsed.timing,
        };
    });
}
function parseTriggerSql(sql) {
    const match = sql.match(/CREATE\s+TRIGGER\s+\S+\s+(BEFORE|AFTER|INSTEAD\s+OF)\s+(INSERT|UPDATE|DELETE)/i);
    if (match) {
        return { timing: match[1], event: match[2] };
    }
    return { event: 'UNKNOWN', timing: 'UNKNOWN' };
}
