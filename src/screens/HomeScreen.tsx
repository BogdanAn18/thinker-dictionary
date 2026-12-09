import React, { useMemo, useRef } from 'react';
import { Keyboard, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { getDueDates } from '../learning';
import { activeDeck, directionFor, enabledDirections, normalizeTerm, pluralWords, sortDecks, type AppData, type Word } from '../model';
import { buildSearchUrl, getSources, openUrl } from '../services/search';
import { Button, Chip, Icon, Page, Txt, useTheme, type IconName } from '../ui';

type Props = {
  data: AppData;
  query: string;
  searched: boolean;
  onQuery: (value: string) => void;
  onDirection: (id: string) => void;
  onSearch: () => void;
  onOpenWord: (id: string) => void;
  onAddWord: (term?: string) => void;
  onDictionary: () => void;
  onReview: () => void;
  onOpenDecks: () => void;
  onSelectDeck: (id: string | null) => void;
  onError: (message: string) => void;
  now: number;
};

const sourceIcons: Record<string, IconName> = {
  google: 'search-outline', yandex: 'search-outline', cambridge: 'book-outline',
  gramota: 'reader-outline', wiktionary: 'library-outline', wikipedia: 'globe-outline',
};

function WordRow({ word, onOpen }: { word: Word; onOpen: () => void }) {
  const theme = useTheme();
  const summary = word.translation || word.definitions[0] || word.personalNote;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onOpen}
      style={({ pressed }) => [styles.wordRow, { borderColor: theme.border }, pressed && styles.pressed]}
    >
      <View style={[styles.languageIcon, { backgroundColor: word.language === 'en' ? theme.softLavender : theme.softGreen }]}>
        <Txt variant="label" color={theme.text} style={{ fontSize: 11 }}>{word.language.toUpperCase()}</Txt>
      </View>
      <View style={styles.flex}>
        <Txt style={styles.wordName} numberOfLines={1}>{word.term}</Txt>
        {summary ? <Txt variant="small" color={theme.muted} numberOfLines={1}>{summary}</Txt> : null}
      </View>
      <Icon name="chevron-forward" size={16} color={theme.muted} />
    </Pressable>
  );
}

