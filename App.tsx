import { Ionicons } from '@expo/vector-icons';
import {
  Manrope_500Medium, Manrope_700Bold, Manrope_800ExtraBold,
} from '@expo-google-fonts/manrope';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Animated, AppState, BackHandler, Keyboard, KeyboardAvoidingView,
  Modal, Platform, Pressable, StyleSheet, View, useColorScheme,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { getProEntitlement, restorePro, type ProEntitlement } from './src/billing';
import { exportBackup, mergeCsvBackup, readBackup, readTextFile, type BackupFormat } from './src/data/backup';
import { loadData, saveData } from './src/data/repository';
import { decodeTextImport } from './src/data/text-import';
import { getInstalledDeck, getStarterDeck, installDeck } from './src/decks';
import { applyReview } from './src/learning';
import {
  activeDeck, createWord, emptyData, enabledDirections, makeId, normalizeTerm,
  type AppData, type Collection, type PracticePreset, type QuestionType, type Rating, type Settings, type Word,
} from './src/model';
import { DictionaryScreen } from './src/screens/DictionaryScreen';
import { DecksScreen } from './src/screens/DecksScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { ProScreen } from './src/screens/ProScreen';
import { ReviewScreen } from './src/screens/ReviewScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { StatisticsScreen } from './src/screens/StatisticsScreen';
import { WordScreen } from './src/screens/WordScreen';
import { listenReminderOpens, syncReminder } from './src/services/reminders';
import { listenSharedText } from './src/services/sharing';
import { Button, dark, Icon, IconButton, light, ThemeContext, Txt, useTheme, type IconName } from './src/ui';

type Tab = 'home' | 'dictionary' | 'review' | 'statistics';
type UtilityOverlay = { kind: 'settings' | 'decks' | 'pro'; previous?: UtilityOverlay };
type Overlay = UtilityOverlay | { kind: 'word'; id: string } | { kind: 'new'; word: Word };
type Confirmation = { title: string; details: string; label: string; execute: () => void };
type Notice = { message: string; retry?: () => void };

const tabs: { id: Tab; label: string; icon: IconName; selectedIcon: IconName }[] = [
  { id: 'home', label: 'Главная', icon: 'home-outline', selectedIcon: 'home' },
  { id: 'dictionary', label: 'Словарь', icon: 'book-outline', selectedIcon: 'book' },
  { id: 'review', label: 'Тестирование', icon: 'layers-outline', selectedIcon: 'layers' },
  { id: 'statistics', label: 'Статистика', icon: 'stats-chart-outline', selectedIcon: 'stats-chart' },
];
const PURCHASE_RECHECK_INTERVAL = 24 * 60 * 60 * 1000;

export default function App() {
  return <SafeAreaProvider><Lexicon /></SafeAreaProvider>;
}

