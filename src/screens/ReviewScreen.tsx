import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View,
} from 'react-native';
import { buildSession, matchesAnswer, QUESTION_LABELS, type Question } from '../learning';
import { activeDeck, languageName, makeId, normalizeTerm, type AppData, type PracticePreset, type QuestionType, type Rating } from '../model';
import { Button, Chip, Icon, IconButton, Input, Page, Panel, Txt, useTheme, type IconName } from '../ui';
import { presetFilters, type PracticeFilters } from './reviewPresets';
import { newSession, recordRating, recordResponse, type ReviewSession } from './reviewSession';

const TASKS: QuestionType[] = ['flashcard', 'choice', 'reverse', 'translation', 'cloze', 'explain'];
const COUNTS = [5, 10, 20, 30];
const RATINGS: { rating: Rating; label: string; icon: IconName }[] = [
  { rating: 1, label: 'Не помню', icon: 'reload-outline' },
  { rating: 2, label: 'Сложно', icon: 'hourglass-outline' },
  { rating: 3, label: 'Хорошо', icon: 'checkmark-outline' },
  { rating: 4, label: 'Легко', icon: 'flash-outline' },
];
const INSTRUCTIONS: Record<QuestionType, string> = {
  flashcard: 'Вспомните значение',
  choice: 'Выберите правильный ответ',
  reverse: 'Вспомните слово по определению',
  translation: 'Напишите перевод по памяти',
  cloze: 'Вставьте пропущенное слово',
  explain: 'Объясните значение своими словами',
};

type ReviewScreenProps = {
  data: AppData;
  dueOnly: boolean;
  now?: number;
  onReview: (wordId: string, type: QuestionType, rating: Rating, answer: string) => void;
  onDictionary: () => void;
  onSessionActive?: (active: boolean) => void;
  pro?: boolean;
  onOpenPro?: () => void;
  onReviewPresetsChange?: (presets: PracticePreset[]) => void;
};

type PresetDraft = { id?: string; name: string };

function toggled<T>(values: T[], value: T): T[] {
  return values.includes(value) ? values.filter(item => item !== value) : [...values, value];
}

function countLabel(count: number) {
  const end = count % 10;
  const inTeens = count % 100 >= 11 && count % 100 <= 14;
  if (!inTeens && end === 1) return `${count} вопрос`;
  if (!inTeens && end >= 2 && end <= 4) return `${count} вопроса`;
  return `${count} вопросов`;
}

