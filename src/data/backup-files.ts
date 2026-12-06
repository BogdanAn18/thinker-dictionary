import { getDocumentAsync } from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { StorageAccessFramework } from 'expo-file-system/legacy';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { Platform } from 'react-native';

export type BackupFile = { name: string; contents: string };

export async function pickBackupFile(kind: 'backup' | 'text' = 'backup'): Promise<BackupFile | null> {
  const result = await getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (kind === 'text' && !/\.txt$/i.test(asset.name)) {
    throw new Error('Выберите текстовый файл с расширением .txt.');
  }
  return { name: asset.name, contents: await new File(asset.uri).text() };
}

export async function saveBackupFile(name: string, contents: string, mimeType: string): Promise<void> {
  if (Platform.OS === 'android') {
    const access = await StorageAccessFramework.requestDirectoryPermissionsAsync();
    if (!access.granted) return;
    const baseName = name.slice(0, name.lastIndexOf('.'));
    const uri = await StorageAccessFramework.createFileAsync(access.directoryUri, baseName, mimeType);
    try {
      await StorageAccessFramework.writeAsStringAsync(uri, contents);
    } catch (error) {
      await StorageAccessFramework.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
      throw error;
    }
    return;
  }
  if (!(await isAvailableAsync())) {
    throw new Error('В этой версии системы недоступно сохранение файла через меню «Поделиться».');
  }
  const file = new File(Paths.cache, name);
  file.write(contents);
  await shareAsync(file.uri, { mimeType, dialogTitle: 'Сохранить файл словаря' });
}
