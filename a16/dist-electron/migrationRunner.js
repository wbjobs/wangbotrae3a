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
exports.getMigrationHistory = getMigrationHistory;
exports.generateRollbackScripts = generateRollbackScripts;
exports.applyMigrations = applyMigrations;
exports.rollbackLastMigration = rollbackLastMigration;
const sql_js_1 = __importDefault(require("sql.js"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const crypto = __importStar(require("crypto"));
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
function computeHash(sql) {
    return crypto.createHash('sha256').update(sql).digest('hex');
}
async function getMigrationHistory(filePath) {
    const SqlJs = await getSqlJs();
    const fileBuffer = fs.readFileSync(filePath);
    const db = new SqlJs.Database(fileBuffer);
    try {
        const hasTable = queryOne(db, "SELECT name FROM sqlite_master WHERE type='table' AND name='_migrations'");
        if (!hasTable) {
            return { records: [], hasMigrationsTable: false };
        }
        const records = queryAll(db, 'SELECT id, script_hash, script_sql, rollback_sql, description, applied_at FROM _migrations ORDER BY id DESC');
        return {
            records: records.map((r) => ({
                id: r.id,
                scriptHash: r.script_hash,
                scriptSql: r.script_sql,
                rollbackSql: r.rollback_sql,
                description: r.description,
                appliedAt: r.applied_at,
            })),
            hasMigrationsTable: true,
        };
    }
    finally {
        saveDatabase(db, filePath);
        db.close();
    }
}
async function generateRollbackScripts(diff, originalScripts) {
    const scriptsWithRollback = [];
    for (const script of originalScripts) {
        const rollbackSql = generateRollbackSql(script, diff);
        scriptsWithRollback.push({
            ...script,
            rollbackSql,
        });
    }
    return scriptsWithRollback;
}
function generateRollbackSql(script, diff) {
    if (script.type === 'table') {
        if (script.action === 'create') {
            return `DROP TABLE IF EXISTS "${script.name}";`;
        }
        else if (script.action === 'drop') {
            const tableDiff = diff.tables.find((t) => t.name === script.name);
            if (tableDiff?.source) {
                return `${tableDiff.source.sql};`;
            }
            return `-- Cannot rollback DROP TABLE "${script.name}": original schema not available`;
        }
        else if (script.action === 'alter') {
            return generateAlterRollbackSql(script, diff);
        }
    }
    else if (script.type === 'index') {
        if (script.action === 'create') {
            return `DROP INDEX IF EXISTS "${script.name}";`;
        }
        else if (script.action === 'drop') {
            const indexDiff = diff.indexes.find((i) => i.name === script.name);
            if (indexDiff?.source) {
                return `${indexDiff.source.sql};`;
            }
            return `-- Cannot rollback DROP INDEX "${script.name}": original schema not available`;
        }
    }
    else if (script.type === 'trigger') {
        if (script.action === 'create') {
            return `DROP TRIGGER IF EXISTS "${script.name}";`;
        }
        else if (script.action === 'drop') {
            const triggerDiff = diff.triggers.find((t) => t.name === script.name);
            if (triggerDiff?.source) {
                return `${triggerDiff.source.sql};`;
            }
            return `-- Cannot rollback DROP TRIGGER "${script.name}": original schema not available`;
        }
    }
    return `-- Cannot generate rollback for: ${script.description}`;
}
function generateAlterRollbackSql(script, diff) {
    const tableDiff = diff.tables.find((t) => t.name === script.name);
    if (!tableDiff?.source) {
        return `-- Cannot rollback ALTER TABLE "${script.name}": original schema not available`;
    }
    const source = tableDiff.source;
    const columnNames = source.columns.map((c) => `"${c.name}"`).join(', ');
    const lines = [
        `-- Rollback: ${script.description}`,
        `PRAGMA foreign_keys = OFF;`,
        `ALTER TABLE "${script.name}" RENAME TO "_old_${script.name}";`,
        `${source.sql};`,
        `INSERT INTO "${script.name}" (${columnNames}) SELECT ${columnNames} FROM "_old_${script.name}";`,
        `DROP TABLE "_old_${script.name}";`,
        `PRAGMA foreign_keys = ON;`,
    ];
    return lines.join('\n');
}
async function applyMigrations(filePath, scripts, sourceSchemaPath) {
    const SqlJs = await getSqlJs();
    const fileBuffer = fs.readFileSync(filePath);
    const db = new SqlJs.Database(fileBuffer);
    try {
        db.run('BEGIN TRANSACTION;');
        ensureMigrationsTable(db);
        for (const script of scripts) {
            const statements = splitStatements(script.sql);
            for (const stmt of statements) {
                if (stmt.trim()) {
                    db.run(stmt);
                }
            }
            const hash = computeHash(script.sql);
            const rollbackSql = script.rollbackSql || '';
            db.run(`INSERT INTO _migrations (script_hash, script_sql, rollback_sql, description, source_schema)
         VALUES (?, ?, ?, ?, ?)`, [hash, script.sql, rollbackSql, script.description, sourceSchemaPath]);
        }
        db.run('COMMIT;');
        saveDatabase(db, filePath);
        return { success: true };
    }
    catch (err) {
        try {
            db.run('ROLLBACK;');
        }
        catch { }
        return { success: false, error: err.message };
    }
    finally {
        db.close();
    }
}
async function rollbackLastMigration(filePath) {
    const SqlJs = await getSqlJs();
    const fileBuffer = fs.readFileSync(filePath);
    const db = new SqlJs.Database(fileBuffer);
    try {
        const hasTable = queryOne(db, "SELECT name FROM sqlite_master WHERE type='table' AND name='_migrations'");
        if (!hasTable) {
            return { success: false, error: 'No migration history found. _migrations table does not exist.' };
        }
        const lastMigration = queryOne(db, 'SELECT id, script_hash, script_sql, rollback_sql, description FROM _migrations ORDER BY id DESC LIMIT 1');
        if (!lastMigration) {
            return { success: false, error: 'No migrations to rollback.' };
        }
        db.run('BEGIN TRANSACTION;');
        const rollbackSql = lastMigration.rollback_sql;
        const statements = splitStatements(rollbackSql);
        for (const stmt of statements) {
            if (stmt.trim()) {
                db.run(stmt);
            }
        }
        db.run('DELETE FROM _migrations WHERE id = ?', [lastMigration.id]);
        db.run('COMMIT;');
        saveDatabase(db, filePath);
        return {
            success: true,
            rolledBack: {
                id: lastMigration.id,
                scriptHash: lastMigration.script_hash,
                scriptSql: lastMigration.script_sql,
                rollbackSql: lastMigration.rollback_sql,
                description: lastMigration.description,
                appliedAt: '',
            },
        };
    }
    catch (err) {
        try {
            db.run('ROLLBACK;');
        }
        catch { }
        return { success: false, error: err.message };
    }
    finally {
        db.close();
    }
}
function ensureMigrationsTable(db) {
    const hasTable = queryOne(db, "SELECT name FROM sqlite_master WHERE type='table' AND name='_migrations'");
    if (!hasTable) {
        db.run(`
      CREATE TABLE _migrations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        script_hash TEXT NOT NULL UNIQUE,
        script_sql TEXT NOT NULL,
        rollback_sql TEXT NOT NULL,
        description TEXT NOT NULL,
        source_schema TEXT,
        applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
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
function queryOne(db, sql, params) {
    const rows = queryAll(db, sql, params);
    return rows.length > 0 ? rows[0] : null;
}
function splitStatements(sql) {
    return sql
        .split(/;\n/)
        .map((s) => s.trim())
        .filter((s) => s);
}
function saveDatabase(db, filePath) {
    const data = db.export();
    fs.writeFileSync(filePath, Buffer.from(data));
}
