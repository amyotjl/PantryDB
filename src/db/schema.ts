import { appSchema, tableSchema } from '@nozbe/watermelondb';
import { addColumns, createTable, schemaMigrations } from '@nozbe/watermelondb/Schema/migrations';

const knownItemsColumns = [
  // Where the entry applies. Barcodes are the same in every store, so a
  // barcode entry is found whatever the store; the other keys stay per store.
  { name: 'store_key', type: 'string' as const, isIndexed: true },
  { name: 'gtin', type: 'string' as const, isIndexed: true },
  { name: 'code', type: 'string' as const, isIndexed: true },
  { name: 'raw_norm', type: 'string' as const, isIndexed: true },
  { name: 'raw_text', type: 'string' as const },
  { name: 'name', type: 'string' as const },
  { name: 'location', type: 'string' as const },
  { name: 'times_seen', type: 'number' as const },
  { name: 'created_at', type: 'number' as const },
  { name: 'updated_at', type: 'number' as const },
];

const productCacheColumns = [
  { name: 'gtin', type: 'string' as const, isIndexed: true },
  { name: 'found', type: 'boolean' as const },
  { name: 'name', type: 'string' as const },
  { name: 'name_fr', type: 'string' as const },
  { name: 'name_en', type: 'string' as const },
  { name: 'brands', type: 'string' as const },
  { name: 'categories', type: 'string' as const },
  { name: 'fetched_at', type: 'number' as const },
];

// A recipe read from an Instagram caption. Ingredients and steps are kept as
// JSON: they are only ever read and shown with their recipe.
const recipesColumns = [
  { name: 'title', type: 'string' as const },
  { name: 'source_url', type: 'string' as const },
  { name: 'caption', type: 'string' as const },
  { name: 'language', type: 'string' as const },
  { name: 'servings', type: 'number' as const, isOptional: true },
  { name: 'prep_minutes', type: 'number' as const, isOptional: true },
  { name: 'cook_minutes', type: 'number' as const, isOptional: true },
  { name: 'ingredients_json', type: 'string' as const },
  { name: 'steps_json', type: 'string' as const },
  // 'model' or 'rules': how the caption was read.
  { name: 'read_by', type: 'string' as const },
  { name: 'created_at', type: 'number' as const },
  { name: 'updated_at', type: 'number' as const },
];

export const schema = appSchema({
  version: 3,
  tables: [
    tableSchema({
      name: 'pantry_items',
      columns: [
        { name: 'name', type: 'string' },
        { name: 'norm_name', type: 'string', isIndexed: true },
        { name: 'quantity', type: 'number' },
        { name: 'unit', type: 'string' },
        { name: 'location', type: 'string' },
        // 0 = out, 1 = low, 2 = full
        { name: 'level', type: 'number' },
        { name: 'last_bought_at', type: 'number', isOptional: true },
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
      ],
    }),
    tableSchema({
      name: 'receipts',
      columns: [
        { name: 'store', type: 'string' },
        { name: 'purchased_at', type: 'number' },
        { name: 'image_uri', type: 'string', isOptional: true },
        { name: 'raw_text', type: 'string' },
        { name: 'language', type: 'string' },
        // OCR fragments with their positions, kept so a receipt can be
        // exported as test data and re-read when the rules improve.
        { name: 'ocr_json', type: 'string' },
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
      ],
    }),
    tableSchema({
      name: 'receipt_items',
      columns: [
        { name: 'receipt_id', type: 'string', isIndexed: true },
        { name: 'position', type: 'number' },
        { name: 'raw_text', type: 'string' },
        { name: 'item_code', type: 'string' },
        { name: 'name', type: 'string' },
        { name: 'quantity', type: 'number' },
        { name: 'unit', type: 'string' },
        { name: 'location', type: 'string' },
        { name: 'source', type: 'string' },
        { name: 'needs_check', type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'shopping_items',
      columns: [
        { name: 'name', type: 'string' },
        { name: 'norm_name', type: 'string', isIndexed: true },
        { name: 'done', type: 'boolean' },
        { name: 'location', type: 'string' },
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
      ],
    }),
    tableSchema({ name: 'known_items', columns: knownItemsColumns }),
    tableSchema({ name: 'product_cache', columns: productCacheColumns }),
    tableSchema({ name: 'recipes', columns: recipesColumns }),
  ],
});

export const migrations = schemaMigrations({
  migrations: [
    {
      toVersion: 2,
      steps: [
        addColumns({
          table: 'receipts',
          columns: [
            { name: 'language', type: 'string' },
            { name: 'ocr_json', type: 'string' },
          ],
        }),
        addColumns({
          table: 'receipt_items',
          columns: [
            { name: 'item_code', type: 'string' },
            { name: 'source', type: 'string' },
          ],
        }),
        createTable({ name: 'known_items', columns: knownItemsColumns }),
        createTable({ name: 'product_cache', columns: productCacheColumns }),
      ],
    },
    {
      toVersion: 3,
      steps: [createTable({ name: 'recipes', columns: recipesColumns })],
    },
  ],
});
