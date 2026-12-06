import type { BackupFile } from './backup-files';

export function pickBackupFile(kind: 'backup' | 'text' = 'backup'): Promise<BackupFile | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = kind === 'text' ? '.txt,text/plain' : '.json,.csv,application/json,text/csv';
    input.hidden = true;

    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) {
        resolve(null);
        return;
      }
      file.text().then((contents) => resolve({ name: file.name, contents }), reject);
    }, { once: true });

    input.addEventListener('cancel', () => {
      input.remove();
      resolve(null);
    }, { once: true });

    document.body.append(input);
    input.click();
  });
}

export async function saveBackupFile(name: string, contents: string, mimeType: string): Promise<void> {
  const url = URL.createObjectURL(new Blob([contents], { type: mimeType + ';charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
