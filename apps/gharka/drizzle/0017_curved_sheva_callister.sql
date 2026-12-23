ALTER TABLE `app_settings` ADD `vat_bps` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `vat_bps` integer DEFAULT 0 NOT NULL;