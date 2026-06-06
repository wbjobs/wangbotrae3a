"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.diffSchemas = diffSchemas;
function diffSchemas(source, target) {
    const tableDiffs = diffTables(source.tables, target.tables);
    const indexDiffs = diffIndexes(source.indexes, target.indexes);
    const triggerDiffs = diffTriggers(source.triggers, target.triggers);
    return { tables: tableDiffs, indexes: indexDiffs, triggers: triggerDiffs };
}
function diffTables(source, target) {
    const sourceMap = new Map(source.map((t) => [t.name, t]));
    const targetMap = new Map(target.map((t) => [t.name, t]));
    const allNames = new Set([...sourceMap.keys(), ...targetMap.keys()]);
    const results = [];
    for (const name of Array.from(allNames).sort()) {
        const s = sourceMap.get(name);
        const t = targetMap.get(name);
        if (s && !t) {
            results.push({ name, status: 'removed', source: s, columnDiffs: buildColumnDiffs(s.columns, []) });
        }
        else if (!s && t) {
            results.push({ name, status: 'added', target: t, columnDiffs: buildColumnDiffs([], t.columns) });
        }
        else if (s && t) {
            const columnDiffs = buildColumnDiffs(s.columns, t.columns);
            const sqlChanged = s.sql !== t.sql;
            const hasColChanges = columnDiffs.some((cd) => cd.status !== 'unchanged');
            const status = sqlChanged || hasColChanges ? 'modified' : 'unchanged';
            results.push({ name, status, source: s, target: t, columnDiffs });
        }
    }
    return results;
}
function buildColumnDiffs(source, target) {
    const sourceMap = new Map(source.map((c) => [c.name, c]));
    const targetMap = new Map(target.map((c) => [c.name, c]));
    const allNames = new Set([...sourceMap.keys(), ...targetMap.keys()]);
    const results = [];
    for (const name of Array.from(allNames).sort()) {
        const s = sourceMap.get(name);
        const t = targetMap.get(name);
        if (s && !t) {
            results.push({ name, status: 'removed', source: s });
        }
        else if (!s && t) {
            results.push({ name, status: 'added', target: t });
        }
        else if (s && t) {
            const changes = getColumnChanges(s, t);
            const status = changes.length > 0 ? 'modified' : 'unchanged';
            results.push({ name, status, source: s, target: t, changes });
        }
    }
    return results;
}
function getColumnChanges(s, t) {
    const changes = [];
    if (s.type !== t.type)
        changes.push(`type: ${s.type} → ${t.type}`);
    if (s.notNull !== t.notNull)
        changes.push(`notNull: ${s.notNull} → ${t.notNull}`);
    if (s.defaultValue !== t.defaultValue)
        changes.push(`default: ${s.defaultValue} → ${t.defaultValue}`);
    if (s.primaryKey !== t.primaryKey)
        changes.push(`primaryKey: ${s.primaryKey} → ${t.primaryKey}`);
    return changes;
}
function diffIndexes(source, target) {
    const sourceMap = new Map(source.map((i) => [i.name, i]));
    const targetMap = new Map(target.map((i) => [i.name, i]));
    const allNames = new Set([...sourceMap.keys(), ...targetMap.keys()]);
    const results = [];
    for (const name of Array.from(allNames).sort()) {
        const s = sourceMap.get(name);
        const t = targetMap.get(name);
        if (s && !t) {
            results.push({ name, status: 'removed', source: s });
        }
        else if (!s && t) {
            results.push({ name, status: 'added', target: t });
        }
        else if (s && t) {
            const status = s.sql === t.sql ? 'unchanged' : 'modified';
            results.push({ name, status, source: s, target: t });
        }
    }
    return results;
}
function diffTriggers(source, target) {
    const sourceMap = new Map(source.map((t) => [t.name, t]));
    const targetMap = new Map(target.map((t) => [t.name, t]));
    const allNames = new Set([...sourceMap.keys(), ...targetMap.keys()]);
    const results = [];
    for (const name of Array.from(allNames).sort()) {
        const s = sourceMap.get(name);
        const t = targetMap.get(name);
        if (s && !t) {
            results.push({ name, status: 'removed', source: s });
        }
        else if (!s && t) {
            results.push({ name, status: 'added', target: t });
        }
        else if (s && t) {
            const status = s.sql === t.sql ? 'unchanged' : 'modified';
            results.push({ name, status, source: s, target: t });
        }
    }
    return results;
}
