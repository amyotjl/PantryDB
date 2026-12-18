import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';
import { C, F } from '../theme';

export type IconName = React.ComponentProps<typeof MaterialIcons>['name'];

export function Btn(props: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'accent' | 'ghost' | 'danger' | 'ghostDark';
  icon?: IconName;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const variant = props.variant ?? 'primary';
  const colors = {
    primary: { bg: C.pine, fg: C.white, border: C.pine },
    accent: { bg: C.lemon, fg: C.pine, border: C.lemon },
    ghost: { bg: C.card, fg: C.pine, border: C.pine },
    danger: { bg: C.card, fg: C.out, border: C.out },
    ghostDark: { bg: 'transparent', fg: C.white, border: C.white },
  }[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={({ pressed }) => [
        styles.btn,
        props.small && styles.btnSmall,
        { backgroundColor: colors.bg, borderColor: colors.border },
        props.disabled && { opacity: 0.4 },
        pressed && { opacity: 0.75 },
        props.style,
      ]}
    >
      {props.icon ? <MaterialIcons name={props.icon} size={props.small ? 18 : 22} color={colors.fg} /> : null}
      <Text style={[styles.btnLabel, props.small && { fontSize: 13 }, { color: colors.fg }]}>{props.label}</Text>
    </Pressable>
  );
}

export function IconBtn(props: {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: string;
  bg?: string;
  border?: string;
  size?: number;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.iconBtn,
        props.bg ? { backgroundColor: props.bg } : null,
        props.border ? { borderWidth: 1, borderColor: props.border } : null,
        pressed && { opacity: 0.6 },
      ]}
    >
      <MaterialIcons name={props.icon} size={props.size ?? 22} color={props.color ?? C.pine} />
    </Pressable>
  );
}

export function Chip(props: { label: string; selected?: boolean; onPress: () => void; icon?: IconName }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!props.selected }}
      onPress={props.onPress}
      style={({ pressed }) => [styles.chip, props.selected && styles.chipOn, pressed && { opacity: 0.7 }]}
    >
      {props.icon ? <MaterialIcons name={props.icon} size={16} color={props.selected ? C.white : C.pine} /> : null}
      <Text style={[styles.chipLabel, props.selected && { color: C.white, fontFamily: F.bold }]}>{props.label}</Text>
    </Pressable>
  );
}

export function Badge(props: { label: string; tone: 'low' | 'out' | 'pine' }) {
  const tone = {
    low: { bg: C.lowBg, fg: C.lowText },
    out: { bg: C.outBg, fg: C.outText },
    pine: { bg: C.pine, fg: C.white },
  }[props.tone];
  return (
    <View style={[styles.badge, { backgroundColor: tone.bg }]}>
      <Text style={[styles.badgeLabel, { color: tone.fg }]}>{props.label}</Text>
    </View>
  );
}

const LEVEL_LABELS = ['Out', 'Low', 'Full'];

