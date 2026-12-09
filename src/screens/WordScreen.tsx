import * as Clipboard from 'expo-clipboard';
import * as Speech from 'expo-speech';
import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';
import { getDueDates, getMastery, getPriority } from '../learning';
import { DIRECTIONS, directionFor, enabledDirections, languageName, makeId, normalizeTerm, type AppData, type Word } from '../model';
import { openUrl } from '../services/search';
import { Button, Chip, Icon, IconButton, Input, Page, Panel, Txt, useTheme } from '../ui';

type Props = {
  data: AppData;
  word: Word;
  isNew: boolean;
  onClose: () => void;
  onSave: (word: Word) => string | null;
  onDelete: () => void;
  onError: (message: string) => void;
  now: number;
};

const priorityLabels = ['Очень низкий', 'Низкий', 'Обычный', 'Высокий', 'Очень высокий'];
const lists = [
  ['synonyms', 'Синонимы'], ['antonyms', 'Антонимы'], ['related', 'Связанные понятия'], ['tags', 'Теги'],
] as const;
const notes = [
  ['example', 'Пример употребления', 'Предложение со словом или с пропуском ___'],
  ['context', 'Контекст', 'Где встретилось слово'],
  ['personalNote', 'Своими словами', 'Ваше объяснение'],
] as const;

