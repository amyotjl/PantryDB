import { MaterialIcons } from '@expo/vector-icons';
import React, { useMemo } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Btn, Empty, Header, IconBtn } from '../components/ui';
import { useRows } from '../db/hooks';
import { Receipt, ReceiptItem } from '../db/models';
import { deleteReceipt } from '../db/repo';
import { C, F, fmtDate } from '../theme';

const SHOWN_LINES = 4;

export function ReceiptsScreen(props: { onScan: () => void; onEdit: (receipt: Receipt) => void }) {
  const receipts = useRows<Receipt>('receipts', ['store', 'purchased_at']);
  const lines = useRows<ReceiptItem>('receipt_items', ['name', 'quantity', 'receipt_id', 'position']);

  const linesByReceipt = useMemo(() => {
    const map = new Map<string, ReceiptItem[]>();
    for (const line of lines) {
      const group = map.get(line.receiptId) ?? [];
      group.push(line);
      map.set(line.receiptId, group);
    }
    map.forEach((group) => group.sort((a, b) => a.position - b.position));
    return map;
  }, [lines]);

  const sorted = useMemo(() => receipts.slice().sort((a, b) => b.purchasedAt - a.purchasedAt), [receipts]);

  const confirmDelete = (receipt: Receipt) => {
    Alert.alert(
      'Delete this receipt?',
      'The receipt and its photo are removed. Items already in your pantry stay there.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => deleteReceipt(receipt) },
      ],
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <Header eyebrow="History" title="Receipts" />
      <FlatList
        data={sorted}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 96, gap: 14 }}
        ListHeaderComponent={
          <Pressable accessibilityRole="button" onPress={props.onScan} style={({ pressed }) => [s.scan, pressed && { opacity: 0.7 }]}>
            <MaterialIcons name="photo-camera" size={32} color={C.pine} />
            <View style={{ flex: 1 }}>
              <Text style={s.scanTitle}>Scan a receipt</Text>
              <Text style={s.scanBody}>The photo never leaves this phone</Text>
            </View>
          </Pressable>
        }
        ListEmptyComponent={
          <Empty
            icon="receipt-long"
            title="No receipts yet"
            body="Scanned receipts are kept here so you can correct them later."
          />
        }
        renderItem={({ item }) => {
          const group = linesByReceipt.get(item.id) ?? [];
          return (
            <View style={s.ticket}>
              <View style={s.ticketHead}>
                <Text style={s.mono}>{(item.store || 'Receipt').toUpperCase()}</Text>
                <Text style={s.mono}>{fmtDate(item.purchasedAt).toUpperCase()}</Text>
              </View>
              <View style={s.dash} />
              {group.slice(0, SHOWN_LINES).map((line) => (
                <View key={line.id} style={s.line}>
                  <Text style={s.lineText} numberOfLines={1}>{line.name}</Text>
                  <View style={s.leader} />
                  <Text style={s.lineText}>x{line.quantity}</Text>
                </View>
              ))}
              {group.length > SHOWN_LINES ? (
                <Text style={[s.lineText, { color: C.muted }]}>+ {group.length - SHOWN_LINES} more lines</Text>
              ) : null}
              <View style={s.dash} />
              <View style={s.ticketFoot}>
                <Text style={s.count}>
                  {group.length} {group.length === 1 ? 'item' : 'items'}
                </Text>
                <Btn small variant="ghost" icon="edit" label="Edit" onPress={() => props.onEdit(item)} />
                <IconBtn icon="delete" label="Delete this receipt" color={C.out} onPress={() => confirmDelete(item)} />
              </View>
            </View>
          );
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  scan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: C.pine,
    borderRadius: 12,
    backgroundColor: C.card,
  },
  scanTitle: { fontFamily: F.bold, fontSize: 16, color: C.pine },
  scanBody: { fontFamily: F.regular, fontSize: 12, color: C.muted, marginTop: 2 },
  ticket: { backgroundColor: C.card, padding: 16, gap: 8, borderWidth: 1, borderColor: C.line },
  ticketHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  mono: { fontFamily: F.mono, fontSize: 13, fontWeight: '700', color: C.pine, letterSpacing: 0.5 },
  dash: { borderTopWidth: 1, borderStyle: 'dashed', borderColor: C.mutedOnDark },
  line: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  lineText: { fontFamily: F.mono, fontSize: 13, color: C.pine, flexShrink: 1 },
  leader: { flex: 1, minWidth: 12, borderBottomWidth: 1, borderStyle: 'dotted', borderColor: C.mutedOnDark, marginBottom: 3 },
  ticketFoot: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  count: { flex: 1, fontFamily: F.bold, fontSize: 13, color: C.pine },
});
