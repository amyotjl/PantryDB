import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanCaption, looksLikeRecipe, pointsElsewhere } from '../src/recipe/caption';
import { ingredientHeading, parseIngredientLine } from '../src/recipe/ingredient';
import { readRecipeAnswer } from '../src/recipe/recipePrompt';

const POSTS = join(__dirname, '..', 'scripts', 'prompts', 'recipe', 'posts');
const post = (name: string) => cleanCaption(readFileSync(join(POSTS, name), 'utf8'));

function one(line: string) {
  const parsed = parseIngredientLine(line);
  expect(parsed).toHaveLength(1);
  const { quantity, quantityMax, unit, name, note } = parsed[0];
  return { quantity, quantityMax, unit, name, note };
}

describe('parseIngredientLine', () => {
  it.each([
    ['400g spaghetti', 400, null, 'g', 'spaghetti', ''],
    ['1/2 cup freshly grated Parmigiano Reggiano', 0.5, null, 'cup', 'freshly grated Parmigiano Reggiano', ''],
    ['4 cloves garlic, minced', 4, null, 'clove', 'garlic', 'minced'],
    ['2-3 cloves garlic', 2, 3, 'clove', 'garlic', ''],
    ['¼ cup water', 0.25, null, 'cup', 'water', ''],
    ['1½ cups milk', 1.5, null, 'cup', 'milk', ''],
    ['1 cup (240 ml) heavy cream', 1, null, 'cup', 'heavy cream', '240 ml'],
    ['2 large eggs', 2, null, '', 'large eggs', ''],
    ['fresh basil for garnish', null, null, '', 'fresh basil', 'for garnish'],
    ['Zest + juice of 1 lemon', 1, null, '', 'lemon', 'Zest + juice'],
    ['2 tasses de farine tout usage', 2, null, 'cup', 'farine tout usage', ''],
    ['3/4 tasse de sucre', 0.75, null, 'cup', 'sucre', ''],
    ['2 c. à thé de poudre à pâte', 2, null, 'tsp', 'poudre à pâte', ''],
    ["2 c. à soupe d'huile d'olive", 2, null, 'tbsp', "huile d'olive", ''],
    ["3 gousses d'ail", 3, null, 'clove', 'ail', ''],
    ['1 l de bouillon de légumes', 1, null, 'l', 'bouillon de légumes', ''],
    ['1 boîte (398 ml) de lait de coco', 1, null, 'can', 'lait de coco', '398 ml'],
    [
      '1 1/2 tasse de bleuets frais (ou congelés, pas besoin de les décongeler!)',
      1.5, null, 'cup', 'bleuets frais', 'ou congelés, pas besoin de les décongeler!',
    ],
  ])('%s', (line, quantity, quantityMax, unit, name, note) => {
    expect(one(line)).toEqual({ quantity, quantityMax, unit, name, note });
  });

  it('gives one ingredient per name for "each"', () => {
    const parsed = parseIngredientLine('1/2 tsp each garlic powder and white pepper');
    expect(parsed.map((p) => [p.quantity, p.unit, p.name])).toEqual([
      [0.5, 'tsp', 'garlic powder'],
      [0.5, 'tsp', 'white pepper'],
    ]);
  });

  it.each([
    ['1 tsp salt & pepper', 1, 'tsp', 'salt', 'pepper', ''],
    ['salt & pepper to taste', null, '', 'salt', 'pepper', 'to taste'],
    ['Salt and freshly ground black pepper', null, '', 'Salt', 'freshly ground black pepper', ''],
    ['Sel et poivre au goût', null, '', 'Sel', 'poivre', 'au goût'],
    ['1 c. à thé de sel et poivre', 1, 'tsp', 'sel', 'poivre', ''],
  ])('splits "%s" into salt and pepper', (line, quantity, unit, salt, pepper, note) => {
    expect(parseIngredientLine(line).map((p) => [p.quantity, p.unit, p.name, p.note])).toEqual([
      [quantity, unit, salt, note],
      [quantity, unit, pepper, note],
    ]);
  });

  it('leaves other "and" names whole', () => {
    expect(one('1 cup mac and cheese').name).toBe('mac and cheese');
    expect(one('1 cup half & half').name).toBe('half & half');
  });
});

