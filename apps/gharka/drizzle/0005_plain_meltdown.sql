CREATE TABLE `inquiries` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`name` text,
	`phone` text,
	`email` text,
	`source` text,
	`stage` text DEFAULT 'new' NOT NULL,
	`next_follow_up_at` integer,
	`owner_id` text,
	`customer_id` text,
	`order_id` text,
	`plan_interest` text,
	`tier_interest` text,
	`days_interest` integer,
	`preferred_start` text,
	`lost_reason` text,
	`notes` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inquiries_org_phone_uq` ON `inquiries` (`organization_id`,`phone`);--> statement-breakpoint
CREATE UNIQUE INDEX `inquiries_org_email_uq` ON `inquiries` (`organization_id`,`email`);--> statement-breakpoint
CREATE INDEX `inquiries_org_stage_idx` ON `inquiries` (`organization_id`,`stage`,`created_at`);--> statement-breakpoint
CREATE TABLE `inquiry_activity` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`organization_id` text NOT NULL,
	`inquiry_id` text NOT NULL,
	`type` text NOT NULL,
	`note` text,
	`data` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`inquiry_id`) REFERENCES `inquiries`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `inquiry_activity_inquiry_idx` ON `inquiry_activity` (`inquiry_id`,`created_at`);