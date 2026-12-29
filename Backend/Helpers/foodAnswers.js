// Turns the food-suggestion answers into prompt text, and checks AI output against the user's allergies.

export const SECTIONS = ['mealSize', 'temperature', 'texture', 'taste', 'foodType'];

const MAX_CHOICES = 20;
const MAX_CHOICE_LENGTH = 40;

const cleanList = (values) =>
  values
    .filter((value) => typeof value === 'string')
    .map((value) => value.trim().slice(0, MAX_CHOICE_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_CHOICES);

// Each answer is { status: 'selected' | 'unsure' | 'skipped', values: [...] }.
// Older app versions send plain strings such as mealSize: 'small' or foodType: 'unsure'.
const normalizeAnswer = (raw) => {
  if (typeof raw === 'string') {
    const value = raw.trim().toLowerCase();
    if (!value || value === 'none' || value === 'nothing') return { status: 'skipped', values: [] };
    if (value === 'unsure') return { status: 'unsure', values: [] };
    return { status: 'selected', values: [raw.trim().slice(0, MAX_CHOICE_LENGTH)] };
  }
  if (raw && typeof raw === 'object') {
    if (raw.status === 'unsure') return { status: 'unsure', values: [] };
    const values = Array.isArray(raw.values) ? cleanList(raw.values) : [];
    if (raw.status === 'selected' && values.length) return { status: 'selected', values };
  }
  return { status: 'skipped', values: [] };
};

// Supports the new { answers: {...} } body and the old { mealSize, temperature, foodType } body
export const normalizeAnswers = (body = {}) => {
  const source = body.answers && typeof body.answers === 'object' ? body.answers : body;
  const answers = {};
  for (const section of SECTIONS) answers[section] = normalizeAnswer(source[section]);
  return answers;
};

const PROMPT_LINES = {
  mealSize: {
    label: 'Portion size they can manage',
    selected: (list) => list,
    unsure: 'Not sure. Keep portions small and easy to add to.',
  },
  temperature: {
    label: 'Temperatures to AVOID',
    selected: (list) => `${list}. Do not suggest foods served at these temperatures.`,
    unsure: 'Not sure. Prefer foods that are fine at more than one temperature.',
  },
  texture: {
    label: 'Textures that feel good right now',
    selected: (list) => `${list}. Prefer foods with these textures.`,
    unsure: 'Not sure. Prefer gentle, predictable textures.',
  },
  taste: {
    label: 'Tastes they feel like',
    selected: (list) => `${list}. Prefer foods with these tastes.`,
    unsure: 'Not sure. Prefer mild, familiar flavours.',
  },
  foodType: {
    label: 'Type of food that feels manageable',
    selected: (list) => list,
    unsure: 'Not sure. Any type is fine; keep it low-effort.',
  },
};

export const describeAnswers = (answers) =>
  SECTIONS.map((section) => {
    const { label, selected, unsure } = PROMPT_LINES[section];
    const answer = answers[section];
    if (answer.status === 'selected') return `- ${label}: ${selected(answer.values.join(', '))}`;
    if (answer.status === 'unsure') return `- ${label}: ${unsure}`;
    return `- ${label}: Skipped. No preference, do not consider this.`;
  }).join('\n');

// Common names for allergens, so "Milk" also catches cheese, butter, yogurt and so on.
// A false match only hides a suggestion; a missed match could harm someone, so this errs wide.
const ALLERGEN_WORDS = {
  peanut: ['peanut', 'groundnut', 'satay'],
  peanuts: ['peanut', 'groundnut', 'satay'],
  'tree nuts': ['almond', 'cashew', 'walnut', 'pecan', 'hazelnut', 'pistachio', 'macadamia', 'brazil nut', 'pine nut', 'praline', 'marzipan', 'nutella', 'tree nut'],
  nuts: ['nut', 'peanut', 'almond', 'cashew', 'walnut', 'pecan', 'hazelnut', 'pistachio', 'macadamia', 'praline', 'marzipan', 'nutella'],
  milk: ['milk', 'dairy', 'cheese', 'butter', 'cream', 'yogurt', 'yoghurt', 'whey', 'casein', 'ghee', 'custard', 'lactose', 'paneer', 'mozzarella', 'cheddar', 'parmesan'],
  dairy: ['milk', 'dairy', 'cheese', 'butter', 'cream', 'yogurt', 'yoghurt', 'whey', 'casein', 'ghee', 'custard', 'lactose', 'paneer', 'mozzarella', 'cheddar', 'parmesan'],
  egg: ['egg', 'mayonnaise', 'mayo', 'meringue', 'omelette', 'omelet', 'custard'],
  eggs: ['egg', 'mayonnaise', 'mayo', 'meringue', 'omelette', 'omelet', 'custard'],
  fish: ['fish', 'salmon', 'tuna', 'cod', 'haddock', 'sardine', 'anchovy', 'mackerel', 'trout', 'tilapia', 'pollock'],
  shellfish: ['shellfish', 'shrimp', 'prawn', 'crab', 'lobster', 'crayfish', 'scallop', 'mussel', 'clam', 'oyster', 'squid', 'calamari'],
  wheat: ['wheat', 'flour', 'bread', 'pasta', 'noodle', 'couscous', 'semolina', 'cracker', 'biscuit', 'toast', 'tortilla', 'cereal', 'pizza', 'pancake', 'cake', 'toastie', 'sandwich', 'bagel', 'muffin', 'cookie', 'croissant', 'pastry', 'pastries', 'pie', 'dumpling', 'waffle', 'crumpet', 'pretzel', 'breadcrumb', 'bun', 'wrap', 'pita', 'naan', 'chapati', 'roti', 'spaghetti', 'macaroni', 'lasagne', 'lasagna'],
  gluten: ['gluten', 'wheat', 'flour', 'bread', 'pasta', 'noodle', 'couscous', 'semolina', 'barley', 'rye', 'cracker', 'biscuit', 'toast', 'tortilla', 'cereal', 'pizza', 'pancake', 'cake', 'toastie', 'sandwich', 'bagel', 'muffin', 'cookie', 'croissant', 'pastry', 'pastries', 'pie', 'dumpling', 'waffle', 'crumpet', 'pretzel', 'breadcrumb', 'bun', 'wrap', 'pita', 'naan', 'chapati', 'roti', 'spaghetti', 'macaroni', 'lasagne', 'lasagna'],
  'wheat / gluten': ['gluten', 'wheat', 'flour', 'bread', 'pasta', 'noodle', 'couscous', 'semolina', 'barley', 'rye', 'cracker', 'biscuit', 'toast', 'tortilla', 'cereal', 'pizza', 'pancake', 'cake', 'toastie', 'sandwich', 'bagel', 'muffin', 'cookie', 'croissant', 'pastry', 'pastries', 'pie', 'dumpling', 'waffle', 'crumpet', 'pretzel', 'breadcrumb', 'bun', 'wrap', 'pita', 'naan', 'chapati', 'roti', 'spaghetti', 'macaroni', 'lasagne', 'lasagna'],
  soy: ['soy', 'soya', 'tofu', 'edamame', 'miso', 'tempeh'],
  sesame: ['sesame', 'tahini', 'hummus', 'houmous'],
  mustard: ['mustard'],
  celery: ['celery', 'celeriac'],
  lupin: ['lupin', 'lupine'],
  sulphites: ['sulphite', 'sulfite'],
  molluscs: ['mollusc', 'mussel', 'clam', 'oyster', 'squid', 'calamari', 'octopus', 'snail', 'scallop'],
};

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Builds one case-insensitive matcher per allergy, matching whole words and simple plurals
export const buildAllergyMatchers = (allergies = []) =>
  allergies
    .filter((allergy) => typeof allergy === 'string' && allergy.trim())
    .map((allergy) => {
      const key = allergy.trim().toLowerCase();
      const words = new Set([key, ...(ALLERGEN_WORDS[key] || [])]);
      const pattern = [...words].map((word) => `${escapeRegExp(word)}(?:s|es)?`).join('|');
      return { allergy: allergy.trim(), regex: new RegExp(`\\b(?:${pattern})\\b`, 'i') };
    });

// Returns the allergies a piece of food appears to contain, using all of its text fields
export const findAllergens = (food, matchers) => {
  const text = [
    food?.name,
    food?.description,
    food?.recipe,
    ...(Array.isArray(food?.usesPantry) ? food.usesPantry : []),
    ...(Array.isArray(food?.extraIngredients) ? food.extraIngredients : []),
  ]
    .filter((part) => typeof part === 'string')
    .join(' \n ');
  return matchers.filter(({ regex }) => regex.test(text)).map(({ allergy }) => allergy);
};
