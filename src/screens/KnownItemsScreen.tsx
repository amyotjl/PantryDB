import React, { useMemo, useState } from 'react';
import { Alert, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Btn, Chip, Empty, Field, Header } from '../components/ui';
import { useRows } from '../db/hooks';
import { KnownItem } from '../db/models';
import { deleteKnownItem, updateKnownItem } from '../extract/knowledge';
import { C, F, Loc, LOCATIONS, locLabel } from '../theme';

const PLACES: { key: Loc; label: string }[] = [...LOCATIONS, { key: 'none', label: 'Not food' }];

/** Browse, fix and forget what the app has learned from saved receipts. */
export function KnownItemsScreen(props: { onClose: () => void }) {
  const items = useRows<KnownItem>('known_items', ['name', 'location', 'raw_text', 'store_key', 'times_seen']);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<KnownItem | null>(null);
  const [name, setName] = useState('');
  const [place, setPlace] = useState<Loc>('cupboard');

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items
      .filter((i) => !needle || i.name.toLowerCase().includes(needle) || i.rawText.toLowerCase().includes(needle))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [items, search]);

  const open = (item: KnownItem) => {
    setEditing(item);
    setName(item.name);
    setPlace(item.location);
  };

  const save = async () => {
    if (!editing || !name.trim()) return;
    await updateKnownItem(editing, name, place);
    setEditing(null);
  };

  const forget = () => {
    if (!editing) return;
    const item = editing;
    Alert.alert(`Forget "${item.rawText}"?`, 'The next receipt with this line will be read from scratch.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Forget',
        style: 'destructive',
        onPress: async () => {
          await deleteKnownItem(item);
          setEditing(null);
        },
      },
    ]);
  };

  return (
    <View style={{ flex: 1 }}>
      <Header onBack={props.onClose} title="Known items" right={<Text style={s.count}>{items.length}</Text>} />
      <Text style={s.intro}>
        Every receipt you save teaches the app what its lines mean. Next time the same line is named from here,
        instantly, without the language model.
      </Text>
      <TextInput
        accessibilityLabel="Search known items"
        placeholder="Search"
        placeholderTextColor={C.muted}
        value={search}
        onChangeText={setSearch}
        style={s.search}
      />
      <FlatList
        data={visible}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
        ListEmptyComponent={
          <Empty icon="school" title="Nothing learned yet" body="Save a scanned receipt and its lines appear here." />
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Edit ${item.name}`}
            onPress={() => open(item)}
            style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
          >
            <Text style={s.raw} numberOfLines={1}>
              {item.gtin || item.code ? `${item.code || item.gtin}  ` : ''}
              {item.rawText}
            </Text>
            <Text style={s.name}>{item.name}</Text>
            <Text style={s.meta}>
              {locLabel(item.location) === 'Other' ? 'Not food' : locLabel(item.location)} · seen {item.timesSeen}{' '}
              {item.timesSeen === 1 ? 'time' : 'times'}
            </Text>
          </Pressable>
        )}
      />

      <Modal visible={!!editing} transparent animationType="fade" onRequestClose={() => setEditing(null)}>
        <View style={s.scrim}>
          <View style={s.sheet}>
            <Text style={s.sheetTitle}>{editing?.rawText}</Text>
            <Field label="Name" value={name} onChangeText={setName} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {PLACES.map((p) => (
                <Chip key={p.key} label={p.label} selected={place === p.key} onPress={() => setPlace(p.key)} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
              <Btn variant="danger" label="Forget" onPress={forget} />
              <Btn variant="ghost" label="Cancel" onPress={() => setEditing(null)} />
              <Btn style={{ flex: 1 }} label="Save" onPress={save} />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  count: { fontFamily: F.medium, fontSize: 13, color: C.muted },
  intro: { fontFamily: F.regular, fontSize: 13, lineHeight: 19, color: C.muted, paddingHorizontal: 16, paddingBottom: 10 },
  search: {
    marginHorizontal: 16,
    marginBottom: 10,
    minHeight: 48,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontFamily: F.medium,
    fontSize: 15,
    color: C.pine,
    backgroundColor: C.card,
  },
  row: {
    gap: 2,
    padding: 12,
    marginBottom: 6,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 12,
  },
  raw: { fontFamily: F.mono, fontSize: 11, color: C.muted },
  name: { fontFamily: F.medium, fontSize: 15, color: C.pine },
  meta: { fontFamily: F.regular, fontSize: 12, color: C.muted },
  scrim: { flex: 1, backgroundColor: 'rgba(12, 35, 28, 0.6)', justifyContent: 'center', padding: 16 },
  sheet: { gap: 14, padding: 20, borderRadius: 16, backgroundColor: C.ground },
  sheetTitle: { fontFamily: F.mono, fontSize: 13, color: C.muted },
});
