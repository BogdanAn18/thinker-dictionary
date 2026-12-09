import { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getInstalledDeck, getStarterDeck, STARTER_DECKS, type StarterDeck } from '../decks';
import { activeDeck, sortDecks, type AppData } from '../model';
import { Button, Chip, Icon, IconButton, Page, Panel, Txt, useTheme, type IconName } from '../ui';

type Props = {
  data: AppData;
  pro: boolean;
  onClose: () => void;
  onSelect: (id: string | null) => void;
  onInstall: (key: string) => void;
  onOpenPro: () => void;
  onDictionary: () => void;
  initialTab?: 'mine' | 'catalog';
};

const deckIcons: Record<StarterDeck['theme'], IconName> = {
  everyday: 'chatbubbles-outline',
  reading: 'newspaper-outline',
  words: 'text-outline',
  idioms: 'chatbubble-ellipses-outline',
  research: 'flask-outline',
};

function cardsLabel(count: number) {
  if (count % 100 >= 11 && count % 100 <= 14) return `${count} карточек`;
  if (count % 10 === 1) return `${count} карточка`;
  if (count % 10 >= 2 && count % 10 <= 4) return `${count} карточки`;
  return `${count} карточек`;
}

function deckLanguage(deck: StarterDeck) {
  return deck.directionId === 'en-en' ? 'Английские определения' : 'Русские определения';
}

function DeckIcon({ name, lavender = false, size = 25 }: { name: IconName; lavender?: boolean; size?: number }) {
  const theme = useTheme();
  return <View style={[styles.deckIcon, { backgroundColor: lavender ? theme.softLavender : theme.softGreen }]}>
    <Icon name={name} color={theme.text} size={size} />
  </View>;
}

