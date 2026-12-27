ALTER TABLE `food_categories` ADD `meal_style` text;
--> statement-breakpoint
ALTER TABLE `meal_styles` ADD `template` text DEFAULT 'plans' NOT NULL;
--> statement-breakpoint
ALTER TABLE `plans` ADD `diet_plan_id` text;