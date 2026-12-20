import * as DocumentPicker from 'expo-document-picker';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Btn, Header, SectionTitle } from '../components/ui';
import { exportDatabase, exportTestData } from '../db/repo';
import { getModelStatus, installModel, ModelStatus, removeModel } from '../extract/llm';
import {
  cancelModelDownload,
  checkUnfinishedDownload,
  currentConnection,
  DownloadState,
  getDownloadState,
  RECOMMENDED_MODEL,
  startModelDownload,
  subscribeDownload,
} from '../extract/modelDownload';
import { isOnlineLookupEnabled, setOnlineLookupEnabled } from '../extract/products';
import { C, F } from '../theme';

export function SettingsScreen(props: { onClose: () => void; onOpenKnown: () => void }) {
  const [status, setStatus] = useState<ModelStatus | null>(null);
  const [busy, setBusy] = useState('');
  const [online, setOnline] = useState(true);

  const [download, setDownload] = useState<DownloadState>(getDownloadState());

  const refresh = useCallback(async () => setStatus(await getModelStatus()), []);
  useEffect(() => {
    getModelStatus().then(setStatus);
    isOnlineLookupEnabled().then(setOnline);
    checkUnfinishedDownload().catch(() => undefined);
  }, [refresh]);

  // The download carries on when this screen is closed; reopening it shows where it is.
  useEffect(
    () =>
      subscribeDownload((next) => {
        setDownload(next);
        if (next.phase === 'done') refresh();
      }),
    [refresh],
  );

  const downloadModel = async () => {
    const connection = await currentConnection().catch(() => 'offline' as const);
    if (connection !== 'metered') {
      // On Wi-Fi it starts now; offline it waits and starts once the phone is on Wi-Fi.
      startModelDownload({ allowCellular: false });
      return;
    }
    Alert.alert(
      'You are not on Wi-Fi',
      `The model is about ${toMb(RECOMMENDED_MODEL.bytes - download.written)} MB. Pantry can wait and download it as soon as the phone is on Wi-Fi.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Use mobile data', onPress: () => startModelDownload({ allowCellular: true }) },
        { text: 'Wait for Wi-Fi', onPress: () => startModelDownload({ allowCellular: false }) },
      ],
    );
  };

  const confirmCancel = () => {
    Alert.alert('Stop the download?', 'What was downloaded so far is deleted.', [
      { text: 'Keep downloading', style: 'cancel' },
      { text: 'Stop', style: 'destructive', onPress: () => cancelModelDownload() },
    ]);
  };

  const toggleOnline = async (value: boolean) => {
    setOnline(value);
    await setOnlineLookupEnabled(value);
  };

  const exportData = async () => {
    try {
      const count = await exportTestData();
      if (count !== null) Alert.alert('Test data saved', `${count} ${count === 1 ? 'receipt was' : 'receipts were'} written to the folder you chose.`);
    } catch (error) {
      Alert.alert('Could not save the test data', error instanceof Error ? error.message : String(error));
    }
  };

  const exportAll = async () => {
    try {
      const counts = await exportDatabase();
      if (counts === null) return;
      const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
      Alert.alert('Database saved', `${total} rows from ${Object.keys(counts).length} tables were written to the folder you chose.`);
    } catch (error) {
      Alert.alert('Could not save the database', error instanceof Error ? error.message : String(error));
    }
  };

  const importModel = async () => {
    const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
    if (picked.canceled || !picked.assets?.[0]) return;
    const asset = picked.assets[0];
    if (!asset.name.toLowerCase().endsWith('.gguf')) {
      Alert.alert('Not a model file', 'Pick a file whose name ends in .gguf.');
      return;
    }
    setBusy('Copying the model into the app. This can take a minute.');
    try {
      await installModel(asset.uri);
    } catch (error) {
      Alert.alert('Could not import the model', error instanceof Error ? error.message : String(error));
    }
    setBusy('');
    refresh();
  };

  const remove = () => {
    Alert.alert('Remove the language model?', 'Scans will fall back to layout rules only.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await removeModel();
          refresh();
        },
      },
    ]);
  };

  return (
    <View style={{ flex: 1 }}>
      <Header onBack={props.onClose} title="Settings" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}>
        <SectionTitle>Language model</SectionTitle>
        <View style={s.card}>
          <Text style={s.title}>
            {status === null ? 'Checking' : status.installed ? `Installed (${status.sizeMb} MB)` : 'Not installed'}
          </Text>
          <Text style={s.body}>
            The model turns receipt shorthand such as “WHL MLK 2L” into “Whole milk” and sorts items into fridge,
            freezer or cupboard. Without it, scanning still works but names stay closer to what is printed.
          </Text>

          {download.phase === 'downloading' || download.phase === 'waiting' || download.phase === 'installing' ? (
            <DownloadProgress
              state={download}
              onUseMobileData={() => startModelDownload({ allowCellular: true })}
              onCancel={confirmCancel}
            />
          ) : busy ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <ActivityIndicator color={C.pine} />
              <Text style={[s.body, { flex: 1 }]}>{busy}</Text>
            </View>
          ) : status?.installed ? (
            <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
              <Btn variant="ghost" icon="file-open" label="Replace with a file" onPress={importModel} />
              <Btn variant="danger" label="Remove" onPress={remove} />
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <Text style={s.body}>
                Download {RECOMMENDED_MODEL.name} (about {toMb(RECOMMENDED_MODEL.bytes)} MB) from Hugging Face. It
                downloads over Wi-Fi only unless you choose otherwise, and works without the internet afterwards.
              </Text>
              {download.phase === 'failed' ? <Text style={s.error}>{download.message}</Text> : null}
              <Btn
                variant="accent"
                icon="download"
                label={
                  download.written > 0
                    ? `Resume (${toMb(download.written)} of ${toMb(RECOMMENDED_MODEL.bytes)} MB)`
                    : `Download model (${toMb(RECOMMENDED_MODEL.bytes)} MB)`
                }
                onPress={downloadModel}
              />
              <Btn variant="ghost" icon="file-open" label="Import a .gguf file instead" onPress={importModel} />
            </View>
          )}
        </View>

        <SectionTitle>Receipt reading</SectionTitle>
        <View style={s.card}>
          <View style={s.switchRow}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={s.title}>Look up barcodes online</Text>
              <Text style={s.body}>
                Item numbers on the receipt are looked up in Open Food Facts, a free public product database, to
                find what each product is. Only the barcode number is sent. Each answer is kept on the phone, so a
                barcode is looked up once.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Look up barcodes online"
              value={online}
              onValueChange={toggleOnline}
              trackColor={{ true: C.pine, false: C.border }}
              thumbColor={C.white}
            />
          </View>
          <Btn variant="ghost" icon="school" label="Known items" onPress={props.onOpenKnown} />
          <Text style={s.body}>
            What the app has learned from receipts you saved. Fix or forget an entry here.
          </Text>
        </View>

        <SectionTitle>Export</SectionTitle>
        <View style={s.card}>
          <Text style={s.body}>
            Saves every receipt (the text that was read and the lines as you confirmed them) to a JSON file in a
            folder you choose, for measuring and improving how receipts are read. Photos are not included.
          </Text>
          <Btn variant="ghost" icon="save-alt" label="Export test data" onPress={exportData} />
          <Text style={s.body}>
            Or save the whole database (pantry, receipts, to-buy list, known items and cached barcode answers) as a
            readable file, for inspection or as a backup.
          </Text>
          <Btn variant="ghost" icon="storage" label="Export database" onPress={exportAll} />
        </View>

        <SectionTitle>Privacy</SectionTitle>
        <View style={s.card}>
          <Text style={s.body}>
            Photos, receipts, your pantry and your lists are stored only on this phone. Text recognition and the
            language model both run on the phone. The only things sent over the internet are barcode numbers, when
            online lookup is on, and the request that downloads the language model, if you download it here.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

function toMb(bytes: number): string {
  return Math.round(bytes / (1024 * 1024)).toLocaleString('en-CA');
}

function DownloadProgress(props: { state: DownloadState; onUseMobileData: () => void; onCancel: () => void }) {
  const { state } = props;
  const fraction = Math.min(1, state.written / RECOMMENDED_MODEL.bytes);
  const title =
    state.phase === 'installing'
      ? 'Checking and installing the model'
      : state.phase === 'waiting'
        ? state.reason === 'wifi'
          ? 'Paused until the phone is on Wi-Fi'
          : 'Paused until the phone is back online'
        : 'Downloading the model';
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {state.phase === 'waiting' ? null : <ActivityIndicator color={C.pine} />}
        <Text style={[s.title, { flex: 1, fontSize: 15 }]}>{title}</Text>
      </View>
      <View
        style={s.track}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100) }}
      >
        <View style={[s.fill, { width: `${fraction * 100}%` }]} />
      </View>
      <Text style={s.body}>
        {toMb(state.written)} of {toMb(RECOMMENDED_MODEL.bytes)} MB · {Math.floor(fraction * 100)}%
        {state.phase === 'downloading' ? '. Keep Pantry open; if it stops, it carries on where it left off.' : ''}
      </Text>
      {state.phase === 'installing' ? null : (
        <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
          {state.phase === 'waiting' && state.reason === 'wifi' ? (
            <Btn variant="ghost" icon="signal-cellular-alt" label="Use mobile data" onPress={props.onUseMobileData} />
          ) : null}
          <Btn variant="danger" label="Stop" onPress={props.onCancel} />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: { gap: 12, padding: 14, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 12 },
  title: { fontFamily: F.bold, fontSize: 16, color: C.pine },
  body: { fontFamily: F.regular, fontSize: 14, lineHeight: 21, color: C.muted },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  error: { fontFamily: F.medium, fontSize: 14, lineHeight: 21, color: C.outText },
  track: { height: 8, borderRadius: 999, backgroundColor: C.sunken, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 999, backgroundColor: C.pine },
});
