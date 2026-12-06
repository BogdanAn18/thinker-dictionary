import type { AppData } from '../model';
import { pickBackupFile, saveBackupFile } from './backup-files';
import { decodeCsvBackup, decodeJsonBackup, encodeCsvBackup, encodeJsonBackup } from './backup-codec';
export { mergeCsvBackup } from './backup-codec';

export type BackupFormat = 'json' | 'csv';

export async function exportBackup(data: AppData, format: BackupFormat): Promise<void> {
  const contents = format === 'json' ? encodeJsonBackup(data) : encodeCsvBackup(data);
  const mimeType = format === 'json' ? 'application/json' : 'text/csv';
  const date = new Date().toISOString().replaceAll(':', '-');
  await saveBackupFile(`lexicon-${date}.${format}`, contents, mimeType);
}

export async function readTextFile(): Promise<string | null> {
  const file = await pickBackupFile('text');
  if (!file) return null;
  if (!/\.txt$/i.test(file.name)) throw new Error('Выберите текстовый файл с расширением .txt.');
  return file.contents;
}

export async function readBackup(): Promise<{ data: AppData; format: BackupFormat } | null> {
  const file = await pickBackupFile();
  if (!file) return null;
  const json = /\.json$/i.test(file.name) || /^[\[{]/.test(file.contents.trimStart());
  return json
    ? { data: decodeJsonBackup(file.contents), format: 'json' }
    : { data: decodeCsvBackup(file.contents), format: 'csv' };
}
