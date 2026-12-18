import { MaterialIcons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Badge, Btn, Chip, Field, Header, IconBtn, Stepper } from '../components/ui';
import { ZoomableImage } from '../components/ZoomableImage';
import { saveReceipt, SaveResult } from '../db/repo';
import { deletePhoto, Draft, DraftLine, LineSource, newKey } from '../extract/pipeline';
import { C, F, fmtDate, Loc, LOCATIONS } from '../theme';

const LINE_PLACES: { key: Loc; label: string }[] = [...LOCATIONS, { key: 'none', label: 'Not food' }];

// Only shown on lines to check, where knowing how the name was found helps decide.
const SOURCE_LABEL: Record<LineSource, string> = {
  remembered: 'Remembered from an earlier receipt',
  database: 'Name from the barcode database',
  model: 'Guessed by the language model',
  printed: 'As printed on the receipt',
  manual: 'Edited by you',
};

type SectionKey = 'added' | 'check' | 'items' | 'notFood';
type Section = { key: SectionKey; title: string; data: DraftLine[] };

function placeLabel(loc: Loc): string {
  return LINE_PLACES.find((p) => p.key === loc)?.label ?? 'Cupboard';
}

/** Dates are kept at noon, so a time-zone shift never moves them to another day. */
function atNoon(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12).getTime();
}

function lookUp(line: DraftLine, store: string) {
  const query = [store, line.itemCode?.code, line.raw].filter(Boolean).join(' ');
  Linking.openURL(`https://www.google.com/search?q=${encodeURIComponent(query)}`).catch(() => undefined);
}

