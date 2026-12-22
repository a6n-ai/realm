CREATE INDEX `audit_log_entity_idx` ON `audit_log` (`entity`,`entity_public_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `order_activities_type_created_idx` ON `order_activities` (`type`,`created_at`);
--> statement-breakpoint
CREATE INDEX `deliveries_status_date_idx` ON `deliveries` (`status`,`delivery_date`);
--> statement-breakpoint
CREATE INDEX `deliveries_public_id_idx` ON `deliveries` (`public_id`);
--> statement-breakpoint
CREATE INDEX `users_public_id_idx` ON `users` (`public_id`);
--> statement-breakpoint
CREATE INDEX `orders_public_id_idx` ON `orders` (`public_id`);
--> statement-breakpoint
CREATE INDEX `payments_public_id_idx` ON `payments` (`public_id`);
--> statement-breakpoint
CREATE INDEX `inquiries_public_id_idx` ON `inquiries` (`public_id`);
--> statement-breakpoint
CREATE INDEX `tickets_public_id_idx` ON `tickets` (`public_id`);
