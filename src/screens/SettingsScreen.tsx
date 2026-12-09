import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Linking, Platform, Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';
import {
  DEFAULT_DIRECTION, DEFAULT_WEIGHTS, DIRECTIONS, enabledDirections, makeId,
  type CustomSource, type PriorityWeights, type Settings,
} from '../model';
import { BUILTIN_SOURCES, validateSourceTemplate } from '../services/search';
import { remindersAvailable, syncReminder } from '../services/reminders';
import { Button, Chip, Icon, IconButton, Input, Page, Panel, Txt, useTheme, type IconName } from '../ui';

type Props = {
  settings: Settings;
  onChange: (settings: Settings) => void;
  onClose: () => void;
  onExport: (format: 'json' | 'csv') => Promise<void>;
  onImport: () => Promise<void>;
  onReadText: () => Promise<string | null>;
  onImportText: (text: string, directionId: string) => void;
  onOpenPro: () => void;
  onOpenDecks: () => void;
};

const WEIGHTS: { key: keyof PriorityWeights; label: string; description: string }[] = [
  { key: 'frequency', label: 'Частота', description: 'Вклад каждой встречи уменьшается вдвое за 14 дней.' },
  { key: 'recency', label: 'Давность', description: 'Вклад последней встречи уменьшается вдвое за 7 дней.' },
  { key: 'forgetting', label: 'Риск забывания', description: 'Единица минус прогноз FSRS для воспроизведения.' },
  { key: 'performance', label: 'Результаты тестов', description: 'Свежие ошибки влияют сильнее, выбор ответа учитывается слабее.' },
  { key: 'importance', label: 'Личная важность', description: 'Ручная оценка в карточке от −2 до +2.' },
];

const THEMES: { value: Settings['theme']; label: string }[] = [
  { value: 'system', label: 'Системная' },
  { value: 'light', label: 'Светлая' },
  { value: 'dark', label: 'Тёмная' },
];

const BROWSERS: { value: Settings['browser']; label: string }[] = [
  { value: 'in-app', label: 'В приложении' },
  { value: 'external', label: 'По умолчанию' },
];

const DECK_DISPLAY: { value: Settings['deckDisplay']; label: string }[] = [
  { value: 'always', label: 'Всегда' },
  { value: 'when-needed', label: 'По необходимости' },
  { value: 'hidden', label: 'Скрыть' },
];

const DECK_SORT: { value: Settings['deckSort']; label: string }[] = [
  { value: 'personal', label: 'Свой порядок' },
  { value: 'name', label: 'По названию' },
  { value: 'recent', label: 'Недавние' },
];

function formatReminder(reminder: Settings['reminder']) {
  return `${String(reminder.hour).padStart(2, '0')}:${String(reminder.minute).padStart(2, '0')}`;
}

function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Txt variant="heading" accessibilityRole="header">{title}</Txt>
      <Panel style={styles.panel}>{children}</Panel>
    </View>
  );
}

function SettingsLink({ label, icon, onPress }: { label: string; icon: IconName; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [styles.quickLink, pressed && styles.quickLinkPressed]}>
      <View style={[styles.quickLinkIcon, { backgroundColor: theme.softGreen }]}>
        <Icon name={icon} size={19} color={theme.green} />
      </View>
      <Txt variant="body" style={styles.grow}>{label}</Txt>
      <Icon name="chevron-forward" size={18} color={theme.muted} />
    </Pressable>
  );
}

