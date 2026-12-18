import { Model, Q } from '@nozbe/watermelondb';
import { useEffect, useState } from 'react';
import { database } from './index';

/**
 * Live rows of a table. The screen re-renders whenever a row is added,
 * removed, or one of the watched columns changes.
 */
export function useRows<T extends Model>(table: string, columns: string[], where?: Q.Clause[]): T[] {
  const [rows, setRows] = useState<T[]>([]);
  const whereKey = JSON.stringify(where ?? []);

  useEffect(() => {
    const query = database.get<T>(table).query(...(where ?? []));
    const subscription = query.observeWithColumns(columns).subscribe((next) => setRows(next.slice()));
    return () => subscription.unsubscribe();
    // The query is rebuilt only when the table or its conditions change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, whereKey]);

  return rows;
}
