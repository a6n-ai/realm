CREATE TABLE `meal_times` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`key` text NOT NULL,
	`label` text NOT NULL,
	`icon` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`main` integer DEFAULT false NOT NULL,
	`price_multiplier` integer DEFAULT 100 NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `meal_times_org_key_uq` ON `meal_times` (`organization_id`,`key`);--> statement-breakpoint
ALTER TABLE `duration_packages` ADD `label` text;--> statement-breakpoint
ALTER TABLE `meal_size_items` ADD `meal_time_id` text REFERENCES meal_times(id);