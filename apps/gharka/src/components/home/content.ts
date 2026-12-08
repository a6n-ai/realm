// Every business claim on the home page, copied from the Figma design (v1 - Light).
// The owner confirmed the prices and claims (2026-12-08).
// shortcut: prices are hard-coded, read them from the admin plan list once it exists.

export const FROM_PRICE = 68;
export const MEALS = "Five meals a day";
export const LEDE = "Home-style Indian meal plans, cooked fresh every morning and delivered across Dubai and the UAE.";
export const KITCHEN =
  "Dal tempered in ghee. Phulkas off the tawa. Fish curry the way it is made in the South. No beef, no pork, and a Vegetarian plan that is vegetarian all the way through: dairy yes, egg and meat never.";

export const STATS = [
  { value: "336", label: "dishes on the menu" },
  { value: "14 days", label: "before a dish repeats" },
  { value: "5 meals", label: "a day, with 4 choices at each" },
  { value: "0", label: "beef or pork, ever" },
];

export const PLANS = [
  { name: "Balanced", blurb: "Everyday Indian eating, veg and non-veg. 2,100 kcal a day.", price: 79 },
  { name: "Vegetarian", blurb: "Pure vegetarian. Dairy yes, egg and meat never. 2,000 kcal a day.", price: 68 },
  { name: "Weight Loss", blurb: "A real deficit that still eats like Indian food. 1,500 kcal a day.", price: 71 },
  { name: "Muscle Gain", blurb: "Carb-forward and protein-heavy. 2,800 kcal a day.", price: 104 },
];

export const STEPS = [
  { title: "Build your plan", body: "Plan, portion, meals, duration and start date. About a minute." },
  { title: "We cook every morning", body: "Home recipes from North and South India, cooked fresh the same day." },
  { title: "It’s at your door", body: "Delivered across Dubai and the UAE." },
];

export const DISHES = [
  { name: "Idli with Sambar & Chutney", meal: "Breakfast · South Indian", veg: true, kcal: 467, protein: 29 },
  { name: "Dal Tadka with Jeera Rice", meal: "Lunch · North Indian", veg: true, kcal: 619, protein: 38 },
  { name: "Fish Curry with Rice", meal: "Lunch · South Indian", veg: false, kcal: 606, protein: 38 },
  { name: "Palak Paneer", meal: "Dinner · North Indian", veg: true, kcal: 566, protein: 37 },
];
