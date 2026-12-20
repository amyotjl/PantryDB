import { MaterialIcons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Badge, Btn, Chip, Empty, Header, IconBtn, SectionTitle } from '../components/ui';
import { useRows } from '../db/hooks';
import { PantryItem, ShoppingItem } from '../db/models';
import { addShoppingItem, deleteShoppingItem, restockTickedItems, toggleShoppingItem } from '../db/repo';
import { C, F } from '../theme';

export function ToBuyScreen(props: { onShop: () => void }) {
  const items = useRows<ShoppingItem>('shopping_items', ['name', 'norm_name', 'done', 'location']);
  const pantry = useRows<PantryItem>('pantry_items', ['name', 'norm_name', 'level', 'location']);
  const [draft, setDraft] = useState('');

  const levelByNorm = useMemo(() => new Map(pantry.map((p) => [p.normName, p.level])), [pantry]);
  const sorted = useMemo(
    () => items.slice().sort((a, b) => Number(a.done) - Number(b.done) || a.createdAt - b.createdAt),
    [items],
  );
  const suggestions = useMemo(() => {
    const onList = new Set(items.map((i) => i.normName));
    return pantry.filter((p) => p.level < 2 && !onList.has(p.normName)).sort((a, b) => a.level - b.level);
  }, [items, pantry]);
  const ticked = items.filter((i) => i.done).length;

  const add = () => {
    addShoppingItem(draft);
    setDraft('');
  };

  const restock = async () => {
    const moved = await restockTickedItems();
    Alert.alert('Pantry restocked', `${moved} ${moved === 1 ? 'item is' : 'items are'} back in your pantry as full.`);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <Header eyebrow={`${items.length - ticked} left to buy`} title="To buy" />

      <View style={s.addRow}>
        <TextInput
          accessibilityLabel="Add an item to buy"
          placeholder="Add an item"
          placeholderTextColor={C.muted}
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={add}
          returnKeyType="done"
          style={s.addInput}
        />
        <IconBtn icon="add" label="Add to list" bg={C.pine} color={C.white} size={24} onPress={add} />
      </View>

      <FlatList
        data={sorted}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }}
        ListEmptyComponent={
          <Empty
            icon="shopping-cart"
            title="Nothing to buy yet"
            body="Type an item above, or mark pantry items as low or out and add them from here."
          />
        }
        ListFooterComponent={
          suggestions.length ? (
            <View>
              <SectionTitle>Out or low in your pantry</SectionTitle>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {suggestions.map((p) => (
                  <Chip key={p.id} icon="add" label={p.name} onPress={() => addShoppingItem(p.name, p.location)} />
                ))}
              </View>
            </View>
          ) : undefined
        }
        renderItem={({ item }) => {
          const level = levelByNorm.get(item.normName);
          return (
            <View style={s.row}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: item.done }}
                accessibilityLabel={item.name}
                onPress={() => toggleShoppingItem(item)}
                style={s.rowMain}
              >
                <View style={[s.box, item.done && s.boxOn]}>
                  {item.done ? <MaterialIcons name="check" size={18} color={C.white} /> : null}
                </View>
                <Text style={[s.name, item.done && s.nameDone]}>{item.name}</Text>
              </Pressable>
              {level === 0 ? <Badge label="Out" tone="out" /> : null}
              {level === 1 ? <Badge label="Low" tone="low" /> : null}
              <IconBtn icon="close" label={`Remove ${item.name}`} color={C.muted} size={20} onPress={() => deleteShoppingItem(item)} />
            </View>
          );
        }}
      />

      <View style={s.footer}>
        <Text style={s.hint}>Ticked items go back into your pantry as full, no receipt needed.</Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Btn
            style={{ flex: 1 }}
            label={`Restock ticked (${ticked})`}
            disabled={!ticked}
            onPress={restock}
          />
          <Btn variant="ghost" icon="storefront" label="Shop" disabled={!items.length} onPress={props.onShop} />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  addRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 12, alignItems: 'center' },
  addInput: {
    flex: 1,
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 12,
    marginBottom: 6,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 12,
  },
  rowMain: { flex: 1, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12 },
  box: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: C.pine,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: C.pine },
  name: { flex: 1, fontFamily: F.medium, fontSize: 16, color: C.pine },
  nameDone: { textDecorationLine: 'line-through', color: C.muted },
  footer: { gap: 10, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderTopColor: C.line },
  hint: { fontFamily: F.regular, fontSize: 13, lineHeight: 19, color: C.muted },
});
