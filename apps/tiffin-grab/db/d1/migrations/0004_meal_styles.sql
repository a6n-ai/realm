CREATE TABLE `meal_styles` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`icon` text,
	`delivery_days` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `meal_styles_key_uq` ON `meal_styles` (`key`);
--> statement-breakpoint
ALTER TABLE `delivery_frequencies` ADD `meal_style` text;
--> statement-breakpoint
ALTER TABLE `meal_sizes` ADD `meal_style` text;