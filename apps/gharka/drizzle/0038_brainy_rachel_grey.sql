ALTER TABLE `deliveries` ADD `address_id` text;--> statement-breakpoint
ALTER TABLE `deliveries` ADD `address_text` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `lookout_note` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `lookout_at` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `lookout_by` text;