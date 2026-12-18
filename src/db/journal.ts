import { Model, Q } from '@nozbe/watermelondb';
import type { DirtyRaw } from '@nozbe/watermelondb/RawRecord';
import { database } from './index';

type Raw = Record<string, unknown>;

interface Entry {
  table: string;
  id: string;
  /** The row as it was before the change; null when the change created it. */
  before: Raw | null;
}

// Watermelon's own bookkeeping, never copied back over a live row.
const BOOKKEEPING = new Set(['id', '_status', '_changed']);

/**
 * Remembers what a write is about to change, so Undo can put it back.
 * Call keep() before prepareUpdate or prepareDestroyPermanently, and
 * created() with the record prepareCreate returned.
 */
export class Journal {
  private entries: Entry[] = [];

  keep(record: Model): void {
    this.entries.push({ table: record.table, id: record.id, before: { ...(record._raw as unknown as Raw) } });
  }

  created(record: Model): void {
    this.entries.push({ table: record.table, id: record.id, before: null });
  }

  /** The first entry for a row holds its state before this change. */
  firstStates(): Entry[] {
    const seen = new Set<string>();
    return this.entries.filter((e) => {
      const key = `${e.table}/${e.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
}

/** Puts every row a journal recorded back the way it was, in one write. */
export async function undo(journal: Journal): Promise<void> {
  const entries = journal.firstStates();
  if (!entries.length) return;

  await database.write(async () => {
    const byTable = new Map<string, Entry[]>();
    for (const entry of entries) byTable.set(entry.table, [...(byTable.get(entry.table) ?? []), entry]);

    const ops: Model[] = [];
    for (const [table, group] of byTable) {
      const collection = database.get(table);
      const live = await collection.query(Q.where('id', Q.oneOf(group.map((e) => e.id)))).fetch();
      const liveById = new Map(live.map((r) => [r.id, r]));

      for (const entry of group) {
        const current = liveById.get(entry.id);
        const before = entry.before;
        if (!before) {
          if (current) ops.push(current.prepareDestroyPermanently());
        } else if (current) {
          ops.push(
            current.prepareUpdate((r) => {
              for (const key of Object.keys(before)) {
                if (!BOOKKEEPING.has(key)) r._setRaw(key, before[key] as never);
              }
            }),
          );
        } else {
          ops.push(collection.prepareCreateFromDirtyRaw(before as DirtyRaw));
        }
      }
    }
    if (ops.length) await database.batch(...ops);
  });
}
