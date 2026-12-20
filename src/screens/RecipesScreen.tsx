import { MaterialIcons } from '@expo/vector-icons';
import React, { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Empty, Header } from '../components/ui';
import { useRows } from '../db/hooks';
import { PantryItem, Recipe } from '../db/models';
import { recipeIngredients } from '../db/recipes';
import { isAlwaysAtHand, matchPantry } from '../recipe/pantryMatch';
import { C, F, fmtDate } from '../theme';

/** How many of a recipe's ingredients are not in the pantry, or are out. */
function missingCount(recipe: Recipe, pantry: PantryItem[]): number {
  return recipeIngredients(recipe).filter((i) => {
    if (isAlwaysAtHand(i.name)) return false;
    const match = matchPantry(i.name, pantry);
    return !match || match.level === 0;
  }).length;
}

export function RecipesScreen(props: { onOpen: (recipe: Recipe) => void; onPaste: () => void }) {
  const recipes = useRows<Recipe>('recipes', ['title', 'ingredients_json']);
  const pantry = useRows<PantryItem>('pantry_items', ['norm_name', 'level']);
  const sorted = useMemo(() => recipes.slice().sort((a, b) => b.createdAt - a.createdAt), [recipes]);

  return (
    <View style={{ flex: 1 }}>
      <Header eyebrow="From Instagram" title="Recipes" />
      <FlatList
        data={sorted}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, gap: 10 }}
        ListHeaderComponent={
          <View style={s.how}>
            <MaterialIcons name="share" size={28} color={C.pine} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.howTitle}>Share a post to Pantry</Text>
              <Text style={s.howBody}>In Instagram, tap the share button on a recipe post, then Pantry.</Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          <Empty
            icon="menu-book"
            title="No recipes yet"
            body="Recipes you share from Instagram are kept here, with what you already have in the pantry."
          />
        }
        ListFooterComponent={
          <Pressable accessibilityRole="button" onPress={props.onPaste} style={({ pressed }) => [s.paste, pressed && { opacity: 0.7 }]}>
            <MaterialIcons name="content-paste" size={20} color={C.pine} />
            <Text style={s.pasteLabel}>Paste a recipe instead</Text>
          </Pressable>
        }
        renderItem={({ item }) => {
          const count = recipeIngredients(item).length;
          const missing = missingCount(item, pantry);
          return (
            <Pressable
              accessibilityRole="button"
              onPress={() => props.onOpen(item)}
              style={({ pressed }) => [s.card, pressed && { opacity: 0.75 }]}
            >
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={s.title} numberOfLines={2}>{item.title || 'Recipe'}</Text>
                <Text style={s.meta}>
                  {count} {count === 1 ? 'ingredient' : 'ingredients'}
                  {count ? (missing ? ` · ${missing} to buy` : ' · all in your pantry') : ''}
                  {` · ${fmtDate(item.createdAt)}`}
                </Text>
              </View>
              <MaterialIcons name="chevron-right" size={24} color={C.muted} />
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  how: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    marginBottom: 4,
    borderRadius: 14,
    backgroundColor: C.lowBg,
  },
  howTitle: { fontFamily: F.bold, fontSize: 16, color: C.pine },
  howBody: { fontFamily: F.regular, fontSize: 14, lineHeight: 20, color: C.lowText },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 64,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.card,
  },
  title: { fontFamily: F.bold, fontSize: 16, color: C.pine },
  meta: { fontFamily: F.regular, fontSize: 13, color: C.muted },
  paste: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, marginTop: 6 },
  pasteLabel: { fontFamily: F.medium, fontSize: 15, color: C.pine, textDecorationLine: 'underline' },
});
