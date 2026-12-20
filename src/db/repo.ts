import { Model, Q } from '@nozbe/watermelondb';
import * as FileSystem from 'expo-file-system/legacy';
import { classifyCode } from '../extract/codes';
import { storeKeyFor } from '../extract/heuristics';
import { prepareLearn } from '../extract/knowledge';
import { deletePhoto, Draft, LineSource, newKey } from '../extract/pipeline';
import { guessLocation, normName } from '../extract/text';
import type { Loc } from '../theme';
import { database } from './index';
import { Journal } from './journal';
import { KnownItem, PantryItem, Receipt, ReceiptItem, ShoppingItem } from './models';

const pantry = () => database.get<PantryItem>('pantry_items');
const receipts = () => database.get<Receipt>('receipts');
const receiptItems = () => database.get<ReceiptItem>('receipt_items');
const shopping = () => database.get<ShoppingItem>('shopping_items');

function setRaw(record: Model, values: Record<string, string | number | boolean | null>): void {
  for (const key of Object.keys(values)) {
    (record as any)._setRaw(key, values[key]);
  }
}

export interface PantryInput {
  name: string;
  quantity: number;
  unit: string;
  location: Loc;
  level: number;
}

export async function addPantryItem(input: PantryInput): Promise<void> {
  const name = input.name.trim();
  if (!name) return;
  await database.write(async () => {
    const existing = await pantry().query(Q.where('norm_name', normName(name))).fetch();
    if (existing.length) {
      await existing[0].update((r) =>
        setRaw(r, { name, quantity: input.quantity, unit: input.unit, location: input.location, level: input.level }),
      );
      return;
    }
    await pantry().create((r) =>
      setRaw(r, {
        name,
        norm_name: normName(name),
        quantity: input.quantity,
        unit: input.unit,
        location: input.location,
        level: input.level,
        last_bought_at: null,
      }),
    );
  });
}

export async function updatePantryItem(item: PantryItem, input: PantryInput): Promise<void> {
  const name = input.name.trim();
  if (!name) return;
  await database.write(async () => {
    await item.update((r) =>
      setRaw(r, {
        name,
        norm_name: normName(name),
        quantity: input.quantity,
        unit: input.unit,
        location: input.location,
        level: input.level,
      }),
    );
  });
}

export async function setPantryLevel(item: PantryItem, level: number): Promise<void> {
  await database.write(async () => {
    await item.update((r) => setRaw(r, { level }));
  });
}

/** Returns a journal that Undo can use to bring the item back. */
export async function deletePantryItem(item: PantryItem): Promise<Journal> {
  return deletePantryItems([item]);
}

/** Deletes several pantry items in one write. Receipts and the knowledge bank are not changed. */
export async function deletePantryItems(items: PantryItem[]): Promise<Journal> {
  const journal = new Journal();
  if (!items.length) return journal;
  await database.write(async () => {
    items.forEach((item) => journal.keep(item));
    await database.batch(...items.map((item) => item.prepareDestroyPermanently()));
  });
  return journal;
}

export interface ListAddResult {
  /** added: new on the list; restored: it was ticked and is unticked again; already: nothing changed. */
  outcome: 'added' | 'restored' | 'already';
  journal: Journal;
}

export async function addShoppingItem(name: string, location?: Loc): Promise<ListAddResult> {
  const journal = new Journal();
  const clean = name.trim();
  if (!clean) return { outcome: 'already', journal };
  const norm = normName(clean);
  let outcome: ListAddResult['outcome'] = 'already';
  await database.write(async () => {
    const existing = await shopping().query(Q.where('norm_name', norm)).fetch();
    if (existing.length) {
      // A ticked item sits at the bottom, crossed out; adding it again means it is needed again.
      const ticked = existing.find((s) => s.done);
      if (ticked && !existing.some((s) => !s.done)) {
        journal.keep(ticked);
        await ticked.update((r) => setRaw(r, { done: false }));
        outcome = 'restored';
      }
      return;
    }
    const created = await shopping().create((r) =>
      setRaw(r, { name: clean, norm_name: norm, done: false, location: location ?? guessLocation(clean) }),
    );
    journal.created(created);
    outcome = 'added';
  });
  return { outcome, journal };
}

