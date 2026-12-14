CREATE TABLE `plan_sizes` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`plan_id` text NOT NULL,
	`size_key` text NOT NULL,
	`kcal` integer NOT NULL,
	`protein` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `plan_sizes_plan_key_uq` ON `plan_sizes` (`plan_id`,`size_key`);--> statement-breakpoint
CREATE TABLE `portion_sizes` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`scale` integer NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `portion_sizes_org_key_uq` ON `portion_sizes` (`organization_id`,`key`);--> statement-breakpoint
ALTER TABLE `plans` DROP COLUMN `kcal_s`;--> statement-breakpoint
ALTER TABLE `plans` DROP COLUMN `kcal_m`;--> statement-breakpoint
ALTER TABLE `plans` DROP COLUMN `kcal_l`;--> statement-breakpoint
ALTER TABLE `plans` DROP COLUMN `protein_s`;--> statement-breakpoint
ALTER TABLE `plans` DROP COLUMN `protein_m`;--> statement-breakpoint
ALTER TABLE `plans` DROP COLUMN `protein_l`;--> statement-breakpoint
ALTER TABLE `plans` DROP COLUMN `price_s`;--> statement-breakpoint
ALTER TABLE `plans` DROP COLUMN `price_m`;--> statement-breakpoint
ALTER TABLE `plans` DROP COLUMN `price_l`;