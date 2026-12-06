import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import type { Settings } from '../model';

const REMINDER_ID = 'slovnik-daily-review';
export const remindersAvailable = true;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export function listenReminderOpens(onOpen: () => void): () => void {
  let observed: number | undefined;
  const receive = (response: Notifications.NotificationResponse | null) => {
    const notification = response?.notification;
    if (notification?.request.identifier !== REMINDER_ID || observed === notification.date) return;
    observed = notification.date;
    Notifications.clearLastNotificationResponse();
    onOpen();
  };
  const subscription = Notifications.addNotificationResponseReceivedListener(receive);
  receive(Notifications.getLastNotificationResponse());
  return () => subscription.remove();
}

function hasPermission(permissions: Notifications.NotificationPermissionsStatus) {
  return permissions.granted || permissions.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
}

let changes = Promise.resolve(true);

export function syncReminder(reminder: Settings['reminder'], askPermission = false): Promise<boolean> {
  const operation = changes.catch(() => false).then(() => applyReminder(reminder, askPermission));
  changes = operation;
  return operation;
}

async function applyReminder(reminder: Settings['reminder'], askPermission: boolean) {
  const scheduled = (await Notifications.getAllScheduledNotificationsAsync())
    .find(notification => notification.identifier === REMINDER_ID);
  if (!reminder.enabled) {
    if (scheduled) await Notifications.cancelScheduledNotificationAsync(REMINDER_ID);
    return true;
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(REMINDER_ID, {
      name: 'Повторение слов',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  const currentPermission = await Notifications.getPermissionsAsync();
  if (!hasPermission(currentPermission)) {
    if (!askPermission || !currentPermission.canAskAgain) return false;
    const granted = await Notifications.requestPermissionsAsync();
    if (!hasPermission(granted)) return false;
  }

  const time = `${reminder.hour}:${reminder.minute}`;
  if (scheduled?.content.data?.time === time) return true;
  await Notifications.scheduleNotificationAsync({
    identifier: REMINDER_ID,
    content: {
      title: 'Пора повторить слова',
      body: 'Откройте «Лексикон» и проверьте, что осталось в памяти.',
      data: { screen: 'review', time },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour: reminder.hour,
      minute: reminder.minute,
      ...(Platform.OS === 'android' ? { channelId: REMINDER_ID } : {}),
    },
  });
  return true;
}
