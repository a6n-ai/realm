DROP TABLE `plan_meal_times`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_meal_size_items` (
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
	`sort_order` integer DEFAULT 0 NOT NULL,
	`role` text DEFAULT 'main' NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`meal_size_id`) REFERENCES `meal_sizes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_meal_size_items`("id", "created_at", "created_by", "updated_at", "updated_by", "organization_id", "meal_size_id", "name", "category", "plan_id", "label", "tu_amount", "sort_order", "role") SELECT "id", "created_at", "created_by", "updated_at", "updated_by", "organization_id", "meal_size_id", "name", "category", "plan_id", "label", "tu_amount", "sort_order", "role" FROM `meal_size_items`;--> statement-breakpoint
DROP TABLE `meal_size_items`;--> statement-breakpoint
ALTER TABLE `__new_meal_size_items` RENAME TO `meal_size_items`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `meal_size_items_meal_size_idx` ON `meal_size_items` (`meal_size_id`);--> statement-breakpoint
CREATE INDEX `meal_size_items_plan_idx` ON `meal_size_items` (`plan_id`);