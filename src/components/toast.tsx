import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { C, F } from '../theme';

export interface ToastSpec {
  message: string;
  action?: { label: string; onPress: () => void };
}

type Shown = ToastSpec & { id: number };

let nextId = 1;
let current: Shown | null = null;
const listeners = new Set<(toast: Shown | null) => void>();

function emit(toast: Shown | null) {
  current = toast;
  listeners.forEach((listener) => listener(toast));
}

/** Shows a short message at the bottom of the screen, replacing any message already shown. */
export function showToast(spec: ToastSpec): void {
  emit({ ...spec, id: nextId++ });
}

export function hideToast(): void {
  emit(null);
}

/** Rendered once, near the root. The offsets keep it clear of the tab bar and the camera button. */
export function ToastHost(props: { bottom: number; right: number }) {
  const [toast, setToast] = useState<Shown | null>(current);

  useEffect(() => {
    listeners.add(setToast);
    return () => {
      listeners.delete(setToast);
    };
  }, []);

  // A message with an Undo button stays a little longer, so there is time to reach it.
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      if (current?.id === toast.id) hideToast();
    }, toast.action ? 6000 : 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;

  return (
    <View pointerEvents="box-none" style={[s.wrap, { bottom: props.bottom, right: props.right }]}>
      <Animated.View
        key={toast.id}
        entering={FadeInDown.duration(180)}
        exiting={FadeOutDown.duration(150)}
        accessibilityLiveRegion="polite"
        style={s.toast}
      >
        <Text style={s.message}>{toast.message}</Text>
        {toast.action ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => {
              const action = toast.action;
              hideToast();
              action?.onPress();
            }}
            style={({ pressed }) => [s.action, pressed && { opacity: 0.6 }]}
          >
            <Text style={s.actionLabel}>{toast.action.label}</Text>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 16 },
  toast: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: C.pine,
    elevation: 6,
  },
  message: { flex: 1, fontFamily: F.medium, fontSize: 14, lineHeight: 20, color: C.white },
  action: { minHeight: 44, minWidth: 56, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { fontFamily: F.bold, fontSize: 15, color: C.lemon },
});
