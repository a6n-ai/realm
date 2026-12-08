CREATE TABLE `deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`order_id` text NOT NULL,
	`date` text NOT NULL,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`cutoff_at` integer NOT NULL,
	`makeup_for` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deliveries_order_date_uq` ON `deliveries` (`order_id`,`date`);--> statement-breakpoint
CREATE INDEX `deliveries_org_date_idx` ON `deliveries` (`organization_id`,`date`);--> statement-breakpoint
CREATE TABLE `order_activity` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`organization_id` text NOT NULL,
	`order_id` text NOT NULL,
	`type` text NOT NULL,
	`data` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `order_activity_order_idx` ON `order_activity` (`order_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`plan_key` text NOT NULL,
	`tier` text NOT NULL,
	`meals` text DEFAULT 'full' NOT NULL,
	`days` integer NOT NULL,
	`start_date` text NOT NULL,
	`price_per_day` integer NOT NULL,
	`total` integer NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`payment_status` text DEFAULT 'unpaid' NOT NULL,
	`address_id` text,
	`address_text` text,
	`notes` text,
	`source` text DEFAULT 'staff' NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`address_id`) REFERENCES `customer_addresses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `orders_org_status_idx` ON `orders` (`organization_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `orders_customer_idx` ON `orders` (`customer_id`);