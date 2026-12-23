ALTER TABLE `duration_packages` ADD `days` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `duration_packages_org_days_uq` ON `duration_packages` (`organization_id`,`days`);--> statement-breakpoint
ALTER TABLE `orders` ADD `delivery_weekdays` text;