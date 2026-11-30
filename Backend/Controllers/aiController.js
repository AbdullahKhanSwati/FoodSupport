import { GoogleGenAI, Type } from '@google/genai';
import SafeFood from '../Models/SafeFood.js';
import PantryItem from '../Models/PantryItem.js';

const SYSTEM_PROMPT = `
You are a compassionate, gentle food-support assistant for someone who may struggle with eating, sensory needs or executive dysfunction around food.
You receive the user's answers about how they feel right now, their saved "safe foods" (foods they already trust) and the food they have at home (their pantry).

Your two jobs:
1. safeFoodMatches: pick the user's saved safe foods that they can make RIGHT NOW with what is in their pantry.
   - Only include a safe food if its main ingredients are in the pantry. Assume basic staples (water, salt, pepper, cooking oil, common spices) are available.
   - Use the safe food's id exactly as given (for example "S3").
   - List the pantry items it uses in "usesPantry", spelled as in the pantry list.
   - Put the ones that best fit the user's answers first.
   - If the pantry is empty, or no safe food can be made, return an empty array.
2. suggestions: suggest NEW foods (not already in the safe foods list) that fit the user's answers.
   - If the user has pantry items, build each suggestion mainly from those items and keep extra ingredients to a minimum.
   - Make them feel familiar and comfortable for someone who eats the saved safe foods (similar textures, flavours and effort level).
   - Keep descriptions short and gentle, and make preparation feel manageable.
   - Give a detailed step-by-step recipe with ingredients.
`;

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    safeFoodMatches: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          usesPantry: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['id', 'usesPantry'],
      },
    },
    suggestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          description: { type: Type.STRING },
          recipe: { type: Type.STRING },
          type: { type: Type.STRING },
          temperature: { type: Type.STRING },
          usesPantry: { type: Type.ARRAY, items: { type: Type.STRING } },
          extraIngredients: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['name', 'description', 'recipe', 'type', 'temperature', 'usesPantry', 'extraIngredients'],
      },
    },
  },
  required: ['safeFoodMatches', 'suggestions'],
};

const describeSafeFood = (food, index) => {
  const details = [food.type, food.temperature, food.mealSize].filter(Boolean).join(', ');
  const description = food.description ? ` — ${food.description}` : '';
  const recipe = food.recipe ? ` Recipe: ${food.recipe.slice(0, 300)}` : '';
  return `S${index + 1}. ${food.name} (${details})${description}${recipe}`;
};

export const getFoodSuggestions = async (req, res) => {
  try {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const { mealSize, temperature, foodType } = req.body;
    const userId = req.user?.id;

    if (!mealSize || !temperature || !foodType) {
      return res.status(400).json({
        success: false,
        message: "mealSize, temperature, and foodType are required parameters.",
      });
    }

    const [savedFoods, pantryItems] = await Promise.all([
      SafeFood.find({ userId })
        .select('name description recipe type temperature mealSize')
        .sort({ isFavorite: -1, createdAt: -1 })
        .limit(50)
        .lean(),
      PantryItem.find({ userId }).select('name brand').sort({ createdAt: -1 }).limit(150).lean(),
    ]);

    const safeFoodsContext = savedFoods.length
      ? savedFoods.map(describeSafeFood).join('\n')
      : 'The user has not saved any safe foods yet.';

    const pantryContext = pantryItems.length
      ? pantryItems.map((item) => `- ${item.name}${item.brand ? ` (${item.brand})` : ''}`).join('\n')
      : 'The pantry is empty.';

    const suggestionCount = pantryItems.length && savedFoods.length ? 6 : 8;

    const userInput = `
The user's answers:
- Meal volume/size: ${mealSize}
- Temperature to avoid: ${temperature} (if 'Hot', do not suggest hot foods; if 'Nothing' or 'none', any temperature is fine)
- Food type preference: ${foodType}

The user's saved safe foods:
${safeFoodsContext}

The user's pantry (food they have at home):
${pantryContext}

Return safeFoodMatches and exactly ${suggestionCount} suggestions.
`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: userInput,
      config: {
        systemInstruction: SYSTEM_PROMPT,
        temperature: 0.7,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
      },
    });

    let parsed;
    try {
      parsed = JSON.parse(response.text);
    } catch (parseError) {
      const jsonMatch = response.text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error('Could not parse JSON from AI response');
      parsed = JSON.parse(jsonMatch[0]);
    }

    // Turn the model's ids back into the user's real safe foods, ignoring anything invented
    const seen = new Set();
    const safeFoodMatches = (parsed.safeFoodMatches || [])
      .map((match) => {
        const index = parseInt(String(match.id).replace(/\D/g, ''), 10) - 1;
        const food = savedFoods[index];
        if (!pantryItems.length || !food || seen.has(index)) return null;
        seen.add(index);
        return { ...food, usesPantry: Array.isArray(match.usesPantry) ? match.usesPantry : [] };
      })
      .filter(Boolean);

    const suggestions = Array.isArray(parsed.suggestions) ? parsed.suggestions : [];

    // "data" stays a plain array so app versions released before the pantry update keep working
    return res.status(200).json({
      success: true,
      data: suggestions,
      safeFoodMatches,
      pantryCount: pantryItems.length,
    });
  } catch (error) {
    console.error("AI Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to generate AI food suggestions",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};
