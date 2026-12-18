import type { Loc } from '../theme';
import type { Lang } from './heuristics';
import { guessLocation, sentenceCase } from './text';

/** What the barcode database knows about a product. */
export interface ProductInfo {
  gtin: string;
  name: string;
  nameFr: string;
  nameEn: string;
  brands: string;
  /** Most specific categories last, as English tags ("pasta-sauces"). */
  categories: string[];
}

export function removeBrands(name: string, brands: string): string {
  let out = name;
  for (const brand of brands.split(',').map((b) => b.trim()).filter((b) => b.length > 1)) {
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(^|\\s)${escaped}('s)?(?=\\s|$|,)`, 'ig'), ' ');
  }
  return out.replace(/\s+/g, ' ').replace(/^[\s,-]+|[\s,-]+$/g, '').trim();
}

/** The database name in the receipt's language when it has one, falling back to any language. */
function databaseName(info: ProductInfo, lang: Lang): string {
  return lang === 'fr' ? info.nameFr || info.name || info.nameEn : info.nameEn || info.name || info.nameFr;
}

/**
 * A short name from the database entry, without the language model: brand
 * removed and only the part before a dash, comma or bracket kept
 * ("Cheddar fort - sans lactose" becomes "Cheddar fort").
 */
export function productName(info: ProductInfo, lang: Lang): string {
  const preferred = databaseName(info, lang);
  const cleaned = removeBrands(preferred, info.brands) || preferred;
  const head = cleaned.split(/\s[-–]\s|[,(/]/)[0].trim();
  return sentenceCase(head || cleaned);
}

/** What the language model is told the database calls the product: the name only, never categories. */
export function productHint(info: ProductInfo, lang: Lang): string {
  const preferred = databaseName(info, lang);
  return removeBrands(preferred, info.brands) || preferred;
}

const FREEZER_CATEGORIES = /frozen|ice-cream|surgel/;
const FRIDGE_CATEGORIES =
  /dairies|dairy|cheese|yogurt|yoghurt|milks|eggs|meats|poultry|fish|seafood|berries|fresh-vegetables|fresh-fruits|salads|tofu|butters|creams|refrigerated|chilled|fresh-pasta|hummus|spreads-cheese|deli/;

/** Where the product is kept, from its database categories, falling back to its name. */
export function productLocation(info: ProductInfo, name: string): Loc {
  const tags = info.categories.join(' ');
  if (FREEZER_CATEGORIES.test(tags)) return 'freezer';
  if (FRIDGE_CATEGORIES.test(tags)) return 'fridge';
  return guessLocation(name);
}
