import initSqlJs from 'sql.js';
import * as fs from 'fs';
import * as path from 'path';
import { ColumnInfo, TableSchema, IndexSchema, TriggerSchema, DatabaseSchema, ForeignKeyInfo } from './types';

class FileLockError extends Error {
  constructor(filePath: string, reason: string) {
    super(`Cannot access database file "${filePath}": ${reason}. The file may be locked by another process (e.g., SQLite browser, another application). Please close the other process and try again.`);
    this.name = 'FileLockError';
  }
}

function checkFileAccess(filePath: string): void {
  if (!fs.existsSync(filePath)) {
    throw new FileLockError(filePath, 'file does not exist');
  }

  try {
    fs.accessSync(filePath, fs.constants.R_OK);
  } catch (err: any) {
    if (err.code === 'EBUSY' || err.code === 'EACCES' || err.code === 'EPERM') {
      throw new FileLockError(filePath, 'file is locked or access denied');
    }
    throw new FileLockError(filePath, err.message);
  }

  try {
    const fd = fs.openSync(filePath, 'r');
    fs.closeSync(fd);
  } catch (err: any) {
    if (err.code === 'EBUSY' || err.code === 'EACCES' || err.code === 'EPERM') {
      throw new FileLockError(filePath, 'file is locked by another process');
    }
    throw new FileLockError(filePath, err.message);
  }
}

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

export async function extractSchema(filePath: string): Promise<DatabaseSchema> {
  checkFileAccess(filePath);

  const SqlJs = await getSqlJs();
  let fileBuffer: Buffer;
  try {
    fileBuffer = fs.readFileSync(filePath);
  } catch (err: any) {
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
  } finally {
    db.close();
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

function extractTables(db: any): TableSchema[] {
  const tableRows = queryAll(
    db,
    "SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  );

  return tableRows.map((row: any) => {
    const columns = extractColumns(db, row.name as string);
    const foreignKeys = extractForeignKeys(db, row.name as string);
    return { name: row.name as string, sql: row.sql as string, columns, foreignKeys };
  });
}

function extractColumns(db: any, tableName: string): ColumnInfo[] {
  const rows = queryAll(db, `PRAGMA table_info("${tableName}")`);

  return rows.map((row: any) => ({
    name: row.name as string,
    type: row.type as string,
    notNull: (row.notnull as number) === 1,
    defaultValue: row.dflt_value as string | null,
    primaryKey: (row.pk as number) > 0,
  }));
}

function extractForeignKeys(db: any, tableName: string): ForeignKeyInfo[] {
  try {
    const rows = queryAll(db, `PRAGMA foreign_key_list("${tableName}")`);
    return rows.map((row: any) => ({
      from: row.from as string,
      table: row.table as string,
      to: row.to as string,
    }));
  } catch {
    return [];
  }
}

function extractIndexes(db: any): IndexSchema[] {
  const rows = queryAll(
    db,
    "SELECT name, tbl_name, sql, [unique] FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY name"
  );

  return rows.map((row: any) => {
    const columns = extractIndexColumns(db, row.name as string);
    return {
      name: row.name as string,
      tableName: row.tbl_name as string,
      sql: row.sql as string,
      unique: (row.unique as number) === 1,
      columns,
    };
  });
}

function extractIndexColumns(db: any, indexName: string): string[] {
  try {
    const rows = queryAll(db, `PRAGMA index_info("${indexName}")`);
    return rows.map((r: any) => r.name as string);
  } catch {
    return [];
  }
}

function extractTriggers(db: any): TriggerSchema[] {
  const rows = queryAll(
    db,
    "SELECT name, tbl_name, sql FROM sqlite_master WHERE type='trigger' ORDER BY name"
  );

  return rows.map((row: any) => {
    const parsed = parseTriggerSql(row.sql as string);
    return {
      name: row.name as string,
      tableName: row.tbl_name as string,
      sql: row.sql as string,
      event: parsed.event,
      timing: parsed.timing,
    };
  });
}

function parseTriggerSql(sql: string): { event: string; timing: string } {
  const match = sql.match(
    /CREATE\s+TRIGGER\s+\S+\s+(BEFORE|AFTER|INSTEAD\s+OF)\s+(INSERT|UPDATE|DELETE)/i
  );
  if (match) {
    return { timing: match[1], event: match[2] };
  }
  return { event: 'UNKNOWN', timing: 'UNKNOWN' };
}
