// Photos of the Health dishes, in public/landing/health (kitchen prep-line shots, resized to WebP). Matched by dish name
// in code until dishes carry their own image in the catalogue. A dish missing here shows its colour card instead.
const PHOTO_OF: Record<string, string> = {
  "Chicken Shawarma Bowl": "chicken-shawarma-bowl",
  "Chicken Souvlaki Bowl": "chicken-souvlaki-bowl",
  "Butter Chicken Mac and Cheese": "butter-chicken-mac",
  "French Onion Beef Mac and Cheese": "french-onion-beef-mac",
  "Cajun Cowboy Steak Bites": "cajun-cowboy-steak-bites",
  "Tuscan Salmon Pasta": "tuscan-salmon-pasta",
  "Chipotle Shrimp Power Bowl": "chipotle-shrimp-power-bowl",
  "3-Cheese Orzo and Cajun Shrimp": "three-cheese-orzo-cajun-shrimp",
  "Korean Beef and Kimchi Bowl": "korean-beef-kimchi-bowl",
  "Smoky Chipotle Beef Bowl": "smoky-chipotle-beef-bowl",
  "Truffle Mushroom Orzo and Garlic Shrimp": "truffle-mushroom-orzo-garlic-shrimp",
  "Smoky BBQ Chicken Mac and Cheese": "bbq-chicken-mac",
  "Korean Chili Chicken Bowl": "korean-chili-chicken",
  "Calabrian Chili Chicken Rigatoni": "calabrian-chicken-rigatoni",
  "Black Garlic Steak Bites": "black-garlic-steak-bites",
  "Rasta Pasta Cajun Salmon": "rasta-pasta-cajun-salmon",
  "Tuscan Gnocchi with Grilled Shrimp": "tuscan-gnocchi-shrimp",
};

const src = (slug: string) => `/landing/health/${slug}.webp`;

export function dishPhoto(name: string): string | null {
  const slug = PHOTO_OF[name];
  return slug ? src(slug) : null;
}

/** Owner's rule: beef and steak never lead. They stay on the menu, behind the chicken, fish and shrimp dishes. */
export const isRedMeat = (name: string) => /beef|steak/i.test(name);

/** The hero wall, column by column. Chicken, salmon and shrimp only. */
export const HERO_WALL: { src: string; alt: string }[][] = [
  [["chicken-shawarma-bowl", "Chicken shawarma bowls"], ["tuscan-salmon-pasta", "Tuscan salmon pasta"], ["bbq-chicken-mac", "Smoky BBQ chicken mac and cheese"]],
  [["truffle-mushroom-orzo-garlic-shrimp", "Truffle mushroom orzo with garlic shrimp"], ["korean-chili-chicken", "Korean chili chicken bowl"], ["mediterranean-salmon", "Salmon with herbs and lemon"]],
  [["chicken-souvlaki-bowl", "Chicken souvlaki bowls"], ["rasta-pasta-cajun-salmon", "Rasta pasta with Cajun salmon"], ["chipotle-shrimp-power-bowl", "Chipotle shrimp power bowls"]],
  [["calabrian-chicken-rigatoni", "Calabrian chili chicken rigatoni"], ["three-cheese-orzo-cajun-shrimp", "Three-cheese orzo with Cajun shrimp"], ["korean-chili-chicken-b", "Korean chili chicken"]],
  [["butter-chicken-mac", "Butter chicken mac and cheese"], ["tuscan-gnocchi-shrimp", "Tuscan gnocchi with shrimp"], ["chicken-shawarma-bowl-b", "Chicken shawarma bowls on the prep line"]],
].map((col) => col.map(([slug, alt]) => ({ src: src(slug!), alt: alt! })));
