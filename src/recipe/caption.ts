// Tidies an Instagram caption before it is read: the parts that carry no recipe
// (hashtags, mentions, links, decorative emoji) cost the model time and attention.
import type { Lang } from '../extract/heuristics';

/** Instagram allows 2,200 characters; pasted text can be longer, and the model's context is not. */
export const MAX_CAPTION_CHARS = 3000;

const KEYCAP = /(\d)️?⃣/g; // 1️⃣ -> 1.
const PICTOGRAPH = /\p{Extended_Pictographic}/u;
const PICTOGRAPHS = /[\p{Extended_Pictographic}️‍]/gu;
const STARTS_WITH_AMOUNT = /^[\d½⅓⅔¼¾⅕⅙⅛⅜⅝⅞]/;
const LEADING_BULLET =/^(?:[-–—•·▪▫◦●○*✓✔→>]+|\p{Extended_Pictographic}[\p{Extended_Pictographic}️‍\s]*)\s*/u;

export function stripEmoji(text: string): string {
  return text.replace(PICTOGRAPHS, '').replace(/\s{2,}/g, ' ').trim();
}

/**
 * Removes hashtags, @mentions and links, turns emoji numbers into "1." and
 * emoji or symbol bullets into "- ", and drops the emoji left in the text.
 */
export function cleanCaption(caption: string): string {
  const lines = caption
    .replace(/\r\n?/g, '\n')
    .replace(/⁄/g, '/') // fraction slash
    .replace(KEYCAP, '$1.')
    .split('\n')
    .map((raw) => {
      let line = raw
        .replace(/https?:\/\/\S+|www\.\S+/gi, '')
        .replace(/(^|\s)#[\p{L}\p{N}_]+/gu, '$1')
        .replace(/(^|\s)@[\w.]+/g, '$1')
        .trim();
      const bullet = LEADING_BULLET.exec(line);
      if (bullet && bullet[0].length < line.length) {
        const wasEmoji = PICTOGRAPH.test(bullet[0]);
        // "🧄 3 cloves garlic" is a list item; "🍋 Lemon pasta" at the top is decoration.
        line = (wasEmoji && !STARTS_WITH_AMOUNT.test(line.slice(bullet[0].length)) ? '' : '- ') + line.slice(bullet[0].length);
      }
      return stripEmoji(line).replace(/[ \t]+/g, ' ');
    });

  const out: string[] = [];
  for (const line of lines) {
    if (!line && (!out.length || !out[out.length - 1])) continue; // one blank line at most
    out.push(line);
  }
  while (out.length && !out[out.length - 1]) out.pop();
  return out.join('\n').slice(0, MAX_CAPTION_CHARS);
}

const FR_WORDS = /\b(de|du|des|le|la|les|et|avec|dans|pour|tasses?|c\. à|cuill[eè]res?|ajouter|m[eé]langer|cuire|four|sel|sucre|farine|beurre|oeufs?|œufs?)\b/gi;
const EN_WORDS = /\b(the|of|and|with|in|for|cups?|tbsp|tsp|add|mix|cook|bake|oven|salt|sugar|flour|butter|eggs?)\b/gi;

/** French or English, from common recipe words. Ties go to French. */
export function captionLanguage(caption: string): Lang {
  const fr = (caption.match(FR_WORDS) || []).length;
  const en = (caption.match(EN_WORDS) || []).length;
  return en > fr ? 'en' : 'fr';
}

const ELSEWHERE = [
  /link in (?:my |the )?bio/i,
  /recipe (?:is )?(?:on|at) (?:my|the) (?:blog|website|site)/i,
  /full recipe (?:on|at|in|below in the comments)/i,
  /comment ["“'‘]?[\w\s]{1,20}["”'’]? (?:below |and |for |to get )/i,
  /lien dans (?:ma |la )?bio/i,
  /recette (?:compl[eè]te )?(?:sur|dans) (?:mon|le) (?:blogue|blog|site)/i,
  /commente(?:z)? ["“'‘«]?\s?[\w\s]{1,20}\s?["”'’»]?/i,
];

const AMOUNT = String.raw`(?:\d+(?:[.,/]\d+)?|[½⅓⅔¼¾])`;
const MEASURE = new RegExp(
  String.raw`${AMOUNT}\s*(?:(?:g|kg|ml|cl|l|oz|lbs?|cups?|tasses?|tbsp|tsp|cloves?|gousses?|pinch|pinc[ée]es?)(?![a-z])|c\.\s?(?:à|a)\s|cuill)`,
  'gi',
);
const AMOUNT_LINE = new RegExp(String.raw`^\s*(?:-\s*)?${AMOUNT}`, 'gm');
const RECIPE_WORDS = /ingr[ée]dients|instructions|directions|method\s*:|pr[ée]paration\s*:|[ée]tapes\s*:|how to\s*:?\s*$/im;

/**
 * True when the caption has what a recipe needs: several measured amounts or
 * lines starting with a quantity. Without them the model makes a recipe up, so
 * it is not asked.
 */
export function looksLikeRecipe(caption: string): boolean {
  const measures = (caption.match(MEASURE) || []).length;
  const amountLines = (caption.match(AMOUNT_LINE) || []).length;
  return measures >= 2 || amountLines >= 3 || (RECIPE_WORDS.test(caption) && measures + amountLines >= 1);
}

/** True when the caption sends the reader somewhere else (link in bio, comment a word to get a DM). */
export function pointsElsewhere(caption: string): boolean {
  return ELSEWHERE.some((re) => re.test(caption));
}
