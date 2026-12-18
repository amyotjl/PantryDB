import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import ReanimatedSwipeable, {
  SwipeableMethods,
  SwipeDirection,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import { showToast } from '../components/toast';
import { Badge, Btn, Chip, Empty, Header, IconBtn, Meter, SectionTitle } from '../components/ui';
import { useRows } from '../db/hooks';
import { Journal, undo } from '../db/journal';
import { PantryItem, ShoppingItem } from '../db/models';
import { addShoppingItem, deletePantryItem, deletePantryItems, setPantryLevel } from '../db/repo';
import { C, F, fmtDate, Loc, LOCATIONS } from '../theme';

const PANTRY_COLUMNS = ['name', 'norm_name', 'quantity', 'unit', 'location', 'level', 'last_bought_at'];

// Width of the coloured panel behind a row, and how far to drag before letting go acts.
const SWIPE_ACTION_WIDTH = 104;
const SWIPE_THRESHOLD = 72;

function reportError(title: string, error: unknown) {
  Alert.alert(title, error instanceof Error ? error.message : String(error));
}

function undoAction(journal: Journal) {
  return {
    label: 'Undo',
    onPress: () => {
      undo(journal).catch((error) => reportError('Could not undo', error));
    },
  };
}

/** Puts an item on the to-buy list and says so, with Undo. */
async function addToList(item: PantryItem) {
  try {
    const { outcome, journal } = await addShoppingItem(item.name, item.location);
    if (outcome === 'already') {
      showToast({ message: `${item.name} is already on your list` });
    } else {
      showToast({
        message: outcome === 'added' ? `Added ${item.name} to your list` : `${item.name} is back on your list`,
        action: undoAction(journal),
      });
    }
  } catch (error) {
    reportError('Could not add to the list', error);
  }
}

/** A pantry row: swipe right to add it to the list, swipe left to delete it. */
function SwipeRow(props: { item: PantryItem; onDelete: () => Promise<void>; children: React.ReactNode }) {
  const ref = useRef<SwipeableMethods>(null);
  return (
    <ReanimatedSwipeable
      ref={ref}
      containerStyle={s.swipe}
      leftThreshold={SWIPE_THRESHOLD}
      rightThreshold={SWIPE_THRESHOLD}
      overshootLeft={false}
      overshootRight={false}
      renderLeftActions={() => (
        <View style={[s.swipeAction, s.swipeAdd]}>
          <MaterialIcons name="playlist-add" size={24} color={C.lemon} />
          <Text style={s.swipeLabel}>Add to list</Text>
        </View>
      )}
      renderRightActions={() => (
        <View style={[s.swipeAction, s.swipeDelete]}>
          <MaterialIcons name="delete" size={24} color={C.white} />
          <Text style={s.swipeLabel}>Delete</Text>
        </View>
      )}
      onSwipeableWillOpen={(direction) => {
        if (direction === SwipeDirection.RIGHT) {
          ref.current?.close();
          addToList(props.item);
        } else {
          // A deleted row disappears; if the delete failed, the row slides back.
          props.onDelete().finally(() => ref.current?.close());
        }
      }}
    >
      {props.children}
    </ReanimatedSwipeable>
  );
}

export function PantryScreen(props: {
  onEditItem: (item: PantryItem | null) => void;
  onOpenSettings: () => void;
}) {
  const items = useRows<PantryItem>('pantry_items', PANTRY_COLUMNS);
  const list = useRows<ShoppingItem>('shopping_items', ['norm_name']);
  const [filter, setFilter] = useState<Loc | 'all'>('all');
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState('');
  // Ids of the items picked for deletion; null when not in selection mode.
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const selecting = selected !== null;

  const onList = useMemo(() => new Set(list.map((s) => s.normName)), [list]);
  const low = items.filter((i) => i.level === 1).length;
  const out = items.filter((i) => i.level === 0).length;

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter(
      (i) => (filter === 'all' || i.location === filter) && (!needle || i.name.toLowerCase().includes(needle)),
    );
  }, [items, filter, search]);

  const sections = useMemo(
    () =>
      LOCATIONS.map((loc) => ({
        title: loc.label,
        data: visible.filter((i) => i.location === loc.key).sort((a, b) => a.name.localeCompare(b.name)),
      })).filter((s) => s.data.length),
    [visible],
  );

  // Items deleted elsewhere drop out of the selection.
  const chosen = useMemo(() => items.filter((i) => selected?.has(i.id)), [items, selected]);
  const allVisibleChosen = visible.length > 0 && visible.every((i) => selected?.has(i.id));

  // The phone's back button leaves selection mode before anything else.
  useEffect(() => {
    if (!selecting) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelected(null);
      return true;
    });
    return () => subscription.remove();
  }, [selecting]);

  const toggle = (item: PantryItem) =>
    setSelected((current) => {
      const next = new Set(current ?? []);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });

  const toggleAllVisible = () =>
    setSelected((current) => {
      const next = new Set(current ?? []);
      if (allVisibleChosen) visible.forEach((i) => next.delete(i.id));
      else visible.forEach((i) => next.add(i.id));
      return next;
    });

  const confirmDelete = () => {
    if (!chosen.length) return;
    const count = chosen.length;
    const label = `${count} ${count === 1 ? 'item' : 'items'}`;
    Alert.alert(
      `Delete ${count} ${count === 1 ? 'item' : 'items'}?`,
      'They are removed from your pantry. Receipts and known items are not changed.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const journal = await deletePantryItems(chosen);
              setSelected(null);
              showToast({ message: `Deleted ${label}`, action: undoAction(journal) });
            } catch (error) {
              Alert.alert('Could not delete', error instanceof Error ? error.message : String(error));
            }
          },
        },
      ],
    );
  };

  const swipeDelete = async (item: PantryItem) => {
    const name = item.name;
    try {
      const journal = await deletePantryItem(item);
      showToast({ message: `Deleted ${name}`, action: undoAction(journal) });
    } catch (error) {
      reportError('Could not delete', error);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      {selecting ? (
        <Header
          eyebrow="Pantry"
          title={`${chosen.length} selected`}
          right={<Btn small variant="ghost" label="Done" onPress={() => setSelected(null)} />}
        />
      ) : (
        <Header
          eyebrow="At home"
          title="Pantry"
          right={
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <IconBtn
                icon={searching ? 'close' : 'search'}
                label={searching ? 'Close search' : 'Search pantry'}
                border={C.border}
                bg={C.card}
                onPress={() => {
                  setSearching(!searching);
                  setSearch('');
                }}
              />
              {items.length ? (
                <IconBtn
                  icon="checklist"
                  label="Select items to delete"
                  border={C.border}
                  bg={C.card}
                  onPress={() => setSelected(new Set())}
                />
              ) : null}
              <IconBtn icon="settings" label="Settings" border={C.border} bg={C.card} onPress={props.onOpenSettings} />
              <IconBtn
                icon="add"
                label="Add an item by hand"
                bg={C.pine}
                color={C.white}
                size={24}
                onPress={() => props.onEditItem(null)}
              />
            </View>
          }
        />
      )}

      {searching ? (
        <TextInput
          autoFocus={!selecting}
          accessibilityLabel="Search pantry"
          placeholder="Search your pantry"
          placeholderTextColor={C.muted}
          value={search}
          onChangeText={setSearch}
          style={s.search}
        />
      ) : null}

      {selecting ? (
        <View style={s.selectBar}>
          <Btn
            small
            variant="ghost"
            icon={allVisibleChosen ? 'remove-done' : 'done-all'}
            label={allVisibleChosen ? 'Clear shown' : `Select all shown (${visible.length})`}
            disabled={!visible.length}
            onPress={toggleAllVisible}
          />
          <Btn
            small
            variant="danger"
            icon="delete"
            label={`Delete (${chosen.length})`}
            disabled={!chosen.length}
            onPress={confirmDelete}
          />
        </View>
      ) : null}

      {items.length ? (
        <>
          {!selecting ? (
            <View style={s.summary}>
              <View style={[s.pill, { backgroundColor: C.lowBg }]}>
                <Text style={[s.pillText, { color: C.lowText }]}>{low} running low</Text>
              </View>
              <View style={[s.pill, { backgroundColor: C.outBg }]}>
                <Text style={[s.pillText, { color: C.outText }]}>{out} out</Text>
              </View>
            </View>
          ) : null}
          <View style={s.filters}>
            <Chip label="All" selected={filter === 'all'} onPress={() => setFilter('all')} />
            {LOCATIONS.map((loc) => (
              <Chip key={loc.key} label={loc.label} selected={filter === loc.key} onPress={() => setFilter(loc.key)} />
            ))}
          </View>
        </>
      ) : null}

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        extraData={selected}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 96 }}
        renderSectionHeader={({ section }) => <SectionTitle>{section.title}</SectionTitle>}
        ListEmptyComponent={
          items.length ? (
            <Empty icon="search-off" title="Nothing matches" body="Try another word or another shelf." />
          ) : (
            <Empty
              icon="kitchen"
              title="Your pantry is empty"
              body="Scan a grocery receipt with the camera button, or add items by hand with the plus button."
            />
          )
        }
        renderItem={({ item }) => {
          const meta = [
            [item.quantity > 1 ? `${item.quantity} ×` : '', item.unit].filter(Boolean).join(' '),
            item.lastBoughtAt ? `bought ${fmtDate(item.lastBoughtAt)}` : '',
          ]
            .filter(Boolean)
            .join(' · ');

          if (selecting) {
            const isChosen = selected.has(item.id);
            return (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isChosen }}
                accessibilityLabel={item.name}
                onPress={() => toggle(item)}
                style={[s.row, isChosen && s.rowChosen]}
              >
                <View style={[s.box, isChosen && s.boxOn]}>
                  {isChosen ? <MaterialIcons name="check" size={18} color={C.white} /> : null}
                </View>
                <View style={{ flex: 1, minHeight: 56, justifyContent: 'center' }}>
                  <Text style={s.name}>{item.name}</Text>
                  {meta ? <Text style={s.meta}>{meta}</Text> : null}
                </View>
              </Pressable>
            );
          }

          return (
            <SwipeRow item={item} onDelete={() => swipeDelete(item)}>
              <View style={[s.row, s.rowInSwipe]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${item.name}`}
                  accessibilityHint="Swipe right to add to the list, left to delete. Long press to select several items."
                  accessibilityActions={[
                    { name: 'addToList', label: 'Add to list' },
                    { name: 'delete', label: 'Delete' },
                  ]}
                  onAccessibilityAction={(event) => {
                    if (event.nativeEvent.actionName === 'addToList') addToList(item);
                    if (event.nativeEvent.actionName === 'delete') swipeDelete(item);
                  }}
                  onPress={() => props.onEditItem(item)}
                  onLongPress={() => setSelected(new Set([item.id]))}
                  style={{ flex: 1, minHeight: 56, justifyContent: 'center' }}
                >
                  <Text style={s.name}>{item.name}</Text>
                  {meta ? <Text style={s.meta}>{meta}</Text> : null}
                </Pressable>
                {item.level < 2 && onList.has(item.normName) ? <Badge label="On list" tone="pine" /> : null}
                {item.level < 2 && !onList.has(item.normName) ? (
                  <Btn small variant="ghost" label="Add to list" onPress={() => addToList(item)} />
                ) : null}
                <Meter level={item.level} onPress={() => setPantryLevel(item, (item.level + 2) % 3)} />
              </View>
            </SwipeRow>
          );
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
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
  selectBar: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 10 },
  summary: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 10 },
  pill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  pillText: { fontFamily: F.bold, fontSize: 13 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    marginBottom: 6,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 12,
  },
  rowChosen: { borderColor: C.pine, backgroundColor: C.sunken },
  // Inside a swipeable row the spacing and rounding belong to the swipe container.
  rowInSwipe: { marginBottom: 0 },
  swipe: { marginBottom: 6, borderRadius: 12, overflow: 'hidden' },
  swipeAction: { width: SWIPE_ACTION_WIDTH, alignItems: 'center', justifyContent: 'center', gap: 2 },
  swipeAdd: { backgroundColor: C.pine },
  swipeDelete: { backgroundColor: C.out },
  swipeLabel: { fontFamily: F.bold, fontSize: 12, color: C.white },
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
  name: { fontFamily: F.medium, fontSize: 15, color: C.pine },
  meta: { fontFamily: F.regular, fontSize: 12, color: C.muted, marginTop: 1 },
});
