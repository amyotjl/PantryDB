import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Btn, Chip, Field, Header, Stepper } from '../components/ui';
import { PantryItem } from '../db/models';
import { addPantryItem, deletePantryItem, updatePantryItem } from '../db/repo';
import { C, F, Loc, LOCATIONS } from '../theme';

const LEVELS = [
  { value: 2, label: 'Full' },
  { value: 1, label: 'Low' },
  { value: 0, label: 'Out' },
];

/** Add a pantry item by hand, or edit or delete an existing one. */
export function ItemScreen(props: { item: PantryItem | null; onClose: () => void }) {
  const { item } = props;
  const [name, setName] = useState(item?.name ?? '');
  const [quantity, setQuantity] = useState(item?.quantity || 1);
  const [unit, setUnit] = useState(item?.unit ?? '');
  const [location, setLocation] = useState<Loc>(item?.location ?? 'cupboard');
  const [level, setLevel] = useState(item?.level ?? 2);

  const save = async () => {
    if (!name.trim()) {
      Alert.alert('Name the item', 'Type what the item is before saving.');
      return;
    }
    const input = { name, quantity, unit: unit.trim(), location, level };
    if (item) await updatePantryItem(item, input);
    else await addPantryItem(input);
    props.onClose();
  };

  const remove = () => {
    if (!item) return;
    Alert.alert(`Delete ${item.name}?`, 'It is removed from your pantry. Receipts are not changed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deletePantryItem(item);
          props.onClose();
        },
      },
    ]);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <Header onBack={props.onClose} title={item ? 'Edit item' : 'Add item'} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 18 }}>
        <Field label="Name" value={name} onChangeText={setName} placeholder="For example: Olive oil" autoFocus={!item} />
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-end' }}>
          <View style={{ gap: 4 }}>
            <Text style={s.label}>How many</Text>
            <Stepper value={quantity} onChange={setQuantity} />
          </View>
          <Field label="Size (optional)" value={unit} onChangeText={setUnit} placeholder="1 L, 500 g" containerStyle={{ flex: 1 }} />
        </View>
        <View style={{ gap: 6 }}>
          <Text style={s.label}>Where it is kept</Text>
          <View style={s.chips}>
            {LOCATIONS.map((loc) => (
              <Chip key={loc.key} label={loc.label} selected={location === loc.key} onPress={() => setLocation(loc.key)} />
            ))}
          </View>
        </View>
        <View style={{ gap: 6 }}>
          <Text style={s.label}>Stock level</Text>
          <View style={s.chips}>
            {LEVELS.map((l) => (
              <Chip key={l.value} label={l.label} selected={level === l.value} onPress={() => setLevel(l.value)} />
            ))}
          </View>
        </View>
      </ScrollView>
      <View style={s.footer}>
        {item ? <Btn variant="danger" icon="delete" label="Delete" onPress={remove} /> : null}
        <Btn style={{ flex: 1 }} label={item ? 'Save changes' : 'Add to pantry'} onPress={save} />
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  label: { fontFamily: F.bold, fontSize: 12, color: C.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
});
