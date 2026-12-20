import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanCaption } from '../src/recipe/caption';
import { isAlwaysAtHand, matchPantry } from '../src/recipe/pantryMatch';
import { recipeFromRules } from '../src/recipe/recipePrompt';
import { captionFromHtml, findInstagramPost } from '../src/recipe/share';

const POSTS = join(__dirname, '..', 'scripts', 'prompts', 'recipe', 'posts');

describe('findInstagramPost', () => {
  it('reads the post link Instagram shares and drops tracking', () => {
    expect(findInstagramPost('https://www.instagram.com/reel/C1ryFG-MX4u/?igsh=MTc4MmM1YmI2Ng==')).toEqual({
      url: 'https://www.instagram.com/reel/C1ryFG-MX4u/',
      extraText: '',
    });
    expect(findInstagramPost('https://instagram.com/p/AbC_12/?utm_source=ig_web_copy_link')?.url).toBe(
      'https://www.instagram.com/p/AbC_12/',
    );
    expect(findInstagramPost('https://www.instagram.com/scaseyfitness/reel/C1ryFG-MX4u/')?.url).toBe(
      'https://www.instagram.com/reel/C1ryFG-MX4u/',
    );
  });

  it('keeps share links whole, and the text that came with the link', () => {
    expect(findInstagramPost('Look at this! https://www.instagram.com/share/Ddg42RbnJ')).toEqual({
      url: 'https://www.instagram.com/share/Ddg42RbnJ',
      extraText: 'Look at this!',
    });
  });

  it('ignores other links', () => {
    expect(findInstagramPost('https://example.com/recipe')).toBeNull();
    expect(findInstagramPost('2 cups flour')).toBeNull();
  });
});

describe('captionFromHtml', () => {
  it('reads the caption from og:description', () => {
    const html = `<html><head>
      <meta property="og:title" content="Sean on Instagram: &quot;Slow cooker cheesy beef rice&quot;" />
      <meta property="og:description" content="1,204 likes, 37 comments - scaseyfitness on January 4, 2024: &quot;Slow cooker cheesy beef rice&#10;&#10;750g lean beef strips&#10;350g rice&quot;" />
    </head></html>`;
    expect(captionFromHtml(html)).toBe('Slow cooker cheesy beef rice\n\n750g lean beef strips\n350g rice');
  });

  it('reads og:title when there is no description, with content before property', () => {
    const html = '<meta content="Chef on Instagram: &#x201C;2 cups flour&#x201D;" property="og:title">';
    expect(captionFromHtml(html)).toBe('2 cups flour');
  });

  it('finds nothing in a login page', () => {
    expect(captionFromHtml('<html><head><meta property="og:description" content="Create an account or log in to Instagram"></head></html>')).toBeNull();
    expect(captionFromHtml('<html><title>Instagram</title></html>')).toBeNull();
  });
});

describe('matchPantry', () => {
  const pantry = [
    { normName: 'beef', level: 2 },
    { normName: 'basmati rice', level: 1 },
    { normName: 'pepper', level: 2 },
    { normName: 'salted butter', level: 0 },
    { normName: 'cheddar cheese', level: 2 },
  ];
  const name = (ingredient: string) => matchPantry(ingredient, pantry)?.normName ?? null;

  it('matches on the words both names share', () => {
    expect(name('lean beef strips')).toBe('beef');
    expect(name('rice')).toBe('basmati rice');
    expect(name('Pepper')).toBe('pepper');
    expect(name('low fat cheese')).toBe('cheddar cheese');
  });

  it('does not match on part of a word or a different product', () => {
    expect(name('salt')).toBeNull();
    expect(name('green bell pepper')).toBe('pepper'); // a pantry "pepper" covers any pepper: shown, not hidden
    expect(matchPantry('pepper', [{ normName: 'green bell pepper', level: 2 }])).toBeNull();
    expect(name('flour')).toBeNull();
  });

  it('knows water is never bought', () => {
    expect(isAlwaysAtHand('Water')).toBe(true);
    expect(isAlwaysAtHand('eau')).toBe(true);
    expect(isAlwaysAtHand('coconut water')).toBe(false);
  });
});

describe('recipeFromRules', () => {
  it('reads quantity lines as ingredients and numbered lines as steps, all to check', () => {
    const caption = cleanCaption(`Slow Cooker Cheesy Beef Rice 🍚
Ingredients:
🥩 750g lean beef strips
🧂 1 tsp salt & pepper
Directions:
1️⃣ Add the beef to the slow cooker.
2️⃣ Cook on Low for 6-8 hours.
Save this! #mealprep`);
    const r = recipeFromRules(caption);
    expect(r.title).toBe('Slow Cooker Cheesy Beef Rice');
    expect(r.ingredients.map((i) => [i.quantity, i.unit, i.name, i.needsCheck])).toEqual([
      [750, 'g', 'lean beef strips', true],
      [1, 'tsp', 'salt', true],
      [1, 'tsp', 'pepper', true],
    ]);
    expect(r.steps.map((s) => s.text)).toEqual(['Add the beef to the slow cooker.', 'Cook on Low for 6-8 hours.']);
    expect(r.empty).toBe(false);
  });

  it('finds the ingredients of the sample posts', () => {
    const muffins = recipeFromRules(cleanCaption(readFileSync(join(POSTS, '02-muffins-fr.txt'), 'utf8')));
    expect(muffins.ingredients.length).toBeGreaterThan(4);
    const none = recipeFromRules(cleanCaption(readFileSync(join(POSTS, '04-no-recipe-en.txt'), 'utf8')));
    expect(none.ingredients).toEqual([]);
  });
});
