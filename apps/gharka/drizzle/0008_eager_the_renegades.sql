CREATE TABLE `relay_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`organization_id` text NOT NULL,
	`event` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`recipient_id` text NOT NULL,
	`recipient_email` text NOT NULL,
	`payload` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer NOT NULL,
	`lease_until` integer,
	`last_error` text,
	`relay_message_id` text,
	`sent_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `relay_outbox_key_uq` ON `relay_outbox` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `relay_outbox_due_idx` ON `relay_outbox` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE INDEX `relay_outbox_org_idx` ON `relay_outbox` (`organization_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `deliveries` ADD `holiday_id` text;