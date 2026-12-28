CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `app` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`timezone` text DEFAULT 'America/Toronto' NOT NULL,
	`currency` text DEFAULT 'CAD' NOT NULL,
	`payment_config` text,
	`integrations_config` text,
	`discount_settings` text,
	`max_wallet_balance` integer,
	`default_prices` text
);
--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`entity` text NOT NULL,
	`entity_public_id` text NOT NULL,
	`operation` text NOT NULL,
	`changes` text,
	CONSTRAINT "audit_log_operation_enum" CHECK("audit_log"."operation" IN ('create', 'update', 'delete', 'read', 'login', 'logout', 'login_failed'))
);
--> statement-breakpoint
CREATE TABLE `booking_children` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`booking_id` text NOT NULL,
	`child_id` text NOT NULL,
	`waiver_used` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`child_id`) REFERENCES `children`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `booking_children_booking_child_idx` ON `booking_children` (`booking_id`,`child_id`);--> statement-breakpoint
CREATE TABLE `bookings` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`session_id` text NOT NULL,
	`occurrence_id` text NOT NULL,
	`user_id` text NOT NULL,
	`seats` integer DEFAULT 1 NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`option_key` text,
	`length_minutes` integer NOT NULL,
	`extension_steps` integer DEFAULT 0 NOT NULL,
	`adults` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'confirmed' NOT NULL,
	`pricing` text,
	FOREIGN KEY (`session_id`) REFERENCES `studio_sessions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`occurrence_id`) REFERENCES `studio_session_occurrences`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "bookings_status_enum" CHECK("bookings"."status" IN ('pending', 'confirmed', 'cancelled'))
);
--> statement-breakpoint
CREATE INDEX `bookings_session_status_idx` ON `bookings` (`session_id`,`status`);--> statement-breakpoint
CREATE INDEX `bookings_occurrence_status_idx` ON `bookings` (`occurrence_id`,`status`);--> statement-breakpoint
CREATE INDEX `bookings_user_idx` ON `bookings` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `bookings_occurrence_user_open_idx` ON `bookings` (`occurrence_id`,`user_id`) WHERE "bookings"."status" IN ('confirmed', 'pending');--> statement-breakpoint
CREATE TABLE `campaign` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`name` text NOT NULL,
	`channels` text NOT NULL,
	`audience` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`scheduled_at` integer,
	`sent_at` integer,
	`counts` text NOT NULL,
	`system_key` text,
	CONSTRAINT "campaign_status_enum" CHECK("campaign"."status" IN ('draft', 'scheduled', 'sending', 'sent', 'completed', 'paused', 'cancelled'))
);
--> statement-breakpoint
CREATE INDEX `campaign_status_scheduled_idx` ON `campaign` (`status`,`scheduled_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_system_key_idx` ON `campaign` (`system_key`);--> statement-breakpoint
CREATE TABLE `campaign_content` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`campaign_id` text NOT NULL,
	`channel` text NOT NULL,
	`locale` text NOT NULL,
	`subject` text NOT NULL,
	`body` text,
	`html` text,
	`text` text,
	`revision` integer DEFAULT 0 NOT NULL,
	`provider_template_id` text,
	`attachments` text NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaign`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "campaign_content_channel_enum" CHECK("campaign_content"."channel" IN ('email', 'in_app', 'sms', 'whatsapp')),
	CONSTRAINT "campaign_content_locale_enum" CHECK("campaign_content"."locale" IN ('en', 'fr'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_content_key_idx` ON `campaign_content` (`campaign_id`,`channel`,`locale`);--> statement-breakpoint
CREATE TABLE `children` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`date_of_birth` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `children_user_idx` ON `children` (`user_id`);--> statement-breakpoint
CREATE TABLE `coin_rate` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`currency` text NOT NULL,
	`value_per_coin` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `coin_rate_currency_created_idx` ON `coin_rate` (`currency`,`created_at`);--> statement-breakpoint
CREATE TABLE `contact_list` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`name` text NOT NULL,
	`consent_source` text NOT NULL,
	`consent_at` integer NOT NULL,
	`consent_note` text,
	`member_count` integer DEFAULT 0 NOT NULL,
	`segment_def` text,
	CONSTRAINT "contact_list_consent_source_enum" CHECK("contact_list"."consent_source" IN ('purchase', 'express_optin', 'event_signup', 'import_other'))
);
--> statement-breakpoint
CREATE TABLE `contact_list_member` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`list_id` text NOT NULL,
	`email` text,
	`phone` text,
	`name` text,
	`vars` text NOT NULL,
	`unsubscribed_at` integer,
	FOREIGN KEY (`list_id`) REFERENCES `contact_list`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `contact_list_member_email_idx` ON `contact_list_member` (`list_id`,`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `contact_list_member_phone_idx` ON `contact_list_member` (`list_id`,`phone`);--> statement-breakpoint
CREATE TABLE `coupon_redemptions` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`coupon_id` text NOT NULL,
	`booking_id` text NOT NULL,
	`user_id` text NOT NULL,
	`amount_applied` integer NOT NULL,
	FOREIGN KEY (`coupon_id`) REFERENCES `coupons`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `coupon_redemptions_coupon_booking_idx` ON `coupon_redemptions` (`coupon_id`,`booking_id`);--> statement-breakpoint
CREATE INDEX `coupon_redemptions_coupon_user_idx` ON `coupon_redemptions` (`coupon_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `coupons` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`percent_off` integer,
	`amount_off` integer,
	`min_subtotal` integer,
	`max_redemptions` integer,
	`max_per_user` integer,
	`redemption_count` integer DEFAULT 0 NOT NULL,
	`allowed_payment_methods` text NOT NULL,
	`starts_at` integer,
	`expires_at` integer,
	`stackable` integer DEFAULT false NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	CONSTRAINT "coupons_one_value" CHECK(("coupons"."percent_off" IS NULL) <> ("coupons"."amount_off" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `coupons_code_idx` ON `coupons` (`code`);--> statement-breakpoint
CREATE TABLE `discounts` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`name` text NOT NULL,
	`scope` text DEFAULT 'all' NOT NULL,
	`category` text,
	`session_id` text,
	`percent_off` integer,
	`amount_off` integer,
	`min_subtotal` integer,
	`starts_at` integer,
	`ends_at` integer,
	`stackable` integer DEFAULT true NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `studio_sessions`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "discounts_scope_enum" CHECK("discounts"."scope" IN ('all', 'category', 'session')),
	CONSTRAINT "discounts_category_enum" CHECK("discounts"."category" IN ('kids', 'adults', 'birthday', 'school', 'drop_in', 'private', 'other')),
	CONSTRAINT "discounts_one_value" CHECK(("discounts"."percent_off" IS NULL) <> ("discounts"."amount_off" IS NULL)),
	CONSTRAINT "discounts_scope_target" CHECK(("discounts"."scope" = 'all' AND "discounts"."category" IS NULL AND "discounts"."session_id" IS NULL)
        OR ("discounts"."scope" = 'category' AND "discounts"."category" IS NOT NULL AND "discounts"."session_id" IS NULL)
        OR ("discounts"."scope" = 'session' AND "discounts"."session_id" IS NOT NULL AND "discounts"."category" IS NULL))
);
--> statement-breakpoint
CREATE INDEX `discounts_active_idx` ON `discounts` (`active`);--> statement-breakpoint
CREATE TABLE `event_payout` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`event_type` text NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`coins` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "event_payout_event_type_enum" CHECK("event_payout"."event_type" IN ('booking_paid', 'first_booking', 'birthday_booking', 'manual_adjustment', 'wallet_credited', 'ticket_created', 'ticket_reply', 'ticket_resolved', 'friend_request', 'friend_accepted', 'staff_invitation'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `event_payout_event_type_unique` ON `event_payout` (`event_type`);--> statement-breakpoint
CREATE TABLE `files_file_system` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`resource_type` text DEFAULT 'static' NOT NULL,
	`name` text NOT NULL,
	`file_type` text DEFAULT 'file' NOT NULL,
	`size` integer,
	`parent_id` text,
	`path` text DEFAULT '' NOT NULL,
	FOREIGN KEY (`parent_id`) REFERENCES `files_file_system`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "files_file_system_resource_type_enum" CHECK("files_file_system"."resource_type" IN ('static', 'secured')),
	CONSTRAINT "files_file_system_file_type_enum" CHECK("files_file_system"."file_type" IN ('file', 'directory'))
);
--> statement-breakpoint
CREATE INDEX `idx_fs_rtype_ftype_parent` ON `files_file_system` (`resource_type`,`file_type`,`parent_id`);--> statement-breakpoint
CREATE INDEX `idx_fs_rtype_ftype` ON `files_file_system` (`resource_type`,`file_type`);--> statement-breakpoint
CREATE INDEX `idx_fs_path` ON `files_file_system` (`path`);--> statement-breakpoint
CREATE INDEX `idx_fs_parent` ON `files_file_system` (`parent_id`);--> statement-breakpoint
CREATE TABLE `files_access_path` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`resource_type` text DEFAULT 'static' NOT NULL,
	`access_name` text,
	`write_access` integer DEFAULT false NOT NULL,
	`path` text DEFAULT '' NOT NULL,
	`allow_sub_path_access` integer DEFAULT true NOT NULL,
	CONSTRAINT "files_access_path_resource_type_enum" CHECK("files_access_path"."resource_type" IN ('static', 'secured'))
);
--> statement-breakpoint
CREATE TABLE `files_secured_access_key` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`path` text NOT NULL,
	`access_key` text NOT NULL,
	`access_till` integer NOT NULL,
	`access_limit` integer,
	`accessed_count` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `files_secured_access_key_access_key_unique` ON `files_secured_access_key` (`access_key`);--> statement-breakpoint
CREATE TABLE `friendships` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`requester_id` text NOT NULL,
	`addressee_id` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`accepted_at` integer,
	FOREIGN KEY (`requester_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`addressee_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "friendships_not_self" CHECK("friendships"."requester_id" <> "friendships"."addressee_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `friendships_pair_idx` ON `friendships` (case when "requester_id" < "addressee_id" then "requester_id" else "addressee_id" end,case when "requester_id" < "addressee_id" then "addressee_id" else "requester_id" end);--> statement-breakpoint
CREATE INDEX `friendships_addressee_idx` ON `friendships` (`addressee_id`,`status`);--> statement-breakpoint
CREATE INDEX `friendships_requester_idx` ON `friendships` (`requester_id`,`status`);--> statement-breakpoint
CREATE TABLE `invitation` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`email` text NOT NULL,
	`role` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`expires_at` integer NOT NULL,
	`inviter_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`inviter_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "invitation_status_enum" CHECK("invitation"."status" IN ('pending', 'accepted', 'rejected', 'canceled'))
);
--> statement-breakpoint
CREATE INDEX `invitation_org_idx` ON `invitation` (`organization_id`);--> statement-breakpoint
CREATE INDEX `invitation_email_idx` ON `invitation` (`email`);--> statement-breakpoint
CREATE TABLE `ledger_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`user_id` text NOT NULL,
	`booking_id` text,
	`payment_id` text,
	`direction` text NOT NULL,
	`type` text NOT NULL,
	`amount` integer NOT NULL,
	`currency` text NOT NULL,
	`memo` text,
	`provider_event_id` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ledger_entries_direction_enum" CHECK("ledger_entries"."direction" IN ('debit', 'credit')),
	CONSTRAINT "ledger_entries_type_enum" CHECK("ledger_entries"."type" IN ('payment', 'refund', 'discount', 'adjustment'))
);
--> statement-breakpoint
CREATE INDEX `ledger_user_created_idx` ON `ledger_entries` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ledger_booking_idx` ON `ledger_entries` (`booking_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `ledger_provider_event_idx` ON `ledger_entries` (`provider_event_id`);--> statement-breakpoint
CREATE TABLE `member` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `member_org_user_unique` ON `member` (`organization_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `member_user_idx` ON `member` (`user_id`);--> statement-breakpoint
CREATE TABLE `message_suppression` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`address` text NOT NULL,
	`channel` text NOT NULL,
	`scope` text DEFAULT 'all' NOT NULL,
	`reason` text NOT NULL,
	`source` text,
	`campaign_id` text,
	CONSTRAINT "message_suppression_channel_enum" CHECK("message_suppression"."channel" IN ('email', 'in_app', 'sms', 'whatsapp')),
	CONSTRAINT "message_suppression_scope_enum" CHECK("message_suppression"."scope" IN ('all', 'marketing'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `message_suppression_address_channel_scope_idx` ON `message_suppression` (`address`,`channel`,`scope`);--> statement-breakpoint
CREATE TABLE `notification_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`recipient_id` text,
	`recipient_email` text,
	`recipient_phone` text,
	`channel` text NOT NULL,
	`kind` text DEFAULT 'transactional' NOT NULL,
	`event` text,
	`campaign_id` text,
	`payload` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer NOT NULL,
	`last_error` text,
	`provider_message_id` text,
	`delivered_at` integer,
	`opened_at` integer,
	`clicked_at` integer,
	`bounced_at` integer,
	`complained_at` integer,
	`delayed_at` integer,
	`rejected_at` integer,
	`render_failed_at` integer,
	`dedupe_key` text,
	FOREIGN KEY (`recipient_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaign`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "notification_outbox_channel_enum" CHECK("notification_outbox"."channel" IN ('email', 'in_app', 'sms', 'whatsapp')),
	CONSTRAINT "notification_outbox_kind_enum" CHECK("notification_outbox"."kind" IN ('transactional', 'marketing')),
	CONSTRAINT "notification_outbox_event_enum" CHECK("notification_outbox"."event" IN ('booking_paid', 'first_booking', 'birthday_booking', 'manual_adjustment', 'wallet_credited', 'ticket_created', 'ticket_reply', 'ticket_resolved', 'friend_request', 'friend_accepted', 'staff_invitation')),
	CONSTRAINT "notification_outbox_status_enum" CHECK("notification_outbox"."status" IN ('pending', 'processing', 'sent', 'failed'))
);
--> statement-breakpoint
CREATE INDEX `notification_outbox_due_idx` ON `notification_outbox` (`kind`,`status`,`next_attempt_at`);--> statement-breakpoint
CREATE INDEX `notification_outbox_campaign_idx` ON `notification_outbox` (`campaign_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `notification_outbox_dedupe_idx` ON `notification_outbox` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `notification_outbox_recipient_idx` ON `notification_outbox` (`recipient_id`);--> statement-breakpoint
CREATE INDEX `notification_outbox_pending_idx` ON `notification_outbox` (`next_attempt_at`) WHERE "notification_outbox"."status" = 'pending';--> statement-breakpoint
CREATE INDEX `notification_outbox_provider_message_idx` ON `notification_outbox` (`provider_message_id`) WHERE "notification_outbox"."provider_message_id" is not null;--> statement-breakpoint
CREATE INDEX `notification_outbox_dedupe_prefix_idx` ON `notification_outbox` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `notification_outbox_created_idx` ON `notification_outbox` (`created_at`);--> statement-breakpoint
CREATE INDEX `notification_outbox_recipient_event_idx` ON `notification_outbox` (`recipient_email`,`event`,`created_at`);--> statement-breakpoint
CREATE TABLE `notification_prefs` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`user_id` text NOT NULL,
	`channel` text NOT NULL,
	`kind` text DEFAULT 'transactional' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`consent_source` text,
	`consent_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "notification_prefs_channel_enum" CHECK("notification_prefs"."channel" IN ('email', 'in_app', 'sms', 'whatsapp')),
	CONSTRAINT "notification_prefs_kind_enum" CHECK("notification_prefs"."kind" IN ('transactional', 'marketing'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_prefs_user_channel_kind_idx` ON `notification_prefs` (`user_id`,`channel`,`kind`);--> statement-breakpoint
CREATE TABLE `notification_template` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`event` text NOT NULL,
	`channel` text NOT NULL,
	`locale` text NOT NULL,
	`subject` text NOT NULL,
	`body` text,
	`html` text,
	`text` text,
	`revision` integer DEFAULT 0 NOT NULL,
	`provider_template_id` text,
	`enabled` integer DEFAULT true NOT NULL,
	CONSTRAINT "notification_template_event_enum" CHECK("notification_template"."event" IN ('booking_paid', 'first_booking', 'birthday_booking', 'manual_adjustment', 'wallet_credited', 'ticket_created', 'ticket_reply', 'ticket_resolved', 'friend_request', 'friend_accepted', 'staff_invitation')),
	CONSTRAINT "notification_template_channel_enum" CHECK("notification_template"."channel" IN ('email', 'in_app', 'sms', 'whatsapp')),
	CONSTRAINT "notification_template_locale_enum" CHECK("notification_template"."locale" IN ('en', 'fr'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_template_key_idx` ON `notification_template` (`event`,`channel`,`locale`);--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`user_id` text NOT NULL,
	`event` text,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`href` text,
	`read_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "notifications_event_enum" CHECK("notifications"."event" IN ('booking_paid', 'first_booking', 'birthday_booking', 'manual_adjustment', 'wallet_credited', 'ticket_created', 'ticket_reply', 'ticket_resolved', 'friend_request', 'friend_accepted', 'staff_invitation'))
);
--> statement-breakpoint
CREATE INDEX `notifications_user_created_idx` ON `notifications` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `organization` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text,
	`logo` text,
	`metadata` text,
	`client_code` text NOT NULL,
	`parent_organization_id` text,
	`region` text,
	`city` text,
	`address` text,
	`timezone` text,
	`currency` text,
	`is_default_location` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`parent_organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `organization_slug_unique` ON `organization` (`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `organization_client_code_unique` ON `organization` (`client_code`);--> statement-breakpoint
CREATE INDEX `organization_parent_idx` ON `organization` (`parent_organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `organization_default_location_unique` ON `organization` (`is_default_location`) WHERE is_default_location = true;--> statement-breakpoint
CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`booking_id` text NOT NULL,
	`user_id` text NOT NULL,
	`status` text DEFAULT 'awaiting_payment' NOT NULL,
	`method` text NOT NULL,
	`amount` integer NOT NULL,
	`currency` text NOT NULL,
	`reference` text,
	`provider_event_id` text,
	`claimed_at` integer,
	`captured_at` integer,
	`note` text,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "payments_status_enum" CHECK("payments"."status" IN ('awaiting_payment', 'pending_verification', 'paid', 'rejected', 'refunded'))
);
--> statement-breakpoint
CREATE INDEX `payments_booking_idx` ON `payments` (`booking_id`);--> statement-breakpoint
CREATE INDEX `payments_user_idx` ON `payments` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `payments_provider_event_idx` ON `payments` (`provider_event_id`);--> statement-breakpoint
CREATE TABLE `personalization_answers` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`user_id` text NOT NULL,
	`question_id` text NOT NULL,
	`value` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_id`) REFERENCES `personalization_questions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `personalization_answers_user_question_uidx` ON `personalization_answers` (`user_id`,`question_id`);--> statement-breakpoint
CREATE INDEX `personalization_answers_user_idx` ON `personalization_answers` (`user_id`);--> statement-breakpoint
CREATE INDEX `personalization_answers_question_idx` ON `personalization_answers` (`question_id`);--> statement-breakpoint
CREATE TABLE `personalization_questions` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`prompt` text NOT NULL,
	`type` text NOT NULL,
	`options` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`required` integer DEFAULT true NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	CONSTRAINT "personalization_questions_type_enum" CHECK("personalization_questions"."type" IN ('single', 'multi', 'text'))
);
--> statement-breakpoint
CREATE INDEX `personalization_questions_active_sort_idx` ON `personalization_questions` (`active`,`sort_order`);--> statement-breakpoint
CREATE INDEX `personalization_questions_created_idx` ON `personalization_questions` (`created_at`);--> statement-breakpoint
CREATE TABLE `phone_verification` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`phone` text NOT NULL,
	`code_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`consumed_at` integer
);
--> statement-breakpoint
CREATE INDEX `phone_verification_phone_idx` ON `phone_verification` (`phone`,`expires_at`);--> statement-breakpoint
CREATE TABLE `rate_limit` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`count` integer NOT NULL,
	`last_request` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rate_limit_key_unique` ON `rate_limit` (`key`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`token` text NOT NULL,
	`expires_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`impersonated_by` text,
	`active_organization_id` text,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE INDEX `session_user_id_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE TABLE `studio_session_occurrences` (
	`version` integer DEFAULT 0 NOT NULL,
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`session_id` text NOT NULL,
	`occurs_on` text NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`capacity` integer NOT NULL,
	`prices` text,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`edited` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `studio_sessions`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "studio_session_occurrences_status_enum" CHECK("studio_session_occurrences"."status" IN ('scheduled', 'cancelled'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `studio_session_occurrences_session_day_idx` ON `studio_session_occurrences` (`session_id`,`occurs_on`);--> statement-breakpoint
CREATE INDEX `studio_session_occurrences_starts_idx` ON `studio_session_occurrences` (`starts_at`);--> statement-breakpoint
CREATE TABLE `studio_sessions` (
	`version` integer DEFAULT 0 NOT NULL,
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`title` text NOT NULL,
	`category` text NOT NULL,
	`capacity` integer NOT NULL,
	`location` text,
	`attendance_mode` text DEFAULT 'either' NOT NULL,
	`published` integer DEFAULT false NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`photos` text NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`included` text,
	`schedule_line` text,
	`group_size` text,
	`age_min` integer,
	`age_max` integer,
	`age_waiver` integer DEFAULT false NOT NULL,
	`booking_type` text DEFAULT 'bookable' NOT NULL,
	`color` text DEFAULT 'pink' NOT NULL,
	`pricing` text NOT NULL,
	`prices` text,
	`pattern` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "studio_sessions_category_enum" CHECK("studio_sessions"."category" IN ('kids', 'adults', 'birthday', 'school', 'drop_in', 'private', 'other')),
	CONSTRAINT "studio_sessions_attendance_mode_enum" CHECK("studio_sessions"."attendance_mode" IN ('stay', 'drop_off', 'either')),
	CONSTRAINT "studio_sessions_booking_type_enum" CHECK("studio_sessions"."booking_type" IN ('bookable', 'enquire_only'))
);
--> statement-breakpoint
CREATE INDEX `studio_sessions_published_sort_idx` ON `studio_sessions` (`published`,`sort_order`);--> statement-breakpoint
CREATE TABLE `ticket_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`ticket_id` text NOT NULL,
	`author_id` text NOT NULL,
	`author_type` text NOT NULL,
	`body` text NOT NULL,
	`attachments` text,
	`organization_id` text,
	FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ticket_messages_author_type_enum" CHECK("ticket_messages"."author_type" IN ('customer', 'staff', 'system'))
);
--> statement-breakpoint
CREATE INDEX `ticket_messages_ticket_created_idx` ON `ticket_messages` (`ticket_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ticket_messages_organization_idx` ON `ticket_messages` (`organization_id`);--> statement-breakpoint
CREATE INDEX `ticket_messages_author_idx` ON `ticket_messages` (`author_id`);--> statement-breakpoint
CREATE TABLE `tickets` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`raised_by` text NOT NULL,
	`subject` text NOT NULL,
	`category` text NOT NULL,
	`subcategory` text,
	`status` text DEFAULT 'open' NOT NULL,
	`priority` text DEFAULT 'normal' NOT NULL,
	`current_owner` text,
	`booking_id` text,
	`closed_at` integer,
	`organization_id` text,
	FOREIGN KEY (`raised_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`current_owner`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "tickets_category_enum" CHECK("tickets"."category" IN ('booking', 'billing', 'account_website', 'feedback', 'general')),
	CONSTRAINT "tickets_status_enum" CHECK("tickets"."status" IN ('open', 'in_progress', 'waiting_on_customer', 'resolved', 'closed')),
	CONSTRAINT "tickets_priority_enum" CHECK("tickets"."priority" IN ('low', 'normal', 'high', 'urgent'))
);
--> statement-breakpoint
CREATE INDEX `tickets_raised_by_idx` ON `tickets` (`raised_by`);--> statement-breakpoint
CREATE INDEX `tickets_owner_idx` ON `tickets` (`current_owner`);--> statement-breakpoint
CREATE INDEX `tickets_status_idx` ON `tickets` (`status`);--> statement-breakpoint
CREATE INDEX `tickets_created_idx` ON `tickets` (`created_at`);--> statement-breakpoint
CREATE INDEX `tickets_organization_idx` ON `tickets` (`organization_id`);--> statement-breakpoint
CREATE INDEX `tickets_booking_idx` ON `tickets` (`booking_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`name` text,
	`email` text,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`locale` text DEFAULT 'en' NOT NULL,
	`phone` text,
	`phone_verified` integer DEFAULT false NOT NULL,
	`role` text DEFAULT 'user' NOT NULL,
	`platform_role` text,
	`status` text DEFAULT 'active' NOT NULL,
	`password_set` integer DEFAULT false NOT NULL,
	`username` text,
	`display_username` text,
	`banned` integer DEFAULT false,
	`ban_reason` text,
	`ban_expires` integer,
	`bauth_created_at` integer NOT NULL,
	`bauth_updated_at` integer NOT NULL,
	CONSTRAINT "users_locale_enum" CHECK("users"."locale" IN ('en', 'fr')),
	CONSTRAINT "users_role_enum" CHECK("users"."role" IN ('admin', 'member', 'user')),
	CONSTRAINT "users_status_enum" CHECK("users"."status" IN ('active', 'inactive', 'suspended', 'deleted'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`) WHERE "users"."email" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);--> statement-breakpoint
CREATE INDEX `users_created_idx` ON `users` (`created_at`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `wallet_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`user_id` text NOT NULL,
	`direction` text NOT NULL,
	`event_type` text,
	`source_type` text NOT NULL,
	`source_id` text NOT NULL,
	`coins` integer NOT NULL,
	`memo` text,
	`order_id` text,
	`reserved_until` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "wallet_ledger_direction_enum" CHECK("wallet_ledger"."direction" IN ('debit', 'credit')),
	CONSTRAINT "wallet_ledger_event_type_enum" CHECK("wallet_ledger"."event_type" IN ('booking_paid', 'first_booking', 'birthday_booking', 'manual_adjustment', 'wallet_credited', 'ticket_created', 'ticket_reply', 'ticket_resolved', 'friend_request', 'friend_accepted', 'staff_invitation'))
);
--> statement-breakpoint
CREATE INDEX `wallet_user_created_idx` ON `wallet_ledger` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `wallet_reserved_until_idx` ON `wallet_ledger` (`reserved_until`);--> statement-breakpoint
CREATE UNIQUE INDEX `wallet_earn_idempotent_idx` ON `wallet_ledger` (`source_type`,`source_id`,`event_type`);--> statement-breakpoint
CREATE INDEX `wallet_order_idx` ON `wallet_ledger` (`order_id`);