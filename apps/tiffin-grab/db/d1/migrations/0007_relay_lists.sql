CREATE TABLE `relay_lists` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`list_id` text NOT NULL,
	`consent_at` integer NOT NULL,
	`segment_def` text,
	`group_id` text,
	`action_id` text,
	FOREIGN KEY (`group_id`) REFERENCES `coin_grant_groups`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`action_id`) REFERENCES `customer_group_actions`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `relay_lists_list_uq` ON `relay_lists` (`list_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `relay_lists_group_uq` ON `relay_lists` (`group_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `relay_lists_action_uq` ON `relay_lists` (`action_id`);