function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setOpen(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setOpen(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return open;
}

export function ReviewScreen(props: {
  draft: Draft;
  onClose: () => void;
  onSaved: (result: SaveResult, saved: Draft) => void;
}) {
  const isNew = !props.draft.receiptId;
  const imageUri = props.draft.imageUri;
  const [store, setStore] = useState(props.draft.store);
  const [purchasedAt, setPurchasedAt] = useState(props.draft.purchasedAt);
  const [iosDateOpen, setIosDateOpen] = useState(false);
  const [lines, setLines] = useState<DraftLine[]>(props.draft.lines);
  const [photoShown, setPhotoShown] = useState(true);
  const [photoFull, setPhotoFull] = useState(false);
  const [saving, setSaving] = useState(false);
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const listRef = useRef<SectionList<DraftLine, Section>>(null);
  const keyboardOpen = useKeyboardOpen();
  const { height: screenHeight } = useWindowDimensions();

  // Groups are fixed when the screen opens, so a line never jumps away while you edit it.
  const [groups] = useState(() => ({
    check: new Set(props.draft.lines.filter((l) => l.needsCheck).map((l) => l.key)),
    notFood: new Set(props.draft.lines.filter((l) => !l.needsCheck && l.location === 'none').map((l) => l.key)),
  }));
  // Lines to check, and lines without a name, start open; the rest are one compact row each.
  const [open, setOpen] = useState<Set<string>>(
    () => new Set(props.draft.lines.filter((l) => l.needsCheck || !l.name.trim()).map((l) => l.key)),
  );
  const [addedKeys, setAddedKeys] = useState<string[]>([]);

  const patch = (key: string, change: Partial<DraftLine>) =>
    setLines((current) => current.map((l) => (l.key === key ? { ...l, ...change } : l)));
  const toggleOpen = (key: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const toCheck = lines.filter((l) => l.needsCheck);

  const sections = useMemo<Section[]>(() => {
    const byKey = new Map(lines.map((l) => [l.key, l]));
    // Lines added by hand show newest first, at the top, where the new one appears.
    const added = addedKeys
      .slice()
      .reverse()
      .map((k) => byKey.get(k))
      .filter((l): l is DraftLine => !!l);
    const addedSet = new Set(addedKeys);
    const check = lines.filter((l) => groups.check.has(l.key));
    const notFood = lines.filter((l) => groups.notFood.has(l.key));
    const items = lines.filter((l) => !addedSet.has(l.key) && !groups.check.has(l.key) && !groups.notFood.has(l.key));
    const all: Section[] = [
      { key: 'added', title: 'Added by you', data: added },
      { key: 'check', title: 'To check', data: check },
      { key: 'items', title: 'Items', data: items },
      { key: 'notFood', title: 'Not food', data: notFood },
    ];
    return all.filter((s) => s.data.length);
  }, [lines, groups, addedKeys]);

  const scrollTo = (sectionKey: SectionKey, itemIndex: number) => {
    const sectionIndex = sections.findIndex((s) => s.key === sectionKey);
    if (sectionIndex < 0) return;
    listRef.current?.scrollToLocation({ sectionIndex, itemIndex, viewPosition: 0, viewOffset: 8 });
  };

  const jumpToCheck = () => {
    const first = toCheck[0];
    if (!first) return;
    setOpen((current) => new Set(current).add(first.key));
    const section = sections.find((s) => s.key === 'check');
    const index = section ? section.data.findIndex((l) => l.key === first.key) : -1;
    if (index >= 0) scrollTo('check', index);
  };

  const addLine = () => {
    const key = newKey();
    setLines((current) => [
      ...current,
      {
        key,
        raw: '',
        itemCode: null,
        name: '',
        quantity: 1,
        unit: '',
        location: 'cupboard',
        source: 'manual',
        needsCheck: false,
      },
    ]);
    setAddedKeys((current) => [...current, key]);
    setOpen((current) => new Set(current).add(key));
    setJustAdded(key);
    requestAnimationFrame(() => listRef.current?.scrollToLocation({ sectionIndex: 0, itemIndex: 0, viewOffset: 8 }));
  };

  const removeLine = (key: string) => {
    setLines((current) => current.filter((l) => l.key !== key));
    setAddedKeys((current) => current.filter((k) => k !== key));
  };

  const pickDate = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: new Date(purchasedAt),
        mode: 'date',
        maximumDate: new Date(),
        onChange: (event, date) => {
          if (event.type === 'set' && date) setPurchasedAt(atNoon(date));
        },
      });
    } else {
      setIosDateOpen(true);
    }
  };

  const close = () => {
    if (!isNew) {
      props.onClose();
      return;
    }
    Alert.alert('Discard this scan?', 'Nothing from this receipt will be saved.', [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: async () => {
          await deletePhoto(props.draft.imageUri);
          props.onClose();
        },
      },
    ]);
  };

  const save = async () => {
    setSaving(true);
    const saved: Draft = { ...props.draft, store, purchasedAt, lines };
    try {
      const result = await saveReceipt(saved);
      props.onSaved(result, saved);
    } catch (error) {
      setSaving(false);
      Alert.alert('Could not save', error instanceof Error ? error.message : String(error));
    }
  };

  const renderLine = ({ item, section }: { item: DraftLine; section: Section }) => {
    const dim = section.key === 'notFood';

    if (!open.has(item.key)) {
      const meta = [item.quantity > 1 ? `× ${item.quantity}` : '', placeLabel(item.location)].filter(Boolean).join(' · ');
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${item.name || 'Unnamed item'}, ${meta}`}
          accessibilityHint="Opens the line to edit it"
          onPress={() => toggleOpen(item.key)}
          style={({ pressed }) => [s.compact, dim && s.compactDim, pressed && { opacity: 0.7 }]}
        >
          <View style={{ flex: 1 }}>
            <Text style={[s.compactName, dim && { color: C.muted }]} numberOfLines={1}>
              {item.name || 'Unnamed item'}
            </Text>
            <Text style={s.compactMeta} numberOfLines={1}>
              {meta}
            </Text>
          </View>
          {item.needsCheck ? <Badge label="Check" tone="low" /> : null}
          <MaterialIcons name="expand-more" size={24} color={C.muted} />
        </Pressable>
      );
    }

    return (
      <View style={[s.card, item.needsCheck && s.cardCheck]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 20 }}>
          <Text style={s.raw} numberOfLines={1}>
            {item.itemCode ? `${item.itemCode.code}  ` : ''}
            {item.raw || 'Added by hand'}
          </Text>
          {item.needsCheck ? <Badge label="Check" tone="low" /> : null}
          {item.name.trim() ? (
            <IconBtn icon="expand-less" label="Fold this line" color={C.muted} onPress={() => toggleOpen(item.key)} />
          ) : null}
        </View>
        {item.needsCheck || (item.itemCode && item.source !== 'remembered' && item.source !== 'manual') ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={s.source}>{item.needsCheck ? SOURCE_LABEL[item.source] : ''}</Text>
            {item.itemCode && item.source !== 'remembered' && item.source !== 'manual' ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`Look up ${item.raw} on the web`}
                onPress={() => lookUp(item, store)}
                hitSlop={8}
                style={s.lookUp}
              >
                <Text style={s.lookUpText}>Look up</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <TextInput
            accessibilityLabel="Item name"
            placeholder="Item name"
            placeholderTextColor={C.muted}
            autoFocus={item.key === justAdded}
            value={item.name}
            onChangeText={(name) => patch(item.key, { name, needsCheck: false, source: 'manual' })}
            style={s.nameInput}
          />
          <Stepper value={item.quantity} onChange={(quantity) => patch(item.key, { quantity })} />
          <IconBtn icon="delete" label="Delete this item" color={C.out} onPress={() => removeLine(item.key)} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {LINE_PLACES.map((place) => (
            <Chip
              key={place.key}
              label={place.label}
              selected={item.location === place.key}
              onPress={() => patch(item.key, { location: place.key, needsCheck: false })}
            />
          ))}
        </View>
      </View>
    );
  };

  // The photo stays in view while you edit; it shrinks when the keyboard is up.
  const photoHeight = Math.round(screenHeight * (keyboardOpen ? 0.16 : 0.3));

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <Header
        onBack={close}
        title={isNew ? 'Review receipt' : 'Edit receipt'}
        right={
          toCheck.length ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${toCheck.length} to check. Go to the first one.`}
              onPress={jumpToCheck}
              hitSlop={6}
              style={({ pressed }) => [s.checkPill, pressed && { opacity: 0.7 }]}
            >
              <Text style={s.checkPillText}>{toCheck.length} to check</Text>
              <MaterialIcons name="arrow-downward" size={16} color={C.lowText} />
            </Pressable>
          ) : (
            <Text style={s.summary}>
              {lines.length} {lines.length === 1 ? 'item' : 'items'}
            </Text>
          )
        }
      />

      {imageUri ? (
        <View style={s.photoPane}>
          {photoShown ? (
            <ZoomableImage
              uri={imageUri}
              fit="width"
              accessibilityLabel="Receipt photo. Pinch to zoom, drag to move."
              style={[s.photo, { height: photoHeight }]}
            />
          ) : null}
          <View style={s.photoBar}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setPhotoShown(!photoShown)}
              hitSlop={6}
              style={s.photoToggle}
            >
              <MaterialIcons name={photoShown ? 'expand-less' : 'image'} size={20} color={C.pine} />
              <Text style={s.photoToggleText}>{photoShown ? 'Hide photo' : 'Show photo'}</Text>
            </Pressable>
            {photoShown ? <Text style={s.photoHint}>Pinch to zoom · drag to move</Text> : <View style={{ flex: 1 }} />}
            <IconBtn icon="fullscreen" label="Open the photo full screen" onPress={() => setPhotoFull(true)} />
          </View>
        </View>
      ) : null}

      <SectionList
        ref={listRef}
        sections={sections}
        keyExtractor={(item) => item.key}
        extraData={open}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }}
        onScrollToIndexFailed={(info) => {
          // Lines further down are not measured yet: get close, then try again.
          listRef.current?.getScrollResponder()?.scrollTo({ y: info.averageItemLength * info.index, animated: true });
        }}
        ListHeaderComponent={
          <View style={{ gap: 12, paddingTop: 12, paddingBottom: 4 }}>
            {props.draft.note ? <Text style={s.note}>{props.draft.note}</Text> : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Field
                label="Store"
                value={store}
                onChangeText={setStore}
                placeholder="Store name"
                containerStyle={{ flex: 1 }}
              />
              <View style={{ gap: 4, width: 140 }}>
                <Text style={s.fieldLabel}>Date</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Date ${fmtDate(purchasedAt)}. Tap to change.`}
                  onPress={pickDate}
                  style={({ pressed }) => [s.dateBtn, pressed && { opacity: 0.7 }]}
                >
                  <Text style={s.dateText}>{fmtDate(purchasedAt)}</Text>
                  <MaterialIcons name="event" size={18} color={C.pine} />
                </Pressable>
              </View>
            </View>
            {iosDateOpen ? (
              <View style={s.iosDate}>
                <DateTimePicker
                  value={new Date(purchasedAt)}
                  mode="date"
                  display="inline"
                  maximumDate={new Date()}
                  onChange={(_, date) => {
                    if (date) setPurchasedAt(atNoon(date));
                  }}
                />
                <Btn small variant="ghost" label="Done" onPress={() => setIosDateOpen(false)} />
              </View>
            ) : null}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <Text style={s.sectionTitle}>
            {section.title} · {section.data.length}
          </Text>
        )}
        ListEmptyComponent={<Text style={[s.note, { paddingTop: 12 }]}>No items yet. Use “Add item” below.</Text>}
        renderItem={renderLine}
      />

      <View style={s.footer}>
        <Btn variant="ghost" icon="add" label="Add item" onPress={addLine} />
        <Btn
          style={{ flex: 1 }}
          variant="accent"
          label={isNew ? 'Save to pantry' : 'Save changes'}
          disabled={saving}
          onPress={save}
        />
      </View>

      <Modal visible={photoFull} animationType="fade" onRequestClose={() => setPhotoFull(false)}>
        {/* A modal is outside the app's gesture root on Android, so it needs its own. */}
        <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.deep }}>
          {imageUri ? (
            <ZoomableImage
              uri={imageUri}
              fit="contain"
              accessibilityLabel="Receipt photo. Pinch to zoom, drag to move."
              style={{ flex: 1 }}
            />
          ) : null}
          <View style={s.photoClose}>
            <Btn variant="accent" icon="close" label="Back to the list" onPress={() => setPhotoFull(false)} />
          </View>
        </GestureHandlerRootView>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  summary: { fontFamily: F.medium, fontSize: 12, color: C.muted },
  checkPill: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: C.lowBg,
  },
  checkPillText: { fontFamily: F.bold, fontSize: 13, color: C.lowText },
  photoPane: { borderBottomWidth: 1, borderBottomColor: C.line },
  photo: { backgroundColor: C.deep },
  photoBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 8 },
  photoToggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4 },
  photoToggleText: { fontFamily: F.bold, fontSize: 13, color: C.pine },
  photoHint: { flex: 1, fontFamily: F.regular, fontSize: 12, color: C.muted, textAlign: 'right' },
  note: { fontFamily: F.regular, fontSize: 13, lineHeight: 19, color: C.muted },
  fieldLabel: { fontFamily: F.bold, fontSize: 12, color: C.muted },
  dateBtn: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    paddingHorizontal: 10,
    backgroundColor: C.card,
  },
  dateText: { fontFamily: F.medium, fontSize: 15, color: C.pine },
  iosDate: { gap: 8, padding: 8, borderRadius: 12, backgroundColor: C.card },
  sectionTitle: {
    fontFamily: F.bold,
    fontSize: 12,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    color: C.muted,
    marginTop: 14,
    marginBottom: 6,
  },
  compact: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 12,
    paddingRight: 8,
    marginBottom: 6,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 12,
  },
  compactDim: { backgroundColor: C.sunken },
  compactName: { fontFamily: F.medium, fontSize: 15, color: C.pine },
  compactMeta: { fontFamily: F.regular, fontSize: 12, color: C.muted, marginTop: 1 },
  card: {
    gap: 8,
    padding: 12,
    marginBottom: 8,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 12,
  },
  cardCheck: { borderColor: C.low },
  raw: { flex: 1, fontFamily: F.mono, fontSize: 11, color: C.muted },
  source: { flex: 1, fontFamily: F.medium, fontSize: 12, color: C.muted },
  lookUp: { minHeight: 32, paddingHorizontal: 4, justifyContent: 'center' },
  lookUpText: { fontFamily: F.bold, fontSize: 13, color: C.pine, textDecorationLine: 'underline' },
  nameInput: {
    flex: 1,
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
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  photoClose: { position: 'absolute', left: 16, right: 16, bottom: 32 },
});