/** Adds several names to the to-buy list in one write; one Undo takes them all back. */
export async function addShoppingItems(names: string[]): Promise<{ added: number; journal: Journal }> {
  const journal = new Journal();
  let added = 0;
  await database.write(async () => {
    const list = await shopping().query().fetch();
    const byNorm = new Map(list.map((s) => [s.normName, s]));
    const ops: Model[] = [];
    for (const raw of names) {
      const name = raw.trim();
      const norm = normName(name);
      if (!norm) continue;
      const existing = byNorm.get(norm);
      if (existing) {
        if (existing.done) {
          journal.keep(existing);
          ops.push(existing.prepareUpdate((r) => setRaw(r, { done: false })));
          added += 1;
        }
        continue;
      }
      const created = shopping().prepareCreate((r) =>
        setRaw(r, { name, norm_name: norm, done: false, location: guessLocation(name) }),
      );
      journal.created(created);
      byNorm.set(norm, created);
      ops.push(created);
      added += 1;
    }
    if (ops.length) await database.batch(...ops);
  });
  return { added, journal };
}

export async function toggleShoppingItem(item: ShoppingItem): Promise<void> {
  await database.write(async () => {
    await item.update((r) => setRaw(r, { done: !item.done }));
  });
}

export async function deleteShoppingItem(item: ShoppingItem): Promise<void> {
  await database.write(async () => {
    await item.destroyPermanently();
  });
}

/** Ticked to-buy items go back into the pantry as full and leave the list. Returns how many moved. */
export async function restockTickedItems(): Promise<number> {
  let moved = 0;
  await database.write(async () => {
    const ticked = await shopping().query(Q.where('done', true)).fetch();
    if (!ticked.length) return;
    const all = await pantry().query().fetch();
    const byNorm = new Map(all.map((p) => [p.normName, p]));
    const ops: Model[] = [];
    const now = Date.now();
    const handled = new Set<string>();

    for (const item of ticked) {
      ops.push(item.prepareDestroyPermanently());
      if (handled.has(item.normName)) continue;
      handled.add(item.normName);
      const existing = byNorm.get(item.normName);
      if (existing) {
        ops.push(existing.prepareUpdate((r) => setRaw(r, { level: 2, last_bought_at: now })));
      } else {
        ops.push(
          pantry().prepareCreate((r) =>
            setRaw(r, {
              name: item.name,
              norm_name: item.normName,
              quantity: 1,
              unit: '',
              location: item.location === 'none' ? 'cupboard' : item.location,
              level: 2,
              last_bought_at: now,
            }),
          ),
        );
      }
    }
    moved = ticked.length;
    await database.batch(...ops);
  });
  return moved;
}

export interface SaveResult {
  /** Products that were not in the pantry yet. */
  added: number;
  /** Products already in the pantry, set back to full. */
  restocked: number;
  /** To-buy items removed because they were on the receipt. */
  crossedOff: number;
  /** Everything the save changed, for Undo. */
  journal: Journal;
}

/**
 * Saves a reviewed receipt. A new receipt restocks the pantry: every food line
 * becomes a full pantry item (created if missing) and leaves the to-buy list.
 * Editing an old receipt only adds pantry items that do not exist yet, so the
 * stock levels you set since then are kept.
 */
