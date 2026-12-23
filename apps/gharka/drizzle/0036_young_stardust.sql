CREATE TABLE `inbox_notification` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`tenant` text DEFAULT '' NOT NULL,
	`subject` text,
	`event` text,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`link` text,
	`idempotency_key` text,
	`expires_at` integer
);
--> statement-breakpoint
CREATE INDEX `inbox_notification_tenant_subject_created_idx` ON `inbox_notification` (`tenant`,`subject`,`created_at`);--> statement-breakpoint
CREATE INDEX `inbox_notification_tenant_created_idx` ON `inbox_notification` (`tenant`,`created_at`) WHERE "inbox_notification"."subject" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `inbox_notification_idempotency_uq` ON `inbox_notification` (`tenant`,`idempotency_key`) WHERE "inbox_notification"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `inbox_notification_expires_idx` ON `inbox_notification` (`expires_at`) WHERE "inbox_notification"."expires_at" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `inbox_notification_state` (
	`notification_id` text NOT NULL,
	`subject` text NOT NULL,
	`tenant` text DEFAULT '' NOT NULL,
	`read_at` integer,
	`archived_at` integer,
	FOREIGN KEY (`notification_id`) REFERENCES `inbox_notification`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inbox_notification_state_uq` ON `inbox_notification_state` (`notification_id`,`subject`);--> statement-breakpoint
CREATE INDEX `inbox_notification_state_subject_idx` ON `inbox_notification_state` (`tenant`,`subject`,`notification_id`);