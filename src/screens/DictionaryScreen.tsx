import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getDueDates, getMastery, getPriorityScores } from '../learning';
import { languageName, makeId, normalizeTerm, pluralWords, sortDecks } from '../model';
import type { AppData, Collection, Word } from '../model';
import { Button, Chip, Icon, IconButton, Input, Page, Panel, Txt, useTheme } from '../ui';
import { countLookups, offsetDays, startOfDay } from './libraryMetrics';

type Props = {
  data: AppData;
  onOpenWord: (id: string) => void;
  onAddWord: () => void;
  onSaveCollection: (collection: Collection) => void;
  onDeleteCollection: (id: string) => void;
  onSelectDeck?: (id: string | null) => void;
  onOpenDecks?: () => void;
};

const sortedBy = [
  { id: 'alpha', label: 'Алфавит' },
  { id: 'added', label: 'Добавление' },
  { id: 'frequency', label: 'Обращения' },
  { id: 'mastery', label: 'Усвоение' },
  { id: 'priority', label: 'Приоритет' },
  { id: 'language', label: 'Язык' },
  { id: 'category', label: 'Подборка' },
  { id: 'due', label: 'Повторение' },
] as const;
type SortKey = typeof sortedBy[number]['id'];
type Sheet = 'options' | 'collections' | 'edit' | 'delete' | null;
type Filters = Record<'language' | 'added' | 'frequency' | 'mastery' | 'priority' | 'due', string>;
const defaultFilters: Filters = { language: '', added: '', frequency: '', mastery: '', priority: '', due: '' };
const collator = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });

const filterGroups: { key: Exclude<keyof Filters, 'language'>; label: string; options: [string, string][] }[] = [
  { key: 'added', label: 'Дата добавления', options: [['7', 'За неделю'], ['30', 'За месяц']] },
  { key: 'frequency', label: 'Обращения', options: [['zero', 'Пока нет'], ['one', 'Одно'], ['many', 'Два и больше']] },
  { key: 'mastery', label: 'Усвоение', options: [['new', 'Без воспроизведения'], ['learning', 'Изучаю'], ['learned', '80% и выше']] },
  { key: 'priority', label: 'Приоритет', options: [['low', 'До 35'], ['normal', '35–64'], ['high', '65 и выше']] },
  { key: 'due', label: 'Следующее повторение', options: [['today', 'Сегодня и ранее'], ['future', 'Позже'], ['none', 'Без даты']] },
];

function searchable(word: Word, collectionNames: string[]) {
  return normalizeTerm([
    word.term, word.translation, ...word.definitions, word.context, word.example, word.personalNote,
    ...word.synonyms, ...word.antonyms, ...word.related, ...word.tags, ...collectionNames,
  ].join(' '));
}

