CREATE TABLE `addons` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`plan_id` text NOT NULL,
	`fallback_plan_ids` text DEFAULT '[]' NOT NULL,
	`price_per_tiffin` integer NOT NULL,
	`tu_amount` integer DEFAULT 100 NOT NULL,
	`max_qty` integer DEFAULT 5 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `addons_org_key_uq` ON `addons` (`organization_id`,`key`);--> statement-breakpoint
CREATE TABLE `category_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`category_id` text NOT NULL,
	`plan_id` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `dish_categories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `category_plans_category_plan_uq` ON `category_plans` (`category_id`,`plan_id`);--> statement-breakpoint
CREATE INDEX `category_plans_plan_idx` ON `category_plans` (`plan_id`);--> statement-breakpoint
CREATE TABLE `category_swap_pairs` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`from_category_id` text NOT NULL,
	`to_category_id` text NOT NULL,
	`plan_id` text,
	`exchange_overrides` text DEFAULT '[]' NOT NULL,
	`natural_fallback` integer DEFAULT true NOT NULL,
	`receives_missing` integer DEFAULT false NOT NULL,
	`meal_size_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`from_category_id`) REFERENCES `dish_categories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`to_category_id`) REFERENCES `dish_categories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`meal_size_id`) REFERENCES `meal_sizes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `category_swap_pairs_pair_uq` ON `category_swap_pairs` (`from_category_id`,`to_category_id`,`plan_id`) WHERE "category_swap_pairs"."meal_size_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `category_swap_pairs_pair_meal_size_uq` ON `category_swap_pairs` (`from_category_id`,`to_category_id`,`meal_size_id`) WHERE "category_swap_pairs"."meal_size_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `category_swap_pairs_pair_null_plan_uq` ON `category_swap_pairs` (`from_category_id`,`to_category_id`) WHERE "category_swap_pairs"."plan_id" IS NULL AND "category_swap_pairs"."meal_size_id" IS NULL;--> statement-breakpoint
CREATE INDEX `category_swap_pairs_meal_size_idx` ON `category_swap_pairs` (`meal_size_id`);--> statement-breakpoint
CREATE INDEX `category_swap_pairs_to_category_idx` ON `category_swap_pairs` (`to_category_id`);--> statement-breakpoint
CREATE INDEX `category_swap_pairs_plan_idx` ON `category_swap_pairs` (`plan_id`);--> statement-breakpoint
CREATE TABLE `custom_meal_pricing` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`category_id` text NOT NULL,
	`plan_id` text NOT NULL,
	`price_per_tu` integer NOT NULL,
	`max_tu` integer,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `dish_categories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `custom_meal_pricing_category_plan_uq` ON `custom_meal_pricing` (`category_id`,`plan_id`);--> statement-breakpoint
CREATE INDEX `custom_meal_pricing_plan_idx` ON `custom_meal_pricing` (`plan_id`);--> statement-breakpoint
CREATE TABLE `delivery_frequencies` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`days_per_week` integer NOT NULL,
	`weekdays` text,
	`food_category` text DEFAULT 'tiffin' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `delivery_frequencies_org_key_uq` ON `delivery_frequencies` (`organization_id`,`key`);--> statement-breakpoint
CREATE TABLE `dish_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`key` text NOT NULL,
	`label` text NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`selectable` integer DEFAULT false NOT NULL,
	`weekend` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`tu_unit_type` text DEFAULT 'weight' NOT NULL,
	`tu_unit_size` integer DEFAULT 800 NOT NULL,
	`tu_unit_label` text DEFAULT 'oz' NOT NULL,
	`max_picks_per_tiffin` integer,
	`icon` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dish_categories_org_key_uq` ON `dish_categories` (`organization_id`,`key`);--> statement-breakpoint
CREATE TABLE `dish_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`dish_id` text NOT NULL,
	`plan_id` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`dish_id`) REFERENCES `dishes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dish_plans_dish_plan_uq` ON `dish_plans` (`dish_id`,`plan_id`);--> statement-breakpoint