export async function saveReceipt(draft: Draft): Promise<SaveResult> {
  const lines = draft.lines
    .map((l) => ({ ...l, name: l.name.trim() }))
    .filter((l) => l.name);
  const isNew = !draft.receiptId;
  const journal = new Journal();
  const result: SaveResult = { added: 0, restocked: 0, crossedOff: 0, journal };

  await database.write(async () => {
    const ops: Model[] = [];
    let receiptId = draft.receiptId;
    const header = {
      store: draft.store.trim(),
      purchased_at: draft.purchasedAt,
      image_uri: draft.imageUri,
      raw_text: draft.rawText,
      language: draft.language,
      ocr_json: draft.ocrJson,
    };

    if (receiptId) {
      const record = await receipts().find(receiptId);
      journal.keep(record);
      ops.push(record.prepareUpdate((r) => setRaw(r, header)));
      const old = await receiptItems().query(Q.where('receipt_id', receiptId)).fetch();
      old.forEach((o) => {
        journal.keep(o);
        ops.push(o.prepareDestroyPermanently());
      });
    } else {
      const record = receipts().prepareCreate((r) => setRaw(r, header));
      journal.created(record);
      receiptId = record.id;
      ops.push(record);
    }

    lines.forEach((line, position) => {
      const created = receiptItems().prepareCreate((r) =>
        setRaw(r, {
          receipt_id: receiptId as string,
          position,
          raw_text: line.raw,
          item_code: line.itemCode?.code ?? '',
          source: line.source,
          name: line.name,
          quantity: line.quantity,
          unit: line.unit,
          location: line.location,
          needs_check: false,
        }),
      );
      journal.created(created);
      ops.push(created);
    });

    // One pantry change per product, even when it appears on several lines.
    const bought = new Map<string, { name: string; quantity: number; unit: string; location: Loc }>();
    for (const line of lines) {
      if (line.location === 'none') continue;
      const norm = normName(line.name);
      const seen = bought.get(norm);
      if (seen) {
        seen.quantity += line.quantity;
      } else {
        bought.set(norm, { name: line.name, quantity: line.quantity, unit: line.unit, location: line.location });
      }
    }

    const all = await pantry().query().fetch();
    const byNorm = new Map(all.map((p) => [p.normName, p]));
    for (const [norm, item] of bought) {
      const existing = byNorm.get(norm);
      if (existing) {
        if (!isNew) continue;
        journal.keep(existing);
        result.restocked += 1;
        ops.push(
          existing.prepareUpdate((r) =>
            setRaw(r, {
              level: 2,
              quantity: item.quantity,
              unit: item.unit || existing.unit,
              last_bought_at: draft.purchasedAt,
            }),
          ),
        );
      } else {
        const created = pantry().prepareCreate((r) =>
          setRaw(r, {
            name: item.name,
            norm_name: norm,
            quantity: item.quantity,
            unit: item.unit,
            location: item.location,
            level: 2,
            last_bought_at: draft.purchasedAt,
          }),
        );
        journal.created(created);
        result.added += 1;
        ops.push(created);
      }
    }

    if (isNew) {
      const list = await shopping().query().fetch();
      list
        .filter((s) => bought.has(s.normName))
        .forEach((s) => {
          journal.keep(s);
          result.crossedOff += 1;
          ops.push(s.prepareDestroyPermanently());
        });
    }

    // The user has reviewed these lines, so the knowledge bank learns them,
    // not-food lines included, so they are recognised next time too.
    const learned = await prepareLearn(
      storeKeyFor(draft.store) || draft.storeKey,
      lines.filter((l) => l.raw).map((l) => ({ raw: l.raw, itemCode: l.itemCode, name: l.name, location: l.location })),
      journal,
    );
    ops.push(...learned);

    await database.batch(...ops);
  });
  return result;
}

export async function deleteReceipt(receipt: Receipt): Promise<void> {
  const imageUri = receipt.imageUri;
  await database.write(async () => {
    const items = await receiptItems().query(Q.where('receipt_id', receipt.id)).fetch();
    await database.batch(...items.map((i) => i.prepareDestroyPermanently()), receipt.prepareDestroyPermanently());
  });
  await deletePhoto(imageUri);
}

/** Loads a saved receipt back into the editable form used by the review screen. */
export async function draftFromReceipt(receipt: Receipt): Promise<Draft> {
  const items = await receiptItems().query(Q.where('receipt_id', receipt.id)).fetch();
  items.sort((a, b) => a.position - b.position);
  return {
    receiptId: receipt.id,
    store: receipt.store,
    storeKey: storeKeyFor(receipt.store),
    language: receipt.language,
    purchasedAt: receipt.purchasedAt,
    imageUri: receipt.imageUri,
    rawText: receipt.rawText,
    ocrJson: receipt.ocrJson,
    note: '',
    lines: items.map((i) => ({
      key: newKey(),
      raw: i.rawText,
      itemCode: i.itemCode ? classifyCode(i.itemCode) : null,
      source: (i.source || 'printed') as LineSource,
      name: i.name,
      quantity: i.quantity,
      unit: i.unit,
      location: i.location,
      needsCheck: false,
    })),
  };
}

