CREATE TABLE `checkout_drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`customer_id` text NOT NULL,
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
CREATE UNIQUE INDEX `checkout_drafts_customer_uq` ON `checkout_drafts` (`organization_id`,`customer_id`);--> statement-breakpoint
CREATE INDEX `checkout_drafts_updated_idx` ON `checkout_drafts` (`organization_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `coin_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`organization_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`coins` integer NOT NULL,
	`kind` text NOT NULL,
	`order_id` text,
	`note` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `coin_entries_order_uq` ON `coin_entries` (`order_id`,`customer_id`,`kind`);--> statement-breakpoint
CREATE INDEX `coin_entries_customer_idx` ON `coin_entries` (`customer_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `coin_entries_org_idx` ON `coin_entries` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `referrals` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`organization_id` text NOT NULL,
	`referrer_customer_id` text NOT NULL,
	`friend_customer_id` text NOT NULL,
	`status` text DEFAULT 'joined' NOT NULL,
	`order_id` text,
	`referrer_coins` integer DEFAULT 0 NOT NULL,
	`friend_coins` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`referrer_customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`friend_customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `referrals_friend_uq` ON `referrals` (`friend_customer_id`);--> statement-breakpoint
CREATE INDEX `referrals_referrer_idx` ON `referrals` (`referrer_customer_id`);--> statement-breakpoint
CREATE INDEX `referrals_org_idx` ON `referrals` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `short_links` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`organization_id` text NOT NULL,
	`code` text NOT NULL,
	`target` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `short_links_code_uq` ON `short_links` (`code`);--> statement-breakpoint
ALTER TABLE `app_settings` ADD `coin_value_fils` integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE `app_settings` ADD `coin_earn_bps` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `app_settings` ADD `coin_max_pct` integer DEFAULT 50 NOT NULL;--> statement-breakpoint
ALTER TABLE `app_settings` ADD `referrer_coins` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `app_settings` ADD `friend_coins` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `app_settings` ADD `referral_max_per_referrer` integer;--> statement-breakpoint
ALTER TABLE `app_settings` ADD `max_pauses` integer;--> statement-breakpoint
ALTER TABLE `app_settings` ADD `max_pause_days` integer;--> statement-breakpoint
ALTER TABLE `app_settings` ADD `max_pause_stretch` integer;--> statement-breakpoint
ALTER TABLE `customers` ADD `referral_code` text;--> statement-breakpoint
CREATE UNIQUE INDEX `customers_referral_code_uq` ON `customers` (`referral_code`);--> statement-breakpoint
ALTER TABLE `orders` ADD `coins_used` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `coin_discount` integer DEFAULT 0 NOT NULL;