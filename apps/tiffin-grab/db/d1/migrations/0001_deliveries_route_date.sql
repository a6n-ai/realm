ALTER TABLE `deliveries` ADD `route_date` text;
--> statement-breakpoint
CREATE INDEX `deliveries_route_date_idx` ON `deliveries` (`route_date`) WHERE "deliveries"."route_date" is not null;
