ALTER TABLE `app` ADD `max_tiffins_per_trip` integer DEFAULT 3 NOT NULL;
--> statement-breakpoint
ALTER TABLE `app` ADD `move_window_days` integer DEFAULT 30 NOT NULL;