describe('ingredientHeading', () => {
  it('reads headings and leaves ingredients alone', () => {
    expect(ingredientHeading('For the sauce:')).toBe('For the sauce');
    expect(ingredientHeading('Sauce :')).toBe('Sauce');
    expect(ingredientHeading('Pour la garniture')).toBe('Pour la garniture');
    expect(ingredientHeading('2 tbsp soy sauce')).toBeNull();
    expect(ingredientHeading('Sel et poivre au goût')).toBeNull();
  });
});

describe('cleanCaption', () => {
  it('drops hashtags, mentions and decoration, and keeps list structure', () => {
    const cleaned = cleanCaption('Pasta night 🍝\n🔸 400g spaghetti\n🔸 ¼ cup water\n1️⃣ Boil.\nFollow @cook.daily #pasta #dinner');
    expect(cleaned).toBe('Pasta night\n- 400g spaghetti\n- ¼ cup water\n1. Boil.\nFollow');
  });
});

describe('looksLikeRecipe and pointsElsewhere', () => {
  it('asks the model only when the caption has amounts', () => {
    expect(looksLikeRecipe(post('01-pasta-en.txt'))).toBe(true);
    expect(looksLikeRecipe(post('02-muffins-fr.txt'))).toBe(true);
    expect(looksLikeRecipe(post('03-stirfry-en.txt'))).toBe(true);
    expect(looksLikeRecipe(post('04-no-recipe-en.txt'))).toBe(false);
  });

  it('notices a caption that sends the reader elsewhere', () => {
    expect(pointsElsewhere(post('04-no-recipe-en.txt'))).toBe(true);
  });
});

describe('readRecipeAnswer', () => {
  const caption = post('01-pasta-en.txt');

  it('keeps copied lines, flags changed ones and drops invented ones', () => {
    const answer = JSON.stringify({
      is_recipe: true,
      title: 'Creamiest one-pot lemon garlic pasta 🍋',
      servings: 4,
      prep_minutes: 5,
      cook_minutes: 520,
      ingredients: [
        '400g spaghetti',
        '1 cup freshly grated Parmigiano Reggiano', // the caption says 1/2 cup
        '2 cups white sugar', // not in the caption
        'salt & pepper to taste',
      ],
      steps: ['1. Cook the spaghetti in salted water until al dente.', 'Serve with garlic bread and wine.'],
    });
    const r = readRecipeAnswer(answer, caption);
    expect(r.title).toBe('Creamiest one-pot lemon garlic pasta');
    expect(r.servings).toBe(4);
    expect(r.prepMinutes).toBe(5);
    expect(r.cookMinutes).toBeNull();
    expect(r.ingredients.map((i) => [i.name, i.needsCheck])).toEqual([
      ['spaghetti', false],
      ['freshly grated Parmigiano Reggiano', true],
      ['salt', false],
      ['pepper', false],
    ]);
    expect(r.steps).toEqual([{ text: 'Cook the spaghetti in salted water until al dente.', needsCheck: false }]);
    expect(r.dropped).toEqual(['2 cups white sugar', 'Serve with garlic bread and wine.']);
    expect(r.empty).toBe(false);
  });

  it('puts ingredients under their heading', () => {
    const stirfry = post('03-stirfry-en.txt');
    const answer = JSON.stringify({
      is_recipe: true,
      title: 'Ginger beef stir fry',
      servings: 4,
      prep_minutes: null,
      cook_minutes: null,
      ingredients: ['Ingredients:', 'Sauce:', '3 tbsp soy sauce', '1 tbsp honey'],
      steps: [],
    });
    const r = readRecipeAnswer(answer, stirfry);
    expect(r.ingredients.map((i) => [i.section, i.name])).toEqual([
      ['Sauce', 'soy sauce'],
      ['Sauce', 'honey'],
    ]);
  });

  it('throws on an answer cut off before the end', () => {
    expect(() => readRecipeAnswer('{"is_recipe":true,"ingredients":["1/2', caption)).toThrow();
  });
});
