import { DatabaseSchema, SchemaDiffResult, MigrationScript, MigrationHistory, MigrationRecord } from './types';

declare global {
  interface Window {
    electronAPI: {
      selectFile: () => Promise<string | null>;
      extractSchema: (filePath: string) => Promise<{ success: boolean; data?: DatabaseSchema; error?: string; errorType?: string }>;
      diffSchemas: (sourcePath: string, targetPath: string) => Promise<{ success: boolean; data?: SchemaDiffResult; error?: string; errorType?: string }>;
      generateMigration: (diff: SchemaDiffResult) => Promise<{ success: boolean; data?: MigrationScript[]; error?: string }>;
      saveMigration: (sql: string) => Promise<{ success: boolean; error?: string }>;
      getMigrationHistory: (filePath: string) => Promise<{ success: boolean; data?: MigrationHistory; error?: string }>;
      generateRollbackScripts: (diff: SchemaDiffResult, scripts: MigrationScript[]) => Promise<{ success: boolean; data?: MigrationScript[]; error?: string }>;
      applyMigrations: (targetPath: string, scripts: MigrationScript[], sourcePath: string) => Promise<{ success: boolean; error?: string }>;
      rollbackMigration: (targetPath: string) => Promise<{ success: boolean; error?: string; rolledBack?: MigrationRecord }>;
    };
  }
}