/** Three-bar stock meter. Tapping it steps Full, Low, Out, Full. */
export function Meter(props: { level: number; onPress: () => void }) {
  const level = Math.max(0, Math.min(2, props.level));
  const bar = (index: number) =>
    level === 2 ? C.pine : level === 1 && index === 0 ? C.low : C.border;
  const labelColor = level === 0 ? C.out : level === 1 ? C.lowText : C.pine;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Stock level ${LEVEL_LABELS[level]}. Tap to change.`}
      onPress={props.onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.meter, pressed && { opacity: 0.6 }]}
    >
      <View style={{ flexDirection: 'row', gap: 3 }}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={[styles.meterBar, { backgroundColor: bar(i) }]} />
        ))}
      </View>
      <Text style={[styles.meterLabel, { color: labelColor }]}>{LEVEL_LABELS[level]}</Text>
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label: string; containerStyle?: StyleProp<ViewStyle> }) {
  const { label, containerStyle, style, ...rest } = props;
  return (
    <View style={[{ gap: 4 }, containerStyle]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={C.muted}
        {...rest}
        style={[styles.input, style]}
      />
    </View>
  );
}

export function Stepper(props: { value: number; onChange: (next: number) => void }) {
  return (
    <View style={styles.stepper}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="One less"
        onPress={() => props.onChange(Math.max(1, props.value - 1))}
        style={styles.stepperBtn}
      >
        <MaterialIcons name="remove" size={18} color={C.pine} />
      </Pressable>
      <Text style={styles.stepperValue}>{props.value}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="One more"
        onPress={() => props.onChange(props.value + 1)}
        style={styles.stepperBtn}
      >
        <MaterialIcons name="add" size={18} color={C.pine} />
      </Pressable>
    </View>
  );
}

export function Header(props: {
  title: string;
  eyebrow?: string;
  onBack?: () => void;
  right?: React.ReactNode;
  dark?: boolean;
}) {
  const fg = props.dark ? C.white : C.pine;
  return (
    <View style={styles.header}>
      {props.onBack ? (
        <IconBtn icon="arrow-back" label="Back" onPress={props.onBack} color={fg} size={24} />
      ) : null}
      <View style={{ flex: 1 }}>
        {props.eyebrow ? (
          <Text style={[styles.eyebrow, props.dark && { color: C.lemon }]}>{props.eyebrow}</Text>
        ) : null}
        <Text
          accessibilityRole="header"
          style={[props.onBack ? styles.titleSmall : styles.title, { color: fg }]}
        >
          {props.title}
        </Text>
      </View>
      {props.right}
    </View>
  );
}

export function SectionTitle(props: { children: string; dark?: boolean }) {
  return <Text style={[styles.sectionTitle, props.dark && { color: C.mutedOnDark }]}>{props.children}</Text>;
}

export function Empty(props: { icon: IconName; title: string; body: string }) {
  return (
    <View style={styles.empty}>
      <MaterialIcons name={props.icon} size={40} color={C.muted} />
      <Text style={styles.emptyTitle}>{props.title}</Text>
      <Text style={styles.emptyBody}>{props.body}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  btn: {
    minHeight: 52,
    paddingHorizontal: 20,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnSmall: { minHeight: 44, paddingHorizontal: 14 },
  btnLabel: { fontFamily: F.bold, fontSize: 16 },
  iconBtn: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.card,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  chipOn: { backgroundColor: C.pine, borderColor: C.pine },
  chipLabel: { fontFamily: F.medium, fontSize: 13, color: C.pine },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  badgeLabel: { fontFamily: F.bold, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase' },
  meter: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 2 },
  meterBar: { width: 8, height: 18, borderRadius: 2 },
  meterLabel: { width: 30, fontFamily: F.bold, fontSize: 12 },
  fieldLabel: { fontFamily: F.bold, fontSize: 12, color: C.muted },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontFamily: F.medium,
    fontSize: 15,
    color: C.pine,
    backgroundColor: C.card,
  },
  stepper: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    backgroundColor: C.card,
  },
  stepperBtn: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  stepperValue: { minWidth: 22, textAlign: 'center', fontFamily: F.bold, fontSize: 15, color: C.pine },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10 },
  eyebrow: { fontFamily: F.bold, fontSize: 12, letterSpacing: 1.4, textTransform: 'uppercase', color: C.lowText },
  title: { fontFamily: F.display, fontSize: 32, lineHeight: 38 },
  titleSmall: { fontFamily: F.display, fontSize: 22, lineHeight: 28 },
  sectionTitle: {
    fontFamily: F.bold,
    fontSize: 12,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    color: C.muted,
    marginTop: 14,
    marginBottom: 6,
  },
  empty: { alignItems: 'center', gap: 8, paddingHorizontal: 32, paddingVertical: 48 },
  emptyTitle: { fontFamily: F.bold, fontSize: 17, color: C.pine, textAlign: 'center' },
  emptyBody: { fontFamily: F.regular, fontSize: 14, lineHeight: 21, color: C.muted, textAlign: 'center' },
});
