import { Linking, Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { directionFor, type CustomSource, type Settings } from '../model';

export type BuiltinSourceId = 'google' | 'yandex' | 'cambridge' | 'gramota' | 'wiktionary' | 'wikipedia';
export type SearchSource = { id: string; title: string; builtin: BuiltinSourceId } | CustomSource;

export const BUILTIN_SOURCES: SearchSource[] = [
  { id: 'google', title: 'Google', builtin: 'google' },
  { id: 'yandex', title: 'Яндекс', builtin: 'yandex' },
  { id: 'cambridge', title: 'Cambridge Dictionary', builtin: 'cambridge' },
  { id: 'gramota', title: 'Грамота.ру', builtin: 'gramota' },
  { id: 'wiktionary', title: 'Викисловарь', builtin: 'wiktionary' },
  { id: 'wikipedia', title: 'Википедия', builtin: 'wikipedia' },
];

export function getSources(settings: Pick<Settings, 'customSources'>, directionId?: string): SearchSource[] {
  const builtins = directionId === 'en-en'
    ? BUILTIN_SOURCES.filter(source => source.id !== 'gramota')
    : BUILTIN_SOURCES;
  return [...builtins, ...settings.customSources];
}

function webUrl(value: string) {
  const address = value.replace(/^https?:/i, scheme => scheme.toLowerCase());
  if (!/^https?:\/\/(?:\[[0-9a-f:.]+\]|[\p{L}\p{N}][\p{L}\p{N}.-]*)(?::\d{1,5})?(?:[/?#][^\s\\\u0000-\u001f]*)?$/iu.test(address)) {
    return null;
  }
  try {
    new URL(address);
    return address;
  } catch {
    return null;
  }
}

export function validateSourceTemplate(template: string): boolean {
  const value = template.trim();
  if (!value.includes('{query}')) return false;
  const url = webUrl(value.replace(/\{query\}/g, 'sample').replace(/\{from\}/g, 'ru').replace(/\{to\}/g, 'en'));
  const fixedHost = /^https:\/\/[^/\s?#{}]+(?=[/?#]|$)/i.test(value);
  return Boolean(url && fixedHost);
}

export function buildSearchUrl(source: SearchSource, query: string, directionId: string): string {
  const cleaned = query.trim().replace(/\s+/gu, ' ');
  if (!cleaned) throw new Error('Введите слово или выражение.');
  const direction = directionFor(directionId);
  const encoded = encodeURIComponent(cleaned);
  if ('template' in source) {
    if (!validateSourceTemplate(source.template)) throw new Error('В источнике нужен HTTPS-адрес с меткой {query}.');
    return source.template.trim()
      .replace(/\{query\}/g, encoded)
      .replace(/\{from\}/g, encodeURIComponent(direction.from))
      .replace(/\{to\}/g, encodeURIComponent(direction.to));
  }

  const qualifier = direction.id === 'en-en' ? 'definition'
    : direction.from === direction.to ? 'значение'
    : direction.to === 'en' ? 'перевод на английский'
    : direction.to === 'ru' ? 'перевод на русский'
    : `перевод ${direction.from} ${direction.to}`;
  const qualified = encodeURIComponent(`${cleaned} ${qualifier}`);
  const wikiLanguage = /^[a-z]{2,3}(?:-[a-z]+)?$/.test(direction.from) ? direction.from : 'ru';

  switch (source.builtin) {
    case 'google': return `https://www.google.com/search?q=${qualified}`;
    case 'yandex': return `https://yandex.ru/search/?text=${qualified}`;
    case 'cambridge': {
      // Cambridge indexes its bilingual dictionary by English headwords.
      const dataset = direction.to === 'ru' ? 'english-russian' : 'english';
      return direction.from === 'en'
        ? `https://dictionary.cambridge.org/search/direct/?datasetsearch=${dataset}&q=${encoded}`
        : `https://www.google.com/search?q=${encodeURIComponent(`site:dictionary.cambridge.org ${cleaned}`)}`;
    }
    case 'gramota': return `https://gramota.ru/poisk?mode=slovari&query=${encoded}`;
    case 'wiktionary': return `https://${wikiLanguage}.wiktionary.org/w/index.php?search=${encoded}`;
    case 'wikipedia': return `https://${wikiLanguage}.wikipedia.org/w/index.php?search=${encoded}`;
  }
}

export async function openUrl(url: string, browser: Settings['browser']): Promise<void> {
  const valid = webUrl(url.trim());
  if (!valid) throw new Error('Укажите полный адрес сайта, начинающийся с https:// или http://.');
  if (Platform.OS === 'web' || browser === 'external') {
    await Linking.openURL(valid);
    return;
  }
  await WebBrowser.openBrowserAsync(valid, { showTitle: true, enableBarCollapsing: true });
}
