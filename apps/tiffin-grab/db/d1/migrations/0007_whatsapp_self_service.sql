CREATE TABLE `whatsapp_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`wa_user_id` text NOT NULL,
	`user_id` text,
	`code_hash` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`waiting_for` text NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT "whatsapp_codes_waitingFor_enum" CHECK("whatsapp_codes"."waiting_for" IN ('email', 'code'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `whatsapp_codes_wa_user_uq` ON `whatsapp_codes` (`wa_user_id`);
--> statement-breakpoint
CREATE TABLE `whatsapp_links` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`wa_user_id` text NOT NULL,
	`user_id` text NOT NULL,
	`phone` text,
	`order_id` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `whatsapp_links_wa_user_uq` ON `whatsapp_links` (`wa_user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `whatsapp_links_user_uq` ON `whatsapp_links` (`user_id`);
--> statement-breakpoint
CREATE TABLE `whatsapp_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`message_id` text NOT NULL,
	`wa_user_id` text NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`reply` text,
	`sent_id` text,
	`received_at` integer NOT NULL,
	CONSTRAINT "whatsapp_messages_status_enum" CHECK("whatsapp_messages"."status" IN ('received', 'applying', 'applied', 'done'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `whatsapp_messages_message_uq` ON `whatsapp_messages` (`message_id`);
--> statement-breakpoint
CREATE INDEX `whatsapp_messages_sent_idx` ON `whatsapp_messages` (`sent_id`);
--> statement-breakpoint
CREATE INDEX `whatsapp_messages_wa_user_received_idx` ON `whatsapp_messages` (`wa_user_id`,`received_at`);
--> statement-breakpoint
CREATE TABLE `whatsapp_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`wa_user_id` text NOT NULL,
	`open_until` integer NOT NULL,
	`opened_at` integer NOT NULL,
	`closed_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `whatsapp_sessions_wa_user_uq` ON `whatsapp_sessions` (`wa_user_id`);
--> statement-breakpoint
ALTER TABLE `order_activities` ADD `source` text;