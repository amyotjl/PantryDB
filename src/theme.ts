import { Platform } from 'react-native';

export const C = {
  pine: '#14342B',
  deep: '#0C231C',
  pineMid: '#1F4A3D',
  pineLine: '#3B6B5C',
  lemon: '#F2C230',
  ground: '#F4F7F3',
  card: '#FFFFFF',
  sunken: '#EEF2EE',
  line: '#E3EAE5',
  border: '#C9D4CD',
  muted: '#4F6359',
  mutedOnDark: '#A9C2B8',
  low: '#C77700',
  lowText: '#6B5200',
  lowBg: '#FBF0CC',
  out: '#B3261E',
  outText: '#9A2B20',
  outBg: '#F9E3E0',
  white: '#FFFFFF',
};

export const F = {
  regular: 'DMSans_400Regular',
  medium: 'DMSans_500Medium',
  bold: 'DMSans_700Bold',
  display: 'BricolageGrotesque_700Bold',
  mono: Platform.select({ android: 'monospace', default: 'Courier' }) as string,
};

export type Loc = 'fridge' | 'freezer' | 'cupboard' | 'none';

export const LOCATIONS: { key: Loc; label: string }[] = [
  { key: 'fridge', label: 'Fridge' },
  { key: 'freezer', label: 'Freezer' },
  { key: 'cupboard', label: 'Cupboard' },
];

export function locLabel(loc: string): string {
  const found = LOCATIONS.find((l) => l.key === loc);
  return found ? found.label : 'Other';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtDate(ts: number | null | undefined): string {
  if (!ts) return '';
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function toIsoDate(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Parses YYYY-MM-DD typed by the user; returns null when it is not a real date. */
export function fromIsoDate(text: string): number | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  return Number.isNaN(d.getTime()) || d.getMonth() !== Number(m[2]) - 1 ? null : d.getTime();
}
