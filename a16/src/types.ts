export interface ColumnInfo {
  name: string;
  type: string;
  notNull: boolean;
  defaultValue: string | null;
  primaryKey: boolean;
}

export interface ForeignKeyInfo {
  from: string;
  table: string;
  to: string;
}

export interface TableSchema {
  name: string;
  sql: string;
  columns: ColumnInfo[];
  foreignKeys: ForeignKeyInfo[];
}

export interface IndexSchema {
  name: string;
  tableName: string;
  sql: string;
  unique: boolean;
  columns: string[];
}

export interface TriggerSchema {
  name: string;
  tableName: string;
  sql: string;
  event: string;
  timing: string;
}

export interface DatabaseSchema {
  filePath: string;
  tables: TableSchema[];
  indexes: IndexSchema[];
  triggers: TriggerSchema[];
}

export type DiffStatus = 'added' | 'removed' | 'modified' | 'unchanged';

export interface ColumnDiff {
  name: string;
  status: DiffStatus;
  source?: ColumnInfo;
  target?: ColumnInfo;
  changes?: string[];
}

export interface TableDiff {
  name: string;
  status: DiffStatus;
  source?: TableSchema;
  target?: TableSchema;
  columnDiffs: ColumnDiff[];
}

export interface IndexDiff {
  name: string;
  status: DiffStatus;
  source?: IndexSchema;
  target?: IndexSchema;
}

export interface TriggerDiff {
  name: string;
  status: DiffStatus;
  source?: TriggerSchema;
  target?: TriggerSchema;
}

export interface SchemaDiffResult {
  tables: TableDiff[];
  indexes: IndexDiff[];
  triggers: TriggerDiff[];
}

export interface MigrationScript {
  sql: string;
  description: string;
  type: 'table' | 'index' | 'trigger';
  name: string;
  action: 'create' | 'drop' | 'alter';
  rollbackSql?: string;
}

export interface MigrationRecord {
  id: number;
  scriptHash: string;
  scriptSql: string;
  rollbackSql: string;
  description: string;
  appliedAt: string;
}

export interface MigrationHistory {
  records: MigrationRecord[];
  hasMigrationsTable: boolean;
}
