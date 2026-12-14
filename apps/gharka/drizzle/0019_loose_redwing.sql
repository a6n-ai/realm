PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_checkout_drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`customer_id` text,
	`email` text,
	`name` text,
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
INSERT INTO `__new_checkout_drafts`("id", "organization_id", "customer_id", "email", "name", "plan", "portion", "meals", "freq", "days", "created_at", "updated_at", "dismissed_at") SELECT "id", "organization_id", "customer_id", NULL, NULL, "plan", "portion", "meals", "freq", "days", "created_at", "updated_at", "dismissed_at" FROM `checkout_drafts`;--> statement-breakpoint
DROP TABLE `checkout_drafts`;--> statement-breakpoint
ALTER TABLE `__new_checkout_drafts` RENAME TO `checkout_drafts`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `checkout_drafts_customer_uq` ON `checkout_drafts` (`organization_id`,`customer_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `checkout_drafts_email_uq` ON `checkout_drafts` (`organization_id`,`email`);--> statement-breakpoint
CREATE INDEX `checkout_drafts_updated_idx` ON `checkout_drafts` (`organization_id`,`updated_at`);