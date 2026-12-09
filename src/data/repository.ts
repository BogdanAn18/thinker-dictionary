import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import type { AppData, Collection } from '../model';
import { normalizeSettings } from './backup-codec';

const DATABASE_NAME = 'slovnik.db';
const SCHEMA_VERSION = 1;

const TABLES = ['words', 'collections', 'lookups', 'reviews'] as const;
type Table = (typeof TABLES)[number];
type Row = { id: string; position: number; payload: string };
type RowSets = Record<Table, Row[]>;

let database: Promise<SQLiteDatabase> | undefined;
let queue: Promise<void> = Promise.resolve();
let persisted: RowSets | undefined;
let persistedSettings: string | null | undefined;

async function initialize() {
  const db = await openDatabaseAsync(DATABASE_NAME);
  const version = (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))?.user_version ?? 0;
  if (version > SCHEMA_VERSION) {
    await db.closeAsync();
    throw new Error('Для открытия словаря требуется более новая версия приложения.');
  }

  await db.execAsync('PRAGMA journal_mode = WAL');
  if (version === 0) {
    await db.withExclusiveTransactionAsync(async (transaction) => {
      for (const table of TABLES) {
        await transaction.execAsync(`
          CREATE TABLE IF NOT EXISTS ${table} (
            id TEXT PRIMARY KEY NOT NULL,
            position INTEGER NOT NULL,
            payload TEXT NOT NULL
          )
        `);
      }
      await transaction.execAsync(`
        CREATE TABLE IF NOT EXISTS settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          payload TEXT NOT NULL
        );
        PRAGMA user_version = 1;
      `);
    });
  }
  return db;
}

function getDatabase() {
  database ??= initialize().catch((error: unknown) => {
    database = undefined;
    throw error;
  });
  return database;
}

function enqueue<T>(operation: () => Promise<T>): Promise<T> {
  const result = queue.then(operation);
  queue = result.then(() => undefined, () => undefined);
  return result;
}

async function readRows(db: SQLiteDatabase): Promise<RowSets> {
  const readTable = (table: Table) =>
    db.getAllAsync<Row>(`SELECT id, position, payload FROM ${table} ORDER BY position`);
  const [words, collections, lookups, reviews] = await Promise.all(TABLES.map(readTable));
  return { words, collections, lookups, reviews };
}

async function readSettings(db: SQLiteDatabase): Promise<string | null> {
  return (await db.getFirstAsync<{ payload: string }>('SELECT payload FROM settings WHERE id = 1'))?.payload ?? null;
}

function asRows(entries: { id: string }[]): Row[] {
  return entries.map((entry, position) => ({ id: entry.id, position, payload: JSON.stringify(entry) }));
}

export function loadData(): Promise<AppData | null> {
  return enqueue(async () => {
    const db = await getDatabase();
    const [rows, settings] = await Promise.all([readRows(db), readSettings(db)]);
    persisted = rows;
    persistedSettings = settings;
    if (settings === null) return null;
    const parseRows = <T>(entries: Row[]): T[] => entries.map(({ payload }) => JSON.parse(payload));
    const collections = parseRows<Collection>(rows.collections);
    return {
      words: parseRows(rows.words),
      collections,
      lookups: parseRows(rows.lookups),
      reviews: parseRows(rows.reviews),
      settings: normalizeSettings(JSON.parse(settings), collections),
    };
  });
}

export function saveData(data: AppData): Promise<void> {
  return enqueue(async () => {
    const db = await getDatabase();
    const previous = persisted ?? await readRows(db);
    const previousSettings = persistedSettings === undefined ? await readSettings(db) : persistedSettings;
    const next = {
      words: asRows(data.words),
      collections: asRows(data.collections),
      lookups: asRows(data.lookups),
      reviews: asRows(data.reviews),
    };
    const nextSettings = JSON.stringify(normalizeSettings(data.settings, data.collections));
    await db.withExclusiveTransactionAsync(async (transaction) => {
      for (const table of TABLES) {
        const previousById = new Map(previous[table].map((row) => [row.id, row]));
        for (const row of next[table]) {
          const before = previousById.get(row.id);
          previousById.delete(row.id);
          if (before?.position === row.position && before.payload === row.payload) continue;
          await transaction.runAsync(
            `INSERT INTO ${table} (id, position, payload) VALUES (?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET position = excluded.position, payload = excluded.payload`,
            row.id,
            row.position,
            row.payload,
          );
        }
        for (const id of previousById.keys()) {
          await transaction.runAsync(`DELETE FROM ${table} WHERE id = ?`, id);
        }
      }
      if (previousSettings !== nextSettings) {
        await transaction.runAsync(
          'INSERT INTO settings (id, payload) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload',
          nextSettings,
        );
      }
    });
    persisted = next;
    persistedSettings = nextSettings;
  });
}
