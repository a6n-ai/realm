// Every business claim on the public pages, copied from the Figma design (v1 - Light).
// The owner confirmed the prices and claims (2026-12-08).
// shortcut: prices and dishes are hard-coded, read them from the admin plan list and menu once they exist.
import alooParatha from "../../assets/plates/aloo-paratha.webp";
import balanced from "../../assets/plates/balanced.webp";
import balancedSmall from "../../assets/plates/balanced-240.webp";
import chickenCurry from "../../assets/plates/chicken-curry.webp";
import chickenTikka from "../../assets/plates/chicken-tikka.webp";
import dalTadka from "../../assets/plates/dal-tadka.webp";
import dalTadkaSmall from "../../assets/plates/dal-tadka-240.webp";
import eggCurry from "../../assets/plates/egg-curry.webp";
import emptyPlate from "../../assets/plates/empty.webp";
import fishCurry from "../../assets/plates/fish-curry.webp";
import fishCurrySmall from "../../assets/plates/fish-curry-240.webp";
import idli from "../../assets/plates/idli.webp";
import idliSmall from "../../assets/plates/idli-240.webp";
import masalaOats from "../../assets/plates/masala-oats.webp";
import moongDal from "../../assets/plates/moong-dal.webp";
import muscleGain from "../../assets/plates/muscle-gain.webp";
import muscleGainSmall from "../../assets/plates/muscle-gain-240.webp";
import palakPaneer from "../../assets/plates/palak-paneer.webp";
import palakPaneerSmall from "../../assets/plates/palak-paneer-240.webp";
import paneerButterMasala from "../../assets/plates/paneer-butter-masala.webp";
import poha from "../../assets/plates/poha.webp";
import tileBalanced from "../../assets/plates/tile-balanced.webp";
import tileMuscleGain from "../../assets/plates/tile-muscle-gain.webp";
import tileVegetarian from "../../assets/plates/tile-vegetarian.webp";
import tileWeightLoss from "../../assets/plates/tile-weight-loss.webp";
import vegetarian from "../../assets/plates/vegetarian.webp";
import vegetarianSmall from "../../assets/plates/vegetarian-240.webp";
import weightLoss from "../../assets/plates/weight-loss.webp";
import weightLossSmall from "../../assets/plates/weight-loss-240.webp";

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

// prices: recommended AED per day for the Small / Medium / Large portion (Master Meal System workbook).
export const PLANS = [
  { id: "balanced", name: "Balanced", blurb: "Everyday Indian eating, veg and non-veg. 2,100 kcal a day.", price: 79, prices: [79, 90, 102], plate: balanced, small: balancedSmall, tile: tileBalanced },
  { id: "vegetarian", name: "Vegetarian", blurb: "Pure vegetarian. Dairy yes, egg and meat never. 2,000 kcal a day.", price: 68, prices: [68, 77, 87], plate: vegetarian, small: vegetarianSmall, tile: tileVegetarian },
  { id: "weight-loss", name: "Weight Loss", blurb: "A real deficit that still eats like Indian food. 1,500 kcal a day.", price: 71, prices: [71, 82, 91], plate: weightLoss, small: weightLossSmall, tile: tileWeightLoss },
  { id: "muscle-gain", name: "Muscle Gain", blurb: "Carb-forward and protein-heavy. 2,800 kcal a day.", price: 104, prices: [104, 119, 135], plate: muscleGain, small: muscleGainSmall, tile: tileMuscleGain },
] as const;

// The label on the hero thali, which is a vegetarian plate. Keep the kcal in step with the Vegetarian blurb above.
export const HERO_CHIP = { title: "Vegetarian plan", note: "2,000 kcal a day" };

export type PlanId = (typeof PLANS)[number]["id"];

export const STEPS = [
  { title: "Build your plan", body: "Plan, portion, meals, duration and start date. About a minute." },
  { title: "We cook every morning", body: "Home recipes from North and South India, cooked fresh the same day." },
  { title: "It’s at your door", body: "Delivered across Dubai and the UAE." },
];

export type Dish = { name: string; cuisine: string; veg: boolean; kcal: number; protein: number; plate: string; placeholder?: boolean };

const dish = (name: string, cuisine: string, veg: boolean, kcal: number, protein: number, plate: string): Dish => ({ name, cuisine, veg, kcal, protein, plate });
// Mid-morning and evening snacks have no photos yet: the design shows an empty plate, faded.
const snack = (name: string, cuisine: string, kcal: number): Dish => ({ name, cuisine, veg: true, kcal, protein: 13, plate: emptyPlate, placeholder: true });

// Day 1 of the 14-day cycle, Balanced, Medium portion.
export const MENU_DAY: { meal: string; dishes: Dish[]; photosToCome?: boolean }[] = [
  {
    meal: "Breakfast",
    dishes: [
      dish("Idli with Sambar & Chutney", "South Indian", true, 467, 29, idli),
      dish("Poha with Peanuts", "North Indian", true, 463, 28, poha),
      dish("Aloo Paratha with Curd", "North Indian", true, 455, 29, alooParatha),
      dish("Masala Oats with Vegetables", "Pan-Indian", true, 460, 28, masalaOats),
    ],
  },
  {
    meal: "Mid-morning",
    photosToCome: true,
    dishes: [snack("Mango Lassi", "North Indian", 230), snack("Roasted Makhana with Nuts", "North Indian", 232), snack("Sprouts Chaat", "North Indian", 233), snack("Banana Date Shake", "Pan-Indian", 225)],
  },
  {
    meal: "Lunch",
    dishes: [
      dish("Dal Tadka with Jeera Rice", "North Indian", true, 619, 38, dalTadka),
      dish("Paneer Butter Masala", "North Indian", true, 612, 38, paneerButterMasala),
      dish("Chicken Curry with Rice", "North Indian", false, 613, 39, chickenCurry),
      dish("Fish Curry with Rice", "South Indian", false, 606, 38, fishCurry),
    ],
  },
  {
    meal: "Evening snack",
    photosToCome: true,
    dishes: [snack("Khaman Dhokla with Chutney", "North Indian", 227), snack("Paneer Tikka Skewers", "North Indian", 234), snack("Masala Corn Cup", "Pan-Indian", 230), snack("Bhel Puri", "North Indian", 229)],
  },
  {
    meal: "Dinner",
    dishes: [
      dish("Moong Dal with Phulka", "North Indian", true, 570, 38, moongDal),
      dish("Palak Paneer", "North Indian", true, 566, 37, palakPaneer),
      dish("Chicken Tikka with Phulka", "North Indian", false, 563, 38, chickenTikka),
      dish("Egg Curry with Rice", "North Indian", false, 566, 37, eggCurry),
    ],
  },
];

// Photos exist only for the Figma dishes; every other dish shows the faded empty plate.
export const PHOTOS = new Map(MENU_DAY.flatMap((s) => s.dishes).filter((d) => !d.placeholder).map((d) => [d.name.toLowerCase(), d.plate]));

// The home page's "On the menu this week" picks.
export const DISHES = [
  { ...MENU_DAY[0].dishes[0], meal: "Breakfast · South Indian", small: idliSmall },
  { ...MENU_DAY[2].dishes[0], meal: "Lunch · North Indian", small: dalTadkaSmall },
  { ...MENU_DAY[2].dishes[3], meal: "Lunch · South Indian", small: fishCurrySmall },
  { ...MENU_DAY[4].dishes[1], meal: "Dinner · North Indian", small: palakPaneerSmall },
];
