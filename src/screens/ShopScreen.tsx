import { MaterialIcons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import { Btn, Header, IconBtn, SectionTitle } from '../components/ui';
import { useRows } from '../db/hooks';
import { ShoppingItem } from '../db/models';
import { addShoppingItem, deleteShoppingItem, restockTickedItems, toggleShoppingItem } from '../db/repo';
import { C, F, LOCATIONS } from '../theme';

/** Large, high-contrast list for use in the store. Items are grouped by where they are kept at home. */
export function ShopScreen(props: { onClose: () => void }) {
  const items = useRows<ShoppingItem>('shopping_items', ['name', 'done', 'location']);
  const [draft, setDraft] = useState('');
  const done = items.filter((i) => i.done).length;

  const sections = useMemo(
    () =>
      [...LOCATIONS, { key: 'none' as const, label: 'Other' }]
        .map((loc) => ({
          title: loc.label,
          data: items.filter((i) => i.location === loc.key).sort((a, b) => a.createdAt - b.createdAt),
        }))
        .filter((section) => section.data.length),
    [items],
  );

  const add = () => {
    addShoppingItem(draft);
    setDraft('');
  };

  const finish = async () => {
    await restockTickedItems();
    props.onClose();
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.deep }} behavior="padding">
      <Header
        dark
        onBack={props.onClose}
        title="Shopping"
        right={<Text style={s.progressText}>{done} of {items.length} in the cart</Text>}
      />
      <View style={s.track}>
        <View style={[s.fill, { width: `${items.length ? Math.round((done / items.length) * 100) : 0}%` }]} />
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16 }}
        renderSectionHeader={({ section }) => <SectionTitle dark>{section.title}</SectionTitle>}
        ListEmptyComponent={<Text style={s.empty}>Your list is empty. Add an item below.</Text>}
        renderItem={({ item }) => (
          <View style={s.row}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: item.done }}
              accessibilityLabel={item.name}
              onPress={() => toggleShoppingItem(item)}
              style={s.rowMain}
            >
              <View style={[s.ring, item.done && s.ringOn]}>
                {item.done ? <MaterialIcons name="check" size={22} color={C.deep} /> : null}
              </View>
              <Text style={[s.name, item.done && s.nameDone]}>{item.name}</Text>
            </Pressable>
            <IconBtn icon="close" label={`Remove ${item.name}`} color={C.mutedOnDark} size={20} onPress={() => deleteShoppingItem(item)} />
          </View>
        )}
      />

      <View style={s.footer}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            accessibilityLabel="Add an item to the list"
            placeholder="Add an item"
            placeholderTextColor={C.mutedOnDark}
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={add}
            returnKeyType="done"
            style={s.input}
          />
          <IconBtn icon="add" label="Add to list" color={C.white} border={C.white} size={24} onPress={add} />
        </View>
        <Btn variant="accent" icon="kitchen" label="Done, restock my pantry" onPress={finish} />
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  progressText: { fontFamily: F.bold, fontSize: 14, color: C.lemon },
  track: { height: 6, marginHorizontal: 20, marginBottom: 6, borderRadius: 999, backgroundColor: C.pineLine, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: C.lemon },
  empty: { fontFamily: F.regular, fontSize: 15, color: C.mutedOnDark, paddingVertical: 32, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, borderBottomWidth: 1, borderBottomColor: C.pineMid },
  rowMain: { flex: 1, minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 14 },
  ring: {
    width: 32,
    height: 32,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: C.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringOn: { backgroundColor: C.lemon, borderColor: C.lemon },
  name: { flex: 1, fontFamily: F.bold, fontSize: 18, color: C.white },
  nameDone: { textDecorationLine: 'line-through', color: C.mutedOnDark },
  footer: { gap: 10, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12 },
  input: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderColor: C.mutedOnDark,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontFamily: F.medium,
    fontSize: 16,
    color: C.white,
    backgroundColor: C.pine,
  },
});
