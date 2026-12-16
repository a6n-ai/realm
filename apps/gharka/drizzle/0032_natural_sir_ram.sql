CREATE TABLE `category_meal_times` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`category_id` text NOT NULL,
	`meal_time_id` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `dish_categories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`meal_time_id`) REFERENCES `meal_times`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `category_meal_times_category_time_uq` ON `category_meal_times` (`category_id`,`meal_time_id`);--> statement-breakpoint
CREATE INDEX `category_meal_times_time_idx` ON `category_meal_times` (`meal_time_id`);