import type { AppData } from '../model';
import { pickBackupFile, saveBackupFile } from './backup-files';
import { decodeCsvBackup, decodeJsonBackup, encodeCsvBackup, encodeJsonBackup } from './backup-codec';
export { mergeCsvBackup } from './backup-codec';

export type BackupFormat = 'json' | 'csv';

export async function exportBackup(data: AppData, format: BackupFormat): Promise<void> {
  const contents = format === 'json' ? encodeJsonBackup(data) : encodeCsvBackup(data);
  const mimeType = format === 'json' ? 'application/json' : 'text/csv';
  const date = new Date().toISOString().replaceAll(':', '-');
  await saveBackupFile(`slovnik-${date}.${format}`, contents, mimeType);
}

export async function readBackup(): Promise<{ data: AppData; format: BackupFormat } | null> {
  const file = await pickBackupFile();
  if (!file) return null;
  const json = /\.json$/i.test(file.name) || /^[\[{]/.test(file.contents.trimStart());
  return json
    ? { data: decodeJsonBackup(file.contents), format: 'json' }
    : { data: decodeCsvBackup(file.contents), format: 'csv' };
}
