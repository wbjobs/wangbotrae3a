"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateMigrationScripts = generateMigrationScripts;
function generateMigrationScripts(diff) {
    const fkGraph = buildForeignKeyGraph(diff);
    const tableScripts = generateTableScripts(diff, fkGraph);
    const indexScripts = generateIndexScripts(diff);
    const triggerScripts = generateTriggerScripts(diff);
    return [...tableScripts, ...indexScripts, ...triggerScripts];
}
function buildForeignKeyGraph(diff) {
    const graph = new Map();
    const allTableNames = new Set(diff.tables.map((t) => t.name));
    for (const name of allTableNames) {
        graph.set(name, new Set());
    }
    for (const table of diff.tables) {
        const fks = table.target?.foreignKeys || table.source?.foreignKeys || [];
        for (const fk of fks) {
            if (allTableNames.has(fk.table) && fk.table !== table.name) {
                graph.get(table.name).add(fk.table);
            }
        }
    }
    return graph;
}
function topologicalSortCreate(tables, graph) {
    const visited = new Set();
    const result = [];
    function visit(name, path) {
        if (visited.has(name))
            return;
        if (path.has(name))
            return;
        path.add(name);
        const deps = graph.get(name);
        if (deps) {
            for (const dep of deps) {
                visit(dep, path);
            }
        }
        path.delete(name);
        visited.add(name);
        result.push(name);
    }
    for (const t of tables) {
        visit(t, new Set());
    }
    return result;
}
function topologicalSortDrop(tables, graph) {
    const reverseGraph = new Map();
    for (const t of tables) {
        reverseGraph.set(t, new Set());
    }
    for (const t of tables) {
        const deps = graph.get(t);
        if (deps) {
            for (const dep of deps) {
                if (reverseGraph.has(dep)) {
                    reverseGraph.get(dep).add(t);
                }
            }
        }
    }
    return topologicalSortCreate(tables, reverseGraph);
}
function generateTableScripts(diff, fkGraph) {
    const scripts = [];
    const scriptsByTable = new Map();
    const addedTables = [];
    const removedTables = [];
    const modifiedTables = [];
    for (const table of diff.tables) {
        const tableScripts = [];
        if (table.status === 'added' && table.target) {
            tableScripts.push({
                type: 'table',
                name: table.name,
                action: 'create',
                description: `Create table "${table.name}"`,
                sql: table.target.sql + ';',
            });
            addedTables.push(table.name);
        }
        else if (table.status === 'removed' && table.source) {
            tableScripts.push({
                type: 'table',
                name: table.name,
                action: 'drop',
                description: `Drop table "${table.name}"`,
                sql: `DROP TABLE IF EXISTS "${table.name}";`,
            });
            removedTables.push(table.name);
        }
        else if (table.status === 'modified') {
            const needsRecreate = table.columnDiffs.some((col) => col.status === 'removed' || col.status === 'modified');
            if (needsRecreate) {
                tableScripts.push(...buildRecreateScripts(table));
            }
            else {
                for (const col of table.columnDiffs) {
                    if (col.status === 'added' && col.target) {
                        const def = buildColumnDef(col.target);
                        tableScripts.push({
                            type: 'table',
                            name: table.name,
                            action: 'alter',
                            description: `Add column "${col.name}" to table "${table.name}"`,
                            sql: `ALTER TABLE "${table.name}" ADD COLUMN ${def};`,
                        });
                    }
                }
            }
            modifiedTables.push(table.name);
        }
        if (tableScripts.length > 0) {
            scriptsByTable.set(table.name, tableScripts);
        }
    }
    const createOrder = topologicalSortCreate(addedTables, fkGraph);
    for (const name of createOrder) {
        const s = scriptsByTable.get(name);
        if (s)
            scripts.push(...s);
    }
    const dropOrder = topologicalSortDrop(removedTables, fkGraph);
    for (const name of dropOrder) {
        const s = scriptsByTable.get(name);
        if (s)
            scripts.push(...s);
    }
    const modifyCreateOrder = topologicalSortCreate(modifiedTables, fkGraph);
    for (const name of modifyCreateOrder) {
        const s = scriptsByTable.get(name);
        if (s)
            scripts.push(...s);
    }
    return scripts;
}
function buildRecreateScripts(table) {
    const scripts = [];
    const target = table.target || table.source;
    const removedCols = table.columnDiffs.filter((c) => c.status === 'removed');
    const modifiedCols = table.columnDiffs.filter((c) => c.status === 'modified');
    const needsRebuild = removedCols.length > 0 || modifiedCols.length > 0;
    if (!needsRebuild)
        return scripts;
    const fks = target.foreignKeys || [];
    const hasFkRefs = fks.length > 0;
    if (hasFkRefs) {
        scripts.push({
            type: 'table',
            name: table.name,
            action: 'alter',
            description: `Disable foreign key checks for table "${table.name}" recreation`,
            sql: `PRAGMA foreign_keys = OFF;`,
        });
    }
    if (removedCols.length > 0) {
        for (const col of removedCols) {
            scripts.push({
                type: 'table',
                name: table.name,
                action: 'alter',
                description: `Recreate table "${table.name}" without column "${col.name}" (SQLite limitation)`,
                sql: buildRecreateTableSQL(table, col.name),
            });
        }
    }
    if (modifiedCols.length > 0) {
        scripts.push({
            type: 'table',
            name: table.name,
            action: 'alter',
            description: `Recreate table "${table.name}" with modified columns (SQLite limitation)`,
            sql: buildRecreateTableForModifySQL(table),
        });
    }
    if (hasFkRefs) {
        scripts.push({
            type: 'table',
            name: table.name,
            action: 'alter',
            description: `Re-enable foreign key checks after table "${table.name}" recreation`,
            sql: `PRAGMA foreign_keys = ON;`,
        });
    }
    return scripts;
}
function generateIndexScripts(diff) {
    const scripts = [];
    const dropIndexScripts = [];
    const createIndexScripts = [];
    for (const index of diff.indexes) {
        if (index.status === 'removed' && index.source) {
            dropIndexScripts.push({
                type: 'index',
                name: index.name,
                action: 'drop',
                description: `Drop index "${index.name}"`,
                sql: `DROP INDEX IF EXISTS "${index.name}";`,
            });
        }
        else if (index.status === 'added' && index.target) {
            createIndexScripts.push({
                type: 'index',
                name: index.name,
                action: 'create',
                description: `Create index "${index.name}"`,
                sql: index.target.sql + ';',
            });
        }
        else if (index.status === 'modified') {
            dropIndexScripts.push({
                type: 'index',
                name: index.name,
                action: 'drop',
                description: `Drop index "${index.name}" for recreation`,
                sql: `DROP INDEX IF EXISTS "${index.name}";`,
            });
            createIndexScripts.push({
                type: 'index',
                name: index.name,
                action: 'create',
                description: `Recreate index "${index.name}"`,
                sql: index.target.sql + ';',
            });
        }
    }
    scripts.push(...dropIndexScripts, ...createIndexScripts);
    return scripts;
}
function generateTriggerScripts(diff) {
    const scripts = [];
    const dropTriggerScripts = [];
    const createTriggerScripts = [];
    for (const trigger of diff.triggers) {
        if (trigger.status === 'removed' && trigger.source) {
            dropTriggerScripts.push({
                type: 'trigger',
                name: trigger.name,
                action: 'drop',
                description: `Drop trigger "${trigger.name}"`,
                sql: `DROP TRIGGER IF EXISTS "${trigger.name}";`,
            });
        }
        else if (trigger.status === 'added' && trigger.target) {
            createTriggerScripts.push({
                type: 'trigger',
                name: trigger.name,
                action: 'create',
                description: `Create trigger "${trigger.name}"`,
                sql: trigger.target.sql + ';',
            });
        }
        else if (trigger.status === 'modified') {
            dropTriggerScripts.push({
                type: 'trigger',
                name: trigger.name,
                action: 'drop',
                description: `Drop trigger "${trigger.name}" for recreation`,
                sql: `DROP TRIGGER IF EXISTS "${trigger.name}";`,
            });
            createTriggerScripts.push({
                type: 'trigger',
                name: trigger.name,
                action: 'create',
                description: `Recreate trigger "${trigger.name}"`,
                sql: trigger.target.sql + ';',
            });
        }
    }
    scripts.push(...dropTriggerScripts, ...createTriggerScripts);
    return scripts;
}
function buildColumnDef(col) {
    let def = `"${col.name}" ${col.type}`;
    if (col.primaryKey)
        def += ' PRIMARY KEY';
    if (col.notNull)
        def += ' NOT NULL';
    if (col.defaultValue !== null)
        def += ` DEFAULT ${col.defaultValue}`;
    return def;
}
function buildRecreateTableSQL(table, removedCol) {
    const target = table.target || table.source;
    const keepCols = target.columns.filter((c) => c.name !== removedCol).map((c) => `"${c.name}"`);
    const lines = [
        `-- Recreate table "${table.name}" without column "${removedCol}"`,
        `ALTER TABLE "${table.name}" RENAME TO "_old_${table.name}";`,
        `${target.sql};`,
        `INSERT INTO "${table.name}" (${keepCols.join(', ')}) SELECT ${keepCols.join(', ')} FROM "_old_${table.name}";`,
        `DROP TABLE "_old_${table.name}";`,
    ];
    return lines.join('\n');
}
function buildRecreateTableForModifySQL(table) {
    const target = table.target;
    const allCols = target.columns.map((c) => `"${c.name}"`);
    const lines = [
        `-- Recreate table "${table.name}" with modified columns`,
        `ALTER TABLE "${table.name}" RENAME TO "_old_${table.name}";`,
        `${target.sql};`,
        `INSERT INTO "${table.name}" (${allCols.join(', ')}) SELECT ${allCols.join(', ')} FROM "_old_${table.name}";`,
        `DROP TABLE "_old_${table.name}";`,
    ];
    return lines.join('\n');
}
