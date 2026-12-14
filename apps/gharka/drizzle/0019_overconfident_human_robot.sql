DROP INDEX `duration_packages_org_days_uq`;--> statement-breakpoint
ALTER TABLE `duration_packages` ADD `unit` text DEFAULT 'days' NOT NULL;--> statement-breakpoint
ALTER TABLE `duration_packages` ADD `day_sets` text DEFAULT '[["mon","tue","wed","thu","fri","sat"]]' NOT NULL;--> statement-breakpoint
ALTER TABLE `duration_packages` ADD `max_count` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `duration_packages` ADD `sort_order` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `duration_packages_org_label_uq` ON `duration_packages` (`organization_id`,`label`);--> statement-breakpoint
ALTER TABLE `checkout_drafts` ADD `period_id` text;--> statement-breakpoint
ALTER TABLE `checkout_drafts` ADD `period_count` integer;--> statement-breakpoint
ALTER TABLE `checkout_drafts` ADD `weekdays` text;