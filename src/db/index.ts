import { Database } from '@nozbe/watermelondb';
import SQLiteAdapter from '@nozbe/watermelondb/adapters/sqlite';
import { modelClasses } from './models';
import { migrations, schema } from './schema';

let setupError: Error | null = null;

const adapter = new SQLiteAdapter({
  schema,
  migrations,
  dbName: 'pantry',
  jsi: false,
  onSetUpError: (error: Error) => {
    setupError = error;
    console.error('Database setup failed', error);
  },
});

export const database = new Database({ adapter, modelClasses });

export function getDatabaseSetupError(): Error | null {
  return setupError;
}
