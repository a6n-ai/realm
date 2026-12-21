CREATE TABLE `plan_meal_times` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`organization_id` text NOT NULL,
	`plan_id` text NOT NULL,
	`meal_time_id` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`meal_time_id`) REFERENCES `meal_times`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `plan_meal_times_plan_time_uq` ON `plan_meal_times` (`plan_id`,`meal_time_id`);--> statement-breakpoint
CREATE INDEX `plan_meal_times_plan_idx` ON `plan_meal_times` (`plan_id`);