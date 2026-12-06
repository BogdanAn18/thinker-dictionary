import { AppState, Linking, Platform } from 'react-native';
import { clearSharedPayloads, getSharedPayloads } from 'expo-sharing';

export function listenSharedText(onText: (text: string) => void): () => void {
  if (Platform.OS !== 'android') return () => {};

  function receive() {
    const payloads = getSharedPayloads();
    if (!payloads.length) return;
    const payload = payloads.find(item => item.shareType === 'text' && item.value.trim());
    clearSharedPayloads();
    if (payload) onText(payload.value.trim());
  }

  const subscriptions = [
    AppState.addEventListener('change', state => { if (state === 'active') receive(); }),
    AppState.addEventListener('focus', receive),
    Linking.addEventListener('url', ({ url }) => {
      if (url.endsWith('://expo-sharing')) receive();
    }),
  ];
  receive();
  return () => subscriptions.forEach(subscription => subscription.remove());
}
