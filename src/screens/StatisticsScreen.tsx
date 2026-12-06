import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import type { AppData, Word } from '../model';
import { pluralWords } from '../model';
import { Chip, Icon, Page, Panel, Txt, useTheme } from '../ui';
import { buildStatistics } from './libraryMetrics';
import type { ChartPoint } from './libraryMetrics';

type Props = { data: AppData; onOpenWord: (id: string) => void };

const shortDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'numeric' });
const longDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
const number = new Intl.NumberFormat('ru');

function shortPeriod({ date, endDate }: ChartPoint) {
  return endDate ? new Date(date).getDate() + '–' + new Date(endDate).getDate() : shortDate.format(date);
}

function fullPeriod({ date, endDate }: ChartPoint) {
  if (!endDate) return longDate.format(date);
  const a = new Date(date);
  const b = new Date(endDate);
  return a.getMonth() === b.getMonth()
    ? a.getDate() + '–' + longDate.format(b)
    : longDate.format(a) + ' – ' + longDate.format(b);
}

function formatRate(good: number, total: number) {
  return total ? Math.round(100 * good / total) + '%' : '—';
}

function numberOfAnswers(count: number) {
  if (count % 100 >= 11 && count % 100 <= 14) return count + ' ответов';
  if (count % 10 === 1) return count + ' ответ';
  if (count % 10 >= 2 && count % 10 <= 4) return count + ' ответа';
  return count + ' ответов';
}

type ChartProps = {
  title: string;
  points: ChartPoint[];
  empty: string;
  color: string;
  percent?: boolean;
  forecast?: boolean;
};

function Chart({ title, points, empty, color, percent = false, forecast = false }: ChartProps) {
  const theme = useTheme();
  const [pickedDate, setPickedDate] = useState<number | null>(null);
  const count = points.reduce((sum, item) => sum + (item.value ?? 0), 0);
  const hasData = percent ? points.some(point => point.value !== null) : count > 0;
  const max = percent ? 100 : Math.max(1, ...points.map(point => point.value ?? 0));
  const selected = points.find(point => point.date === pickedDate) ?? (forecast ? points[0] : points[points.length - 1]);
  const formatValue = (value: number | null) => value === null
    ? 'Нет ответов'
    : percent ? value + '%' : number.format(value) + ' ' + pluralWords(value);

  return <Panel style={styles.section}>
    <View style={styles.line}>
      <Txt variant="heading" style={styles.grow}>{title}</Txt>
      {!percent && hasData && <Txt variant="label" color={theme.muted}>{number.format(count)} {pluralWords(count)}</Txt>}
    </View>
    {hasData ? <>
      <View style={styles.chartHeader}>
        <Txt variant="small" color={theme.muted}>
          {forecast && selected === points[0] ? 'Сегодня' : fullPeriod(selected)}
        </Txt>
        <Txt variant="small" style={styles.chartValue}>
          {formatValue(selected.value)}{selected.sample ? ' · ' + numberOfAnswers(selected.sample) : ''}
        </Txt>
      </View>
      <View style={styles.chart}>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {[0, 0.5, 1].map(level => <View key={level} style={[styles.gridline, { top: level * 92, borderColor: theme.border }]} />)}
        </View>
        {points.map(point => {
          const picked = point === selected;
          const height = point.value === null ? 0 : Math.max(3, Math.round(92 * point.value / max));
          return <Pressable
            key={point.date}
            accessibilityRole="button"
            accessibilityState={{ selected: picked }}
            {...(Platform.OS === 'web' ? { 'aria-pressed': picked } : {})}
            accessibilityLabel={fullPeriod(point) + ', ' + formatValue(point.value)}
            onPress={() => setPickedDate(point.date)}
            style={styles.column}
          >
            <View style={styles.columnTrack}>
              <View style={[styles.bar, {
                height,
                backgroundColor: color,
                opacity: picked ? 1 : point.value === 0 ? 0.24 : 0.56,
              }]} />
            </View>
            <Txt variant="small" color={picked ? theme.text : theme.muted} style={styles.tick} numberOfLines={1}>
              {shortPeriod(point)}
            </Txt>
          </Pressable>;
        })}
      </View>
    </> : <Txt variant="body" color={theme.muted}>{empty}</Txt>}
  </Panel>;
}

type RankingRow = { word: Word; measure: string };

function WordRanking({ title, empty, rows, onOpenWord }: {
  title: string;
  empty: string;
  rows: RankingRow[];
  onOpenWord: (id: string) => void;
}) {
  const theme = useTheme();
  return <Panel style={styles.section}>
    <Txt variant="heading">{title}</Txt>
    {rows.length ? <View>
      {rows.map(({ word, measure }, index) => <Pressable
        key={word.id}
        accessibilityRole="button"
        onPress={() => onOpenWord(word.id)}
        style={({ pressed }) => [styles.ranking, {
          borderColor: theme.border,
          borderTopWidth: index ? StyleSheet.hairlineWidth : 0,
          backgroundColor: pressed ? theme.surfaceAlt : undefined,
        }]}
      >
        <Txt variant="body" style={styles.grow} numberOfLines={2}>{word.term}</Txt>
        <Txt variant="small" color={theme.muted}>{measure}</Txt>
        <Icon name="chevron-forward" size={15} color={theme.muted} />
      </Pressable>)}
    </View> : <Txt variant="body" color={theme.muted}>{empty}</Txt>}
  </Panel>;
}