export function HomeScreen({
  data, query, searched, onQuery, onDirection, onSearch, onOpenWord, onAddWord,
  onDictionary, onReview, onOpenDecks, onSelectDeck, onError, now,
}: Props) {
  const theme = useTheme();
  const searchInput = useRef<TextInput>(null);
  const direction = directionFor(data.settings.directionId);
  const directions = enabledDirections(data.settings);
  const selectedDeck = activeDeck(data);
  const decks = useMemo(() => sortDecks(data), [data]);
  const showDecks = data.settings.deckDisplay === 'always'
    || (data.settings.deckDisplay === 'when-needed' && (decks.length > 1 || Boolean(selectedDeck)));
  const dueDates = useMemo(() => getDueDates(data), [data]);
  const due = data.words.filter(word => {
    const at = dueDates.get(word.id);
    return at != null && at <= now && (!selectedDeck || word.collectionIds.includes(selectedDeck.id));
  }).length;
  const recent = useMemo(() => {
    const times = new Map<string, number>();
    for (const event of data.lookups) times.set(event.wordId, Math.max(event.at, times.get(event.wordId) ?? 0));
    return data.words.filter(word => times.has(word.id) && (!selectedDeck || word.collectionIds.includes(selectedDeck.id)))
      .sort((a, b) => times.get(b.id)! - times.get(a.id)!)
      .slice(0, 4);
  }, [data.lookups, data.words, selectedDeck]);

  const resultQuery = query.trim();
  const alternate = searched && resultQuery
    ? data.words.filter(word => word.language === direction.from && normalizeTerm(word.term) === normalizeTerm(resultQuery))
    : [];

  function submit() {
    if (!resultQuery) {
      searchInput.current?.focus();
      return;
    }
    Keyboard.dismiss();
    onSearch();
  }

  return (
    <Page contentContainerStyle={styles.page}>
      <View style={styles.intro}>
        <Txt variant="title" accessibilityRole="header" style={styles.title}>Найти слово</Txt>
        <Txt color={theme.muted}>Слова, термины и выражения</Txt>
      </View>

      <View style={[styles.searchPanel, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <View style={[styles.directions, { backgroundColor: theme.surfaceAlt }]} accessibilityLabel="Направление перевода">
          {directions.map(item => (
            <Pressable
              key={item.id}
              onPress={() => onDirection(item.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: item.id === direction.id }}
              {...(Platform.OS === 'web' ? { 'aria-pressed': item.id === direction.id } : {})}
              style={({ pressed }) => [
                styles.direction,
                item.id === direction.id && { backgroundColor: theme.surface, borderColor: theme.border },
                pressed && styles.pressed,
              ]}
            >
              <Txt variant="label" color={item.id === direction.id ? theme.text : theme.muted} style={styles.directionLabel}>
                {item.label}
              </Txt>
            </Pressable>
          ))}
        </View>

        <View style={styles.searchRow}>
          <Icon name="search-outline" size={21} color={theme.muted} />
          <TextInput
            ref={searchInput}
            accessibilityLabel="Поиск слова или выражения"
            placeholder={direction.from === 'en' ? 'Слово или выражение' : 'Например, амбивалентность'}
            placeholderTextColor={theme.muted}
            value={query}
            onChangeText={onQuery}
            onSubmitEditing={submit}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={500}
            style={[styles.searchInput, { color: theme.text }]}
          />
          {query.length > 0 ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Очистить поиск" onPress={() => onQuery('')} hitSlop={8}>
              <Icon name="close-circle" size={18} color={theme.muted} />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Найти"
            onPress={submit}
            style={({ pressed }) => [styles.searchButton, { backgroundColor: theme.accent }, pressed && styles.pressed]}
          >
            <Icon name="arrow-forward" color={theme.accentText} size={22} />
          </Pressable>
        </View>
      </View>

      {searched && resultQuery ? (
        <View style={styles.results}>
          {alternate.length > 0 ? (
            <View style={styles.resultsSection}>
              <Txt variant="heading" accessibilityRole="header">В личном словаре</Txt>
              {alternate.map(word => <WordRow key={word.id} word={word} onOpen={() => onOpenWord(word.id)} />)}
            </View>
          ) : null}
          <View style={styles.resultsSection}>
            <View style={styles.sectionHeader}>
              <Txt variant="heading" accessibilityRole="header">Поиск в интернете</Txt>
              <Icon name="globe-outline" size={23} color={theme.green} />
            </View>
            <Txt color={theme.muted}>Откройте источник, затем сохраните подходящее определение в карточку.</Txt>
            <View style={styles.sources}>
              {getSources(data.settings, direction.id).map(source => (
                <Pressable
                  key={source.id}
                  accessibilityRole="button"
                  onPress={() => {
                    try {
                      const url = buildSearchUrl(source, resultQuery, direction.id);
                      void openUrl(url, data.settings.browser).catch(() => onError('Не удалось открыть источник. Проверьте подключение и ссылку.'));
                    } catch {
                      onError('Проверьте адрес источника в настройках.');
                    }
                  }}
                  style={({ pressed }) => [
                    styles.source, { backgroundColor: theme.surface, borderColor: theme.border }, pressed && styles.pressed,
                  ]}
                >
                  <Icon name={sourceIcons[source.id] ?? 'link-outline'} size={18} color={theme.green} />
                  <Txt variant="label" style={styles.flex}>{source.title}</Txt>
                  <Icon name="open-outline" size={14} color={theme.muted} />
                </Pressable>
              ))}
            </View>
            <Button label="Создать карточку" icon="add" onPress={() => onAddWord(resultQuery)} />
          </View>
        </View>
      ) : (
        <>
          {selectedDeck && !showDecks ? <Txt variant="small" color={theme.muted}>Активный набор · {selectedDeck.name}</Txt> : null}
          {showDecks ? (
            <View style={styles.deckRow}>
              <View style={styles.sectionHeader}>
                <Txt variant="label" color={theme.muted}>Активный набор</Txt>
                <Pressable accessibilityRole="button" onPress={onOpenDecks} style={styles.allButton}>
                  <Txt variant="label" color={theme.green}>Наборы карточек</Txt>
                  <Icon name="chevron-forward" size={15} color={theme.green} />
                </Pressable>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.deckChips}>
                <Chip label="Все слова" selected={!selectedDeck} onPress={() => onSelectDeck(null)} />
                {decks.map(deck => <Chip key={deck.id} label={deck.name} selected={selectedDeck?.id === deck.id} onPress={() => onSelectDeck(deck.id)} />)}
              </ScrollView>
            </View>
          ) : data.settings.deckDisplay !== 'hidden' ? (
            <Button label="Наборы карточек" kind="secondary" icon="albums-outline" onPress={onOpenDecks} />
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Повторение. К повторению ${due} ${pluralWords(due)}. Начать тест`}
            onPress={onReview}
            style={({ pressed }) => [styles.review, pressed && styles.pressed]}
          >
            <View style={styles.reviewText}>
              <View style={styles.eyebrowRow}>
                <View style={styles.dot} />
                <Txt variant="label" color="#D7EF9A" style={styles.eyebrow}>К ПОВТОРЕНИЮ</Txt>
              </View>
              <View style={styles.numberRow}>
                <Txt color="#F6F7EE" style={styles.number}>{due}</Txt>
                <Txt color="#E5ECD8" style={styles.numberLabel}>{pluralWords(due)}</Txt>
              </View>
              <View style={styles.startRow}>
                <Txt variant="label" color="#D7EF9A">Начать тест</Txt>
                <Icon name="arrow-forward" color="#D7EF9A" size={16} />
              </View>
            </View>
            <View style={styles.art} pointerEvents="none" accessible={false}>
              <View style={[styles.orbit, styles.orbitWide]} />
              <View style={[styles.orbit, styles.orbitSmall]} />
              <View style={styles.backCard} />
              <View style={styles.frontCard}>
                <Icon name="repeat-outline" size={27} color="#263A2C" />
                <View style={styles.cardLine} />
              </View>
              <Icon name="sparkles" size={22} color="#E5F0CC" />
            </View>
          </Pressable>

          <View style={styles.recent}>
            <View style={styles.sectionHeader}>
              <Txt variant="heading" accessibilityRole="header">Недавние слова</Txt>
              {recent.length > 0 ? (
                <Pressable accessibilityRole="button" onPress={onDictionary} style={styles.allButton}>
                  <Txt variant="label" color={theme.green}>Все слова</Txt>
                  <Icon name="arrow-forward" size={15} color={theme.green} />
                </Pressable>
              ) : null}
            </View>

            {recent.length > 0 ? (
              <View>{recent.map(word => <WordRow key={word.id} word={word} onOpen={() => onOpenWord(word.id)} />)}</View>
            ) : (
              <View style={[styles.historyEmpty, { borderColor: theme.border, backgroundColor: theme.surface }]}>
                <View style={[styles.historyIcon, { backgroundColor: theme.softLavender }]}>
                  <Icon name="time-outline" size={23} color={theme.text} />
                </View>
                <View style={styles.flex}>
                  <Txt style={styles.wordName}>Здесь будут ваши слова</Txt>
                  <Txt variant="small" color={theme.muted}>После поиска или сохранения карточки.</Txt>
                </View>
              </View>
            )}
            <Button label="Добавить слово" icon="add" kind="secondary" onPress={() => onAddWord()} style={styles.addButton} />
          </View>
        </>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  deckRow: { gap: 5 },
  deckChips: { gap: 7, alignItems: 'center' },
  page: { gap: 20, paddingTop: 16 },
  intro: { gap: 4 },
  title: { fontSize: 37, lineHeight: 44, letterSpacing: -1.6 },
  searchPanel: { padding: 8, borderRadius: 19, borderWidth: 1, gap: 4 },
  directions: { flexDirection: 'row', borderRadius: 11, padding: 3, gap: 2 },
  direction: {
    flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 36, paddingHorizontal: 2,
    borderRadius: 8, borderWidth: 1, borderColor: 'transparent',
  },
  directionLabel: { textAlign: 'center', fontSize: 12 },
  searchRow: { minHeight: 53, flexDirection: 'row', alignItems: 'center', paddingLeft: 9, gap: 8 },
  searchInput: { flex: 1, minWidth: 0, fontFamily: 'Manrope_500Medium', fontSize: 15, paddingVertical: 10 },
  searchButton: { width: 43, height: 43, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  review: {
    minHeight: 150, backgroundColor: '#22392D', borderRadius: 20, paddingHorizontal: 17,
    paddingVertical: 16, overflow: 'hidden', justifyContent: 'center',
  },
  reviewText: { zIndex: 1, alignSelf: 'flex-start', gap: 5 },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#D7EF9A' },
  eyebrow: { fontSize: 10, letterSpacing: 1.65 },
  numberRow: { flexDirection: 'row', alignItems: 'baseline', gap: 7 },
  number: { fontSize: 41, lineHeight: 47, fontFamily: 'Manrope_800ExtraBold', letterSpacing: -1.9 },
  numberLabel: { fontSize: 16, fontFamily: 'Manrope_700Bold' },
  startRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 4 },
  art: { position: 'absolute', right: 3, top: 10, width: 153, height: 135, alignItems: 'flex-end', paddingRight: 13, paddingTop: 8 },
  orbit: { position: 'absolute', borderWidth: 1, borderColor: '#587662', borderRadius: 100 },
  orbitWide: { width: 148, height: 148, top: -4, right: -9 },
  orbitSmall: { width: 118, height: 118, top: 11, right: 6 },
  backCard: {
    position: 'absolute', width: 52, height: 75, top: 29, right: 40,
    borderRadius: 12, backgroundColor: '#C8B3E5', transform: [{ rotate: '19deg' }],
  },
  frontCard: {
    position: 'absolute', width: 55, height: 74, top: 34, right: 60, borderRadius: 12,
    backgroundColor: '#D7EF9A', transform: [{ rotate: '-13deg' }], alignItems: 'center', justifyContent: 'center', gap: 4,
  },
  cardLine: { width: 17, height: 2, borderRadius: 2, backgroundColor: '#69804F' },
  recent: { gap: 11 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  allButton: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 8, minHeight: 40 },
  historyEmpty: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 12, borderWidth: 1, borderRadius: 15 },
  historyIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  flex: { flex: 1, minWidth: 0 },
  wordName: { fontFamily: 'Manrope_800ExtraBold' },
  wordRow: { flexDirection: 'row', alignItems: 'center', minHeight: 58, gap: 10, borderBottomWidth: 1 },
  languageIcon: { borderRadius: 10, width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  addButton: { borderStyle: 'dashed' },
  results: { gap: 19 },
  resultsSection: { gap: 10 },
  sources: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  source: {
    flexDirection: 'row', alignItems: 'center', gap: 7, flexGrow: 1, flexBasis: '46%',
    borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, minHeight: 46,
  },
  pressed: { opacity: 0.72 },
});