CREATE INDEX `dish_plans_plan_idx` ON `dish_plans` (`plan_id`);--> statement-breakpoint
CREATE TABLE `duration_packages` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`weeks` integer NOT NULL,
	`max_pauses` integer,
	`max_pause_days_total` integer,
	`max_pause_stretch_days` integer,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `duration_packages_org_weeks_uq` ON `duration_packages` (`organization_id`,`weeks`);--> statement-breakpoint
CREATE TABLE `food_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`image` text,
	`template` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`min_units_per_week` integer,
	`max_units_per_week` integer,
	`base_delivery_charge` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "food_categories_min_units_positive" CHECK("food_categories"."min_units_per_week" >= 1),
	CONSTRAINT "food_categories_max_units_positive" CHECK("food_categories"."max_units_per_week" >= 1),
	CONSTRAINT "food_categories_delivery_charge_positive" CHECK("food_categories"."base_delivery_charge" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `food_categories_org_key_uq` ON `food_categories` (`organization_id`,`key`);--> statement-breakpoint
CREATE TABLE `meal_rule_conditions` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`rule_id` text NOT NULL,
	`field` text NOT NULL,
	`operator` text NOT NULL,
	`value_ids` text,
	`value_keys` text,
	`value_text` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`rule_id`) REFERENCES `meal_rules`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `meal_rule_conditions_rule_idx` ON `meal_rule_conditions` (`rule_id`);--> statement-breakpoint
CREATE TABLE `meal_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`name` text,
	`description` text,
	`scope_plan_id` text,
	`scope_meal_size_id` text,
	`match_mode` text DEFAULT 'all' NOT NULL,
	`action` text DEFAULT 'max_qualifying' NOT NULL,
	`action_value` integer,
	`priority` integer DEFAULT 0 NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`plan_id` text,
	`category_key` text,
	`condition` text,
	`max_count` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`scope_plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`scope_meal_size_id`) REFERENCES `meal_sizes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `meal_rules_scope_plan_idx` ON `meal_rules` (`scope_plan_id`);--> statement-breakpoint
CREATE INDEX `meal_rules_scope_meal_size_idx` ON `meal_rules` (`scope_meal_size_id`);--> statement-breakpoint
CREATE INDEX `meal_rules_plan_idx` ON `meal_rules` (`plan_id`);--> statement-breakpoint
CREATE TABLE `meal_selections` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`order_id` text NOT NULL,
	`menu_week_id` text NOT NULL,
	`day_of_week` text NOT NULL,
	`category_id` text NOT NULL,
	`person_index` integer NOT NULL,
	`pick_index` integer DEFAULT 1 NOT NULL,
	`dish_id` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`menu_week_id`) REFERENCES `menu_weeks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `dish_categories`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`dish_id`) REFERENCES `dishes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `meal_selections_uq` ON `meal_selections` (`order_id`,`menu_week_id`,`day_of_week`,`category_id`,`person_index`,`pick_index`);--> statement-breakpoint
