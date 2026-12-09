import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  getBillingAvailability, purchasePro, restorePro, type BillingAvailability, type ProEntitlement,
} from '../billing';
import { Button, Icon, IconButton, Page, Panel, Txt, useTheme } from '../ui';

type Props = {
  entitlement: ProEntitlement | null;
  preview: boolean;
  onPreview: (enabled: boolean) => void;
  onEntitlement: (entitlement: ProEntitlement) => void;
  onClose: () => void;
};

const features = [
  { icon: 'albums-outline', title: 'Дополнительные наборы', text: 'Английские идиомы и термины для чтения исследований.' },
  { icon: 'bookmark-outline', title: 'Сценарии занятий', text: 'Сохраняйте сочетания наборов, типов вопросов и длины занятия.' },
] as const;

export function ProScreen({ entitlement, preview, onPreview, onEntitlement, onClose }: Props) {
  const theme = useTheme();
  const [availability, setAvailability] = useState<BillingAvailability | null>(null);
  const [busy, setBusy] = useState<'purchase' | 'restore' | null>(null);
  const [message, setMessage] = useState('');
  const pending = useRef(false);

  useEffect(() => {
    let current = true;
    void getBillingAvailability().then(result => {
      if (current) setAvailability(result);
    }).catch(() => {
      if (current) setAvailability({
        status: 'unavailable', mode: 'unconfigured', message: 'Не удалось получить состояние оплаты.',
      });
    });
    return () => { current = false; };
  }, []);

  async function activate(action: 'purchase' | 'restore') {
    if (pending.current) return;
    pending.current = true;
    setBusy(action);
    setMessage('');
    try {
      if (action === 'restore') {
        const result = await restorePro();
        onEntitlement(result);
        setMessage(result.message ?? (result.status === 'verified' && result.isPro
          ? 'Покупка восстановлена.'
          : result.status === 'none' ? 'Покупка Pro не найдена в этом аккаунте RuStore.' : 'Проверка покупки сейчас недоступна.'));
      } else {
        const result = await purchasePro();
        onEntitlement(result.entitlement);
        const messages = {
          purchased: 'Лексикон Pro активирован.',
          cancelled: 'Покупка отменена.',
          pending: 'Платёж ещё обрабатывается. Проверьте покупку позже.',
          unavailable: 'Оплата через RuStore сейчас недоступна.',
          failed: 'Не удалось завершить покупку. Повторите попытку в RuStore.',
        };
        setMessage(result.message ?? messages[result.status]);
      }
    } catch {
      setMessage('Не удалось проверить покупку. Попробуйте снова.');
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  return (
    <Page contentContainerStyle={styles.page}>
      <IconButton name="arrow-back" label="Назад" onPress={onClose} />
      <View style={styles.hero}>
        <View style={styles.heroIcon}><Icon name="sparkles-outline" color="#23382D" size={27} /></View>
        <Txt variant="title" accessibilityRole="header" color="#F6FAEF">Лексикон Pro</Txt>
        <Txt color="#E6EFDD">Больше материала для занятий и меньше времени на их настройку.</Txt>
      </View>
      <View style={styles.features}>
        {features.map(item => (
          <Panel key={item.title} style={styles.feature}>
            <View style={[styles.featureIcon, { backgroundColor: theme.softLavender }]}>
              <Icon name={item.icon} size={22} />
            </View>
            <View style={styles.copy}>
              <Txt variant="label">{item.title}</Txt>
              <Txt variant="small" color={theme.muted}>{item.text}</Txt>
            </View>
          </Panel>
        ))}
      </View>
      <Panel style={styles.checkout}>
        <Txt variant="heading">{entitlement?.isPro ? 'Pro активен' : 'Разовая покупка'}</Txt>
        <Txt color={theme.muted}>Карточки, импорт и обычные занятия доступны бесплатно. В приложении нет рекламы.</Txt>
        {availability?.mode === 'sandbox' ? <Txt variant="label" color={theme.green}>Тестовый режим RuStore</Txt> : null}
        {availability === null ? <Txt variant="small" color={theme.muted}>Проверяем доступность покупки…</Txt> : null}
        {availability?.status !== 'available' && availability?.message ? (
          <Txt variant="small" color={theme.muted}>{availability.message}</Txt>
        ) : null}
        {availability?.status === 'available' && !entitlement?.isPro ? (
          <Button
            label={busy === 'purchase' ? 'Открываем RuStore…' : availability.formattedPrice
              ? `Купить Pro · ${availability.formattedPrice}` : 'Купить Pro в RuStore'}
            icon="bag-handle-outline"
            disabled={Boolean(busy)}
            onPress={() => { void activate('purchase'); }}
          />
        ) : null}
        {availability && availability.mode !== 'unconfigured' ? (
          <Button
            kind="secondary"
            label={busy === 'restore' ? 'Проверяем покупку…' : 'Восстановить покупку'}
            icon="refresh-outline"
            disabled={Boolean(busy)}
            onPress={() => { void activate('restore'); }}
          />
        ) : null}
        {message ? <Txt variant="small" accessibilityRole="alert">{message}</Txt> : null}
      </Panel>
      {__DEV__ ? (
        <Panel style={styles.checkout}>
          <Txt variant="label">Предпросмотр для разработчика</Txt>
          <Txt variant="small" color={theme.muted}>Проверка интерфейса без оплаты. Действует до перезапуска приложения.</Txt>
          <Button kind="secondary" label={preview ? 'Выключить предпросмотр Pro' : 'Включить предпросмотр Pro'}
            onPress={() => onPreview(!preview)} />
        </Panel>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  page: { gap: 16 },
  hero: { borderRadius: 22, padding: 21, gap: 10, backgroundColor: '#22392D' },
  heroIcon: { width: 49, height: 49, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#D7EF9A' },
  features: { gap: 8 },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  featureIcon: { width: 41, height: 41, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  copy: { flex: 1, gap: 3 },
  checkout: { gap: 11 },
});
