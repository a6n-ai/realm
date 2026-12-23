ALTER TABLE `app_settings` ADD `max_discount_pct` integer;--> statement-breakpoint
ALTER TABLE `discounts` ADD `kind` text DEFAULT 'duration' NOT NULL;--> statement-breakpoint
ALTER TABLE `discounts` ADD `target_id` text;--> statement-breakpoint
ALTER TABLE `discounts` ADD `amount` integer;--> statement-breakpoint
ALTER TABLE `discounts` ADD `starts_on` text;--> statement-breakpoint
ALTER TABLE `discounts` ADD `ends_on` text;