export function ReviewScreen({
  data, dueOnly, now = Date.now(), onReview, onDictionary, onSessionActive,
  pro = false, onOpenPro, onReviewPresetsChange,
}: ReviewScreenProps) {
  const theme = useTheme();
  const [filters, setFilters] = useState<PracticeFilters>(() => {
    const deck = activeDeck(data);
    return { dueOnly, collectionIds: deck ? [deck.id] : [], languages: [], types: [], count: 10, checkMode: 'immediate' };
  });
  const [session, setSession] = useState<ReviewSession | null>(null);
  const [presetDraft, setPresetDraft] = useState<PresetDraft | null>(null);
  const [presetError, setPresetError] = useState('');
  const [presetNotice, setPresetNotice] = useState('');

  const { dueOnly: onlyDue, collectionIds, languages, types, count, checkMode } = filters;
  const availableLanguages = useMemo(() => [...new Set([...data.words.map(word => word.language), ...languages])].sort(), [data.words, languages]);
  const available = useMemo(() => session ? 0 : buildSession(data, filters, now, () => 0.5).length, [data, filters, now, session]);
  const active = Boolean(session && session.phase !== 'results');
  const canSavePresets = pro && Boolean(onReviewPresetsChange);
  const presets = data.settings.reviewPresets ?? [];
  const countOptions = COUNTS.includes(count) ? COUNTS : [...COUNTS, count].sort((a, b) => a - b);

  useEffect(() => onSessionActive?.(active), [active, onSessionActive]);
  useEffect(() => () => onSessionActive?.(false), [onSessionActive]);
  useEffect(() => setFilters(current => current.dueOnly === dueOnly ? current : { ...current, dueOnly }), [dueOnly]);

  function changeFilter<K extends keyof PracticeFilters>(key: K, value: PracticeFilters[K]) {
    setFilters(current => ({ ...current, [key]: value }));
    setPresetNotice('');
  }

  function applyPreset(preset: PracticePreset) {
    if (!canSavePresets) return;
    const restored = presetFilters(preset, data.collections);
    if (!restored) {
      setPresetNotice('Подборки из этой тренировки удалены. Выберите новые фильтры и сохраните тренировку заново.');
      return;
    }
    setFilters(restored);
    setPresetNotice(restored.collectionIds.length === preset.collectionIds.length
      ? `Применена тренировка «${preset.name}».`
      : `Применена тренировка «${preset.name}». Некоторые подборки удалены.`);
  }

  function editPreset(preset?: PracticePreset) {
    if (!canSavePresets) return;
    setPresetError('');
    setPresetDraft(preset ? { id: preset.id, name: preset.name } : { name: '' });
  }

  function savePreset() {
    if (!pro || !onReviewPresetsChange || !presetDraft) return;
    const name = presetDraft.name.trim();
    if (!name) {
      setPresetError('Введите название тренировки.');
      return;
    }
    if (presets.some(preset => preset.id !== presetDraft.id && normalizeTerm(preset.name) === normalizeTerm(name))) {
      setPresetError('Тренировка с таким названием уже есть.');
      return;
    }
    const { id } = presetDraft;
    onReviewPresetsChange(id
      ? presets.map(preset => preset.id === id ? { ...preset, name } : preset)
      : [...presets, { ...filters, id: makeId(), name }]);
    setPresetDraft(null);
    setPresetNotice(id ? `Тренировка переименована в «${name}».` : `Сохранена тренировка «${name}».`);
  }

  function deletePreset() {
    if (!pro || !onReviewPresetsChange || !presetDraft?.id) return;
    onReviewPresetsChange(presets.filter(preset => preset.id !== presetDraft.id));
    setPresetDraft(null);
    setPresetNotice('Сохранённая тренировка удалена.');
  }

  function start() {
    const questions = buildSession(data, filters);
    if (questions.length > 0) setSession(newSession(questions, checkMode));
  }

  if (session?.phase === 'results') {
    return <Results session={session} onRestart={() => setSession(null)} onDictionary={onDictionary} />;
  }
  if (session) {
    const queue = session.phase === 'retry' ? session.retries : session.questions;
    const question = queue[session.index];
    const collect = session.mode === 'deferred' && session.phase === 'questions';
    const checkedResponse = session.phase === 'checking' ? session.responses[session.index] : null;
    return (
      <Exercise
        key={`${session.phase}-${session.index}`}
        question={question}
        phase={session.phase}
        index={session.index}
        total={queue.length}
        collect={collect}
        checkedResponse={checkedResponse}
        onExit={() => setSession(null)}
        onCollect={answer => setSession(recordResponse(session, answer))}
        onRate={(rating, answer) => {
          onReview(question.wordId, question.type, rating, answer);
          setSession(recordRating(session, question, rating));
        }}
      />
    );
  }

  return (
    <View style={styles.setupFrame}>
      <Page>
        <SetupHeading />
        <View style={styles.setup}>
          {available === 0 && <SetupNotice totalWords={data.words.length} onlyDue={onlyDue} types={types} onDictionary={onDictionary} />}
          {canSavePresets ? (
            <SavedPractice presets={presets} notice={presetNotice} onApply={applyPreset} onEdit={editPreset} />
          ) : !pro && onOpenPro ? (
            <Button kind="secondary" label="Сохранённые тренировки · Pro" icon="lock-closed-outline" onPress={onOpenPro} />
          ) : null}
          <Group title="Слова">
            <Chip style={styles.setupChip} label="К повторению" selected={onlyDue} onPress={() => changeFilter('dueOnly', true)} />
            <Chip style={styles.setupChip} label="Весь словарь" selected={!onlyDue} onPress={() => changeFilter('dueOnly', false)} />
          </Group>
          <Group title="Виды заданий">
            <Chip style={styles.setupChip} label="Смешанный режим" selected={types.length === 0} onPress={() => changeFilter('types', [])} />
            {TASKS.map(type => (
              <Chip style={styles.setupChip} key={type} label={QUESTION_LABELS[type]} selected={types.includes(type)} onPress={() => changeFilter('types', toggled(types, type))} />
            ))}
          </Group>
          <Group title="Количество вопросов">
            {countOptions.map(value => (
              <Chip style={styles.setupChip} key={value} label={String(value)} selected={value === count} onPress={() => changeFilter('count', value)} />
            ))}
          </Group>
          {data.collections.length > 0 && (
            <Group title="Подборки">
              <Chip style={styles.setupChip} label="Все" selected={collectionIds.length === 0} onPress={() => changeFilter('collectionIds', [])} />
              {data.collections.map(collection => (
                <Chip style={styles.setupChip} key={collection.id} label={collection.name} selected={collectionIds.includes(collection.id)} onPress={() => changeFilter('collectionIds', toggled(collectionIds, collection.id))} />
              ))}
            </Group>
          )}
          {availableLanguages.length > 0 && (
            <Group title="Языки">
              <Chip style={styles.setupChip} label="Все" selected={languages.length === 0} onPress={() => changeFilter('languages', [])} />
              {availableLanguages.map(language => (
                <Chip style={styles.setupChip} key={language} label={languageName(language)} selected={languages.includes(language)} onPress={() => changeFilter('languages', toggled(languages, language))} />
              ))}
            </Group>
          )}
          <Group title="Проверка ответов">
            <Chip style={styles.setupChip} label="Сразу" selected={checkMode === 'immediate'} onPress={() => changeFilter('checkMode', 'immediate')} />
            <Chip style={styles.setupChip} label="В конце" selected={checkMode === 'deferred'} onPress={() => changeFilter('checkMode', 'deferred')} />
          </Group>
        </View>
      </Page>
      <View style={[styles.setupFooter, { borderColor: theme.border, backgroundColor: theme.bg }]}>
        {canSavePresets && <Button kind="secondary" style={styles.primary} label="Сохранить" icon="bookmark-outline" onPress={() => editPreset()} />}
        <Button style={[styles.primary, styles.startButton]} label={available ? `Начать · ${countLabel(available)}` : 'Начать тестирование'} disabled={!available} onPress={start} icon="arrow-forward-outline" />
      </View>
      {canSavePresets && presetDraft && (
        <Modal transparent animationType="fade" visible onRequestClose={() => setPresetDraft(null)}>
          <KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <Panel style={styles.dialog} accessibilityViewIsModal>
              <Txt accessibilityRole="header" variant="heading">{presetDraft.id ? 'Название тренировки' : 'Сохранить тренировку'}</Txt>
              <Input
                accessibilityLabel="Название тренировки"
                placeholder="Например, английский на вечер"
                value={presetDraft.name}
                maxLength={60}
                returnKeyType="done"
                onSubmitEditing={savePreset}
                onChangeText={name => { setPresetDraft({ ...presetDraft, name }); setPresetError(''); }}
              />
              {presetError ? <Txt variant="small" color={theme.danger} accessibilityLiveRegion="polite">{presetError}</Txt> : null}
              <Button label="Сохранить" onPress={savePreset} />
              {presetDraft.id && <Button kind="danger" label="Удалить сохранённую тренировку" onPress={deletePreset} />}
              <Button kind="ghost" label="Отмена" onPress={() => setPresetDraft(null)} />
            </Panel>
          </KeyboardAvoidingView>
        </Modal>
      )}
    </View>
  );
}