CREATE INDEX `meal_selections_menu_week_idx` ON `meal_selections` (`menu_week_id`);--> statement-breakpoint
CREATE INDEX `meal_selections_category_idx` ON `meal_selections` (`category_id`);--> statement-breakpoint
CREATE INDEX `meal_selections_dish_idx` ON `meal_selections` (`dish_id`);--> statement-breakpoint
CREATE TABLE `meal_size_items` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`meal_size_id` text NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`plan_id` text NOT NULL,
	`label` text,
	`tu_amount` integer DEFAULT 100 NOT NULL,
	`max_tu_amount` integer,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`role` text DEFAULT 'main' NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`meal_size_id`) REFERENCES `meal_sizes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `meal_size_items_meal_size_idx` ON `meal_size_items` (`meal_size_id`);--> statement-breakpoint
CREATE INDEX `meal_size_items_plan_idx` ON `meal_size_items` (`plan_id`);--> statement-breakpoint
CREATE TABLE `meal_sizes` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`plan_id` text NOT NULL,
	`tier` text NOT NULL,
	`components` text DEFAULT '[]' NOT NULL,
	`kcal_min` integer NOT NULL,
	`kcal_max` integer NOT NULL,
	`protein_g` integer,
	`carbs_g` integer,
	`fat_g` integer,
	`base_price` integer NOT NULL,
	`cost_price` integer,
	`trial` integer DEFAULT false NOT NULL,
	`allowed_days` text,
	`active` integer DEFAULT true NOT NULL,
	`custom` integer DEFAULT false NOT NULL,
	`composition_key` text,
	`metadata` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `meal_sizes_org_key_uq` ON `meal_sizes` (`organization_id`,`key`);--> statement-breakpoint
CREATE INDEX `meal_sizes_plan_idx` ON `meal_sizes` (`plan_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `meal_sizes_composition_key_uq` ON `meal_sizes` (`organization_id`,`composition_key`) WHERE "meal_sizes"."custom" = 1;--> statement-breakpoint
CREATE TABLE `menu_day_sides` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`menu_week_id` text NOT NULL,
	`day_of_week` text NOT NULL,
	`category_id` text NOT NULL,
	`role` text NOT NULL,
	`source_category_id` text,
	`dish_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`menu_week_id`) REFERENCES `menu_weeks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `dish_categories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_category_id`) REFERENCES `dish_categories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`dish_id`) REFERENCES `dishes`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "menu_day_sides_one_source" CHECK(("menu_day_sides"."source_category_id" is null) <> ("menu_day_sides"."dish_id" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menu_day_sides_uq` ON `menu_day_sides` (`menu_week_id`,`day_of_week`,`category_id`,`role`);--> statement-breakpoint
CREATE TABLE `menu_items` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`menu_week_id` text NOT NULL,
	`day_of_week` text NOT NULL,
	`category_id` text NOT NULL,
	`dish_id` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`menu_week_id`) REFERENCES `menu_weeks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `dish_categories`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`dish_id`) REFERENCES `dishes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menu_items_uq` ON `menu_items` (`menu_week_id`,`day_of_week`,`category_id`,`dish_id`);--> statement-breakpoint
CREATE INDEX `menu_items_dish_idx` ON `menu_items` (`dish_id`);--> statement-breakpoint
CREATE INDEX `menu_items_category_idx` ON `menu_items` (`category_id`);--> statement-breakpoint
CREATE TABLE `menu_side_defaults` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`category_id` text NOT NULL,
	`role` text NOT NULL,
	`source_category_id` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `dish_categories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_category_id`) REFERENCES `dish_categories`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menu_side_defaults_uq` ON `menu_side_defaults` (`category_id`,`role`);--> statement-breakpoint
CREATE TABLE `menu_weeks` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`week_start` text NOT NULL,
	`food_category` text DEFAULT 'tiffin' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`order_cutoff` integer NOT NULL,
	`released_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menu_weeks_org_week_category_uq` ON `menu_weeks` (`organization_id`,`week_start`,`food_category`);--> statement-breakpoint
ALTER TABLE `dishes` ADD `category` text;--> statement-breakpoint
ALTER TABLE `dishes` ADD `plan_id` text REFERENCES plans(id);--> statement-breakpoint
ALTER TABLE `dishes` ADD `kcal_per_100g` integer;--> statement-breakpoint
ALTER TABLE `dishes` ADD `protein_g` integer;--> statement-breakpoint
ALTER TABLE `dishes` ADD `carbs_g` integer;--> statement-breakpoint
ALTER TABLE `dishes` ADD `fat_g` integer;--> statement-breakpoint
ALTER TABLE `dishes` ADD `fibre_g` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `meal_size_id` text REFERENCES meal_sizes(id);--> statement-breakpoint
ALTER TABLE `plans` ADD `food_category` text DEFAULT 'tiffin' NOT NULL;--> statement-breakpoint
ALTER TABLE `plans` ADD `plan_type` text DEFAULT 'tiffin' NOT NULL;--> statement-breakpoint
ALTER TABLE `plans` ADD `allowed_start_days` text DEFAULT '["mon","tue","wed","thu","fri"]' NOT NULL;--> statement-breakpoint
ALTER TABLE `plans` ADD `tag_label` text;--> statement-breakpoint
ALTER TABLE `plans` ADD `tag_color` text;