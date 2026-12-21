DROP INDEX `meal_selections_uq`;--> statement-breakpoint
ALTER TABLE `meal_selections` ADD `meal_time_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `meal_selections_uq` ON `meal_selections` (`order_id`,`menu_week_id`,`day_of_week`,`category_id`,`meal_time_id`,`person_index`,`pick_index`);--> statement-breakpoint
DROP INDEX `menu_items_uq`;--> statement-breakpoint
ALTER TABLE `menu_items` ADD `meal_time_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `menu_items_uq` ON `menu_items` (`menu_week_id`,`day_of_week`,`category_id`,`meal_time_id`,`dish_id`);