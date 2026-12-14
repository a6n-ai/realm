ALTER TABLE `app_settings` ADD `support_hours` text;--> statement-breakpoint
ALTER TABLE `ticket_messages` ADD `attachments` text;--> statement-breakpoint
ALTER TABLE `tickets` ADD `rating` integer;--> statement-breakpoint
ALTER TABLE `tickets` ADD `rating_note` text;--> statement-breakpoint
ALTER TABLE `tickets` ADD `rated_at` integer;