function MineRow({ name, count, selected, all, onPress }: {
  name: string;
  count: number;
  selected: boolean;
  all?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return <Pressable
    accessibilityRole="button"
    accessibilityLabel={`${name}, ${cardsLabel(count)}`}
    accessibilityState={{ selected }}
    {...(Platform.OS === 'web' ? { 'aria-pressed': selected } : {})}
    onPress={onPress}
    style={({ pressed }) => [styles.mineRow, {
      backgroundColor: selected ? theme.softGreen : theme.surface,
      borderColor: selected ? theme.green : theme.border,
      opacity: pressed ? 0.75 : 1,
    }]}
  >
    <DeckIcon name={all ? 'layers-outline' : 'folder-outline'} lavender={!all && !selected} size={21} />
    <View style={styles.grow}>
      <Txt variant="label" style={styles.mineName}>{name}</Txt>
      <Txt variant="small" color={theme.muted}>{cardsLabel(count)}</Txt>
    </View>
    <Icon name={selected ? 'checkmark-circle' : 'chevron-forward'} size={21} color={selected ? theme.green : theme.muted} />
  </Pressable>;
}

function CatalogRow({ deck, installed, locked, onPress }: {
  deck: StarterDeck;
  installed: boolean;
  locked: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const status = installed ? 'Добавлено' : locked ? 'Лексикон Pro' : null;
  return <Pressable
    accessibilityRole="button"
    accessibilityLabel={`Посмотреть набор «${deck.title}»${status ? ', ' + status : ''}`}
    onPress={onPress}
    style={({ pressed }) => [styles.catalogRow, {
      backgroundColor: pressed ? theme.surfaceAlt : theme.surface,
      borderColor: theme.border,
    }]}
  >
    <DeckIcon name={deckIcons[deck.theme]} lavender={deck.pro} />
    <View style={styles.grow}>
      <Txt variant="heading" style={styles.catalogTitle}>{deck.title}</Txt>
      <Txt variant="small" color={theme.muted}>{deck.summary}</Txt>
      <View style={styles.catalogDetails}>
        <Txt variant="small" color={theme.green}>{cardsLabel(deck.cards.length)} · {deck.level}</Txt>
        {status ? <View style={styles.status}>
          <Icon name={installed ? 'checkmark-outline' : 'lock-closed-outline'} size={13} color={theme.muted} />
          <Txt variant="small" color={theme.muted}>{status}</Txt>
        </View> : null}
      </View>
    </View>
    <Icon name="chevron-forward" size={16} color={theme.muted} />
  </Pressable>;
}

export function DecksScreen({ data, pro, onClose, onSelect, onInstall, onOpenPro, onDictionary, initialTab = 'mine' }: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState(initialTab);
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const selected = activeDeck(data);
  const collections = sortDecks(data);
  const counts = new Map<string, number>();
  for (const word of data.words) {
    for (const id of word.collectionIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const preview = previewKey ? getStarterDeck(previewKey) : undefined;
  const installed = preview ? getInstalledDeck(data, preview.key) : undefined;
  const locked = Boolean(preview?.pro && !pro && !installed);

  const closePreview = () => setPreviewKey(null);

  function choose(id: string | null) {
    closePreview();
    onSelect(id);
    onClose();
  }

  return <>
    <Page contentContainerStyle={styles.page}>
      <View style={styles.header}>
        <IconButton name="arrow-back" label="Назад" onPress={onClose} />
        <Txt accessibilityRole="header" variant="title" style={styles.grow}>Наборы карточек</Txt>
      </View>
      <View style={styles.tabs}>
        <Chip label="Мои наборы" selected={tab === 'mine'} onPress={() => setTab('mine')} />
        <Chip label="Каталог" selected={tab === 'catalog'} onPress={() => setTab('catalog')} />
      </View>
      {tab === 'mine' ? <View style={styles.list}>
        <MineRow name="Все карточки" all count={data.words.length} selected={!selected} onPress={() => choose(null)} />
        {collections.map(collection => <MineRow
          key={collection.id}
          name={collection.name}
          count={counts.get(collection.id) ?? 0}
          selected={selected?.id === collection.id}
          onPress={() => choose(collection.id)}
        />)}
        {collections.length === 0 && <Panel style={styles.empty}>
          <DeckIcon name="albums-outline" lavender />
          <Txt variant="heading">Добавьте первую подборку</Txt>
          <Txt color={theme.muted}>Создайте свою в словаре или скопируйте готовый набор из каталога.</Txt>
          <Button label="Открыть каталог" icon="arrow-forward-outline" onPress={() => setTab('catalog')} />
        </Panel>}
        <Button label="Управлять подборками в словаре" kind="secondary" icon="library-outline" onPress={onDictionary} />
      </View> : <View style={styles.list}>
        {STARTER_DECKS.map(deck => {
          const owned = Boolean(getInstalledDeck(data, deck.key));
          return <CatalogRow key={deck.key} deck={deck} installed={owned} locked={deck.pro && !pro && !owned}
            onPress={() => setPreviewKey(deck.key)} />;
        })}
      </View>}
    </Page>

    <Modal
      visible={Boolean(preview)}
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={closePreview}
    >
      {preview && <View accessibilityViewIsModal style={[styles.modal, { backgroundColor: theme.bg, paddingTop: insets.top }]}>
        <View style={styles.modalHeader}>
          <IconButton name="arrow-back" label="К каталогу" onPress={closePreview} />
          <Txt variant="heading" accessibilityRole="header" style={styles.grow}>{preview.title}</Txt>
        </View>
        <Page contentContainerStyle={styles.previewPage}>
          <View style={styles.previewSummary}>
            <DeckIcon name={deckIcons[preview.theme]} lavender={preview.pro} />
            <View style={styles.grow}>
              <Txt variant="label">{deckLanguage(preview)} · {preview.level}</Txt>
              <Txt variant="small" color={theme.muted}>{cardsLabel(preview.cards.length)}</Txt>
            </View>
          </View>
          <Txt color={theme.muted}>{preview.summary}</Txt>
          {locked && <Txt variant="label" color={theme.green}>Три карточки из набора</Txt>}
          {(locked ? preview.cards.slice(0, 3) : preview.cards).map(([term, definition, example]) => <Panel key={term} style={styles.previewCard}>
            <Txt variant="heading" style={styles.catalogTitle}>{term}</Txt>
            <Txt>{definition}</Txt>
            <Txt variant="small" color={theme.muted}>{example}</Txt>
          </Panel>)}
        </Page>
        <View style={[styles.previewFooter, {
          backgroundColor: theme.bg,
          borderColor: theme.border,
          paddingBottom: Math.max(12, insets.bottom + 8),
        }]}>
          {installed ? <Button label="Выбрать подборку" icon="checkmark" onPress={() => choose(installed.id)} />
            : locked ? <Button label="Получить «Лексикон Pro»" icon="lock-open-outline" onPress={() => {
              closePreview();
              onOpenPro();
            }} />
              : <Button label="Скопировать в мои наборы" icon="add-outline" onPress={() => onInstall(preview.key)} />}
        </View>
      </View>}
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  page: { gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1, minWidth: 0 },
  tabs: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  list: { gap: 9 },
  deckIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  mineRow: { minHeight: 65, padding: 10, borderRadius: 17, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 11 },
  mineName: { fontSize: 16, lineHeight: 21 },
  empty: { gap: 9, alignItems: 'flex-start', marginTop: 4, padding: 16 },
  catalogRow: { minHeight: 96, padding: 12, borderRadius: 18, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 11 },
  catalogTitle: { fontSize: 18, lineHeight: 24 },
  catalogDetails: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', rowGap: 2, columnGap: 9, marginTop: 5 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  modal: { flex: 1 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'center', width: '100%', maxWidth: 620, paddingHorizontal: 22, paddingVertical: 11 },
  previewPage: { gap: 11, paddingTop: 8 },
  previewSummary: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  previewCard: { gap: 5 },
  previewFooter: { alignSelf: 'center', width: '100%', maxWidth: 620, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, paddingHorizontal: 22 },
});