/**
 * Writes every saved receipt (OCR fragments, what was read, and the lines as
 * you confirmed them) to a JSON file in a folder you choose. Used as test data
 * to measure and improve the reading rules and the language model.
 * Returns the number of receipts written, or null when no folder was chosen.
 */
export async function exportTestData(): Promise<number | null> {
  const SAF = FileSystem.StorageAccessFramework;
  const permission = await SAF.requestDirectoryPermissionsAsync();
  if (!permission.granted) return null;

  const all = await receipts().query().fetch();
  const items = await receiptItems().query().fetch();
  const data = all.map((r) => ({
    store: r.store,
    language: r.language,
    purchasedAt: new Date(r.purchasedAt).toISOString(),
    ocrLines: r.ocrJson ? JSON.parse(r.ocrJson) : [],
    rawText: r.rawText,
    confirmed: items
      .filter((i) => i.receiptId === r.id)
      .sort((a, b) => a.position - b.position)
      .map((i) => ({
        raw: i.rawText,
        itemCode: i.itemCode,
        name: i.name,
        quantity: i.quantity,
        location: i.location,
        source: i.source,
      })),
  }));

  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const uri = await SAF.createFileAsync(permission.directoryUri, `pantry-test-data-${stamp}`, 'application/json');
  await FileSystem.writeAsStringAsync(uri, JSON.stringify({ version: 1, receipts: data }, null, 1));
  return data.length;
}

const ALL_TABLES = ['pantry_items', 'receipts', 'receipt_items', 'shopping_items', 'known_items', 'product_cache', 'recipes'];

/**
 * Writes every table of the database, row by row as stored, to a JSON file in
 * a folder you choose. A readable copy of everything the app keeps, for
 * inspection or backup. Returns the row count per table, or null when no
 * folder was chosen.
 */
export async function exportDatabase(): Promise<Record<string, number> | null> {
  const SAF = FileSystem.StorageAccessFramework;
  const permission = await SAF.requestDirectoryPermissionsAsync();
  if (!permission.granted) return null;

  const tables: Record<string, unknown[]> = {};
  const counts: Record<string, number> = {};
  for (const name of ALL_TABLES) {
    const rows = await database.get(name).query().unsafeFetchRaw();
    tables[name] = rows;
    counts[name] = rows.length;
  }

  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const uri = await SAF.createFileAsync(permission.directoryUri, `pantry-database-${stamp}`, 'application/json');
  await FileSystem.writeAsStringAsync(
    uri,
    JSON.stringify({ version: 2, exportedAt: new Date().toISOString(), tables }, null, 1),
  );
  return counts;
}

const CATEGORY_NOTE = /\s*\(category:[^)]*\)?\s*$/i;

/**
 * One-time repair of data saved by an earlier version, whose language model
 * copied "(category: …)" into names and gave some lines the wrong product.
 * Knowledge-bank entries with that note are forgotten, so those lines are read
 * again from scratch; pantry and receipt names keep their name without the note.
 */
export async function repairCategoryNames(): Promise<void> {
  const flag = 'repair-category-names-v1';
  if (await database.localStorage.get<boolean>(flag)) return;
  await database.write(async () => {
    const ops: Model[] = [];
    const known = await database.get<KnownItem>('known_items').query().fetch();
    known.filter((k) => CATEGORY_NOTE.test(k.name)).forEach((k) => ops.push(k.prepareDestroyPermanently()));
    const items = await pantry().query().fetch();
    for (const item of items.filter((i) => CATEGORY_NOTE.test(i.name))) {
      const name = item.name.replace(CATEGORY_NOTE, '').trim() || item.name;
      ops.push(item.prepareUpdate((r) => setRaw(r, { name, norm_name: normName(name) })));
    }
    const lines = await receiptItems().query().fetch();
    for (const line of lines.filter((l) => CATEGORY_NOTE.test(l.name))) {
      const name = line.name.replace(CATEGORY_NOTE, '').trim() || line.name;
      ops.push(line.prepareUpdate((r) => setRaw(r, { name })));
    }
    if (ops.length) await database.batch(...ops);
  });
  await database.localStorage.set(flag, true);
}