function formatDate(time: number) {
  const date = new Date(time);
  return date.toLocaleDateString('ru-RU', {
    day: 'numeric', month: 'short',
    year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
}
const splitItems = (value: string) => [...new Set(value.split(/[\n,]+/u).map(item => item.trim()).filter(Boolean))];

function FieldTitle({ title, children }: React.PropsWithChildren<{ title: string }>) {
  const theme = useTheme();
  return <View style={styles.detail}>
    <Txt variant="label" color={theme.green}>{title}</Txt>
    {children}
  </View>;
}

function WordDetails({ data, word, onEdit, onClose, onError, now }: {
  data: AppData; word: Word; onEdit: () => void; onClose: () => void;
  onError: (value: string) => void; now: number;
}) {
  const theme = useTheme();
  const due = getDueDates(data).get(word.id) ?? null;
  const lookups = data.lookups.filter(event => event.wordId === word.id).length;
  const collections = data.collections.filter(collection => word.collectionIds.includes(collection.id));

  return (
    <Page contentContainerStyle={styles.page}>
      <View style={styles.top}>
        <IconButton name="arrow-back" label="Назад" onPress={onClose} />
        <View style={styles.spacer} />
        <IconButton name="create-outline" label="Редактировать карточку" onPress={onEdit} />
      </View>
      <View style={styles.hero}>
        <View style={styles.wrap}>
          <Chip label={languageName(word.language)} />
          {collections.map(collection => <Chip key={collection.id} label={collection.name} />)}
        </View>
        <Txt variant="title" accessibilityRole="header">{word.term}</Txt>
        <View style={styles.spoken}>
          {word.transcription ? <Txt color={theme.muted}>{word.transcription}</Txt> : null}
          <IconButton name="volume-medium-outline" label="Произнести слово" onPress={() => {
            Speech.stop().then(() => Speech.speak(word.term, {
              language: word.language === 'en' ? 'en-US' : word.language === 'ru' ? 'ru-RU' : word.language,
              onError: () => onError('Не удалось произнести слово. Проверьте голосовые данные в настройках телефона.'),
            })).catch(() => onError('Озвучивание недоступно.'));
          }} />
        </View>
      </View>

      <Panel style={styles.details}>
        {word.translation ? <FieldTitle title="Перевод"><Txt selectable>{word.translation}</Txt></FieldTitle> : null}
        {word.definitions.length ? (
          <FieldTitle title={word.definitions.length === 1 ? 'Определение' : 'Определения'}>
            {word.definitions.map((definition, index) => <Txt key={index} selectable>{definition}</Txt>)}
          </FieldTitle>
        ) : null}
        {notes.map(([field, label]) => word[field] ? (
          <FieldTitle key={field} title={label}><Txt selectable>{word[field]}</Txt></FieldTitle>
        ) : null)}
        {lists.map(([field, label]) => word[field].length ? (
          <FieldTitle key={field} title={label}><Txt selectable>{word[field].join(' · ')}</Txt></FieldTitle>
        ) : null)}
        {word.sources.length ? (
          <FieldTitle title="Источники">
            {word.sources.map(source => (
              <Pressable key={source.id} accessibilityRole="link" style={styles.sourceLink}
                onPress={() => { void openUrl(source.url, data.settings.browser).catch(() => onError('Не удалось открыть ссылку.')); }}>
                <Icon name="link-outline" size={18} color={theme.green} />
                <Txt color={theme.green} style={styles.spacer}>{source.title || source.url}</Txt>
                <Icon name="open-outline" size={15} color={theme.green} />
              </Pressable>
            ))}
          </FieldTitle>
        ) : null}
        {!word.translation && !word.definitions.length && !word.personalNote ? (
          <View style={styles.detail}>
            <Txt color={theme.muted}>Добавьте определение или перевод, чтобы использовать карточку в тестах.</Txt>
            <Button label="Дополнить карточку" kind="secondary" onPress={onEdit} />
          </View>
        ) : null}
      </Panel>

      <Panel style={styles.metrics}>
        <Metric label="Обращения" value={String(lookups)} />
        <Metric label="Усвоение" value={`${getMastery(word)}%`} />
        <Metric label="Приоритет" value={`${Math.round(getPriority(data, word, now))}/100`} />
        <Metric label="Повторение" value={due == null ? '—' : due <= now ? 'Пора' : formatDate(due)} />
      </Panel>
      <Txt variant="small" color={theme.muted}>Добавлено {formatDate(word.addedAt)} · Важность {priorityLabels[word.manualPriority + 2]?.toLowerCase() ?? 'обычная'}</Txt>
    </Page>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  const theme = useTheme();
  return <View style={styles.metric}>
    <Txt variant="heading" color={theme.green}>{value}</Txt>
    <Txt variant="small" color={theme.muted}>{label}</Txt>
  </View>;
}

export function WordScreen({ data, word, isNew, onClose, onSave, onDelete, onError, now }: Props) {
  const theme = useTheme();
  const [editing, setEditing] = useState(isNew);
  const [more, setMore] = useState(false);
  const [showSources, setShowSources] = useState(word.sources.length > 0);
  const [draft, setDraft] = useState(word);
  const [listText, setListText] = useState(() => Object.fromEntries(lists.map(([key]) => [key, word[key].join(', ')])) as Record<typeof lists[number][0], string>);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState(false);
  const lastSaved = useRef(JSON.stringify(word));

  function field<K extends keyof Word>(key: K, value: Word[K]) {
    setDraft(current => ({ ...current, [key]: value }));
    setProblem('');
    setSaved(false);
  }

  function save() {
    const term = draft.term.trim();
    if (!term) return 'Введите слово или выражение.';
    const direction = directionFor(draft.directionId);
    if (data.words.some(other => other.id !== draft.id && other.directionId === draft.directionId &&
      normalizeTerm(other.term) === normalizeTerm(term))) return 'Карточка для этого слова уже существует в выбранном направлении.';

    const sources = draft.sources.filter(source => source.title.trim() || source.url.trim());
    if (sources.some(source => {
      try {
        const url = new URL(source.url.trim());
        return !['https:', 'http:'].includes(url.protocol) || !url.hostname || Boolean(url.username || url.password);
      } catch {
        return true;
      }
    })) return 'В каждой заполненной строке источника укажите полный адрес сайта.';
    const result = {
      ...draft,
      term,
      language: direction.from,
      translation: draft.translation.trim(),
      definitions: draft.definitions.map(definition => definition.trim()).filter(Boolean),
      transcription: draft.transcription.trim(),
      example: draft.example.trim(),
      context: draft.context.trim(),
      personalNote: draft.personalNote.trim(),
      synonyms: splitItems(listText.synonyms),
      antonyms: splitItems(listText.antonyms),
      related: splitItems(listText.related),
      tags: splitItems(listText.tags),
      sources: sources.map(source => ({ ...source, url: source.url.trim(), title: source.title.trim() })),
    };
    const signature = JSON.stringify(result);
    if (!isNew && signature === lastSaved.current) return null;
    const failure = onSave(result);
    if (!failure) lastSaved.current = signature;
    return failure;
  }

  function finish(close = false) {
    if (editing && (!isNew || !close)) {
      const failure = save();
      if (failure) {
        setProblem(failure);
        return;
      }
    }
    if (close || isNew) onClose();
    else setEditing(false);
  }

  useEffect(() => {
    if (isNew || !editing) return;
    const timer = setTimeout(() => {
      if (!save()) setSaved(true);
    }, 850);
    return () => clearTimeout(timer);
    // Only form input starts a new save timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, listText, editing, isNew]);

  useEffect(() => {
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      finish(true);
      return true;
    });
    return () => handler.remove();
  });

  if (!editing) {
    return <WordDetails data={data} word={word} onEdit={() => { setEditing(true); setDraft(word); }}
      onClose={onClose} onError={onError} now={now} />;
  }

  const definitions = draft.definitions.length ? draft.definitions : [''];
  const visibleDirections = enabledDirections(data.settings);

  return (
    <View style={styles.editor}>
      <Page contentContainerStyle={styles.page}>
        <View style={styles.top}>
          <IconButton name="arrow-back" label="Назад" onPress={() => finish(true)} />
          <View style={styles.spacer} />
          {saved && !isNew ? <Txt variant="small" color={theme.muted}>Сохранено</Txt> : null}
        </View>
        <View style={styles.detail}>
          <Txt variant="title" accessibilityRole="header">{isNew ? 'Новое слово' : 'Редактировать'}</Txt>
          <View style={styles.wrap}>
            {DIRECTIONS.filter(direction => direction.id === draft.directionId
              || visibleDirections.some(visible => visible.id === direction.id)).map(direction => (
              <Chip key={direction.id} label={direction.label} selected={direction.id === draft.directionId}
                onPress={() => field('directionId', direction.id)} />
            ))}
          </View>
        </View>
        <Input label="Слово или выражение" value={draft.term} onChangeText={value => field('term', value)}
          placeholder="Например, конъюнктура" autoCapitalize="none" maxLength={500} />
        {directionFor(draft.directionId).to !== directionFor(draft.directionId).from || draft.translation ? (
          <Input label="Перевод" value={draft.translation} onChangeText={value => field('translation', value)}
            placeholder="Варианты через точку с запятой" multiline />
        ) : null}
        <View style={styles.detail}>
          {definitions.map((text, index) => (
            <View key={index} style={styles.definitionRow}>
              <View style={styles.spacer}>
                <Input label={index === 0 ? 'Определение' : `Определение ${index + 1}`}
                  value={text} onChangeText={value => field('definitions', definitions.map((entry, pos) => pos === index ? value : entry))}
                  placeholder="Вставьте или напишите своими словами" multiline />
              </View>
              {index > 0 ? (
                <IconButton label={`Удалить определение ${index + 1}`} name="close-outline"
                  onPress={() => field('definitions', definitions.filter((_, pos) => pos !== index))} />
              ) : null}
            </View>
          ))}
          <View style={styles.wrap}>
            <Chip label="Из буфера" icon="clipboard-outline" onPress={() => {
              void Clipboard.getStringAsync().then(value => {
                if (!value.trim()) return onError('Буфер обмена пуст.');
                field('definitions', definitions[0] ? [...definitions, value] : [value, ...definitions.slice(1)]);
              }).catch(() => onError('Не удалось прочитать буфер обмена. Вставьте текст через меню поля.'));
            }} />
            <Chip label="Ещё определение" icon="add" onPress={() => field('definitions', [...definitions, ''])} />
          </View>
        </View>
        <View style={styles.detail}>
          <Button kind="secondary" label={showSources ? 'Свернуть источники' : 'Добавить источник'}
            icon={showSources ? 'chevron-up' : 'link-outline'} onPress={() => {
              if (!showSources && draft.sources.length === 0) field('sources', [{ id: makeId(), title: '', url: '' }]);
              setShowSources(!showSources);
            }} />
          {showSources ? (
            <View style={styles.detail}>
              {draft.sources.map((source, index) => (
                <Panel key={source.id} style={styles.detail}>
                  <View style={styles.top}>
                    <Txt variant="label">Источник {index + 1}</Txt>
                    <IconButton name="close-outline" label="Удалить источник"
                      onPress={() => field('sources', draft.sources.filter(item => item.id !== source.id))} />
                  </View>
                  <Input label="Название сайта" value={source.title}
                    onChangeText={title => field('sources', draft.sources.map(item => item.id === source.id ? { ...item, title } : item))} />
                  <Input label="Ссылка на страницу" value={source.url} placeholder="https://" keyboardType="url" autoCapitalize="none"
                    onChangeText={url => field('sources', draft.sources.map(item => item.id === source.id ? { ...item, url } : item))} />
                </Panel>
              ))}
              <Button kind="ghost" label="Ещё источник" icon="add" onPress={() => {
                field('sources', [...draft.sources, { id: makeId(), title: '', url: '' }]);
              }} />
            </View>
          ) : null}
        </View>

        <Button label={more ? 'Свернуть детали' : 'Ещё детали'} kind="secondary"
          icon={more ? 'chevron-up' : 'chevron-down'} onPress={() => setMore(!more)} />
        {more ? (
          <View style={styles.pageFields}>
            <Input label="Транскрипция" value={draft.transcription} onChangeText={value => field('transcription', value)} />
            {notes.map(([key, label, placeholder]) => (
              <Input key={key} label={label} placeholder={placeholder} multiline value={draft[key]}
                onChangeText={value => field(key, value)} />
            ))}
            {lists.map(([key, label]) => (
              <Input key={key} label={label} placeholder="Через запятую" value={listText[key]} onChangeText={value => {
                setListText(current => ({ ...current, [key]: value }));
                setSaved(false);
              }} />
            ))}
            <View style={styles.detail}>
              <Txt variant="label">Подборки</Txt>
              {data.collections.length ? (
                <View style={styles.wrap}>{data.collections.map(collection => (
                  <Chip key={collection.id} label={collection.name} selected={draft.collectionIds.includes(collection.id)}
                    onPress={() => field('collectionIds', draft.collectionIds.includes(collection.id)
                      ? draft.collectionIds.filter(id => id !== collection.id) : [...draft.collectionIds, collection.id])} />
                ))}</View>
              ) : <Txt variant="small" color={theme.muted}>Подборки создаются в разделе «Словарь».</Txt>}
            </View>
            <View style={styles.detail}>
              <Txt variant="label">Важность слова</Txt>
              <View style={styles.wrap}>{priorityLabels.map((label, index) => (
                <Chip key={label} label={label} selected={draft.manualPriority === index - 2}
                  onPress={() => field('manualPriority', index - 2)} />
              ))}</View>
            </View>
            {!isNew ? <Button label="Удалить карточку" kind="danger" icon="trash-outline" onPress={onDelete} /> : null}
          </View>
        ) : null}
      </Page>
      <View style={[styles.dock, { backgroundColor: theme.bg, borderColor: theme.border }]}>
        <View style={styles.dockContent}>
          {problem ? <Txt accessibilityRole="alert" variant="small" color={theme.danger}>{problem}</Txt> : null}
          <Button label={isNew ? 'Сохранить слово' : 'Готово'} icon="checkmark" onPress={() => finish()} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  spacer: { flex: 1, minWidth: 0 },
  page: { gap: 17 },
  hero: { gap: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  spoken: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  details: { gap: 14 },
  detail: { gap: 7 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  metric: { flexGrow: 1, flexBasis: '43%', gap: 2 },
  sourceLink: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 36 },
  editor: { flex: 1 },
  definitionRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 7 },
  pageFields: { gap: 15 },
  dock: { borderTopWidth: 1 },
  dockContent: { width: '100%', maxWidth: 620, alignSelf: 'center', paddingHorizontal: 22, paddingVertical: 10, gap: 6 },
});
