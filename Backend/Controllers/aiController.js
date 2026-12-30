import { GoogleGenAI, Type } from '@google/genai';
import SafeFood from '../Models/SafeFood.js';
import PantryItem from '../Models/PantryItem.js';
import User from '../Models/User.js';
import { normalizeAnswers, describeAnswers, buildAllergyMatchers, findAllergens } from '../Helpers/foodAnswers.js';

const SYSTEM_PROMPT = `
You are a compassionate, gentle food-support assistant for someone who may struggle with eating, sensory needs or executive dysfunction around food.
You receive the user's answers about how they feel right now, their food allergies, their saved "safe foods" (foods they already trust) and the food they have at home (their pantry).

FOOD ALLERGIES ARE THE MOST IMPORTANT RULE.
- Never suggest a food that contains any of the user's allergens, in any form (for example a milk allergy rules out cheese, butter, cream and yogurt).
- Never use an allergen as an ingredient, garnish, topping, oil or optional extra, even if it is in the pantry.
- Do not include a safe food in safeFoodMatches if it contains an allergen.
- If you are not sure whether a food is free of an allergen, leave it out.

Each answer may be a choice, "Not sure" (choose gently for them) or "Skipped" (ignore that question).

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

// Google retired gemini-2.5-flash on Dec 1, 2026. GEMINI_MODEL in Vercel can override the first choice.
const MODELS = [...new Set([process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite', 'gemini-3.6-flash'])];
const BUSY_STATUSES = new Set([429, 500, 503, 504]);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Tries each model twice when Google is busy, then moves on to the next model
export const generateWithFallback = async (ai, request) => {
  let lastError;
  for (const model of MODELS) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        return await ai.models.generateContent({ ...request, model });
      } catch (error) {
        lastError = error;
        const status = Number(error?.status);
        console.error(`AI model ${model} attempt ${attempt} failed with status ${status || 'unknown'}`);
        if (status === 404) break; // model not available: go straight to the next one
        if (!BUSY_STATUSES.has(status)) throw error;
        if (attempt === 1) await wait(1500);
      }
    }
  }
  throw lastError;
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
    const userId = req.user?.id;
    // Every question can be answered, marked unsure or skipped, so nothing is required here
    const answers = normalizeAnswers(req.body);

    const [user, savedFoods, pantryItems] = await Promise.all([
      User.findById(userId).select('allergies').lean(),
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

    const allergies = Array.isArray(user?.allergies) ? user.allergies : [];
    const allergyMatchers = buildAllergyMatchers(allergies);
    const allergyContext = allergies.length
      ? `${allergies.join(', ')}. Nothing you return may contain these.`
      : 'None listed.';

    const suggestionCount = pantryItems.length && savedFoods.length ? 6 : 8;

    const userInput = `
The user's food allergies: ${allergyContext}

The user's answers:
${describeAnswers(answers)}

The user's saved safe foods:
${safeFoodsContext}

The user's pantry (food they have at home):
${pantryContext}

Return safeFoodMatches and exactly ${suggestionCount} suggestions.
`;

    const response = await generateWithFallback(ai, {
      contents: userInput,
      config: {
        systemInstruction: SYSTEM_PROMPT,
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
      .filter(Boolean)
      // Second check on top of the prompt: hide anything that mentions an allergen
      .filter((food) => findAllergens(food, allergyMatchers).length === 0);

    const suggestions = (Array.isArray(parsed.suggestions) ? parsed.suggestions : [])
      .filter((food) => findAllergens(food, allergyMatchers).length === 0);

    // "data" stays a plain array so app versions released before the pantry update keep working
    return res.status(200).json({
      success: true,
      data: suggestions,
      safeFoodMatches,
      pantryCount: pantryItems.length,
      allergies,
    });
  } catch (error) {
    console.error("AI Error:", error);
    if (BUSY_STATUSES.has(Number(error?.status))) {
      return res.status(503).json({
        success: false,
        message: "The food idea service is very busy right now. Please try again in a minute.",
      });
    }
    return res.status(500).json({
      success: false,
      message: "Failed to generate AI food suggestions",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
};
