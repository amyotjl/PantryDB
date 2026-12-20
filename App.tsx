import { BricolageGrotesque_700Bold } from '@expo-google-fonts/bricolage-grotesque';
import { DMSans_400Regular, DMSans_500Medium, DMSans_700Bold } from '@expo-google-fonts/dm-sans';
import { MaterialIcons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import * as ImagePicker from 'expo-image-picker';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { hideToast, showToast, ToastHost } from './src/components/toast';
import { Btn, IconName } from './src/components/ui';
import { undo } from './src/db/journal';
import { PantryItem, Receipt, Recipe } from './src/db/models';
import { draftFromReceipt, repairCategoryNames, SaveResult } from './src/db/repo';
import { warmUpModel } from './src/extract/llm';
import { Draft, emptyDraft, scanReceipt } from './src/extract/pipeline';
import { useSharedText } from './src/recipe/useSharedText';
import { KnownItemsScreen } from './src/screens/KnownItemsScreen';
import { ItemScreen } from './src/screens/ItemScreen';
import { PantryScreen } from './src/screens/PantryScreen';
import { ReceiptsScreen } from './src/screens/ReceiptsScreen';
import { RecipeImportScreen } from './src/screens/RecipeImportScreen';
import { RecipeScreen } from './src/screens/RecipeScreen';
import { RecipesScreen } from './src/screens/RecipesScreen';
import { ReviewScreen } from './src/screens/ReviewScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { ShopScreen } from './src/screens/ShopScreen';
import { ToBuyScreen } from './src/screens/ToBuyScreen';
import { C, F } from './src/theme';

type Tab = 'pantry' | 'tobuy' | 'receipts' | 'recipes';
type Overlay =
  | { type: 'review'; draft: Draft }
  | { type: 'item'; item: PantryItem | null }
  | { type: 'shop' }
  | { type: 'settings' }
  | { type: 'known' }
  | { type: 'recipeImport'; sharedText: string | null; key: number }
  | { type: 'recipe'; recipe: Recipe }
  | null;

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "Receipt saved · 14 added to pantry · 3 crossed off your list" */
function savedMessage(result: SaveResult, isNew: boolean): string {
  const parts = [isNew ? 'Receipt saved' : 'Receipt updated'];
  if (result.added) parts.push(`${result.added} added to pantry`);
  if (result.restocked) parts.push(`${result.restocked} restocked`);
  if (result.crossedOff) parts.push(`${plural(result.crossedOff, 'item', 'items')} crossed off your list`);
  return parts.join(' · ');
}

const TABS: { key: Tab; label: string; icon: IconName }[] = [
  { key: 'pantry', label: 'Pantry', icon: 'kitchen' },
  { key: 'tobuy', label: 'To buy', icon: 'shopping-cart' },
  { key: 'receipts', label: 'Receipts', icon: 'receipt-long' },
  { key: 'recipes', label: 'Recipes', icon: 'menu-book' },
];

// The camera button scans receipts, so it shows where receipts and the pantry are.
const SHOWS_CAMERA: Tab[] = ['pantry', 'receipts'];

function Main() {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('pantry');
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [stage, setStage] = useState<string | null>(null);
  const [tabBarHeight, setTabBarHeight] = useState(64);

  const [pendingShare, setPendingShare] = useState<string | null>(null);

  // A post shared from Instagram (or any text shared with the app). An open,
  // unsaved receipt is not thrown away: the share waits until it is closed.
  const openShare = useCallback((text: string) => {
    setTab('recipes');
    setOverlay({ type: 'recipeImport', sharedText: text, key: Date.now() });
  }, []);
  const onShare = useCallback(
    (text: string) => {
      if (overlay?.type !== 'review') {
        openShare(text);
        return;
      }
      setPendingShare(text);
      Alert.alert('Recipe received', 'It opens once you save or close this receipt.');
    },
    [overlay, openShare],
  );
  useSharedText(onShare);

  const closeOverlay = useCallback(() => {
    if (pendingShare) {
      setPendingShare(null);
      openShare(pendingShare);
    } else {
      setOverlay(null);
    }
  }, [pendingShare, openShare]);

  // Undo puts everything back and reopens the receipt as it was saved, ready to fix.
  const onReceiptSaved = useCallback((result: SaveResult, saved: Draft) => {
    closeOverlay();
    showToast({
      message: savedMessage(result, !saved.receiptId),
      action: {
        label: 'Undo',
        onPress: async () => {
          try {
            await undo(result.journal);
            setOverlay({ type: 'review', draft: saved });
          } catch (error) {
            Alert.alert('Could not undo', error instanceof Error ? error.message : String(error));
          }
        },
      },
    });
  }, [closeOverlay]);

  // A message about one screen does not follow you to another.
  useEffect(() => {
    if (overlay) hideToast();
  }, [overlay]);

  useEffect(() => {
    repairCategoryNames().catch((error) => console.warn('Name repair failed', error));
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      // The review screen asks before discarding, so it handles its own back arrow.
      if (overlay && overlay.type !== 'review') {
        setOverlay(null);
        return true;
      }
      if (overlay) return true;
      if (tab !== 'pantry') {
        setTab('pantry');
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [overlay, tab]);

  const scan = async (source: 'camera' | 'library') => {
    setSheetOpen(false);
    try {
      let result: ImagePicker.ImagePickerResult;
      if (source === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('Camera access is off', 'Allow the camera for Pantry in Android settings to photograph receipts.');
          return;
        }
        result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 });
      } else {
        result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      }
      if (result.canceled || !result.assets?.[0]) return;

      setStage('Starting');
      const draft = await scanReceipt(result.assets[0].uri, setStage);
      setOverlay({ type: 'review', draft });
    } catch (error) {
      Alert.alert('The scan failed', error instanceof Error ? error.message : String(error));
    } finally {
      setStage(null);
    }
  };

  const openScanSheet = () => {
    // Load the model while the photo is being taken, so the scan does not wait for it.
    warmUpModel();
    setSheetOpen(true);
  };

  const enterByHand = () => {
    setSheetOpen(false);
    setOverlay({
      type: 'review',
      draft: emptyDraft(),
    });
  };

  const editReceipt = async (receipt: Receipt) => {
    setOverlay({ type: 'review', draft: await draftFromReceipt(receipt) });
  };

  const dark = overlay?.type === 'shop';

  return (
    <View style={{ flex: 1, backgroundColor: dark ? C.deep : C.ground, paddingTop: insets.top }}>
      <StatusBar style={dark ? 'light' : 'dark'} />

      {overlay ? (
        <View style={{ flex: 1, paddingBottom: insets.bottom }}>
          {overlay.type === 'review' ? (
            <ReviewScreen draft={overlay.draft} onClose={closeOverlay} onSaved={onReceiptSaved} />
          ) : null}
          {overlay.type === 'item' ? <ItemScreen item={overlay.item} onClose={closeOverlay} /> : null}
          {overlay.type === 'shop' ? <ShopScreen onClose={closeOverlay} /> : null}
          {overlay.type === 'settings' ? (
            <SettingsScreen onClose={closeOverlay} onOpenKnown={() => setOverlay({ type: 'known' })} />
          ) : null}
          {overlay.type === 'known' ? <KnownItemsScreen onClose={() => setOverlay({ type: 'settings' })} /> : null}
          {overlay.type === 'recipeImport' ? (
            <RecipeImportScreen
              key={overlay.key}
              sharedText={overlay.sharedText}
              onClose={closeOverlay}
              onSaved={(recipe) => setOverlay({ type: 'recipe', recipe })}
            />
          ) : null}
          {overlay.type === 'recipe' ? <RecipeScreen recipe={overlay.recipe} onClose={closeOverlay} /> : null}
        </View>
      ) : (
        <>
          <View style={{ flex: 1 }}>
            {tab === 'pantry' ? (
              <PantryScreen
                onEditItem={(item) => setOverlay({ type: 'item', item })}
                onOpenSettings={() => setOverlay({ type: 'settings' })}
              />
            ) : null}
            {tab === 'tobuy' ? <ToBuyScreen onShop={() => setOverlay({ type: 'shop' })} /> : null}
            {tab === 'receipts' ? <ReceiptsScreen onScan={openScanSheet} onEdit={editReceipt} /> : null}
            {tab === 'recipes' ? (
              <RecipesScreen
                onOpen={(recipe) => setOverlay({ type: 'recipe', recipe })}
                onPaste={() => setOverlay({ type: 'recipeImport', sharedText: null, key: Date.now() })}
              />
            ) : null}

            {SHOWS_CAMERA.includes(tab) ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Scan a receipt"
                onPress={openScanSheet}
                style={({ pressed }) => [s.fab, pressed && { opacity: 0.8 }]}
              >
                <MaterialIcons name="photo-camera" size={28} color={C.pine} />
              </Pressable>
            ) : null}
          </View>

          <View
            onLayout={(e) => setTabBarHeight(e.nativeEvent.layout.height)}
            style={[s.tabs, { paddingBottom: Math.max(insets.bottom, 8) }]}
          >
            {TABS.map((t) => {
              const active = t.key === tab;
              return (
                <Pressable
                  key={t.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setTab(t.key)}
                  style={s.tab}
                >
                  <MaterialIcons name={t.icon} size={24} color={active ? C.pine : C.muted} />
                  <Text style={[s.tabLabel, active && { color: C.pine, fontFamily: F.bold }]}>{t.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      {/* Above the tab bar, and left of the camera button when it is shown. */}
      <ToastHost bottom={overlay ? insets.bottom + 84 : tabBarHeight + 12} right={!overlay && SHOWS_CAMERA.includes(tab) ? 92 : 16} />

      <Modal visible={sheetOpen} transparent animationType="fade" onRequestClose={() => setSheetOpen(false)}>
        <Pressable accessibilityLabel="Close" style={s.scrim} onPress={() => setSheetOpen(false)}>
          <Pressable style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]} onPress={() => undefined}>
            <Text style={s.sheetTitle}>Add a receipt</Text>
            <Btn variant="accent" icon="photo-camera" label="Take a photo" onPress={() => scan('camera')} />
            <Btn variant="ghost" icon="photo-library" label="Choose a photo" onPress={() => scan('library')} />
            <Btn variant="ghost" icon="edit" label="Type it in by hand" onPress={enterByHand} />
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={stage !== null} transparent animationType="fade">
        <View style={[s.scrim, { justifyContent: 'center', alignItems: 'center' }]}>
          <View style={s.progress}>
            <ActivityIndicator size="large" color={C.pine} />
            <Text style={s.progressTitle}>Reading your receipt</Text>
            <Text style={s.progressStage}>{stage}</Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_700Bold,
    BricolageGrotesque_700Bold,
  });

  if (!fontsLoaded) {
    return <View style={{ flex: 1, backgroundColor: C.pine }} />;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <Main />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const s = StyleSheet.create({
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 16,
    width: 60,
    height: 60,
    borderRadius: 999,
    backgroundColor: C.lemon,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  tabs: { flexDirection: 'row', backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 6 },
  tab: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 2 },
  tabLabel: { fontFamily: F.medium, fontSize: 11, color: C.muted },
  scrim: { flex: 1, backgroundColor: 'rgba(12, 35, 28, 0.6)', justifyContent: 'flex-end' },
  sheet: {
    gap: 10,
    padding: 20,
    backgroundColor: C.ground,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  sheetTitle: { fontFamily: F.display, fontSize: 22, color: C.pine, marginBottom: 4 },
  progress: {
    width: 280,
    gap: 10,
    padding: 24,
    borderRadius: 16,
    backgroundColor: C.card,
    alignItems: 'center',
  },
  progressTitle: { fontFamily: F.bold, fontSize: 17, color: C.pine },
  progressStage: { fontFamily: F.regular, fontSize: 14, lineHeight: 20, color: C.muted, textAlign: 'center' },
});