export function StatisticsScreen({ data, onOpenWord }: Props) {
  const theme = useTheme();
  const [range, setRange] = useState(7);
  const stats = buildStatistics(data, range, Date.now());
  const metrics = [
    { label: 'В словаре', count: stats.total, surface: theme.surface, icon: 'library-outline' },
    { label: 'Изучаю', count: stats.studying, surface: theme.softLavender, icon: 'school-outline' },
    { label: 'К повторению', count: stats.due, surface: theme.softGreen, icon: 'time-outline' },
  ] as const;

  return <Page>
    <Txt variant="title">Статистика</Txt>

    <View style={styles.metrics}>
      {metrics.map(({ label, count, surface, icon }) => <View
        key={label}
        accessible
        accessibilityLabel={label + ', ' + number.format(count)}
        style={[styles.metric, { backgroundColor: surface, borderColor: theme.border }]}
      >
        <Icon name={icon} size={19} color={theme.text} />
        <Txt variant="title" adjustsFontSizeToFit numberOfLines={1} style={styles.metricNumber}>{number.format(count)}</Txt>
        <Txt variant="small" color={theme.muted}>{label}</Txt>
      </View>)}
    </View>

    <View style={styles.sections}>
      <View style={styles.header}>
        <Txt variant="label" color={theme.muted}>Период графиков</Txt>
        <View style={styles.range}>
          <Chip label="7 дней" selected={range === 7} onPress={() => setRange(7)} />
          <Chip label="30 дней" selected={range === 30} onPress={() => setRange(30)} />
        </View>
      </View>
      <Chart title="Пополнение словаря" points={stats.additions} color={theme.green} empty="За этот период новых карточек не было." />
      <Chart title="Успешность воспроизведения" points={stats.recall} color={theme.lavender} percent empty="За этот период ещё нет оценённых ответов по памяти." />
      {(stats.recallTotal > 0 || stats.recognitionTotal > 0) && <Panel style={styles.section}>
        <Txt variant="heading">Навыки за всё время</Txt>
        <View style={styles.skillRow}>
          <Txt variant="body" style={styles.grow}>Воспроизведение</Txt>
          <Txt variant="small" color={theme.muted}>{stats.recallTotal ? numberOfAnswers(stats.recallTotal) : 'Нет ответов'}</Txt>
          <Txt variant="label" style={styles.skillRate}>{formatRate(stats.recalled, stats.recallTotal)}</Txt>
        </View>
        <View style={styles.skillRow}>
          <Txt variant="body" style={styles.grow}>Узнавание</Txt>
          <Txt variant="small" color={theme.muted}>{stats.recognitionTotal ? numberOfAnswers(stats.recognitionTotal) : 'Нет ответов'}</Txt>
          <Txt variant="label" style={styles.skillRate}>{formatRate(stats.recognized, stats.recognitionTotal)}</Txt>
        </View>
      </Panel>}
      <Chart title="Нагрузка на неделю" points={stats.forecast} color={theme.green} forecast empty="На ближайшие семь дней повторений пока нет." />
      <WordRanking
        title="Часто встречались"
        empty="Здесь появятся слова, которые вы открывали в повседневных поисках."
        rows={stats.lookupRanking.slice(0, 5).map(({ word, count }) => ({ word, measure: number.format(count) + ' обр.' }))}
        onOpenWord={onOpenWord}
      />
      <WordRanking
        title="Сложно вспомнить"
        empty="Слова появятся здесь после ответов с оценкой «Не помню»."
        rows={stats.difficult.slice(0, 5).map(({ word, failures, total }) => ({ word, measure: failures + ' из ' + total }))}
        onOpenWord={onOpenWord}
      />
      <Panel style={styles.section}>
        <Txt variant="heading">По подборкам</Txt>
        {stats.collections.length ? <View style={styles.categories}>
          {stats.collections.map(collection => <View key={collection.id} style={styles.category}>
            <View style={styles.line}>
              <Txt variant="body" style={styles.grow}>{collection.name}</Txt>
              <Txt variant="small" color={theme.muted}>{number.format(collection.count)} {pluralWords(collection.count)}</Txt>
            </View>
            <View style={[styles.categoryTrack, { backgroundColor: theme.surfaceAlt }]}>
              <View style={[styles.categoryBar, {
                backgroundColor: theme.lavender,
                width: `${stats.total ? 100 * collection.count / stats.total : 0}%`,
              }]} />
            </View>
          </View>)}
        </View> : <Txt variant="body" color={theme.muted}>Создайте подборки в словаре, чтобы увидеть распределение по темам.</Txt>}
      </Panel>
    </View>
  </Page>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, columnGap: 14, alignItems: 'center', justifyContent: 'space-between' },
  range: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metrics: { flexDirection: 'row', gap: 7, marginTop: 16 },
  metric: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: 19, paddingHorizontal: 10, paddingVertical: 13, gap: 3 },
  metricNumber: { fontSize: 32, lineHeight: 36 },
  sections: { gap: 10, marginTop: 14 },
  section: { gap: 10 },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  grow: { flex: 1, minWidth: 0 },
  chart: { flexDirection: 'row', gap: 3, marginTop: 3 },
  chartHeader: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 4 },
  chartValue: { fontWeight: '700' },
  gridline: { position: 'absolute', width: '100%', borderTopWidth: StyleSheet.hairlineWidth },
  column: { flex: 1, alignItems: 'center' },
  columnTrack: { height: 92, width: '100%', alignItems: 'center', justifyContent: 'flex-end' },
  bar: { width: '68%', maxWidth: 32, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  tick: { paddingTop: 6, fontSize: 11 },
  skillRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  skillRate: { minWidth: 46, textAlign: 'right' },
  ranking: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 9, paddingVertical: 5 },
  categories: { gap: 11 },
  category: { gap: 5 },
  categoryTrack: { height: 6, borderRadius: 3, overflow: 'hidden' },
  categoryBar: { height: '100%', borderRadius: 3 },
});