function SavedPractice({ presets, notice, onApply, onEdit }: {
  presets: PracticePreset[];
  notice: string;
  onApply: (preset: PracticePreset) => void;
  onEdit: (preset: PracticePreset) => void;
}) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(presets.length <= 3);
  return (
    <Panel style={styles.presetPanel}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Сохранённые тренировки"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(current => !current)}
        style={styles.presetHeader}
      >
        <Icon name="bookmark-outline" size={19} color={theme.green} />
        <Txt variant="label" style={styles.presetName}>Сохранённые тренировки</Txt>
        <Txt variant="small" color={theme.muted}>{presets.length}</Txt>
        <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={theme.muted} />
      </Pressable>
      {expanded && (presets.length ? presets.map(preset => (
        <View key={preset.id} style={[styles.presetRow, { borderColor: theme.border }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Применить тренировку «${preset.name}»`}
            onPress={() => onApply(preset)}
            style={({ pressed }) => [styles.presetAction, { opacity: pressed ? 0.65 : 1 }]}
          >
            <Txt numberOfLines={2} style={styles.presetName}>{preset.name}</Txt>
            <Icon name="arrow-forward-outline" size={17} color={theme.green} />
          </Pressable>
          <IconButton name="ellipsis-horizontal" label={`Изменить тренировку «${preset.name}»`} onPress={() => onEdit(preset)} />
        </View>
      )) : (
        <Txt variant="small" color={theme.muted}>Выберите параметры ниже и нажмите «Сохранить».</Txt>
      ))}
      {notice ? <Txt variant="small" color={theme.green} accessibilityLiveRegion="polite">{notice}</Txt> : null}
    </Panel>
  );
}

function SetupHeading() {
  const theme = useTheme();
  return (
    <View style={styles.setupHeading}>
      <Txt accessibilityRole="header" variant="title">Тестирование</Txt>
      <Txt style={[styles.subtitle, { color: theme.muted }]}>Вспоминайте значения по памяти и возвращайтесь к ним через подходящие интервалы.</Txt>
    </View>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.group}>
      <Txt accessibilityRole="header" style={[styles.groupLabel, { color: theme.text }]}>{title}</Txt>
      <View style={styles.chipRow}>{children}</View>
    </View>
  );
}

const FIELD_REQUIREMENTS: Partial<Record<QuestionType, string>> = {
  choice: 'Для выбора ответа нужны три разные карточки с определениями на одном языке.',
  translation: 'Добавьте перевод в карточку с разными исходным и целевым языками.',
  cloze: 'Добавьте пример со словом из карточки или с пропуском «___».',
};

function SetupNotice({ totalWords, onlyDue, types, onDictionary }: {
  totalWords: number;
  onlyDue: boolean;
  types: QuestionType[];
  onDictionary: () => void;
}) {
  const theme = useTheme();
  const fieldRequirement = types.length === 1 ? FIELD_REQUIREMENTS[types[0]] : undefined;
  const emptyMessage = totalWords === 0
    ? 'Добавьте слова с определениями или переводами, чтобы начать тренировку.'
    : onlyDue
      ? 'Нет подходящих карточек к повторению. Проверьте фильтры или выберите весь словарь.'
      : fieldRequirement ?? 'Нет подходящих карточек. Проверьте фильтры и заполните нужные поля в словаре.';
  return (
    <Panel style={styles.notice}>
      <Icon name="information-circle-outline" size={21} color={theme.muted} />
      <View style={styles.noticeCopy}>
        <Txt style={[styles.hint, { color: theme.muted }]}>{emptyMessage}</Txt>
        <Button kind="ghost" style={styles.textAction} label="Открыть словарь" onPress={onDictionary} />
      </View>
    </Panel>
  );
}

type ExerciseProps = {
  question: Question;
  phase: ReviewSession['phase'];
  index: number;
  total: number;
  collect: boolean;
  checkedResponse: string | null;
  onExit: () => void;
  onCollect: (answer: string) => void;
  onRate: (rating: Rating, answer: string) => void;
};

function Exercise({ question, phase, index, total, collect, checkedResponse, onExit, onCollect, onRate }: ExerciseProps) {
  const theme = useTheme();
  const [draft, setDraft] = useState('');
  const [answer, setAnswer] = useState<string | null>(checkedResponse);
  const [acceptedVariation, setAcceptedVariation] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const handled = useRef(false);
  const shown = answer !== null;
  const selfScored = question.type === 'flashcard' || question.type === 'explain';
  const allowsVariation = question.type === 'reverse' || question.type === 'translation';
  const correct = !selfScored && answer !== null && (matchesAnswer(answer, question) || acceptedVariation);
  const unanswered = question.type !== 'flashcard' && answer !== null && !answer.trim();
  const incorrect = shown && (unanswered || (!selfScored && !correct));
  const showAlternatives = question.type !== 'choice' && question.alternatives.length > 0;
  const subtitle = phase === 'retry' ? 'Повторение' : phase === 'checking' ? 'Проверка' : 'Вопрос';

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      setExitOpen(visible => !visible);
      return true;
    });
    return () => listener.remove();
  }, []);

  function submit(response: string) {
    Keyboard.dismiss();
    if (collect) {
      if (handled.current) return;
      handled.current = true;
      onCollect(response);
      return;
    }
    setAnswer(response);
  }

  function rate(rating: Rating) {
    if (answer === null || handled.current) return;
    handled.current = true;
    onRate(rating, answer);
  }

  return (
    <Page>
      <View style={styles.exercise}>
        <View style={styles.exerciseHeader}>
          <View style={styles.progressColumn}>
            <Txt accessibilityRole="header" style={[styles.progressLabel, { color: theme.text }]}>{subtitle} {index + 1} из {total}</Txt>
            <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, now: index + 1, max: total }} style={[styles.progress, { backgroundColor: theme.border }]}>
              <View style={[styles.progressFill, { width: `${((index + 1) / total) * 100}%`, backgroundColor: theme.accent }]} />
            </View>
          </View>
          <IconButton label="Закончить тестирование" name="close" size={24} onPress={() => { Keyboard.dismiss(); setExitOpen(true); }} />
        </View>

        <Panel style={[styles.promptCard, { backgroundColor: phase === 'retry' ? theme.softLavender : theme.softGreen }]}>
          <Txt style={[styles.taskLabel, { color: theme.muted }]}>{QUESTION_LABELS[question.type]}</Txt>
          <Txt accessibilityRole="header" style={[styles.instruction, { color: theme.muted }]}>{INSTRUCTIONS[question.type]}</Txt>
          <Txt selectable style={[question.type === 'reverse' || question.type === 'cloze' ? styles.longPrompt : styles.prompt, { color: theme.text }]}>{question.prompt}</Txt>
        </Panel>

        {shown ? (
          <View style={styles.actions}>
            <Panel accessibilityLiveRegion="polite" style={styles.feedback}>
              <Txt style={[styles.taskLabel, { color: correct ? theme.green : theme.muted }]}>{acceptedVariation ? 'Вариант засчитан' : correct ? 'Ответ совпал' : incorrect ? 'Правильный ответ' : 'Сохранённый ответ'}</Txt>
              <Txt selectable style={[styles.correctAnswer, { color: theme.text }]}>{question.answer}</Txt>
              {showAlternatives && <Txt selectable style={[styles.hint, { color: theme.text }]}>{question.alternatives.join('\n')}</Txt>}
              {answer ? <Txt selectable style={[styles.hint, { color: theme.muted }]}>Ваш ответ · {answer}</Txt> : null}
            </Panel>
            {incorrect ? (
              <View style={styles.group}>
                <Txt style={[styles.hint, { color: theme.muted }]}>{phase === 'retry' ? 'Карточка останется в очереди повторения.' : 'Карточка вернётся в этой тренировке.'}</Txt>
                <Button style={styles.primary} label="Не помню · дальше" icon="arrow-forward-outline" onPress={() => rate(1)} />
                {allowsVariation && !unanswered && <Button kind="ghost" label="Мой вариант равнозначен" style={styles.textAction} onPress={() => setAcceptedVariation(true)} />}
              </View>
            ) : (
              <View style={styles.group}>
                <Txt accessibilityRole="header" style={[styles.groupLabel, { color: theme.text }]}>Как дался ответ?</Txt>
                <View style={styles.ratingGrid}>
                  {RATINGS.map(({ rating, label, icon }) => (
                    <Pressable
                      key={rating}
                      accessibilityRole="button"
                      onPress={() => rate(rating)}
                      style={({ pressed }) => [styles.rating, {
                        backgroundColor: rating >= 3 ? theme.accent : theme.surface,
                        borderColor: rating >= 3 ? theme.accent : theme.border,
                        opacity: pressed ? 0.78 : 1,
                      }]}
                    >
                      <Icon name={icon} size={20} color={rating >= 3 ? theme.accentText : theme.text} />
                      <Txt style={[styles.chipLabel, { color: rating >= 3 ? theme.accentText : theme.text }]}>{label}</Txt>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
          </View>
        ) : (
          <View style={styles.actions}>
            {question.type === 'choice' && question.options.map((option, optionIndex) => (
              <Pressable
                key={option}
                accessibilityRole="radio"
                accessibilityState={{ checked: draft === option }}
                onPress={() => setDraft(option)}
                style={({ pressed }) => [styles.option, { backgroundColor: theme.surface, borderColor: draft === option ? theme.text : theme.border, opacity: pressed ? 0.8 : 1 }]}
              >
                <View style={[styles.optionIndex, { backgroundColor: draft === option ? theme.accent : theme.border }]}>
                  <Txt style={[styles.optionIndexText, { color: draft === option ? theme.accentText : theme.text }]}>{optionIndex + 1}</Txt>
                </View>
                <Txt style={[styles.optionText, { color: theme.text }]}>{option}</Txt>
              </Pressable>
            ))}
            {question.type !== 'flashcard' && question.type !== 'choice' && (
              <Input
                accessibilityLabel="Ваш ответ"
                placeholder="Ваш ответ"
                value={draft}
                onChangeText={setDraft}
                onSubmitEditing={question.type === 'explain' ? undefined : () => { if (draft.trim()) submit(draft); }}
                returnKeyType="done"
                autoCorrect={false}
                autoCapitalize="none"
                multiline={question.type === 'explain'}
                style={[styles.answerInput, question.type === 'explain' && styles.multiline]}
              />
            )}
            <Button
              style={styles.primary}
              label={collect ? 'Дальше' : selfScored ? 'Открыть ответ' : 'Проверить'}
              onPress={() => submit(draft)}
              disabled={question.type !== 'flashcard' && !draft.trim()}
              icon="arrow-forward-outline"
            />
            {question.type !== 'flashcard' && <Button kind="ghost" style={styles.textAction} label="Не помню" onPress={() => submit('')} />}
            {collect && !selfScored && <Txt style={[styles.hint, { color: theme.muted }]}>Ответ откроется после всех вопросов.</Txt>}
          </View>
        )}
      </View>
      <Modal transparent animationType="fade" visible={exitOpen} onRequestClose={() => setExitOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.dialog, { backgroundColor: theme.surface, borderColor: theme.border }]} accessibilityViewIsModal>
            <Txt accessibilityRole="header" variant="heading">Закончить тренировку?</Txt>
            <Txt style={[styles.hint, { color: theme.muted }]}>Оценённые ответы сохранятся в истории.</Txt>
            <Button style={styles.primary} label="Продолжить тренировку" onPress={() => setExitOpen(false)} />
            <Button kind="ghost" style={styles.textAction} label="Закончить" onPress={onExit} />
          </View>
        </View>
      </Modal>
    </Page>
  );
}

function Results({ session, onRestart, onDictionary }: { session: ReviewSession; onRestart: () => void; onDictionary: () => void }) {
  const theme = useTheme();
  const initial = session.attempts.filter(attempt => !attempt.retry);
  const successful = initial.filter(attempt => attempt.rating >= 2).length;
  const repeated = session.attempts.filter(attempt => attempt.retry).length;
  return (
    <Page>
      <View style={styles.exercise}>
        <View style={styles.setupHeading}>
          <Txt accessibilityRole="header" variant="title">Тренировка завершена</Txt>
          <Txt style={[styles.subtitle, { color: theme.muted }]}>Даты следующих повторений обновлены.</Txt>
        </View>
        <Panel style={styles.resultCard}>
          <View style={[styles.resultIcon, { backgroundColor: theme.accent }]}>
            <Icon name="checkmark" size={26} color={theme.accentText} />
          </View>
          <View style={styles.resultFigures}>
            <Txt style={[styles.resultNumber, { color: theme.text }]}>{successful}<Txt style={{ color: theme.muted }}> / {initial.length}</Txt></Txt>
            <Txt style={[styles.subtitle, { color: theme.muted }]}>Успешные ответы с первой попытки</Txt>
          </View>
          {repeated > 0 && <Txt style={[styles.hint, { color: theme.muted }]}>Дополнительных повторений · {repeated}</Txt>}
        </Panel>
        <Button style={styles.primary} label="Настроить новый тест" icon="arrow-forward-outline" onPress={onRestart} />
        <Button kind="ghost" style={styles.textAction} label="Вернуться в словарь" onPress={onDictionary} />
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  setupFrame: { flex: 1 },
  setupFooter: { flexDirection: 'row', gap: 8, width: '100%', maxWidth: 620, alignSelf: 'center', borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 22, paddingVertical: 8 },
  startButton: { flex: 1 },
  setupHeading: { gap: 7 },
  subtitle: { fontSize: 15, lineHeight: 22 },
  setup: { gap: 23, marginTop: 24 },
  presetPanel: { gap: 8, paddingVertical: 10 },
  presetHeader: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 9 },
  presetRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  presetAction: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4, paddingRight: 4 },
  presetName: { flex: 1 },
  group: { gap: 9 },
  groupLabel: { fontFamily: 'Manrope_700Bold', fontSize: 16, lineHeight: 22 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  setupChip: { minHeight: 44, minWidth: 44, maxWidth: '100%' },
  chipLabel: { fontFamily: 'Manrope_700Bold', fontSize: 14, lineHeight: 19 },
  actions: { gap: 12 },
  primary: { minHeight: 51, borderRadius: 15 },
  textAction: { alignSelf: 'flex-start', marginLeft: -16 },
  notice: { flexDirection: 'row', borderRadius: 15, gap: 10, alignItems: 'flex-start', paddingHorizontal: 14, paddingTop: 13, paddingBottom: 2 },
  noticeCopy: { flex: 1 },
  hint: { fontSize: 14, lineHeight: 21 },
  exercise: { gap: 18 },
  exerciseHeader: { flexDirection: 'row', gap: 16, alignItems: 'center' },
  progressColumn: { flex: 1, gap: 8 },
  progressLabel: { fontFamily: 'Manrope_700Bold', fontSize: 14, lineHeight: 19 },
  progress: { borderRadius: 10, height: 6, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 10 },
  promptCard: { minHeight: 158, justifyContent: 'center', gap: 8, padding: 21, borderRadius: 22, borderWidth: 1 },
  taskLabel: { fontFamily: 'Manrope_700Bold', fontSize: 12, lineHeight: 17, textTransform: 'uppercase', letterSpacing: 0.65 },
  instruction: { fontSize: 14, lineHeight: 20 },
  prompt: { fontFamily: 'Manrope_800ExtraBold', fontSize: 34, lineHeight: 42, letterSpacing: -1 },
  longPrompt: { fontFamily: 'Manrope_700Bold', fontSize: 23, lineHeight: 31, letterSpacing: -0.3 },
  feedback: { padding: 17, borderWidth: 1, borderRadius: 17, gap: 8 },
  correctAnswer: { fontFamily: 'Manrope_700Bold', fontSize: 20, lineHeight: 28 },
  ratingGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rating: { flexGrow: 1, flexBasis: '46%', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7, minHeight: 49, minWidth: 120, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 14, borderWidth: 1 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, borderRadius: 15, borderWidth: 1, padding: 11 },
  optionIndex: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  optionIndexText: { fontFamily: 'Manrope_700Bold', fontSize: 13 },
  optionText: { flex: 1, fontSize: 15, lineHeight: 21 },
  answerInput: { minHeight: 52, borderWidth: 1, borderRadius: 15, paddingHorizontal: 15, paddingVertical: 11, fontSize: 17 },
  multiline: { minHeight: 112, textAlignVertical: 'top' },
  modalBackdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20, backgroundColor: 'rgba(0,0,0,0.5)' },
  dialog: { width: '100%', maxWidth: 420, padding: 19, gap: 12, borderWidth: 1, borderRadius: 21 },
  resultCard: { borderWidth: 1, borderRadius: 22, padding: 20, gap: 13 },
  resultIcon: { alignItems: 'center', justifyContent: 'center', width: 52, height: 52, borderRadius: 16 },
  resultFigures: { gap: 2 },
  resultNumber: { fontFamily: 'Manrope_800ExtraBold', fontSize: 42, lineHeight: 48, letterSpacing: -1.5 },
});