export function DictionaryScreen({ data, onOpenWord, onAddWord, onSaveCollection, onDeleteCollection, onSelectDeck, onOpenDecks }: Props) {
  const theme = useTheme();
  const { bottom } = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [localDeckId, setLocalDeckId] = useState<string | null | undefined>();
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [sortKey, setSortKey] = useState<SortKey>('alpha');
  const [descending, setDescending] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [draft, setDraft] = useState<Collection | null>(null);
  const [limit, setLimit] = useState(50);

  const lookupCounts = useMemo(() => countLookups(data.lookups), [data.lookups]);
  const languages = useMemo(() => [...new Set(data.words.map(word => word.language))]
    .sort((a, b) => collator.compare(languageName(a), languageName(b))), [data.words]);
  const collectionNames = useMemo(() => new Map(data.collections.map(item => [item.id, item.name])), [data.collections]);
  const decks = useMemo(() => sortDecks(data), [data]);
  const hasLocalDeckSelection = !onSelectDeck && localDeckId !== undefined;
  const selectedDeckId = hasLocalDeckSelection ? localDeckId : data.settings.activeDeckId;
  const activeDeck = decks.find(deck => deck.id === selectedDeckId);
  const scopedWords = useMemo(() => activeDeck
    ? data.words.filter(word => word.collectionIds.includes(activeDeck.id))
    : data.words, [activeDeck, data.words]);
  const activeFilters = Object.values(filters).filter(Boolean).length;
  const now = Date.now();
  const today = startOfDay(now);
  const tomorrow = offsetDays(today, 1);

  const words = useMemo(() => {
    const priorities = filters.priority || sortKey === 'priority' ? getPriorityScores(data) : new Map<string, number>();
    const dueDates = getDueDates(data);
    const tokens = normalizeTerm(query).split(' ').filter(Boolean);
    const candidates = scopedWords.map(word => {
      const categories = word.collectionIds
        .map(id => collectionNames.get(id))
        .filter((name): name is string => !!name)
        .sort(collator.compare);
      return {
        word, categories, frequency: lookupCounts.get(word.id) ?? 0, mastery: getMastery(word),
        due: dueDates.get(word.id) ?? null, priority: priorities.get(word.id) ?? 0,
      };
    }).filter(row => {
      const { word, categories, frequency, mastery, due, priority } = row;
      if (filters.language && word.language !== filters.language) return false;
      if (filters.added && word.addedAt < offsetDays(today, 1 - Number(filters.added))) return false;
      if (filters.frequency === 'zero' && frequency !== 0) return false;
      if (filters.frequency === 'one' && frequency !== 1) return false;
      if (filters.frequency === 'many' && frequency < 2) return false;
      if (filters.mastery === 'new' && (word.recall?.reps ?? 0) > 0) return false;
      if (filters.mastery === 'learning' && ((word.recall?.reps ?? 0) === 0 || mastery >= 80)) return false;
      if (filters.mastery === 'learned' && mastery < 80) return false;
      if (filters.priority === 'low' && priority >= 35) return false;
      if (filters.priority === 'normal' && (priority < 35 || priority >= 65)) return false;
      if (filters.priority === 'high' && priority < 65) return false;
      if (filters.due === 'today' && (due === null || due >= tomorrow)) return false;
      if (filters.due === 'future' && (due === null || due < tomorrow)) return false;
      if (filters.due === 'none' && due !== null) return false;
      if (tokens.length === 0) return true;
      const text = searchable(word, categories);
      return tokens.every(token => text.includes(token));
    });

    return candidates.sort((a, b) => {
      let result = 0;
      switch (sortKey) {
        case 'alpha': result = collator.compare(a.word.term, b.word.term); break;
        case 'added': result = a.word.addedAt - b.word.addedAt; break;
        case 'frequency': result = a.frequency - b.frequency; break;
        case 'mastery': result = a.mastery - b.mastery; break;
        case 'priority': result = a.priority - b.priority; break;
        case 'language': result = collator.compare(languageName(a.word.language), languageName(b.word.language)); break;
        case 'category':
          if (!!a.categories.length !== !!b.categories.length) return a.categories.length ? -1 : 1;
          result = collator.compare(a.categories[0] ?? '', b.categories[0] ?? '');
          break;
        case 'due':
          if (a.due === null || b.due === null) {
            if (a.due !== b.due) return a.due === null ? 1 : -1;
          } else result = a.due - b.due;
          break;
      }
      return (descending ? -result : result) || collator.compare(a.word.term, b.word.term);
    });
  }, [collectionNames, data, descending, filters, lookupCounts, query, scopedWords, sortKey, today, tomorrow]);

  function selectDeck(id: string | null) {
    if (onSelectDeck) onSelectDeck(id);
    else setLocalDeckId(id);
    setLimit(50);
  }

  function selectSort(value: SortKey) {
    setSortKey(value);
    setDescending(['added', 'frequency', 'mastery', 'priority'].includes(value));
    setLimit(50);
  }

  function selectFilter(key: keyof Filters, value: string) {
    setFilters(current => ({ ...current, [key]: value }));
    setLimit(50);
  }

  function reset() {
    setFilters(defaultFilters);
    setQuery('');
    setLimit(50);
  }

  function editCollection(collection?: Collection) {
    setDraft(collection ?? { id: makeId(), name: '' });
    setSheet('edit');
  }

  const draftName = draft?.name.trim() ?? '';
  const alreadyExists = !!draft && data.collections.some(collection =>
    collection.id !== draft.id && normalizeTerm(collection.name) === normalizeTerm(draftName));
  const editingExisting = !!draft && data.collections.some(collection => collection.id === draft.id);
  const sortLabel = sortedBy.find(item => item.id === sortKey)?.label ?? sortedBy[0].label;
  const sheetTitle = sheet === 'options' ? 'Порядок и фильтры'
    : sheet === 'collections' ? 'Подборки'
      : sheet === 'delete' ? 'Удалить подборку?'
        : editingExisting ? 'Редактировать подборку' : 'Новая подборка';

  function showCollections() {
    setDraft(null);
    setSheet('collections');
  }

  function saveCollection() {
    if (!draft || !draftName || alreadyExists) return;
    onSaveCollection({ ...draft, name: draftName });
    showCollections();
  }

  function deleteCollection() {
    if (!draft) return;
    onDeleteCollection(draft.id);
    if (!onSelectDeck && activeDeck?.id === draft.id) selectDeck(null);
    showCollections();
  }

  function chipRow(label: string, key: keyof Filters, options: [string, string][]) {
    return <View style={styles.controlGroup}>
      <Txt variant="label">{label}</Txt>
      <View style={styles.wrap}>
        <Chip label="Все" selected={filters[key] === ''} onPress={() => selectFilter(key, '')} />
        {options.map(([value, name]) =>
          <Chip key={value} label={name} selected={filters[key] === value} onPress={() => selectFilter(key, value)} />)}
      </View>
    </View>;
  }

  return <>
    <Page keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <View style={styles.flex}>
          <Txt variant="title">Словарь</Txt>
          <Txt variant="body" color={theme.muted} numberOfLines={2}>
            {scopedWords.length} {pluralWords(scopedWords.length)}{activeDeck ? ` в наборе «${activeDeck.name}»` : ' в словаре'}
          </Txt>
        </View>
        {scopedWords.length > 0 && <Pressable
          accessibilityRole="button"
          accessibilityLabel="Добавить слово"
          onPress={onAddWord}
          style={({ pressed }) => [styles.add, { backgroundColor: theme.accent, opacity: pressed ? 0.75 : 1 }]}
        ><Icon name="add" size={27} color={theme.accentText} /></Pressable>}
      </View>

      <View style={styles.search}>
        <Input
          accessibilityLabel="Поиск по словарю"
          placeholder="Поиск по словарю"
          value={query}
          onChangeText={value => { setQuery(value); setLimit(50); }}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
        />
      </View>

      <View style={styles.controls}>
        <Chip
          icon="options-outline"
          label={activeFilters ? `Фильтры (${activeFilters})` : sortLabel}
          selected={activeFilters > 0}
          onPress={() => setSheet('options')}
        />
        {onOpenDecks ? <>
          <Chip icon="albums-outline" label="Наборы карточек" onPress={onOpenDecks} />
          <IconButton name="create-outline" label="Управление подборками" onPress={showCollections} style={styles.manage} />
        </> : <Chip icon="folder-open-outline" label="Подборки" onPress={showCollections} />}
      </View>

      {decks.length > 0 && <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.categoryScroller}
        accessibilityLabel="Активный набор"
      >
        <Chip label="Все слова" selected={!activeDeck} onPress={() => selectDeck(null)} />
        {decks.map(collection => <Chip
          key={collection.id}
          label={collection.name}
          selected={activeDeck?.id === collection.id}
          onPress={() => selectDeck(collection.id)}
        />)}
      </ScrollView>}

      {words.length > 0
        ? <View style={styles.wordList}>
          {words.length !== scopedWords.length && <Txt variant="small" color={theme.muted}>Найдено: {words.length}</Txt>}
          {words.slice(0, limit).map(({ word, categories, due, frequency }) => {
            const description = word.translation || word.definitions[0] || word.personalNote;
            const overdue = due !== null && due <= now;
            return <Pressable
              key={word.id}
              onPress={() => onOpenWord(word.id)}
              accessibilityRole="button"
              accessibilityLabel={`Открыть карточку: ${word.term}`}
              style={({ pressed }) => [styles.word, { backgroundColor: pressed ? theme.surfaceAlt : theme.surface, borderColor: theme.border }]}
            >
              <View style={[styles.letter, { backgroundColor: word.language === 'en' ? theme.softLavender : theme.softGreen }]}>
                <Txt variant="heading" color={theme.text}>{[...word.term][0]?.toUpperCase() ?? '?'}</Txt>
              </View>
              <View style={styles.flex}>
                <Txt variant="heading" numberOfLines={1}>{word.term}</Txt>
                {!!description && <Txt variant="small" color={theme.muted} numberOfLines={1}>{description}</Txt>}
                <Txt variant="small" color={theme.muted} numberOfLines={1}>
                  {[languageName(word.language), categories[0], frequency ? `${frequency} обр.` : undefined].filter(Boolean).join(' · ')}
                </Txt>
              </View>
              {overdue && <View accessibilityLabel="Ожидает повторения" style={[styles.dot, { backgroundColor: theme.accent }]} />}
              <Icon name="chevron-forward" size={17} color={theme.muted} />
            </Pressable>;
          })}
          {words.length > limit && <Button
            label={`Показать ещё ${Math.min(50, words.length - limit)}`}
            kind="secondary"
            onPress={() => setLimit(value => value + 50)}
          />}
        </View>
        : <Panel style={styles.empty}>
          <View style={[styles.emptyIcon, { backgroundColor: theme.softLavender }]}>
            <Icon name={scopedWords.length ? 'search-outline' : 'library-outline'} size={26} color={theme.text} />
          </View>
          <Txt variant="heading">
            {scopedWords.length ? 'Карточки не найдены' : activeDeck ? 'Набор пока пуст' : 'Словарь пока пуст'}
          </Txt>
          <Txt variant="body" color={theme.muted} style={styles.center}>
            {scopedWords.length ? 'Измените запрос или сбросьте фильтры.' : 'Сохраните слово или выражение, чтобы вернуться к нему позже.'}
          </Txt>
          <Button
            label={scopedWords.length ? 'Сбросить фильтры' : 'Добавить слово'}
            kind={scopedWords.length ? 'secondary' : 'primary'}
            onPress={scopedWords.length ? reset : onAddWord}
          />
        </Panel>}
    </Page>

    <Modal
      visible={sheet !== null}
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (sheet === 'delete') setSheet('edit');
        else if (sheet === 'edit') showCollections();
        else setSheet(null);
      }}
    >
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.overlay}>
        <Pressable accessibilityLabel="Закрыть окно" accessibilityRole="button" onPress={() => setSheet(null)} style={StyleSheet.absoluteFill} />
        <View style={[styles.sheet, { backgroundColor: theme.surface, borderColor: theme.border, paddingBottom: Math.max(28, bottom + 12) }]}>
          <View style={styles.sheetHeader}>
            <Txt variant="heading" style={styles.flex}>{sheetTitle}</Txt>
            <Pressable accessibilityLabel="Закрыть" accessibilityRole="button" onPress={() => setSheet(null)} style={styles.iconButton}>
              <Icon name="close" size={24} color={theme.text} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetContent}>
            {sheet === 'options' && <>
              <View style={styles.controlGroup}>
                <Txt variant="label">Сортировать по</Txt>
                <View style={styles.wrap}>
                  {sortedBy.map(item => <Chip key={item.id} label={item.label} selected={sortKey === item.id} onPress={() => selectSort(item.id)} />)}
                </View>
                <Chip
                  icon={descending ? 'arrow-down-outline' : 'arrow-up-outline'}
                  label={descending ? 'Обратный порядок' : 'Прямой порядок'}
                  onPress={() => setDescending(value => !value)}
                />
              </View>
              {languages.length > 0 && chipRow('Язык слова', 'language', languages.map(code => [code, languageName(code)]))}
              {filterGroups.map(group => <View key={group.key}>{chipRow(group.label, group.key, group.options)}</View>)}
              <View style={styles.wrap}>
                <Button label="Готово" onPress={() => setSheet(null)} />
                <Button label="Сбросить фильтры" kind="ghost" disabled={!activeFilters} onPress={() => { setFilters(defaultFilters); setLimit(50); }} />
              </View>
            </>}

            {sheet === 'collections' && <>
              {data.collections.length === 0
                ? <Txt variant="body" color={theme.muted}>Объединяйте карточки по теме. Одно слово может входить в несколько подборок.</Txt>
                : decks.map(collection => <Pressable
                  key={collection.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Редактировать подборку: ${collection.name}`}
                  onPress={() => editCollection(collection)}
                  style={[styles.collection, { borderBottomColor: theme.border }]}
                >
                  <Icon name="folder-outline" size={21} color={theme.muted} />
                  <Txt variant="body" style={styles.flex}>{collection.name}</Txt>
                  <Icon name="pencil-outline" size={19} color={theme.muted} />
                </Pressable>)}
              <Button label="Создать подборку" icon="add-outline" onPress={() => editCollection()} />
            </>}

            {sheet === 'edit' && draft && <>
              <Input
                label="Название"
                placeholder="Например, философия"
                value={draft.name}
                maxLength={70}
                onChangeText={name => setDraft(value => value && ({ ...value, name }))}
                onSubmitEditing={saveCollection}
                returnKeyType="done"
              />
              {alreadyExists && <Txt variant="small" color={theme.danger}>Подборка с таким названием уже есть.</Txt>}
              <Button label="Сохранить подборку" disabled={!draftName || alreadyExists} onPress={saveCollection} />
              <Button label="К списку подборок" kind="ghost" onPress={showCollections} />
              {editingExisting && <Button label="Удалить подборку" kind="danger" onPress={() => setSheet('delete')} />}
            </>}

            {sheet === 'delete' && draft && <>
              <Txt variant="body" color={theme.muted}>Подборка «{draft.name}» будет удалена из всех карточек.</Txt>
              <Button label="Удалить подборку" kind="danger" onPress={deleteCollection} />
              <Button label="Отмена" kind="secondary" onPress={() => setSheet('edit')} />
            </>}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  flex: { flex: 1, minWidth: 0 },
  add: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  search: { marginTop: 22 },
  controls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 12 },
  manage: { width: 44, height: 44, borderRadius: 10 },
  categoryScroller: { paddingTop: 12, paddingBottom: 2, gap: 8 },
  wordList: { gap: 8, marginTop: 18 },
  word: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 18, padding: 11 },
  letter: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  empty: { alignItems: 'center', gap: 11, marginTop: 24, paddingVertical: 28 },
  emptyIcon: { alignItems: 'center', justifyContent: 'center', width: 52, height: 52, borderRadius: 16 },
  center: { textAlign: 'center', maxWidth: 320 },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', backgroundColor: '#0A130BB0', paddingHorizontal: 0 },
  sheet: { width: '100%', maxWidth: 680, maxHeight: '90%', padding: 20, borderTopLeftRadius: 26, borderTopRightRadius: 26, borderWidth: 1 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 12 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sheetContent: { gap: 16, paddingBottom: 4 },
  controlGroup: { gap: 8, alignItems: 'flex-start' },
  wrap: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  collection: { flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, minHeight: 44, paddingBottom: 8 },
});