function Lexicon() {
  const scheme = useColorScheme();
  const [fontsLoaded, fontError] = useFonts({ ...Ionicons.font, Manrope_500Medium, Manrope_700Bold, Manrope_800ExtraBold });
  const [data, setData] = useState<AppData | null>(null);
  const dataRef = useRef<AppData | null>(null);
  const [bootError, setBootError] = useState(false);
  const [tab, setTab] = useState<Tab>('home');
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [reviewScope, setReviewScope] = useState({ dueOnly: true, key: 0 });
  const [sessionActive, setSessionActive] = useState(false);
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [now, setNow] = useState(Date.now);
  const opacity = useRef(new Animated.Value(1)).current;
  const reduceMotion = useRef(false);
  const pendingShared = useRef<string | null>(null);
  const persistentAttempt = useRef(0);
  const [entitlement, setEntitlement] = useState<ProEntitlement | null>(null);
  const [previewPro, setPreviewPro] = useState(false);
  const purchaseRevision = useRef(0);
  const pro = Boolean(entitlement?.isPro) || (__DEV__ && previewPro);

  const themeMode = data?.settings.theme ?? 'system';
  const theme = themeMode === 'dark' || (themeMode === 'system' && scheme === 'dark') ? dark : light;
  const themeIsDark = theme === dark;
  const showError = useCallback((message: string) => setNotice({ message }), []);
  const closeOverlay = useCallback(() => setOverlay(current => current && 'previous' in current ? current.previous ?? null : null), []);
  const openUtility = useCallback((kind: UtilityOverlay['kind']) => {
    setOverlay(current => {
      if (current?.kind === kind) return current;
      const previous = current && (current.kind === 'settings' || current.kind === 'decks' || current.kind === 'pro') ? current : undefined;
      return { kind, previous };
    });
  }, []);
  const acceptEntitlement = useCallback((value: ProEntitlement) => {
    purchaseRevision.current += 1;
    setEntitlement(value);
  }, []);

  const bootstrap = useCallback(async () => {
    setBootError(false);
    try {
      const current = await loadData() ?? emptyData();
      dataRef.current = current;
      setData(current);
      if (current.settings.reminder.enabled) {
        void syncReminder(current.settings.reminder).catch(() => undefined);
      }
    } catch {
      setBootError(true);
    }
  }, []);
  useEffect(() => { void bootstrap(); }, [bootstrap]);
  useEffect(() => {
    let active = true;
    let running = false;
    let lastAttempt = 0;
    async function refresh() {
      if (running) return;
      running = true;
      const revision = purchaseRevision.current;
      try {
        const cached = await getProEntitlement();
        if (!active || purchaseRevision.current !== revision) return;
        setEntitlement(cached);
        const now = Date.now();
        if (cached.verifiedAt && (!cached.isPro || now - cached.verifiedAt >= PURCHASE_RECHECK_INTERVAL)
          && now - lastAttempt >= PURCHASE_RECHECK_INTERVAL) {
          lastAttempt = now;
          const checked = await restorePro();
          if (active && purchaseRevision.current === revision) setEntitlement(checked);
        }
      } catch {
        // Keep the last known state if the native module is temporarily unavailable.
      } finally {
        running = false;
      }
    }
    void refresh();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { active = false; subscription.remove(); };
  }, []);
  useEffect(() => {
    if (Platform.OS === 'web') {
      document.documentElement.lang = 'ru';
      document.title = 'Лексикон';
    }
  }, []);

  const persist = useCallback((snapshot: AppData) => {
    const attempt = ++persistentAttempt.current;
    void saveData(snapshot).catch(() => {
      if (attempt !== persistentAttempt.current) return;
      setNotice({
        message: 'Не удалось сохранить данные на устройстве.',
        retry: () => {
          const latest = dataRef.current;
          if (latest) persist(latest);
          setNotice(null);
        },
      });
    });
  }, []);

  const commit = useCallback((update: (current: AppData) => AppData) => {
    const current = dataRef.current;
    if (!current) return;
    const updated = update(current);
    if (updated === current) return;
    dataRef.current = updated;
    setData(updated);
    setNow(Date.now());
    persist(updated);
  }, [persist]);

  const updateSettings = useCallback((settings: Settings) => {
    commit(current => ({ ...current, settings }));
  }, [commit]);

  const selectDeck = useCallback((id: string | null) => {
    commit(current => {
      if (id === current.settings.activeDeckId || (id && !current.collections.some(deck => deck.id === id))) return current;
      return { ...current, settings: { ...current.settings, activeDeckId: id } };
    });
  }, [commit]);

  const registerLookup = useCallback((id: string) => {
    commit(current => {
      if (!current.words.some(word => word.id === id)) return current;
      return { ...current, lookups: [...current.lookups, { id: makeId(), wordId: id, at: Date.now() }] };
    });
  }, [commit]);

  const openWord = useCallback((id: string, everyday = true) => {
    Keyboard.dismiss();
    if (everyday) registerLookup(id);
    setOverlay({ kind: 'word', id });
  }, [registerLookup]);

  const showSearch = useCallback((term: string, directionId?: string) => {
    const cleaned = term.trim();
    const current = dataRef.current;
    if (!cleaned || !current) return;
    const id = directionId ?? current.settings.directionId;
    const saved = current.words.find(word => word.directionId === id && normalizeTerm(word.term) === normalizeTerm(cleaned));
    setQuery(cleaned);
    setSearched(!saved);
    if (saved) openWord(saved.id);
  }, [openWord]);

  useEffect(() => listenSharedText((text) => {
    pendingShared.current = text;
    if (!dataRef.current) return;
    setTab('home');
    setOverlay(null);
    showSearch(pendingShared.current);
    pendingShared.current = null;
  }), [showSearch]);

  useEffect(() => {
    if (data && pendingShared.current) {
      showSearch(pendingShared.current);
      pendingShared.current = null;
    }
  }, [data, showSearch]);

  const openReview = useCallback((dueOnly = true) => {
    setOverlay(null);
    setReviewScope(current => ({ dueOnly, key: current.key + 1 }));
    setTab('review');
  }, []);
  useEffect(() => listenReminderOpens(() => openReview()), [openReview]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 25_000);
    const change = AppState.addEventListener('change', state => { if (state === 'active') setNow(Date.now()); });
    AccessibilityInfo.isReduceMotionEnabled?.().then(enabled => { reduceMotion.current = enabled; }).catch(() => undefined);
    const motion = AccessibilityInfo.addEventListener?.('reduceMotionChanged', enabled => { reduceMotion.current = enabled; });
    return () => { clearInterval(timer); change.remove(); motion?.remove(); };
  }, []);

  const overlayKey = overlay?.kind;
  useEffect(() => {
    if (reduceMotion.current) return;
    opacity.setValue(0.82);
    const fade = Animated.timing(opacity, { toValue: 1, duration: 150, useNativeDriver: Platform.OS !== 'web' });
    fade.start();
    return () => fade.stop();
  }, [tab, overlayKey, opacity]);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (confirmation || sessionActive || overlayKey === 'word' || overlayKey === 'new') return false;
      if (overlayKey) {
        closeOverlay();
        return true;
      }
      if (tab !== 'home') {
        setTab('home');
        return true;
      }
      if (searched) {
        setSearched(false);
        return true;
      }
      return false;
    });
    return () => back.remove();
  }, [confirmation, sessionActive, tab, searched, overlayKey, closeOverlay]);

  useEffect(() => {
    if (!notice || notice.retry) return;
    const timer = setTimeout(() => setNotice(null), 4200);
    return () => clearTimeout(timer);
  }, [notice]);

  function openNew(term = '') {
    Keyboard.dismiss();
    const snapshot = dataRef.current;
    const deck = snapshot && activeDeck(snapshot);
    const word = createWord(term, snapshot?.settings.directionId);
    if (deck) word.collectionIds = [deck.id];
    setOverlay({ kind: 'new', word });
  }

  function storeWord(edited: Word): string | null {
    const current = dataRef.current;
    if (!current) return 'Словарь ещё загружается.';
    const duplicate = current.words.some(other => other.id !== edited.id &&
      other.directionId === edited.directionId && normalizeTerm(other.term) === normalizeTerm(edited.term));
    if (duplicate) return 'Карточка для этого слова уже существует в выбранном направлении.';
    const now = Date.now();
    commit(snapshot => {
      const previous = snapshot.words.find(word => word.id === edited.id);
      if (previous) {
        const word = { ...edited, updatedAt: now, recall: previous.recall, recognition: previous.recognition };
        return { ...snapshot, words: snapshot.words.map(candidate => candidate.id === word.id ? word : candidate) };
      }
      return {
        ...snapshot,
        words: [...snapshot.words, { ...edited, addedAt: now, updatedAt: now }],
        lookups: [...snapshot.lookups, { id: makeId(), wordId: edited.id, at: now }],
      };
    });
    if (overlay?.kind === 'new') {
      setQuery('');
      setSearched(false);
    }
    return null;
  }

  function deleteWord(word: Word) {
    setConfirmation({
      title: 'Удалить карточку?',
      details: `«${word.term}» будет удалено вместе с историей обращений и повторений.`,
      label: 'Удалить',
      execute: () => {
        commit(current => ({
          ...current, words: current.words.filter(other => other.id !== word.id),
          lookups: current.lookups.filter(event => event.wordId !== word.id),
          reviews: current.reviews.filter(event => event.wordId !== word.id),
        }));
        closeOverlay();
      },
    });
  }

  function storeCollection(collection: Collection) {
    commit(current => ({
      ...current,
      collections: current.collections.some(candidate => candidate.id === collection.id)
        ? current.collections.map(candidate => candidate.id === collection.id ? collection : candidate)
        : [...current.collections, collection],
    }));
  }

  function deleteCollection(id: string) {
    commit(current => ({
      ...current, collections: current.collections.filter(collection => collection.id !== id),
      settings: current.settings.activeDeckId === id ? { ...current.settings, activeDeckId: null } : current.settings,
      words: current.words.map(word => word.collectionIds.includes(id)
        ? { ...word, collectionIds: word.collectionIds.filter(collectionId => collectionId !== id), updatedAt: Date.now() }
        : word),
    }));
  }

  function addStarterDeck(key: string) {
    const item = getStarterDeck(key);
    if (!item || (item.pro && !pro)) return;
    commit(current => {
      const next = installDeck(current, key);
      const installed = getInstalledDeck(next, key);
      return installed ? { ...next, settings: { ...next.settings, activeDeckId: installed.id } } : next;
    });
  }

  function saveReviewPresets(reviewPresets: PracticePreset[]) {
    if (pro) commit(current => ({ ...current, settings: { ...current.settings, reviewPresets } }));
  }

  function storeReview(id: string, type: QuestionType, rating: Rating, answer: string) {
    commit(current => applyReview(current, id, type, rating, answer));
  }

  async function importData() {
    const incoming = await readBackup();
    if (!incoming) return;
    if (incoming.format === 'csv') {
      commit(current => mergeCsvBackup(current, incoming.data));
      showError('Карточки из CSV добавлены в словарь.');
      return;
    }
    setConfirmation({
      title: 'Восстановить резервную копию?',
      details: 'Словарь, история и настройки на этом устройстве будут заменены данными из JSON.',
      label: 'Восстановить',
      execute: () => {
        commit(() => incoming.data);
        void syncReminder(incoming.data.settings.reminder).catch(() => undefined);
        setQuery('');
        setSearched(false);
        showError('Резервная копия восстановлена.');
      },
    });
  }

  function importText(contents: string, directionId: string) {
    const incoming = decodeTextImport(contents, directionId);
    const preview = incoming.data.words.slice(0, 3).map(word => `«${word.term.slice(0, 40)}${word.term.length > 40 ? '…' : ''}»`);
    const details = [
      `Карточек в тексте — ${incoming.data.words.length}. ${preview.join(', ')}.`,
      ...(incoming.skippedLines > 0 ? [`Пропущено строк — ${incoming.skippedLines}.`] : []),
      'Если слово в этом направлении уже есть, его карточка будет дополнена. История повторений сохранится.',
    ];
    setConfirmation({
      title: 'Добавить карточки из текста?',
      details: details.join('\n\n'),
      label: 'Добавить',
      execute: () => {
        const current = dataRef.current;
        if (!current) return;
        const merged = mergeCsvBackup(current, incoming.data);
        commit(() => merged);
        showError(`Текст импортирован. Новых карточек — ${merged.words.length - current.words.length}.`);
      },
    });
  }

  async function exportData(format: BackupFormat) {
    if (dataRef.current) await exportBackup(dataRef.current, format);
  }

  function selectTab(next: Tab) {
    setTab(next);
    if (next === 'review' && tab !== 'review') {
      setReviewScope(current => ({ dueOnly: true, key: current.key + 1 }));
    }
  }

  function changeDirection(id: string) {
    if (data && data.settings.directionId !== id && enabledDirections(data.settings).some(direction => direction.id === id)) {
      updateSettings({ ...data.settings, directionId: id });
      if (searched && query.trim()) showSearch(query, id);
    }
  }

  const activeWord = overlay?.kind === 'word' ? data?.words.find(word => word.id === overlay.id) : undefined;
  const chrome = !overlay && !sessionActive;
  const ready = Boolean(data && (fontsLoaded || fontError));
  let screen: React.ReactNode = null;
  if (data && ready) {
    if (overlay?.kind === 'settings') {
      screen = <SettingsScreen settings={data.settings} onChange={updateSettings} onClose={closeOverlay}
        onExport={exportData} onImport={importData} onReadText={readTextFile} onImportText={importText}
        onOpenPro={() => openUtility('pro')} onOpenDecks={() => openUtility('decks')} />;
    } else if (overlay?.kind === 'decks') {
      screen = <DecksScreen data={data} pro={pro} onClose={closeOverlay} onSelect={selectDeck}
        onInstall={addStarterDeck} onOpenPro={() => openUtility('pro')}
        onDictionary={() => { setOverlay(null); selectTab('dictionary'); }} />;
    } else if (overlay?.kind === 'pro') {
      screen = <ProScreen entitlement={entitlement} preview={previewPro} onPreview={setPreviewPro}
        onEntitlement={acceptEntitlement} onClose={closeOverlay} />;
    } else if (overlay?.kind === 'new' || activeWord) {
      const word = overlay?.kind === 'new' ? overlay.word : activeWord!;
      screen = <WordScreen key={word.id} data={data} word={word} isNew={overlay?.kind === 'new'}
        onClose={closeOverlay} onSave={storeWord} onDelete={() => deleteWord(word)} onError={showError} now={now} />;
    } else if (tab === 'home') {
      screen = <HomeScreen data={data} query={query} searched={searched} now={now}
        onQuery={value => { setQuery(value); setSearched(false); }} onDirection={changeDirection}
        onSearch={() => showSearch(query)} onOpenWord={openWord} onAddWord={openNew}
        onDictionary={() => selectTab('dictionary')} onReview={() => openReview()} onError={showError}
        onOpenDecks={() => openUtility('decks')} onSelectDeck={selectDeck} />;
    } else if (tab === 'review') {
      screen = <ReviewScreen key={reviewScope.key} data={data} dueOnly={reviewScope.dueOnly} now={now}
        onReview={storeReview} onDictionary={() => selectTab('dictionary')} onSessionActive={setSessionActive}
        pro={pro} onOpenPro={() => openUtility('pro')} onReviewPresetsChange={saveReviewPresets} />;
    } else if (tab === 'statistics') {
      screen = <StatisticsScreen data={data} onOpenWord={id => openWord(id, false)} />;
    }
  }
  return (
    <ThemeContext.Provider value={theme}>
      <SafeAreaView style={[styles.root, { backgroundColor: theme.bg }]} edges={['top', 'left', 'right']}>
        <StatusBar style={themeIsDark ? 'light' : 'dark'} />
        {ready ? (
          <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            {chrome ? <Header onSettings={() => openUtility('settings')} /> : null}
            <Animated.View style={[styles.root, { opacity }]}>
              {tab === 'dictionary' && data ? (
                <View style={[styles.root, overlay && styles.hidden]} importantForAccessibility={overlay ? 'no-hide-descendants' : 'auto'}>
                  <DictionaryScreen data={data} onOpenWord={openWord} onAddWord={() => openNew()}
                    onSaveCollection={storeCollection} onDeleteCollection={deleteCollection}
                    onSelectDeck={selectDeck} onOpenDecks={() => openUtility('decks')} />
                </View>
              ) : null}
              {screen}
            </Animated.View>
            {chrome ? <Navigation tab={tab} onSelect={selectTab} /> : <BottomInset />}
          </KeyboardAvoidingView>
        ) : (
          <View style={styles.loading}>
            {bootError ? <>
              <Txt variant="heading">Не удалось открыть словарь</Txt>
              <Button label="Повторить" kind="secondary" onPress={() => { void bootstrap(); }} />
            </> : <ActivityIndicator size="large" color={theme.green} />}
          </View>
        )}
        {notice ? <Toast notice={notice} onDismiss={() => setNotice(null)} aboveNav={chrome} /> : null}
        <Modal transparent animationType="fade" visible={Boolean(confirmation)} onRequestClose={() => setConfirmation(null)}>
          {confirmation ? (
            <View style={styles.backdrop}>
              <View accessibilityViewIsModal style={[styles.confirmation, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <Txt variant="heading">{confirmation.title}</Txt>
                <Txt color={theme.muted}>{confirmation.details}</Txt>
                <View style={styles.modalButtons}>
                  <Button label="Отмена" kind="secondary" onPress={() => setConfirmation(null)} style={styles.root} />
                  <Button label={confirmation.label} onPress={() => {
                    setConfirmation(null);
                    confirmation.execute();
                  }} style={styles.root} />
                </View>
              </View>
            </View>
          ) : null}
        </Modal>
      </SafeAreaView>
    </ThemeContext.Provider>
  );
}

function Header({ onSettings }: { onSettings: () => void }) {
  const theme = useTheme();
  return <View style={styles.header}>
    <View style={styles.brand}>
      <View style={[styles.mark, { backgroundColor: theme.accent }]}>
        <Icon name="book-outline" size={21} color={theme.accentText} />
      </View>
      <Txt variant="heading" style={styles.brandName}>Лексикон</Txt>
    </View>
    <IconButton name="settings-outline" label="Настройки" onPress={onSettings} />
  </View>;
}

function Navigation({ tab, onSelect }: { tab: Tab; onSelect: (tab: Tab) => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return <View style={[styles.nav, { backgroundColor: theme.surface, borderColor: theme.border, paddingBottom: Math.max(insets.bottom, 6) }]}>
    <View style={styles.navInner}>
      {tabs.map(item => {
        const selected = item.id === tab;
        return (
          <Pressable key={item.id} accessibilityRole="tab" accessibilityLabel={item.label}
            accessibilityState={{ selected }} onPress={() => onSelect(item.id)}
            style={({ pressed }) => [styles.tab, pressed && { opacity: 0.65 }]}>
            <View style={[styles.tabMark, selected && { backgroundColor: theme.accent }]}>
              <Icon name={selected ? item.selectedIcon : item.icon} size={20} color={selected ? theme.accentText : theme.muted} />
            </View>
            <Txt variant="label" color={selected ? theme.text : theme.muted} style={styles.tabLabel}>{item.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  </View>;
}

function BottomInset() {
  const insets = useSafeAreaInsets();
  return <View style={{ height: insets.bottom }} />;
}

function Toast({ notice, onDismiss, aboveNav }: { notice: Notice; onDismiss: () => void; aboveNav: boolean }) {
  const insets = useSafeAreaInsets();
  return <View pointerEvents="box-none" style={[styles.toastWrap, { bottom: insets.bottom + (aboveNav ? 67 : 17) }]}>
    <View accessibilityRole="alert" style={styles.toast}>
      <Txt variant="small" color="#F6FAEF" style={styles.root}>{notice.message}</Txt>
      <Pressable accessibilityRole="button" accessibilityLabel={notice.retry ? 'Повторить сохранение' : 'Закрыть сообщение'}
        onPress={notice.retry ?? onDismiss} style={styles.toastAction}>
        {notice.retry ? <Txt variant="label" color="#D7EF9A">Повторить</Txt> : <Icon name="close" color="#F6FAEF" size={19} />}
      </Pressable>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  hidden: { display: 'none' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 22, gap: 14 },
  header: {
    width: '100%', maxWidth: 620, alignSelf: 'center', paddingHorizontal: 22, paddingTop: 9, paddingBottom: 8,
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  brand: { flexDirection: 'row', gap: 9, alignItems: 'center' },
  mark: { width: 37, height: 37, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  brandName: { fontSize: 21, letterSpacing: -0.75 },
  nav: { paddingTop: 5, borderTopWidth: 1 },
  navInner: { flexDirection: 'row', width: '100%', maxWidth: 620, alignSelf: 'center', paddingHorizontal: 9 },
  tab: { flex: 1, minHeight: 55, alignItems: 'center', justifyContent: 'center', gap: 2 },
  tabMark: { borderRadius: 11, width: 43, height: 29, justifyContent: 'center', alignItems: 'center' },
  tabLabel: { fontSize: 11, lineHeight: 16 },
  backdrop: { flex: 1, backgroundColor: 'rgba(20,30,22,0.50)', justifyContent: 'center', alignItems: 'center', padding: 23 },
  confirmation: { width: '100%', maxWidth: 385, borderWidth: 1, borderRadius: 22, padding: 19, gap: 13 },
  modalButtons: { flexDirection: 'row', gap: 8, marginTop: 4 },
  toastWrap: { position: 'absolute', left: 18, right: 18, alignItems: 'center' },
  toast: {
    width: '100%', maxWidth: 580, backgroundColor: '#24392D', paddingVertical: 8, paddingLeft: 13, paddingRight: 7,
    borderRadius: 13, alignItems: 'center', flexDirection: 'row', gap: 5,
  },
  toastAction: { padding: 8, minHeight: 36, justifyContent: 'center' },
});
