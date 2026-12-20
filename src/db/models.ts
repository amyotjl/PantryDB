import { Model } from '@nozbe/watermelondb';
import type { Loc } from '../theme';

// Models read their columns through plain getters instead of decorators, so
// the build needs no extra Babel configuration. The createdAt/updatedAt
// getters are what makes WatermelonDB maintain those two timestamps.

export class PantryItem extends Model {
  static table = 'pantry_items';

  get name(): string { return this._getRaw('name') as string; }
  get normName(): string { return this._getRaw('norm_name') as string; }
  get quantity(): number { return this._getRaw('quantity') as number; }
  get unit(): string { return this._getRaw('unit') as string; }
  get location(): Loc { return this._getRaw('location') as Loc; }
  get level(): number { return this._getRaw('level') as number; }
  get lastBoughtAt(): number | null { return (this._getRaw('last_bought_at') as number | null) ?? null; }
  get createdAt(): number { return this._getRaw('created_at') as number; }
  get updatedAt(): number { return this._getRaw('updated_at') as number; }
}

export class Receipt extends Model {
  static table = 'receipts';

  get store(): string { return this._getRaw('store') as string; }
  get purchasedAt(): number { return this._getRaw('purchased_at') as number; }
  get imageUri(): string | null { return (this._getRaw('image_uri') as string | null) || null; }
  get rawText(): string { return this._getRaw('raw_text') as string; }
  get language(): 'fr' | 'en' { return (this._getRaw('language') as string) === 'en' ? 'en' : 'fr'; }
  get ocrJson(): string { return (this._getRaw('ocr_json') as string) || ''; }
  get createdAt(): number { return this._getRaw('created_at') as number; }
  get updatedAt(): number { return this._getRaw('updated_at') as number; }
}

export class ReceiptItem extends Model {
  static table = 'receipt_items';

  get receiptId(): string { return this._getRaw('receipt_id') as string; }
  get position(): number { return this._getRaw('position') as number; }
  get rawText(): string { return this._getRaw('raw_text') as string; }
  get itemCode(): string { return (this._getRaw('item_code') as string) || ''; }
  get source(): string { return (this._getRaw('source') as string) || ''; }
  get name(): string { return this._getRaw('name') as string; }
  get quantity(): number { return this._getRaw('quantity') as number; }
  get unit(): string { return this._getRaw('unit') as string; }
  get location(): Loc { return this._getRaw('location') as Loc; }
  get needsCheck(): boolean { return !!this._getRaw('needs_check'); }
}

export class ShoppingItem extends Model {
  static table = 'shopping_items';

  get name(): string { return this._getRaw('name') as string; }
  get normName(): string { return this._getRaw('norm_name') as string; }
  get done(): boolean { return !!this._getRaw('done'); }
  get location(): Loc { return this._getRaw('location') as Loc; }
  get createdAt(): number { return this._getRaw('created_at') as number; }
  get updatedAt(): number { return this._getRaw('updated_at') as number; }
}

/** One product the app has learned from a saved receipt. */
export class KnownItem extends Model {
  static table = 'known_items';

  get storeKey(): string { return this._getRaw('store_key') as string; }
  get gtin(): string { return (this._getRaw('gtin') as string) || ''; }
  get code(): string { return (this._getRaw('code') as string) || ''; }
  get rawNorm(): string { return this._getRaw('raw_norm') as string; }
  get rawText(): string { return this._getRaw('raw_text') as string; }
  get name(): string { return this._getRaw('name') as string; }
  get location(): Loc { return this._getRaw('location') as Loc; }
  get timesSeen(): number { return (this._getRaw('times_seen') as number) || 0; }
  get updatedAt(): number { return this._getRaw('updated_at') as number; }
}

/** What the online product database answered for a barcode, so each barcode is asked once. */
export class ProductCacheEntry extends Model {
  static table = 'product_cache';

  get gtin(): string { return this._getRaw('gtin') as string; }
  get found(): boolean { return !!this._getRaw('found'); }
  get name(): string { return (this._getRaw('name') as string) || ''; }
  get nameFr(): string { return (this._getRaw('name_fr') as string) || ''; }
  get nameEn(): string { return (this._getRaw('name_en') as string) || ''; }
  get brands(): string { return (this._getRaw('brands') as string) || ''; }
  get categories(): string { return (this._getRaw('categories') as string) || ''; }
  get fetchedAt(): number { return this._getRaw('fetched_at') as number; }
}

/** A recipe read from a shared Instagram post. */
export class Recipe extends Model {
  static table = 'recipes';

  get title(): string { return (this._getRaw('title') as string) || ''; }
  get sourceUrl(): string { return (this._getRaw('source_url') as string) || ''; }
  get caption(): string { return (this._getRaw('caption') as string) || ''; }
  get language(): 'fr' | 'en' { return (this._getRaw('language') as string) === 'en' ? 'en' : 'fr'; }
  get servings(): number | null { return (this._getRaw('servings') as number | null) ?? null; }
  get prepMinutes(): number | null { return (this._getRaw('prep_minutes') as number | null) ?? null; }
  get cookMinutes(): number | null { return (this._getRaw('cook_minutes') as number | null) ?? null; }
  get ingredientsJson(): string { return (this._getRaw('ingredients_json') as string) || '[]'; }
  get stepsJson(): string { return (this._getRaw('steps_json') as string) || '[]'; }
  get readBy(): 'model' | 'rules' { return (this._getRaw('read_by') as string) === 'model' ? 'model' : 'rules'; }
  get createdAt(): number { return this._getRaw('created_at') as number; }
  get updatedAt(): number { return this._getRaw('updated_at') as number; }
}

export const modelClasses = [PantryItem, Receipt, ReceiptItem, ShoppingItem, KnownItem, ProductCacheEntry, Recipe];
