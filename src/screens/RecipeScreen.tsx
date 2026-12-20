import { MaterialIcons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { showToast } from '../components/toast';
import { Badge, Btn, Header, IconBtn, SectionTitle } from '../components/ui';
import { useRows } from '../db/hooks';
import { undo } from '../db/journal';
import { PantryItem, Recipe, ShoppingItem } from '../db/models';
import { deleteRecipe, recipeIngredients, recipeSteps } from '../db/recipes';
import { addShoppingItems } from '../db/repo';
import { isAlwaysAtHand, matchPantry } from '../recipe/pantryMatch';
import type { RecipeIngredient } from '../recipe/recipePrompt';
import { C, F } from '../theme';

type Status = 'have' | 'low' | 'out' | 'missing' | 'onList' | 'atHand';

interface Row {
  ingredient: RecipeIngredient;
  status: Status;
  /** The name to put on the list: the pantry's own name when the item is known. */
  listName: string;
}

const BADGE: Record<Status, { label: string; tone: 'low' | 'out' | 'pine' } | null> = {
  have: { label: 'Have', tone: 'pine' },
  low: { label: 'Low', tone: 'low' },
  out: { label: 'Out', tone: 'out' },
  missing: { label: 'To buy', tone: 'out' },
  onList: { label: 'On list', tone: 'low' },
  atHand: null,
};

function minutes(n: number): string {
  return n >= 60 ? `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60}` : ''}` : `${n} min`;
}

export function RecipeScreen(props: { recipe: Recipe; onClose: () => void }) {
  const { recipe } = props;
  const pantry = useRows<PantryItem>('pantry_items', ['name', 'norm_name', 'level']);
  const list = useRows<ShoppingItem>('shopping_items', ['name', 'norm_name', 'done']);
  const ingredients = useMemo(() => recipeIngredients(recipe), [recipe]);
  const steps = useMemo(() => recipeSteps(recipe), [recipe]);
  // null until the person ticks something: until then, what is out or missing is ticked.
  const [picked, setPicked] = useState<Set<number> | null>(null);

  const rows: Row[] = useMemo(() => {
    const openList = list.filter((l) => !l.done);
    return ingredients.map((ingredient) => {
      if (isAlwaysAtHand(ingredient.name)) return { ingredient, status: 'atHand', listName: ingredient.name };
      const match = matchPantry(ingredient.name, pantry);
      const listName = match?.name ?? ingredient.name;
      if (matchPantry(listName, openList)) return { ingredient, status: 'onList', listName };
      if (!match) return { ingredient, status: 'missing', listName };
      return { ingredient, status: match.level >= 2 ? 'have' : match.level === 1 ? 'low' : 'out', listName };
    });
  }, [ingredients, pantry, list]);

  const canPick = (row: Row) => row.status !== 'atHand' && row.status !== 'onList';
  const defaults = useMemo(
    () => new Set(rows.flatMap((row, i) => (row.status === 'missing' || row.status === 'out' ? [i] : []))),
    [rows],
  );
  const chosen = [...(picked ?? defaults)].filter((i) => rows[i] && canPick(rows[i]));

  const toggle = (i: number) => {
    const next = new Set(picked ?? defaults);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    setPicked(next);
  };

  const addToList = async () => {
    try {
      const names = [...new Set(chosen.map((i) => rows[i].listName))];
      const { added, journal } = await addShoppingItems(names);
      setPicked(new Set());
      showToast({
        message: added ? `Added ${added} to your list` : 'Already on your list',
        action: added ? { label: 'Undo', onPress: () => undo(journal) } : undefined,
      });
    } catch (error) {
      Alert.alert('Could not add to the list', error instanceof Error ? error.message : String(error));
    }
  };

  const confirmDelete = () => {
    Alert.alert('Delete this recipe?', 'Your pantry and your list stay as they are.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const journal = await deleteRecipe(recipe);
          props.onClose();
          showToast({ message: 'Recipe deleted', action: { label: 'Undo', onPress: () => undo(journal) } });
        },
      },
    ]);
  };

  const facts = [
    recipe.servings ? `Serves ${recipe.servings}` : '',
    recipe.prepMinutes ? `Prep ${minutes(recipe.prepMinutes)}` : '',
    recipe.cookMinutes ? `Cook ${minutes(recipe.cookMinutes)}` : '',
  ].filter(Boolean);
  const anyCheck = recipe.readBy === 'rules' || ingredients.some((i) => i.needsCheck);

  return (
    <View style={{ flex: 1 }}>
      <Header
        title={recipe.title || 'Recipe'}
        onBack={props.onClose}
        right={<IconBtn icon="delete-outline" label="Delete recipe" color={C.out} onPress={confirmDelete} />}
      />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
        {facts.length || recipe.sourceUrl ? (
          <View style={s.facts}>
            {facts.length ? <Text style={s.factText}>{facts.join(' · ')}</Text> : <View />}
            {recipe.sourceUrl ? (
              <Pressable accessibilityRole="link" onPress={() => Linking.openURL(recipe.sourceUrl)} hitSlop={8} style={s.link}>
                <MaterialIcons name="open-in-new" size={16} color={C.pine} />
                <Text style={s.linkText}>Open post</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {anyCheck ? (
          <Text style={s.hint}>
            {recipe.readBy === 'rules'
              ? 'Read without the language model: compare these lines with the post.'
              : 'Lines marked Check differ a little from the post.'}
          </Text>
        ) : null}

        <SectionTitle>{`Ingredients (${ingredients.length})`}</SectionTitle>
        {rows.map((row, i) => {
          const { ingredient } = row;
          const header = ingredient.section && ingredient.section !== rows[i - 1]?.ingredient.section ? ingredient.section : '';
          const pickable = canPick(row);
          const on = chosen.includes(i);
          const badge = BADGE[row.status];
          return (
            <View key={i}>
              {header ? <Text style={s.section}>{header}</Text> : null}
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on, disabled: !pickable }}
                accessibilityLabel={`${ingredient.text}${badge ? `, ${badge.label}` : ''}`}
                disabled={!pickable}
                onPress={() => toggle(i)}
                style={s.row}
              >
                <View style={[s.box, on && s.boxOn, !pickable && s.boxOff]}>
                  {on ? <MaterialIcons name="check" size={18} color={C.white} /> : null}
                </View>
                <Text style={s.line}>{ingredient.text}</Text>
                {ingredient.needsCheck && recipe.readBy === 'model' ? <Badge label="Check" tone="low" /> : null}
                {badge ? <Badge label={badge.label} tone={badge.tone} /> : null}
              </Pressable>
            </View>
          );
        })}

        {steps.length ? (
          <>
            <SectionTitle>Steps</SectionTitle>
            {steps.map((step, i) => (
              <View key={i} style={s.step}>
                <Text style={s.stepNo}>{i + 1}</Text>
                <Text style={s.stepText}>{step.text}</Text>
              </View>
            ))}
          </>
        ) : null}
      </ScrollView>

      <View style={s.footer}>
        <Btn
          label={chosen.length ? `Add ${chosen.length} to To buy` : 'Tick what to buy'}
          icon="add-shopping-cart"
          disabled={!chosen.length}
          onPress={addToList}
        />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  facts: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 4 },
  factText: { flex: 1, fontFamily: F.medium, fontSize: 14, color: C.muted },
  link: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
  linkText: { fontFamily: F.bold, fontSize: 14, color: C.pine },
  hint: { fontFamily: F.regular, fontSize: 13, lineHeight: 19, color: C.lowText, marginTop: 4 },
  section: { fontFamily: F.bold, fontSize: 14, color: C.pine, marginTop: 10, marginBottom: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.card,
  },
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
  boxOff: { borderColor: C.line },
  line: { flex: 1, fontFamily: F.medium, fontSize: 15, lineHeight: 21, color: C.pine },
  step: { flexDirection: 'row', gap: 12, marginBottom: 12 },
  stepNo: { width: 24, fontFamily: F.display, fontSize: 18, color: C.lowText },
  stepText: { flex: 1, fontFamily: F.regular, fontSize: 15, lineHeight: 22, color: C.pine },
  footer: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderTopColor: C.line },
});
