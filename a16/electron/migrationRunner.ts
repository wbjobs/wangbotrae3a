import initSqlJs from 'sql.js';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import {
  MigrationScript,
  MigrationHistory,
  MigrationRecord,
  SchemaDiffResult,
  TableDiff,
  IndexDiff,
  TriggerDiff,
} from './types';

let SQL: any = null;

async function getSqlJs(): Promise<any> {
  if (!SQL) {
    const searchPaths = [
      path.join(__dirname, 'sql-wasm.wasm'),
      path.join(__dirname, '../node_modules/sql.js/dist/sql-wasm.wasm'),
      path.join(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm'),
    ];
    const wasmPath = searchPaths.find((p) => fs.existsSync(p)) || searchPaths[0];
    SQL = await initSqlJs({
      locateFile: () => wasmPath,
    });
  }
  return SQL;
}

function computeHash(sql: string): string {
  return crypto.createHash('sha256').update(sql).digest('hex');
}

export async function getMigrationHistory(filePath: string): Promise<MigrationHistory> {
  const SqlJs = await getSqlJs();
  const fileBuffer = fs.readFileSync(filePath);
  const db = new SqlJs.Database(fileBuffer);

  try {
    const hasTable = queryOne(
      db,
      "SELECT name FROM sqlite_master WHERE type='table' AND name='_migrations'"
    );

    if (!hasTable) {
      return { records: [], hasMigrationsTable: false };
    }

    const records = queryAll(
      db,
      'SELECT id, script_hash, script_sql, rollback_sql, description, applied_at FROM _migrations ORDER BY id DESC'
    );

    return {
      records: records.map((r: any) => ({
        id: r.id,
        scriptHash: r.script_hash,
        scriptSql: r.script_sql,
        rollbackSql: r.rollback_sql,
        description: r.description,
        appliedAt: r.applied_at,
      })),
      hasMigrationsTable: true,
    };
  } finally {
    saveDatabase(db, filePath);
    db.close();
  }
}

export async function generateRollbackScripts(
  diff: SchemaDiffResult,
  originalScripts: MigrationScript[]
): Promise<MigrationScript[]> {
  const scriptsWithRollback: MigrationScript[] = [];

  for (const script of originalScripts) {
    const rollbackSql = generateRollbackSql(script, diff);
    scriptsWithRollback.push({
      ...script,
      rollbackSql,
    });
  }

  return scriptsWithRollback;
}

function generateRollbackSql(script: MigrationScript, diff: SchemaDiffResult): string {
  if (script.type === 'table') {
    if (script.action === 'create') {
      return `DROP TABLE IF EXISTS "${script.name}";`;
    } else if (script.action === 'drop') {
      const tableDiff = diff.tables.find((t) => t.name === script.name);
      if (tableDiff?.source) {
        return `${tableDiff.source.sql};`;
      }
      return `-- Cannot rollback DROP TABLE "${script.name}": original schema not available`;
    } else if (script.action === 'alter') {
      return generateAlterRollbackSql(script, diff);
    }
  } else if (script.type === 'index') {
    if (script.action === 'create') {
      return `DROP INDEX IF EXISTS "${script.name}";`;
    } else if (script.action === 'drop') {
      const indexDiff = diff.indexes.find((i) => i.name === script.name);
      if (indexDiff?.source) {
        return `${indexDiff.source.sql};`;
      }
      return `-- Cannot rollback DROP INDEX "${script.name}": original schema not available`;
    }
  } else if (script.type === 'trigger') {
    if (script.action === 'create') {
      return `DROP TRIGGER IF EXISTS "${script.name}";`;
    } else if (script.action === 'drop') {
      const triggerDiff = diff.triggers.find((t) => t.name === script.name);
      if (triggerDiff?.source) {
        return `${triggerDiff.source.sql};`;
      }
      return `-- Cannot rollback DROP TRIGGER "${script.name}": original schema not available`;
    }
  }

  return `-- Cannot generate rollback for: ${script.description}`;
}

function generateAlterRollbackSql(script: MigrationScript, diff: SchemaDiffResult): string {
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

export async function applyMigrations(
  filePath: string,
  scripts: MigrationScript[],
  sourceSchemaPath: string
): Promise<{ success: boolean; error?: string }> {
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

      db.run(
        `INSERT INTO _migrations (script_hash, script_sql, rollback_sql, description, source_schema)
         VALUES (?, ?, ?, ?, ?)`,
        [hash, script.sql, rollbackSql, script.description, sourceSchemaPath]
      );
    }

    db.run('COMMIT;');
    saveDatabase(db, filePath);

    return { success: true };
  } catch (err: any) {
    try {
      db.run('ROLLBACK;');
    } catch {}
    return { success: false, error: err.message };
  } finally {
    db.close();
  }
}

export async function rollbackLastMigration(
  filePath: string
): Promise<{ success: boolean; error?: string; rolledBack?: MigrationRecord }> {
  const SqlJs = await getSqlJs();
  const fileBuffer = fs.readFileSync(filePath);
  const db = new SqlJs.Database(fileBuffer);

  try {
    const hasTable = queryOne(
      db,
      "SELECT name FROM sqlite_master WHERE type='table' AND name='_migrations'"
    );

    if (!hasTable) {
      return { success: false, error: 'No migration history found. _migrations table does not exist.' };
    }

    const lastMigration = queryOne(
      db,
      'SELECT id, script_hash, script_sql, rollback_sql, description FROM _migrations ORDER BY id DESC LIMIT 1'
    );

    if (!lastMigration) {
      return { success: false, error: 'No migrations to rollback.' };
    }

    db.run('BEGIN TRANSACTION;');

    const rollbackSql = lastMigration.rollback_sql as string;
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
        id: lastMigration.id as number,
        scriptHash: lastMigration.script_hash as string,
        scriptSql: lastMigration.script_sql as string,
        rollbackSql: lastMigration.rollback_sql as string,
        description: lastMigration.description as string,
        appliedAt: '',
      },
    };
  } catch (err: any) {
    try {
      db.run('ROLLBACK;');
    } catch {}
    return { success: false, error: err.message };
  } finally {
    db.close();
  }
}

function ensureMigrationsTable(db: any): void {
  const hasTable = queryOne(
    db,
    "SELECT name FROM sqlite_master WHERE type='table' AND name='_migrations'"
  );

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

function queryAll(db: any, sql: string, params?: any[]): any[] {
  const stmt = db.prepare(sql);
  if (params) stmt.bind(params);
  const rows: any[] = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function queryOne(db: any, sql: string, params?: any[]): any | null {
  const rows = queryAll(db, sql, params);
  return rows.length > 0 ? rows[0] : null;
}

function splitStatements(sql: string): string[] {
  return sql
    .split(/;\n/)
    .map((s) => s.trim())
    .filter((s) => s);
}

function saveDatabase(db: any, filePath: string): void {
  const data = db.export();
  fs.writeFileSync(filePath, Buffer.from(data));
}