function WeightRow({ label, description, value, onSave }: {
  label: string; description: string; value: number; onSave: (value: number) => void;
}) {
  const theme = useTheme();
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  function save() {
    setFocused(false);
    if (!draft) return;
    onSave(Math.min(100, Number(draft)));
  }

  return (
    <View style={[styles.weightRow, styles.weightDivider, { borderColor: theme.border }]}>
      <View style={styles.grow}>
        <Txt variant="body">{label}</Txt>
        <Txt variant="small" color={theme.muted}>{description}</Txt>
      </View>
      <TextInput
        accessibilityLabel={`Коэффициент ${label.toLocaleLowerCase('ru')}`}
        value={focused ? draft : String(value)}
        keyboardType="number-pad"
        onFocus={() => { setDraft(String(value)); setFocused(true); }}
        onBlur={save}
        onChangeText={value => setDraft(value.replace(/[^0-9]/g, ''))}
        maxLength={3}
        selectTextOnFocus
        style={[styles.weightInput, { color: theme.text, backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
      />
    </View>
  );
}

export function SettingsScreen({
  settings, onChange, onClose, onExport, onImport, onReadText, onImportText, onOpenPro, onOpenDecks,
}: Props) {
  const theme = useTheme();
  const currentSettings = useRef(settings);
  currentSettings.current = settings;
  const [sourceDraft, setSourceDraft] = useState<CustomSource | null>(null);
  const [sourceError, setSourceError] = useState('');
  const [directionError, setDirectionError] = useState('');
  const [weightError, setWeightError] = useState('');
  const [weightsOpen, setWeightsOpen] = useState(false);
  const [timeDraft, setTimeDraft] = useState(() => formatReminder(settings.reminder));
  const [reminderError, setReminderError] = useState('');
  const [reminderBusy, setReminderBusy] = useState(false);
  const [fileBusy, setFileBusy] = useState(false);
  const [fileError, setFileError] = useState('');
  const [textImportOpen, setTextImportOpen] = useState(false);
  const [textDraft, setTextDraft] = useState('');
  const [textDirection, setTextDirection] = useState(DEFAULT_DIRECTION);
  const [textError, setTextError] = useState('');
  const savedTime = formatReminder(settings.reminder);
  const activeDirectionIds = enabledDirections(settings).map(direction => direction.id);

  useEffect(() => setTimeDraft(savedTime), [savedTime]);

  function change(patch: Partial<Settings>) {
    const next = { ...currentSettings.current, ...patch };
    currentSettings.current = next;
    onChange(next);
  }

  function toggleDirection(id: string) {
    const current = currentSettings.current;
    const active = enabledDirections(current).map(direction => direction.id);
    const next = active.includes(id) ? active.filter(directionId => directionId !== id) : [...active, id];
    if (!next.length) {
      setDirectionError('Оставьте хотя бы одно направление.');
      return;
    }
    const fallbackDirection = next.includes(DEFAULT_DIRECTION) ? DEFAULT_DIRECTION : next[0];
    setDirectionError('');
    change({
      enabledDirections: next,
      directionId: next.includes(current.directionId) ? current.directionId : fallbackDirection,
    });
  }

  function editSource(source?: CustomSource) {
    setSourceError('');
    setSourceDraft(source ?? { id: makeId(), title: '', template: '' });
  }

  function saveSource() {
    if (!sourceDraft) return;
    const title = sourceDraft.title.trim();
    const template = sourceDraft.template.trim();
    if (!title) { setSourceError('Введите название источника.'); return; }
    if (!validateSourceTemplate(template)) {
      setSourceError('Введите HTTPS-адрес. Вставьте {query} там, где должно появиться слово.');
      return;
    }
    const source = { ...sourceDraft, title, template };
    const sources = currentSettings.current.customSources;
    change({ customSources: sources.some(item => item.id === source.id)
      ? sources.map(item => item.id === source.id ? source : item)
      : [...sources, source] });
    setSourceError('');
    setSourceDraft(null);
  }

  function deleteSource(id: string) {
    change({ customSources: currentSettings.current.customSources.filter(source => source.id !== id) });
    if (sourceDraft?.id === id) { setSourceDraft(null); setSourceError(''); }
  }

  function saveWeight(key: keyof PriorityWeights, value: number) {
    const priorityWeights = { ...currentSettings.current.priorityWeights, [key]: value };
    if (!Object.values(priorityWeights).some(weight => weight > 0)) {
      setWeightError('Оставьте хотя бы один коэффициент больше нуля.');
      return;
    }
    setWeightError('');
    change({ priorityWeights });
  }

  async function updateReminder(enabled: boolean, updateTime = false) {
    setReminderError('');
    const reminder = { ...currentSettings.current.reminder, enabled };
    if (updateTime) {
      const match = /^(\d{1,2})\s*[:.]\s*(\d{1,2})$/.exec(timeDraft.trim());
      if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) {
        setReminderError('Укажите время в формате ЧЧ:ММ. Например, 19:30.');
        return;
      }
      reminder.hour = Number(match[1]);
      reminder.minute = Number(match[2]);
    }
    setReminderBusy(true);
    try {
      const synchronized = await syncReminder(reminder, enabled);
      if (!synchronized) {
        setReminderError('Разрешите уведомления в системных настройках.');
        return;
      }
      change({ reminder });
      setTimeDraft(formatReminder(reminder));
    } catch (error) {
      setReminderError(error instanceof Error ? `Не удалось сохранить напоминание. ${error.message}` : 'Не удалось сохранить напоминание.');
    } finally {
      setReminderBusy(false);
    }
  }

  async function runFileAction(action: () => Promise<void>) {
    setFileError('');
    setFileBusy(true);
    try { await action(); }
    catch (error) { setFileError(error instanceof Error ? error.message : 'Не удалось обработать файл.'); }
    finally { setFileBusy(false); }
  }

  async function loadText() {
    setTextError('');
    await runFileAction(async () => {
      try {
        const text = await onReadText();
        if (text === null) return;
        if (!text.trim()) { setTextError('В файле нет текста.'); return; }
        setTextDraft(text);
      } catch (error) {
        setTextError(error instanceof Error ? error.message : 'Не удалось прочитать текстовый файл.');
      }
    });
  }

  function submitText() {
    setTextError('');
    try {
      onImportText(textDraft, textDirection);
      Keyboard.dismiss();
    } catch (error) {
      setTextError(error instanceof Error ? error.message : 'Не удалось распознать карточки.');
    }
  }

  return (
    <Page keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <IconButton name="chevron-back" label="Назад" onPress={onClose} />
        <Txt variant="title" accessibilityRole="header">Настройки</Txt>
      </View>

      <Panel style={styles.quickLinks}>
        <SettingsLink label="Лексикон Pro" icon="diamond-outline" onPress={onOpenPro} />
        <View style={[styles.rule, { borderColor: theme.border }]} />
        <SettingsLink label="Наборы карточек" icon="albums-outline" onPress={onOpenDecks} />
      </Panel>

      <SettingsSection title="Оформление">
        <Txt variant="label" color={theme.muted}>Цветовая тема</Txt>
        <View style={styles.chips}>
          {THEMES.map(({ value, label }) => (
            <Chip key={value} label={label} selected={settings.theme === value}
              onPress={() => change({ theme: value })} />
          ))}
        </View>
      </SettingsSection>

      <SettingsSection title="Поиск">
        <Txt variant="label" color={theme.muted}>Направления на главной</Txt>
        <View style={styles.chips}>
          {DIRECTIONS.map(direction => (
            <Chip key={direction.id} label={direction.label} selected={activeDirectionIds.includes(direction.id)}
              style={styles.directionChip} onPress={() => toggleDirection(direction.id)} />
          ))}
        </View>
        {directionError ? <Txt variant="small" color={theme.danger} accessibilityLiveRegion="polite">{directionError}</Txt> : null}
        <View style={[styles.rule, { borderColor: theme.border }]} />
        <Txt variant="label" color={theme.muted}>Где открывать страницы</Txt>
        <View style={styles.chips}>
          {BROWSERS.map(({ value, label }) => (
            <Chip key={value} label={label} selected={settings.browser === value}
              onPress={() => change({ browser: value })} />
          ))}
        </View>
        {Platform.OS === 'web' ? (
          <Txt variant="small" color={theme.muted}>В браузере источники открываются в отдельной вкладке.</Txt>
        ) : null}
        <View style={[styles.rule, { borderColor: theme.border }]} />
        <Txt variant="label" color={theme.muted}>Встроенные источники</Txt>
        <Txt variant="small" color={theme.muted}>{BUILTIN_SOURCES.map(source => source.title).join(', ')}</Txt>
        <Txt variant="body" style={styles.subheading}>Мои источники</Txt>
        {settings.customSources.map(source => (
          <View key={source.id} style={[styles.sourceRow, { backgroundColor: theme.surfaceAlt }]}>
            <View style={styles.grow}>
              <Txt variant="body" numberOfLines={1}>{source.title}</Txt>
              <Txt variant="small" color={theme.muted} numberOfLines={1}>{source.template}</Txt>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={`Изменить источник ${source.title}`}
              onPress={() => editSource(source)} style={styles.inlineIcon}>
              <Icon name="pencil-outline" color={theme.text} size={19} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`Удалить источник ${source.title}`}
              onPress={() => deleteSource(source.id)} style={styles.inlineIcon}>
              <Icon name="trash-outline" color={theme.danger} size={19} />
            </Pressable>
          </View>
        ))}
        {sourceDraft ? (
          <View style={styles.group}>
            <Input accessibilityLabel="Название источника" label="Название" placeholder="Например, Multitran"
              value={sourceDraft.title} onChangeText={title => setSourceDraft(previous => previous && { ...previous, title })}
              maxLength={80} />
            <Input accessibilityLabel="Шаблон адреса источника" label="Шаблон URL"
              placeholder="https://example.org/search?q={query}" keyboardType="url" autoCapitalize="none"
              autoCorrect={false} value={sourceDraft.template}
              onChangeText={template => setSourceDraft(previous => previous && { ...previous, template })} maxLength={1000} />
            <Txt variant="small" color={theme.muted}>
              {'{query} подставляет слово. {from} и {to} подставляют коды языков, если сайт принимает их в запросе.'}
            </Txt>
            {sourceError ? <Txt variant="small" color={theme.danger} accessibilityLiveRegion="polite">{sourceError}</Txt> : null}
            <View style={styles.chips}>
              <Button label="Сохранить" onPress={saveSource} />
              <Button kind="ghost" label="Отмена" onPress={() => { setSourceDraft(null); setSourceError(''); }} />
            </View>
          </View>
        ) : <Button kind="secondary" icon="add" label="Добавить источник" onPress={() => editSource()} />}
      </SettingsSection>

      <SettingsSection title="Отображение наборов">
        <Txt variant="label" color={theme.muted}>Выбор набора на главной</Txt>
        <View style={styles.chips}>
          {DECK_DISPLAY.map(({ value, label }) => (
            <Chip key={value} label={label} selected={settings.deckDisplay === value}
              onPress={() => change({ deckDisplay: value })} />
          ))}
        </View>
        {settings.deckDisplay === 'when-needed' ? (
          <Txt variant="small" color={theme.muted}>Выбор появится, когда есть несколько наборов или выбран один из них.</Txt>
        ) : null}
        <View style={[styles.rule, { borderColor: theme.border }]} />
        <Txt variant="label" color={theme.muted}>Порядок наборов</Txt>
        <View style={styles.chips}>
          {DECK_SORT.map(({ value, label }) => (
            <Chip key={value} label={label} selected={settings.deckSort === value}
              onPress={() => change({ deckSort: value })} />
          ))}
        </View>
      </SettingsSection>

      <SettingsSection title="Напоминания">
        <View style={styles.weightRow}>
          <View style={styles.grow}>
            <Txt variant="body">Ежедневное повторение</Txt>
            <Txt variant="small" color={theme.muted}>
              {remindersAvailable ? 'По местному времени телефона' : 'Доступно в приложении на телефоне'}
            </Txt>
          </View>
          <Switch
            accessibilityLabel="Ежедневное повторение"
            disabled={!remindersAvailable || reminderBusy}
            value={settings.reminder.enabled}
            onValueChange={enabled => { void updateReminder(enabled); }}
            trackColor={{ true: theme.softGreen, false: theme.border }}
            thumbColor={settings.reminder.enabled ? theme.green : theme.surface}
          />
        </View>
        {remindersAvailable ? (
          <View style={styles.chips}>
            <View style={styles.timeInput}>
              <Input value={timeDraft} onChangeText={setTimeDraft} accessibilityLabel="Время напоминания"
                placeholder="19:00" autoCapitalize="none" autoCorrect={false} maxLength={8}
                returnKeyType="done" editable={!reminderBusy}
                onSubmitEditing={() => { void updateReminder(settings.reminder.enabled, true); }} />
            </View>
            <Button kind="secondary" label="Сохранить время" disabled={reminderBusy || timeDraft === savedTime}
              onPress={() => { void updateReminder(settings.reminder.enabled, true); }} />
          </View>
        ) : null}
        {reminderError ? <Txt variant="small" color={theme.danger} accessibilityLiveRegion="polite">{reminderError}</Txt> : null}
        {reminderError.startsWith('Разрешите') ? (
          <Button kind="ghost" label="Открыть настройки телефона" onPress={() => { void Linking.openSettings().catch(() => undefined); }} />
        ) : null}
      </SettingsSection>

      <SettingsSection title="Приоритет изучения">
        <Txt variant="small" color={theme.muted}>
          Оценка от 0 до 100 — взвешенное среднее пяти факторов. Система учитывает повседневные обращения отдельно от тестов.
        </Txt>
        <Button label={weightsOpen ? 'Свернуть коэффициенты' : 'Изменить коэффициенты'} kind="secondary"
          icon={weightsOpen ? 'chevron-up' : 'options-outline'} onPress={() => setWeightsOpen(value => !value)} />
        {weightsOpen ? (
          <View style={styles.group}>
            <Txt variant="small" color={theme.muted}>Чем выше коэффициент, тем больше влияние фактора. Допустимы целые числа от 0 до 100.</Txt>
            {WEIGHTS.map(({ key, label, description }) => (
              <WeightRow key={key} label={label} description={description} value={settings.priorityWeights[key]}
                onSave={value => saveWeight(key, value)} />
            ))}
            {weightError ? <Txt variant="small" color={theme.danger} accessibilityLiveRegion="polite">{weightError}</Txt> : null}
            <Button label="Восстановить значения" kind="ghost" onPress={() => {
              setWeightError('');
              change({ priorityWeights: { ...DEFAULT_WEIGHTS } });
            }} />
          </View>
        ) : null}
      </SettingsSection>

      <SettingsSection title="Данные">
        <Txt variant="small" color={theme.muted}>
          JSON сохраняет словарь, историю повторений и настройки. CSV подходит для обмена карточками.
        </Txt>
        <View style={styles.chips}>
          <Button label="Экспорт JSON" kind="secondary" disabled={fileBusy} onPress={() => { void runFileAction(() => onExport('json')); }} />
          <Button label="Экспорт CSV" kind="secondary" disabled={fileBusy} onPress={() => { void runFileAction(() => onExport('csv')); }} />
        </View>
        <Button label="Импорт из файла" kind="primary" icon="download-outline" disabled={fileBusy}
          onPress={() => { void runFileAction(onImport); }} />
        {fileError ? <Txt variant="small" color={theme.danger} accessibilityLiveRegion="polite">{fileError}</Txt> : null}
        <View style={[styles.rule, { borderColor: theme.border }]} />
        <Button label={textImportOpen ? 'Свернуть импорт текста' : 'Импорт текста'} kind="secondary"
          icon={textImportOpen ? 'chevron-up' : 'document-text-outline'} disabled={fileBusy}
          onPress={() => setTextImportOpen(open => !open)} />
        {textImportOpen ? (
          <View style={styles.group}>
            <Txt variant="small" color={theme.muted}>
              Начинайте каждую карточку с новой строки в формате «слово — определение». Перевод и пример можно добавить на отдельных строках с пометками «Перевод:» и «Пример:».
            </Txt>
            <Input label="Текст для импорта" multiline autoCorrect={false} autoCapitalize="none"
              placeholder="апперцепция — восприятие с опорой на прошлый опыт"
              value={textDraft} editable={!fileBusy} onChangeText={value => {
                setTextDraft(value);
                setTextError('');
              }} style={styles.textImportInput} />
            <Button label="Загрузить .txt" kind="secondary" icon="folder-open-outline" disabled={fileBusy}
              onPress={() => { void loadText(); }} />
            <Txt variant="label" color={theme.muted}>Направление для карточек</Txt>
            <View style={styles.chips}>
              {DIRECTIONS.map(direction => (
                <Chip key={direction.id} label={direction.label} selected={textDirection === direction.id}
                  style={styles.directionChip} onPress={() => { setTextDirection(direction.id); setTextError(''); }} />
              ))}
            </View>
            {textError ? <Txt variant="small" color={theme.danger} accessibilityLiveRegion="polite">{textError}</Txt> : null}
            <Button label="Предпросмотр импорта" icon="list-outline" disabled={fileBusy || !textDraft.trim()} onPress={submitText} />
          </View>
        ) : null}
      </SettingsSection>
    </Page>
  );
}

export default SettingsScreen;

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  quickLinks: { marginBottom: 20, paddingVertical: 2 },
  quickLink: { flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: 11 },
  quickLinkPressed: { opacity: 0.72 },
  quickLinkIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  inlineIcon: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  section: { gap: 8, marginBottom: 20 },
  panel: { gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  directionChip: { flexBasis: '47%', flexGrow: 1, minHeight: 44 },
  group: { gap: 10 },
  rule: { borderBottomWidth: StyleSheet.hairlineWidth },
  subheading: { fontWeight: '700', marginTop: 4 },
  grow: { flex: 1, minWidth: 0, gap: 3 },
  sourceRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, borderRadius: 14 },
  weightRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
  weightDivider: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 10 },
  weightInput: { width: 54, height: 44, borderRadius: 12, borderWidth: 1, textAlign: 'center', fontSize: 16, paddingHorizontal: 4 },
  timeInput: { width: 98 },
  textImportInput: { height: 132 },
});
