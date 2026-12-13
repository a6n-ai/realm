CREATE TABLE `checkout_drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`plan` text NOT NULL,
	`portion` text NOT NULL,
	`meals` text NOT NULL,
	`freq` text,
	`days` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`dismissed_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `checkout_drafts_customer_uq` ON `checkout_drafts` (`organization_id`,`customer_id`);--> statement-breakpoint
CREATE INDEX `checkout_drafts_updated_idx` ON `checkout_drafts` (`organization_id`,`updated_at`);--> statement-breakpoint
ALTER TABLE `app_settings` ADD `max_pauses` integer;--> statement-breakpoint
ALTER TABLE `app_settings` ADD `max_pause_days` integer;--> statement-breakpoint
ALTER TABLE `app_settings` ADD `max_pause_stretch` integer;