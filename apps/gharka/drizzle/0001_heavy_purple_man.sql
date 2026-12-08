CREATE TABLE `dishes` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`code` text NOT NULL,
	`cycle_day` integer NOT NULL,
	`slot` text NOT NULL,
	`option` text NOT NULL,
	`name` text NOT NULL,
	`veg` integer NOT NULL,
	`region` text,
	`description` text,
	`image` text,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dishes_org_code_uq` ON `dishes` (`organization_id`,`code`);--> statement-breakpoint
CREATE INDEX `dishes_org_day_idx` ON `dishes` (`organization_id`,`cycle_day`,`slot`);--> statement-breakpoint
CREATE TABLE `ingredients` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`group` text NOT NULL,
	`veg` integer NOT NULL,
	`kcal` integer NOT NULL,
	`protein` integer NOT NULL,
	`carbs` integer NOT NULL,
	`fat` integer NOT NULL,
	`fibre` integer NOT NULL,
	`buy_per_kg` integer NOT NULL,
	`yield` integer NOT NULL,
	`menu_wording` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ingredients_org_key_uq` ON `ingredients` (`organization_id`,`key`);--> statement-breakpoint
CREATE TABLE `kitchen_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`data` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `kitchen_settings_org_uq` ON `kitchen_settings` (`organization_id`);--> statement-breakpoint
CREATE TABLE `plans` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`veg_only` integer DEFAULT false NOT NULL,
	`kcal_s` integer NOT NULL,
	`kcal_m` integer NOT NULL,
	`kcal_l` integer NOT NULL,
	`protein_s` integer,
	`protein_m` integer,
	`protein_l` integer,
	`price_s` integer NOT NULL,
	`price_m` integer NOT NULL,
	`price_l` integer NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `plans_org_key_uq` ON `plans` (`organization_id`,`key`);--> statement-breakpoint
CREATE TABLE `recipe_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`dish_id` text NOT NULL,
	`plan_key` text NOT NULL,
	`role` text NOT NULL,
	`ingredient_id` text NOT NULL,
	`grams_s` integer NOT NULL,
	`grams_m` integer NOT NULL,
	`grams_l` integer NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`dish_id`) REFERENCES `dishes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `recipe_lines_dish_plan_idx` ON `recipe_lines` (`dish_id`,`plan_key`);--> statement-breakpoint
CREATE INDEX `recipe_lines_ingredient_idx` ON `recipe_lines` (`ingredient_id`);