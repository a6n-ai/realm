DROP TABLE `addons`;--> statement-breakpoint
DROP TABLE `category_swap_pairs`;--> statement-breakpoint
DROP TABLE `custom_meal_pricing`;--> statement-breakpoint
DROP TABLE `meal_rule_conditions`;--> statement-breakpoint
DROP TABLE `meal_rules`;--> statement-breakpoint
DROP TABLE `menu_day_sides`;--> statement-breakpoint
DROP TABLE `menu_side_defaults`;--> statement-breakpoint
ALTER TABLE `dish_categories` DROP COLUMN `selectable`;--> statement-breakpoint
ALTER TABLE `dish_categories` DROP COLUMN `weekend`;--> statement-breakpoint
ALTER TABLE `dish_categories` DROP COLUMN `tu_unit_type`;--> statement-breakpoint
ALTER TABLE `dish_categories` DROP COLUMN `tu_unit_label`;--> statement-breakpoint
ALTER TABLE `dish_categories` DROP COLUMN `max_picks_per_tiffin`;--> statement-breakpoint
ALTER TABLE `dishes` DROP COLUMN `protein_g`;--> statement-breakpoint
ALTER TABLE `dishes` DROP COLUMN `carbs_g`;--> statement-breakpoint
ALTER TABLE `dishes` DROP COLUMN `fat_g`;--> statement-breakpoint
ALTER TABLE `dishes` DROP COLUMN `fibre_g`;--> statement-breakpoint
ALTER TABLE `meal_size_items` DROP COLUMN `max_tu_amount`;--> statement-breakpoint
ALTER TABLE `meal_sizes` DROP COLUMN `cost_price`;--> statement-breakpoint
ALTER TABLE `meal_sizes` DROP COLUMN `trial`;--> statement-breakpoint
ALTER TABLE `meal_sizes` DROP COLUMN `allowed_days`;--> statement-breakpoint
ALTER TABLE `plans` DROP COLUMN `allowed_start_days`;