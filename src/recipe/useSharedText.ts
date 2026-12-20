// Text another app shared with Pantry through Android's share sheet. Read
// straight from expo-sharing, not through its useIncomingShare hook: that hook
// also "resolves" every shared link over the network, which is not needed here.
import * as Sharing from 'expo-sharing';
import { useEffect } from 'react';
import { AppState, Linking } from 'react-native';

function takeSharedText(): string | null {
  let payloads: Sharing.SharePayload[] = [];
  try {
    payloads = Sharing.getSharedPayloads();
  } catch {
    return null; // Not available, for example in Expo Go.
  }
  const text = payloads
    .filter((p) => (p.shareType === 'text' || p.shareType === 'url') && p.value)
    .map((p) => p.value)
    .join('\n')
    .trim();
  if (payloads.length) Sharing.clearSharedPayloads();
  return text || null;
}

/**
 * Calls onShare with the text of each share: the one that opened the app, and
 * any that arrive while it is open. Each share is handed over once. Pass a
 * stable function (a state setter or a useCallback).
 */
export function useSharedText(onShare: (text: string) => void): void {
  useEffect(() => {
    const check = () => {
      const text = takeSharedText();
      if (text) onShare(text);
    };
    check();
    // A share to the open app comes as a new intent: Android brings the app to
    // the front, and expo-sharing announces it as a link to the app.
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    const link = Linking.addEventListener('url', check);
    return () => {
      appState.remove();
      link.remove();
    };
  }, [onShare]);
}
