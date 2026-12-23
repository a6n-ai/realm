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
--> statement-breakpoint
CREATE INDEX `notifications_unread_idx` ON `notifications` (`user_id`) WHERE "notifications"."read_at" is null;
--> statement-breakpoint
CREATE INDEX `session_expires_idx` ON `session` (`expires_at`);
--> statement-breakpoint
CREATE INDEX `verification_expires_idx` ON `verification` (`expires_at`);
--> statement-breakpoint
CREATE INDEX `customer_addresses_address_tag_idx` ON `customer_addresses` (`address_tag_id`);
--> statement-breakpoint
CREATE INDEX `customer_addresses_delivery_strategy_idx` ON `customer_addresses` (`delivery_strategy_id`);
--> statement-breakpoint
CREATE INDEX `deliveries_order_status_date_idx` ON `deliveries` (`order_id`,`status`,`delivery_date`);
--> statement-breakpoint
CREATE INDEX `payments_order_status_idx` ON `payments` (`order_id`,`status`);
