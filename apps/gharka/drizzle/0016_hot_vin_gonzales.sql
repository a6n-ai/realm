CREATE TABLE `promotions` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`title` text NOT NULL,
	`blurb` text,
	`badge` text,
	`image_url` text,
	`code` text,
	`cta_label` text NOT NULL,
	`cta_href` text,
	`placements` text NOT NULL,
	`starts_on` text,
	`ends_on` text,
	`active` integer DEFAULT true NOT NULL,
	`priority` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `promotions_org_idx` ON `promotions` (`organization_id`,`active`,`priority`);