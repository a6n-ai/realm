CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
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
	`updated_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);

--> statement-breakpoint
CREATE INDEX `account_user_id_idx` ON `account` (`user_id`);
--> statement-breakpoint
CREATE TABLE `addons` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`plan_id` text NOT NULL,
	`fallback_plan_ids` text DEFAULT '[]' NOT NULL,
	`price_per_tiffin` integer NOT NULL,
	`tu_amount` integer DEFAULT '1.00' NOT NULL,
	`max_qty` integer DEFAULT 5 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `addons_key_uq` ON `addons` (`key`);
--> statement-breakpoint
CREATE TABLE `address_tags` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`charge_type` text DEFAULT 'none' NOT NULL,
	`charge_value` integer DEFAULT '0.00' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `address_tags_name_unique` ON `address_tags` (`name`);
--> statement-breakpoint
CREATE INDEX `address_tags_active_idx` ON `address_tags` (`active`);
--> statement-breakpoint
CREATE INDEX `address_tags_org_idx` ON `address_tags` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `app` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`timezone` text DEFAULT 'America/Toronto' NOT NULL,
	`cutoff_hour` integer DEFAULT 18 NOT NULL,
	`default_max_pauses` integer,
	`default_max_pause_days_total` integer,
	`default_max_pause_stretch_days` integer,
	`min_tiffins_per_week` integer DEFAULT 3 NOT NULL,
	`max_tiffins_per_week` integer DEFAULT 7 NOT NULL,
	`max_discount_pct` integer DEFAULT 25 NOT NULL,
	`currency` text DEFAULT 'INR' NOT NULL,
	`default_country` text,
	`lead_assignment` text,
	`tracked_email_events` text,
	`meal_types` text,
	`discount_policy` text,
	`payment_config` text,
	`integrations_config` text,
	`support_hours` text,
	`max_wallet_balance` integer,
	`max_coin_pct_of_subtotal` integer,
	`max_coin_redeem_pct_of_balance` integer,
	`coin_earn_pct` real DEFAULT 0 NOT NULL,
	`referral_mode` text DEFAULT 'flat' NOT NULL,
	`referral_referrer_value` integer DEFAULT 0 NOT NULL,
	`referral_friend_value` integer DEFAULT 0 NOT NULL,
	`referral_max_per_referrer` integer,
	`province_taxes` text,
	`profitability_assumptions` text
);

--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`entity` text NOT NULL,
	`entity_public_id` text NOT NULL,
	`operation` text NOT NULL,
	`changes` text,
	CONSTRAINT "audit_log_operation_enum" CHECK("audit_log"."operation" IN ('create', 'update', 'delete', 'read', 'login', 'logout', 'login_failed'))
);

--> statement-breakpoint
CREATE TABLE `campaign` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`name` text NOT NULL,
	`channels` text NOT NULL,
	`audience` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`scheduled_at` integer,
	`sent_at` integer,
	`counts` text DEFAULT '{}' NOT NULL,
	`system_key` text,
	`brand` text,
	CONSTRAINT "campaign_status_enum" CHECK("campaign"."status" IN ('draft', 'scheduled', 'sending', 'sent', 'completed', 'paused', 'cancelled'))
);

--> statement-breakpoint
CREATE INDEX `campaign_status_scheduled_idx` ON `campaign` (`status`,`scheduled_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_system_key_idx` ON `campaign` (`system_key`);
--> statement-breakpoint
CREATE TABLE `campaign_content` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`campaign_id` text NOT NULL,
	`channel` text NOT NULL,
	`locale` text NOT NULL,
	`subject` text NOT NULL,
	`body` text,
	`html` text,
	`text` text,
	`revision` integer DEFAULT 0 NOT NULL,
	`provider_template_id` text,
	`attachments` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaign`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "campaign_content_channel_enum" CHECK("campaign_content"."channel" IN ('email', 'in_app', 'sms', 'whatsapp')),
	CONSTRAINT "campaign_content_locale_enum" CHECK("campaign_content"."locale" IN ('en', 'fr'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_content_key_idx` ON `campaign_content` (`campaign_id`,`channel`,`locale`);
--> statement-breakpoint
CREATE TABLE `category_cost_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`category` text NOT NULL,
	`plan_id` text,
	`tu` integer,
	`cost_base` integer DEFAULT '0.00' NOT NULL,
	`cost_per_tu` integer DEFAULT '0.0000' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `category_cost_rates_scope_unique` ON `category_cost_rates` (case when "category" is null then '' else "category" end,case when "plan_id" is null then '' else "plan_id" end,case when "organization_id" is null then '' else "organization_id" end,case when "tu" is null then '' else "tu" end);
--> statement-breakpoint
CREATE TABLE `category_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`category_id` text,
	`plan_id` text,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `category_plans_category_plan_unique` ON `category_plans` (`category_id`,`plan_id`);
--> statement-breakpoint
CREATE INDEX `category_plans_plan_idx` ON `category_plans` (`plan_id`);
--> statement-breakpoint
CREATE TABLE `category_swap_pairs` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`from_category_id` text,
	`to_category_id` text,
	`plan_id` text,
	`organization_id` text,
	`exchange_overrides` text DEFAULT '[]' NOT NULL,
	`natural_fallback` integer DEFAULT true NOT NULL,
	`receives_missing` integer DEFAULT false NOT NULL,
	`meal_size_id` text,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`meal_size_id`) REFERENCES `meal_sizes`(`id`) ON UPDATE no action ON DELETE cascade
);

--> statement-breakpoint
CREATE UNIQUE INDEX `category_swap_pairs_pair_unique` ON `category_swap_pairs` (`from_category_id`,`to_category_id`,`plan_id`) WHERE "category_swap_pairs"."meal_size_id" IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX `category_swap_pairs_pair_meal_size_unique` ON `category_swap_pairs` (`from_category_id`,`to_category_id`,`meal_size_id`) WHERE "category_swap_pairs"."meal_size_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX `category_swap_pairs_meal_size_idx` ON `category_swap_pairs` (`meal_size_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `category_swap_pairs_pair_null_plan_unique` ON `category_swap_pairs` (`from_category_id`,`to_category_id`) WHERE "category_swap_pairs"."plan_id" IS NULL AND "category_swap_pairs"."meal_size_id" IS NULL;
--> statement-breakpoint
CREATE INDEX `category_swap_pairs_to_category_idx` ON `category_swap_pairs` (`to_category_id`);
--> statement-breakpoint
CREATE INDEX `category_swap_pairs_plan_idx` ON `category_swap_pairs` (`plan_id`);
--> statement-breakpoint
CREATE TABLE `coin_rate` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`currency` text NOT NULL,
	`value_per_coin` integer NOT NULL
);

--> statement-breakpoint
CREATE INDEX `coin_rate_currency_created_idx` ON `coin_rate` (`currency`,`created_at`);
--> statement-breakpoint
CREATE TABLE `contact_list` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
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
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`list_id` text NOT NULL,
	`email` text,
	`phone` text,
	`name` text,
	`vars` text DEFAULT '{}' NOT NULL,
	`unsubscribed_at` integer,
	FOREIGN KEY (`list_id`) REFERENCES `contact_list`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `contact_list_member_email_idx` ON `contact_list_member` (`list_id`,`email`);
--> statement-breakpoint
CREATE UNIQUE INDEX `contact_list_member_phone_idx` ON `contact_list_member` (`list_id`,`phone`);
--> statement-breakpoint
CREATE TABLE `coupon_redemptions` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`coupon_id` text NOT NULL,
	`user_id` text NOT NULL,
	`order_id` text NOT NULL,
	`redeemed_by` text,
	`amount_applied` integer NOT NULL,
	`context` text,
	`organization_id` text,
	FOREIGN KEY (`coupon_id`) REFERENCES `coupons`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`redeemed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE INDEX `coupon_redemptions_coupon_idx` ON `coupon_redemptions` (`coupon_id`);
--> statement-breakpoint
CREATE INDEX `coupon_redemptions_user_idx` ON `coupon_redemptions` (`user_id`);
--> statement-breakpoint
CREATE INDEX `coupon_redemptions_order_idx` ON `coupon_redemptions` (`order_id`);
--> statement-breakpoint
CREATE INDEX `coupon_redemptions_organization_idx` ON `coupon_redemptions` (`organization_id`);
--> statement-breakpoint
CREATE INDEX `coupon_redemptions_redeemed_by_idx` ON `coupon_redemptions` (`redeemed_by`);
--> statement-breakpoint
CREATE TABLE `coupons` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`code` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`value_pct` integer,
	`value_amount` integer,
	`cap_pct` integer,
	`cap_amount` integer,
	`min_subtotal` integer,
	`max_redemptions` integer,
	`max_per_user` integer,
	`redemption_count` integer DEFAULT 0 NOT NULL,
	`stackable` integer DEFAULT false NOT NULL,
	`auto_apply` integer DEFAULT false NOT NULL,
	`visible` integer DEFAULT true NOT NULL,
	`plan_types` text DEFAULT '[]' NOT NULL,
	`allowed_payment_methods` text DEFAULT '[]' NOT NULL,
	`starts_at` integer,
	`expires_at` integer,
	`owner_user_id` text,
	`ist_date` text,
	`active` integer DEFAULT true NOT NULL,
	`config` text,
	`organization_id` text,
	`customer_group_id` text,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`customer_group_id`) REFERENCES `coin_grant_groups`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "coupons_kind_enum" CHECK("coupons"."kind" IN ('percentage', 'fixed', 'free_delivery', 'first_order', 'rep_daily', 'rep_code'))
);

--> statement-breakpoint
CREATE INDEX `coupons_kind_active_idx` ON `coupons` (`kind`,`active`);
--> statement-breakpoint
CREATE INDEX `coupons_code_upper_idx` ON `coupons` (upper("code"));
--> statement-breakpoint
CREATE UNIQUE INDEX `coupons_rep_daily_unique` ON `coupons` (`owner_user_id`,`ist_date`) WHERE "coupons"."kind" = 'rep_daily';
--> statement-breakpoint
CREATE UNIQUE INDEX `coupons_code_uq` ON `coupons` (`code`);
--> statement-breakpoint
CREATE TABLE `cron_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`job` text NOT NULL,
	`trigger` text NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	`ok` integer,
	`summary` text,
	`error` text
);

--> statement-breakpoint
CREATE INDEX `cron_runs_job_started_idx` ON `cron_runs` (`job`,`started_at`);
--> statement-breakpoint
CREATE TABLE `custom_meal_pricing` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`category_id` text,
	`plan_id` text NOT NULL,
	`price_per_tu` integer NOT NULL,
	`max_tu` integer,
	`active` integer DEFAULT true NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `custom_meal_pricing_category_plan_unique` ON `custom_meal_pricing` (`category_id`,`plan_id`);
--> statement-breakpoint
CREATE INDEX `custom_meal_pricing_plan_idx` ON `custom_meal_pricing` (`plan_id`);
--> statement-breakpoint
CREATE TABLE `customer_addresses` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`user_id` text NOT NULL,
	`label` text NOT NULL,
	`full_name` text,
	`address_line` text NOT NULL,
	`address_unit` text,
	`city` text NOT NULL,
	`province` text,
	`postal_code` text NOT NULL,
	`delivery_instructions` text,
	`lat` integer,
	`lng` integer,
	`is_default` integer DEFAULT false NOT NULL,
	`archived_at` integer,
	`organization_id` text,
	`address_tag_id` text,
	`delivery_strategy_id` text,
	`delivery_strategy_ids` text DEFAULT '[]' NOT NULL,
	`delivery_tag_id` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`address_tag_id`) REFERENCES `address_tags`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`delivery_strategy_id`) REFERENCES `delivery_strategies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`delivery_tag_id`) REFERENCES `delivery_strategy_groups`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `customer_addresses_one_default` ON `customer_addresses` (`user_id`) WHERE "customer_addresses"."is_default" AND "customer_addresses"."archived_at" IS NULL;
--> statement-breakpoint
CREATE INDEX `customer_addresses_user_idx` ON `customer_addresses` (`user_id`);
--> statement-breakpoint
CREATE INDEX `customer_addresses_org_idx` ON `customer_addresses` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `customer_group_actions` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`group_id` text NOT NULL,
	`kind` text NOT NULL,
	`params` text DEFAULT '{}' NOT NULL,
	`result` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`group_id`) REFERENCES `coin_grant_groups`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE INDEX `customer_group_actions_group_created_idx` ON `customer_group_actions` (`group_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE `coin_grant_group_members` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`group_id` text NOT NULL,
	`user_id` text NOT NULL,
	`awarded` integer,
	FOREIGN KEY (`group_id`) REFERENCES `coin_grant_groups`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `coin_grant_group_members_group_user_unique` ON `coin_grant_group_members` (`group_id`,`user_id`);
--> statement-breakpoint
CREATE TABLE `coin_grant_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`name` text NOT NULL,
	`filters` text NOT NULL,
	`member_count` integer DEFAULT 0 NOT NULL,
	`contact_list_public_id` text,
	`coins` integer,
	`memo` text,
	`awarded_count` integer DEFAULT 0 NOT NULL,
	`capped_count` integer DEFAULT 0 NOT NULL,
	`no_email_count` integer DEFAULT 0 NOT NULL
);

--> statement-breakpoint
CREATE TABLE `cutoff_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`from_date` text NOT NULL,
	`until_date` text,
	`hour` integer NOT NULL,
	`cancelled_at` integer
);

--> statement-breakpoint
CREATE TABLE `deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`order_id` text NOT NULL,
	`delivery_date` text NOT NULL,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`cutoff_at` integer NOT NULL,
	`tiffin_units` integer DEFAULT 1 NOT NULL,
	`covers_dates` text,
	`merged_into_delivery_id` text,
	`makeup_for_delivery_id` text,
	`pooled_at` integer,
	`complimentary_note` text,
	`complimentary_for_delivery_id` text,
	`address_id` text,
	`full_name` text,
	`address_line` text,
	`address_unit` text,
	`city` text,
	`postal_code` text,
	`delivery_instructions` text,
	`delivery_strategy_id` text,
	`delivery_strategy_ids` text DEFAULT '[]' NOT NULL,
	`delivery_tag_id` text,
	`address_tag_id` text,
	`zone_id` text,
	`route_driver_serial` text,
	`route_driver_name` text,
	`route_stop_number` integer,
	`route_synced_at` integer,
	`optimo_completion_status` text,
	`optimo_completed_at` integer,
	`optimo_completion_note` text,
	`holiday_id` text,
	`holiday_extra_for_delivery_id` text,
	`organization_id` text,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`address_id`) REFERENCES `customer_addresses`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`delivery_strategy_id`) REFERENCES `delivery_strategies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`delivery_tag_id`) REFERENCES `delivery_strategy_groups`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`address_tag_id`) REFERENCES `address_tags`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`zone_id`) REFERENCES `delivery_zones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`holiday_id`) REFERENCES `holidays`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "deliveries_status_enum" CHECK("deliveries"."status" IN ('scheduled', 'paused', 'skipped', 'cancelled'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `deliveries_order_date_unique` ON `deliveries` (`order_id`,`delivery_date`);
--> statement-breakpoint
CREATE UNIQUE INDEX `deliveries_makeup_unique` ON `deliveries` (`makeup_for_delivery_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `deliveries_complimentary_for_unique` ON `deliveries` (`complimentary_for_delivery_id`);
--> statement-breakpoint
CREATE INDEX `deliveries_date_idx` ON `deliveries` (`delivery_date`);
--> statement-breakpoint
CREATE INDEX `deliveries_zone_idx` ON `deliveries` (`zone_id`);
--> statement-breakpoint
CREATE INDEX `deliveries_address_idx` ON `deliveries` (`address_id`);
--> statement-breakpoint
CREATE INDEX `deliveries_delivery_strategy_idx` ON `deliveries` (`delivery_strategy_id`);
--> statement-breakpoint
CREATE INDEX `deliveries_address_tag_idx` ON `deliveries` (`address_tag_id`);
--> statement-breakpoint
CREATE INDEX `deliveries_delivery_tag_idx` ON `deliveries` (`delivery_tag_id`);
--> statement-breakpoint
CREATE INDEX `deliveries_merged_into_idx` ON `deliveries` (`merged_into_delivery_id`) WHERE "deliveries"."merged_into_delivery_id" is not null;
--> statement-breakpoint
CREATE INDEX `deliveries_organization_idx` ON `deliveries` (`organization_id`);
--> statement-breakpoint
CREATE INDEX `deliveries_holiday_idx` ON `deliveries` (`holiday_id`) WHERE "deliveries"."holiday_id" is not null;
--> statement-breakpoint
CREATE INDEX `deliveries_holiday_extra_for_idx` ON `deliveries` (`holiday_extra_for_delivery_id`) WHERE "deliveries"."holiday_extra_for_delivery_id" is not null;
--> statement-breakpoint
CREATE TABLE `delivery_category_swaps` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`delivery_id` text,
	`from_category` text NOT NULL,
	`to_category` text NOT NULL,
	`qty_from` integer NOT NULL,
	`qty_to` integer NOT NULL,
	`from_row` integer,
	`for_date` text,
	`receive_tu` real,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE INDEX `delivery_category_swaps_delivery_idx` ON `delivery_category_swaps` (`delivery_id`);
--> statement-breakpoint
CREATE INDEX `delivery_category_swaps_organization_idx` ON `delivery_category_swaps` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `delivery_charge_configs` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`base_charge` integer DEFAULT '0.00' NOT NULL,
	`store_lat` integer,
	`store_lng` integer,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE INDEX `delivery_charge_configs_org_idx` ON `delivery_charge_configs` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `delivery_dish_picks` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`delivery_id` text NOT NULL,
	`dish_id` text NOT NULL,
	`quantity` integer DEFAULT 0 NOT NULL,
	`auto_quantity` integer DEFAULT 0 NOT NULL,
	`copied_quantity` integer,
	`organization_id` text,
	FOREIGN KEY (`delivery_id`) REFERENCES `deliveries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`dish_id`) REFERENCES `dishes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "delivery_dish_picks_quantity_positive" CHECK("delivery_dish_picks"."quantity" >= 0),
	CONSTRAINT "delivery_dish_picks_auto_quantity_positive" CHECK("delivery_dish_picks"."auto_quantity" >= 0)
);

--> statement-breakpoint
CREATE UNIQUE INDEX `delivery_dish_picks_delivery_dish_unique` ON `delivery_dish_picks` (`delivery_id`,`dish_id`);
--> statement-breakpoint
CREATE TABLE `delivery_extra_tiffins` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`delivery_id` text,
	`eat_date` text NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE INDEX `delivery_extra_tiffins_delivery_idx` ON `delivery_extra_tiffins` (`delivery_id`);
--> statement-breakpoint
CREATE INDEX `delivery_extra_tiffins_organization_idx` ON `delivery_extra_tiffins` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `delivery_frequencies` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`days_per_week` integer NOT NULL,
	`weekdays` text,
	`food_category` text DEFAULT 'tiffin' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `delivery_frequencies_key_uq` ON `delivery_frequencies` (`key`);
--> statement-breakpoint
CREATE TABLE `delivery_moves` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`order_id` text NOT NULL,
	`from_delivery_id` text,
	`to_delivery_id` text NOT NULL,
	`from_eat_date` text,
	`to_eat_date` text NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`from_delivery_id`) REFERENCES `deliveries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`to_delivery_id`) REFERENCES `deliveries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE INDEX `delivery_moves_order_idx` ON `delivery_moves` (`order_id`);
--> statement-breakpoint
CREATE INDEX `delivery_moves_from_idx` ON `delivery_moves` (`from_delivery_id`);
--> statement-breakpoint
CREATE INDEX `delivery_moves_to_idx` ON `delivery_moves` (`to_delivery_id`);
--> statement-breakpoint
CREATE INDEX `delivery_moves_organization_idx` ON `delivery_moves` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `delivery_strategies` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`charge_type` text DEFAULT 'none' NOT NULL,
	`charge_value` integer DEFAULT '0.00' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`organization_id` text,
	`group_id` text,
	`connection_id` text,
	`charge_basis` text DEFAULT 'once' NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`group_id`) REFERENCES `delivery_strategy_groups`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`connection_id`) REFERENCES `delivery_strategy_connections`(`id`) ON UPDATE no action ON DELETE set null
);

--> statement-breakpoint
CREATE UNIQUE INDEX `delivery_strategies_group_name_unique` ON `delivery_strategies` (`group_id`,`name`);
--> statement-breakpoint
CREATE INDEX `delivery_strategies_group_idx` ON `delivery_strategies` (`group_id`);
--> statement-breakpoint
CREATE INDEX `delivery_strategies_connection_idx` ON `delivery_strategies` (`connection_id`);
--> statement-breakpoint
CREATE INDEX `delivery_strategies_active_idx` ON `delivery_strategies` (`active`);
--> statement-breakpoint
CREATE INDEX `delivery_strategies_org_idx` ON `delivery_strategies` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `delivery_strategy_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`name` text NOT NULL,
	`group_id` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`group_id`) REFERENCES `delivery_strategy_groups`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE INDEX `delivery_strategy_connections_group_idx` ON `delivery_strategy_connections` (`group_id`);
--> statement-breakpoint
CREATE INDEX `delivery_strategy_connections_org_idx` ON `delivery_strategy_connections` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `delivery_strategy_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`active` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE INDEX `delivery_strategy_groups_active_idx` ON `delivery_strategy_groups` (`active`);
--> statement-breakpoint
CREATE INDEX `delivery_strategy_groups_org_idx` ON `delivery_strategy_groups` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `delivery_types` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`key` text NOT NULL,
	`label` text NOT NULL,
	`description` text,
	`requires_address` integer DEFAULT true NOT NULL,
	`requires_schedule` integer DEFAULT false NOT NULL,
	`min_subtotal` integer DEFAULT '0.00' NOT NULL,
	`discount_pct` integer DEFAULT '0.00' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `delivery_types_key_unique` ON `delivery_types` (`key`);
--> statement-breakpoint
CREATE TABLE `delivery_zone_types` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`zone_id` text NOT NULL,
	`type_id` text NOT NULL,
	FOREIGN KEY (`zone_id`) REFERENCES `delivery_zones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`type_id`) REFERENCES `delivery_types`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `delivery_zone_types_zone_type_unique` ON `delivery_zone_types` (`zone_id`,`type_id`);
--> statement-breakpoint
CREATE INDEX `delivery_zone_types_type_idx` ON `delivery_zone_types` (`type_id`);
--> statement-breakpoint
CREATE TABLE `delivery_zones` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`name` text NOT NULL,
	`radius_km` integer,
	`postal_prefixes` text DEFAULT '[]' NOT NULL,
	`slot_window` text,
	`lat` integer,
	`lng` integer,
	`active` integer DEFAULT true NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "delivery_zones_shape_check" CHECK(("delivery_zones"."radius_km" IS NULL) <> (json_array_length("delivery_zones"."postal_prefixes") = 0))
);

--> statement-breakpoint
CREATE TABLE `discounts` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`target_id` text,
	`percent` integer NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`starts_at` integer,
	`ends_at` integer,
	`min_weeks` integer,
	`min_eating_days` integer,
	`min_tiffins` integer,
	`amount` integer,
	`organization_id` text,
	`food_category` text DEFAULT 'tiffin' NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "discounts_percent_range" CHECK("discounts"."percent" >= 0 AND "discounts"."percent" <= 10000),
	CONSTRAINT "discounts_kind_check" CHECK("discounts"."kind" IN ('delivery', 'duration', 'meal_size', 'waiver_delivery', 'waiver_base', 'waiver_strategy', 'waiver_tax'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `discounts_key_unique` ON `discounts` (`key`);
--> statement-breakpoint
CREATE TABLE `dish_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`key` text NOT NULL,
	`label` text NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`selectable` integer DEFAULT false NOT NULL,
	`weekend` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`tu_unit_type` text DEFAULT 'weight' NOT NULL,
	`tu_unit_size` integer DEFAULT '8.00' NOT NULL,
	`tu_unit_label` text DEFAULT 'oz' NOT NULL,
	`max_picks_per_tiffin` integer,
	`icon` text,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "dish_categories_tuUnitType_enum" CHECK("dish_categories"."tu_unit_type" IN ('weight', 'count'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `dish_categories_key_unique` ON `dish_categories` (`key`);
--> statement-breakpoint
CREATE TABLE `dishes` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`image` text,
	`category` text,
	`plan_id` text NOT NULL,
	`kcal_per_100g` integer,
	`protein_g` integer,
	`carbs_g` integer,
	`fat_g` integer,
	`fibre_g` integer,
	`active` integer DEFAULT true NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `dishes_name_unique` ON `dishes` (`name`);
--> statement-breakpoint
CREATE INDEX `dishes_plan_idx` ON `dishes` (`plan_id`);
--> statement-breakpoint
CREATE TABLE `duration_packages` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`weeks` integer NOT NULL,
	`max_pauses` integer,
	`max_pause_days_total` integer,
	`max_pause_stretch_days` integer,
	`active` integer DEFAULT true NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `duration_packages_weeks_uq` ON `duration_packages` (`weeks`);
--> statement-breakpoint
CREATE TABLE `event_payout` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`event_type` text NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`coins` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "event_payout_event_type_check" CHECK("event_payout"."event_type" IN ('order_created', 'order_activated', 'order_completed', 'order_cancelled', 'order_paused', 'payment_received', 'refund_issued', 'menu_released', 'wallet_credited', 'wallet_redeemed', 'inquiry_created', 'inquiry_follow_up', 'inquiry_converted', 'inquiry_reinquiry', 'ticket_created', 'ticket_reply', 'ticket_resolved', 'signup', 'manual_adjustment', 'email_verification_link', 'email_otp_password_reset', 'email_otp_verification', 'account_deletion_confirm', 'password_changed', 'new_login_alert', 'review_nudge', 'staff_invitation', 'customer_invitation', 'payment_reminder', 'payment_approved', 'order_complimentary', 'holiday_declared', 'holiday_removed', 'referral_referrer', 'referral_friend', 'order_renewal_reminder', 'order_renewal_reminder_meals', 'order_receipt', 'cutoff_changed'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `event_payout_event_type_unique` ON `event_payout` (`event_type`);
--> statement-breakpoint
CREATE TABLE `files_file_system` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`resource_type` text DEFAULT 'static' NOT NULL,
	`name` text NOT NULL,
	`file_type` text DEFAULT 'file' NOT NULL,
	`size` integer,
	`parent_id` text,
	`path` text DEFAULT '' NOT NULL,
	FOREIGN KEY (`parent_id`) REFERENCES `files_file_system`(`id`) ON UPDATE no action ON DELETE cascade
);

--> statement-breakpoint
CREATE INDEX `idx_fs_rtype_ftype_parent` ON `files_file_system` (`resource_type`,`file_type`,`parent_id`);
--> statement-breakpoint
CREATE INDEX `idx_fs_rtype_ftype` ON `files_file_system` (`resource_type`,`file_type`);
--> statement-breakpoint
CREATE INDEX `idx_fs_path` ON `files_file_system` (`path`);
--> statement-breakpoint
CREATE INDEX `idx_fs_parent` ON `files_file_system` (`parent_id`);
--> statement-breakpoint
CREATE TABLE `files_access_path` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`resource_type` text DEFAULT 'static' NOT NULL,
	`access_name` text,
	`write_access` integer DEFAULT false NOT NULL,
	`path` text DEFAULT '' NOT NULL,
	`allow_sub_path_access` integer DEFAULT true NOT NULL
);

--> statement-breakpoint
CREATE TABLE `files_secured_access_key` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`path` text NOT NULL,
	`access_key` text NOT NULL,
	`access_till` integer NOT NULL,
	`access_limit` integer,
	`accessed_count` integer DEFAULT 0 NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX `files_secured_access_key_access_key_unique` ON `files_secured_access_key` (`access_key`);
--> statement-breakpoint
CREATE TABLE `food_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`image` text,
	`template` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`min_units_per_week` integer,
	`max_units_per_week` integer,
	`base_delivery_charge` integer,
	`cutoff_weekday` text,
	`cutoff_hour` integer,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "food_categories_min_units_positive" CHECK("food_categories"."min_units_per_week" >= 1),
	CONSTRAINT "food_categories_max_units_positive" CHECK("food_categories"."max_units_per_week" >= 1),
	CONSTRAINT "food_categories_delivery_charge_positive" CHECK("food_categories"."base_delivery_charge" >= 0),
	CONSTRAINT "food_categories_template_enum" CHECK("food_categories"."template" IN ('tiffin', 'healthy'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `food_categories_key_uq` ON `food_categories` (`key`);
--> statement-breakpoint
CREATE TABLE `holidays` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`organization_id` text NOT NULL,
	`date` text NOT NULL,
	`name` text NOT NULL,
	`notified_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `holidays_organization_date_unique` ON `holidays` (`organization_id`,`date`);
--> statement-breakpoint
CREATE INDEX `holidays_date_idx` ON `holidays` (`date`);
--> statement-breakpoint
CREATE TABLE `inquiries` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`full_name` text,
	`phone` text,
	`whatsapp_phone` text,
	`email` text,
	`source_id` text NOT NULL,
	`sub_source_id` text,
	`stage` text DEFAULT 'new' NOT NULL,
	`sub_status` text,
	`next_follow_up_at` integer,
	`current_owner` text,
	`customer_id` text,
	`current_order_id` text,
	`renewal_status` text,
	`renewal_status_set_at` integer,
	`renewal_status_source` text,
	`renewal_follow_up_at` integer,
	`renewal_lost_reason` text,
	`plan_interest` text,
	`meal_size_interest` text,
	`persons_interest` integer,
	`frequency_key_interest` text,
	`eating_days_interest` text,
	`postal_code` text,
	`zone_id` text,
	`preferred_start` text,
	`quoted_price` integer,
	`lost_reason` text,
	`notes` text,
	`lead_number` integer,
	`meta_lead_id` text,
	`organization_id` text,
	FOREIGN KEY (`source_id`) REFERENCES `lead_sources`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sub_source_id`) REFERENCES `lead_subsources`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`current_owner`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`customer_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`current_order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`zone_id`) REFERENCES `delivery_zones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "inquiries_name_or_phone" CHECK(coalesce(nullif(trim("inquiries"."full_name"), ''), nullif(trim("inquiries"."phone"), '')) is not null),
	CONSTRAINT "inquiries_stage_enum" CHECK("inquiries"."stage" IN ('new', 'contacted', 'quoted', 'follow_up', 'converted', 'lost')),
	CONSTRAINT "inquiries_subStatus_enum" CHECK("inquiries"."sub_status" IN ('no_response', 'responded', 'lost', 'undeliverable', 'future', 'persistent', 'expected', 'pending_payment', 'took_plan', 'took_trial')),
	CONSTRAINT "inquiries_renewalStatus_enum" CHECK("inquiries"."renewal_status" IN ('renewed', 'unresponsive', 'not_renewed', 'expected', 'follow_up', 'pending_payment')),
	CONSTRAINT "inquiries_renewalStatusSource_enum" CHECK("inquiries"."renewal_status_source" IN ('staff', 'auto')),
	CONSTRAINT "inquiries_renewalLostReason_enum" CHECK("inquiries"."renewal_lost_reason" IN ('price', 'out_of_zone', 'no_response', 'chose_competitor', 'not_ready', 'other', 'asked_to_stop')),
	CONSTRAINT "inquiries_lostReason_enum" CHECK("inquiries"."lost_reason" IN ('price', 'out_of_zone', 'no_response', 'chose_competitor', 'not_ready', 'other', 'asked_to_stop'))
);

--> statement-breakpoint
CREATE INDEX `inquiries_owner_idx` ON `inquiries` (`current_owner`);
--> statement-breakpoint
CREATE UNIQUE INDEX `inquiries_meta_lead_id_unique` ON `inquiries` (`meta_lead_id`) WHERE "inquiries"."meta_lead_id" is not null;
--> statement-breakpoint
CREATE UNIQUE INDEX `inquiries_org_lead_number_unique` ON `inquiries` (case when "organization_id" is null then '' else "organization_id" end,`lead_number`) WHERE "inquiries"."lead_number" is not null;
--> statement-breakpoint
CREATE UNIQUE INDEX `inquiries_phone_unique` ON `inquiries` (lower("phone")) WHERE "inquiries"."phone" is not null;
--> statement-breakpoint
CREATE UNIQUE INDEX `inquiries_email_unique` ON `inquiries` (lower("email")) WHERE "inquiries"."email" is not null;
--> statement-breakpoint
CREATE UNIQUE INDEX `inquiries_whatsapp_unique` ON `inquiries` (lower("whatsapp_phone")) WHERE "inquiries"."whatsapp_phone" is not null;
--> statement-breakpoint
CREATE INDEX `inquiries_created_idx` ON `inquiries` (`created_at`);
--> statement-breakpoint
CREATE INDEX `inquiries_organization_idx` ON `inquiries` (`organization_id`);
--> statement-breakpoint
CREATE INDEX `inquiries_stage_created_idx` ON `inquiries` (`stage`,`created_at`);
--> statement-breakpoint
CREATE INDEX `inquiries_source_idx` ON `inquiries` (`source_id`);
--> statement-breakpoint
CREATE INDEX `inquiries_sub_source_idx` ON `inquiries` (`sub_source_id`);
--> statement-breakpoint
CREATE INDEX `inquiries_zone_idx` ON `inquiries` (`zone_id`);
--> statement-breakpoint
CREATE INDEX `inquiries_next_follow_up_idx` ON `inquiries` (`next_follow_up_at`);
--> statement-breakpoint
CREATE INDEX `inquiries_customer_idx` ON `inquiries` (`customer_id`);
--> statement-breakpoint
CREATE INDEX `inquiries_current_order_idx` ON `inquiries` (`current_order_id`);
--> statement-breakpoint
CREATE INDEX `inquiries_renewal_follow_up_idx` ON `inquiries` (`renewal_follow_up_at`);
--> statement-breakpoint
CREATE TABLE `inquiry_activities` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`inquiry_id` text NOT NULL,
	`type` text NOT NULL,
	`note` text,
	`outcome` text,
	`amount` integer,
	`next_follow_up_at` integer,
	`from_stage` text,
	`to_stage` text,
	`from_sub_status` text,
	`to_sub_status` text,
	`order_id` text,
	`lost_reason` text,
	`details` text,
	`organization_id` text,
	FOREIGN KEY (`inquiry_id`) REFERENCES `inquiries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "inquiry_activities_type_enum" CHECK("inquiry_activities"."type" IN ('created', 'note', 'stage_change', 'converted', 'call', 'whatsapp', 'email', 'quote_sent', 'sample_sent', 'payment_link_sent', 'visit', 'callback', 'reinquiry', 'renewal_started', 'renewed', 'reminder_sent', 'reassigned', 'merged', 'match_conflict')),
	CONSTRAINT "inquiry_activities_fromStage_enum" CHECK("inquiry_activities"."from_stage" IN ('new', 'contacted', 'quoted', 'follow_up', 'converted', 'lost')),
	CONSTRAINT "inquiry_activities_toStage_enum" CHECK("inquiry_activities"."to_stage" IN ('new', 'contacted', 'quoted', 'follow_up', 'converted', 'lost')),
	CONSTRAINT "inquiry_activities_fromSubStatus_enum" CHECK("inquiry_activities"."from_sub_status" IN ('no_response', 'responded', 'lost', 'undeliverable', 'future', 'persistent', 'expected', 'pending_payment', 'took_plan', 'took_trial')),
	CONSTRAINT "inquiry_activities_toSubStatus_enum" CHECK("inquiry_activities"."to_sub_status" IN ('no_response', 'responded', 'lost', 'undeliverable', 'future', 'persistent', 'expected', 'pending_payment', 'took_plan', 'took_trial')),
	CONSTRAINT "inquiry_activities_lostReason_enum" CHECK("inquiry_activities"."lost_reason" IN ('price', 'out_of_zone', 'no_response', 'chose_competitor', 'not_ready', 'other', 'asked_to_stop'))
);

--> statement-breakpoint
CREATE INDEX `inquiry_activities_inquiry_created_idx` ON `inquiry_activities` (`inquiry_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `inquiry_activities_organization_idx` ON `inquiry_activities` (`organization_id`);
--> statement-breakpoint
CREATE INDEX `inquiry_activities_order_idx` ON `inquiry_activities` (`order_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE `invitation` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text,
	`email` text NOT NULL,
	`role` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`expires_at` integer NOT NULL,
	`inviter_id` text,
	`created_at` integer NOT NULL,
	CONSTRAINT "invitation_status_enum" CHECK("invitation"."status" IN ('pending', 'accepted', 'rejected', 'canceled'))
);

--> statement-breakpoint
CREATE INDEX `invitation_org_idx` ON `invitation` (`organization_id`);
--> statement-breakpoint
CREATE INDEX `invitation_email_idx` ON `invitation` (`email`);
--> statement-breakpoint
CREATE TABLE `lead_counters` (
	`id` text PRIMARY KEY NOT NULL,
	`org_key` text NOT NULL,
	`last_number` integer DEFAULT 0 NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX `lead_counters_orgKey_pk` ON `lead_counters` (`org_key`);
--> statement-breakpoint
CREATE TABLE `lead_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`key` text NOT NULL,
	`label` text NOT NULL,
	`is_inbound` integer DEFAULT true NOT NULL,
	`active` integer DEFAULT true NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX `lead_sources_key_uq` ON `lead_sources` (`key`);
--> statement-breakpoint
CREATE TABLE `lead_subsources` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`source_id` text NOT NULL,
	`key` text NOT NULL,
	`label` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`source_id`) REFERENCES `lead_sources`(`id`) ON UPDATE no action ON DELETE cascade
);

--> statement-breakpoint
CREATE INDEX `lead_subsources_source_idx` ON `lead_subsources` (`source_id`);
--> statement-breakpoint
CREATE TABLE `ledger_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`user_id` text NOT NULL,
	`order_id` text,
	`payment_id` text,
	`direction` text NOT NULL,
	`type` text NOT NULL,
	`amount` integer NOT NULL,
	`memo` text,
	`provider_event_id` text,
	`organization_id` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ledger_entries_direction_enum" CHECK("ledger_entries"."direction" IN ('debit', 'credit')),
	CONSTRAINT "ledger_entries_type_enum" CHECK("ledger_entries"."type" IN ('payment', 'refund', 'discount', 'adjustment'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `ledger_provider_event_idx` ON `ledger_entries` (`provider_event_id`);
--> statement-breakpoint
CREATE INDEX `ledger_entries_user_created_idx` ON `ledger_entries` (`user_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `ledger_entries_order_idx` ON `ledger_entries` (`order_id`);
--> statement-breakpoint
CREATE INDEX `ledger_entries_organization_idx` ON `ledger_entries` (`organization_id`);
--> statement-breakpoint
CREATE INDEX `ledger_entries_payment_idx` ON `ledger_entries` (`payment_id`);
--> statement-breakpoint
CREATE TABLE `list_filter_usage` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`user_id` text NOT NULL,
	`organization_id` text,
	`path` text NOT NULL,
	`params` text NOT NULL,
	`uses` integer DEFAULT 1 NOT NULL,
	`last_used_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);

--> statement-breakpoint
CREATE UNIQUE INDEX `list_filter_usage_user_path_params_idx` ON `list_filter_usage` (`user_id`,`path`,`params`);
--> statement-breakpoint
CREATE INDEX `list_filter_usage_org_path_idx` ON `list_filter_usage` (`organization_id`,`path`);
--> statement-breakpoint
CREATE TABLE `meal_rule_conditions` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`rule_id` text,
	`field` text NOT NULL,
	`operator` text NOT NULL,
	`value_ids` text,
	`value_keys` text,
	`value_text` text,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "meal_rule_conditions_field_enum" CHECK("meal_rule_conditions"."field" IN ('dish_plan', 'category', 'dish', 'dish_name')),
	CONSTRAINT "meal_rule_conditions_operator_enum" CHECK("meal_rule_conditions"."operator" IN ('is', 'is_not', 'is_one_of', 'is_not_one_of', 'contains', 'not_contains', 'equals', 'starts_with', 'ends_with'))
);

--> statement-breakpoint
CREATE INDEX `meal_rule_conditions_rule_idx` ON `meal_rule_conditions` (`rule_id`);
--> statement-breakpoint
CREATE TABLE `meal_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`name` text,
	`description` text,
	`scope_plan_id` text,
	`scope_meal_size_id` text,
	`match_mode` text DEFAULT 'all' NOT NULL,
	`action` text DEFAULT 'max_qualifying' NOT NULL,
	`action_value` integer,
	`priority` integer DEFAULT 0 NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`plan_id` text,
	`category_key` text,
	`condition` text,
	`max_count` integer,
	`organization_id` text,
	FOREIGN KEY (`scope_plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`scope_meal_size_id`) REFERENCES `meal_sizes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "meal_rules_matchMode_enum" CHECK("meal_rules"."match_mode" IN ('all', 'any')),
	CONSTRAINT "meal_rules_action_enum" CHECK("meal_rules"."action" IN ('max_qualifying', 'forbid', 'cannot_coexist')),
	CONSTRAINT "meal_rules_condition_enum" CHECK("meal_rules"."condition" IN ('exclusive_to_plan'))
);

--> statement-breakpoint
CREATE INDEX `meal_rules_scope_plan_idx` ON `meal_rules` (`scope_plan_id`);
--> statement-breakpoint
CREATE INDEX `meal_rules_scope_meal_size_idx` ON `meal_rules` (`scope_meal_size_id`);
--> statement-breakpoint
CREATE INDEX `meal_rules_plan_idx` ON `meal_rules` (`plan_id`);
--> statement-breakpoint
CREATE TABLE `meal_selections` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`order_id` text NOT NULL,
	`menu_week_id` text NOT NULL,
	`day_of_week` text NOT NULL,
	`category_id` text,
	`person_index` integer NOT NULL,
	`pick_index` integer DEFAULT 1 NOT NULL,
	`dish_id` text NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`menu_week_id`) REFERENCES `menu_weeks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`dish_id`) REFERENCES `dishes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "meal_selections_dayOfWeek_enum" CHECK("meal_selections"."day_of_week" IN ('mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `meal_selections_unique` ON `meal_selections` (`order_id`,`menu_week_id`,`day_of_week`,`category_id`,`person_index`,`pick_index`);
--> statement-breakpoint
CREATE INDEX `meal_selections_menu_week_idx` ON `meal_selections` (`menu_week_id`);
--> statement-breakpoint
CREATE INDEX `meal_selections_category_idx` ON `meal_selections` (`category_id`);
--> statement-breakpoint
CREATE INDEX `meal_selections_dish_idx` ON `meal_selections` (`dish_id`);
--> statement-breakpoint
CREATE TABLE `meal_size_items` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`meal_size_id` text,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`plan_id` text NOT NULL,
	`label` text,
	`tu_amount` integer DEFAULT '1.00' NOT NULL,
	`max_tu_amount` integer,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`role` text DEFAULT 'main' NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "meal_size_items_role_enum" CHECK("meal_size_items"."role" IN ('main', 'side_1', 'side_2'))
);

--> statement-breakpoint
CREATE INDEX `meal_size_items_meal_size_idx` ON `meal_size_items` (`meal_size_id`);
--> statement-breakpoint
CREATE INDEX `meal_size_items_plan_idx` ON `meal_size_items` (`plan_id`);
--> statement-breakpoint
CREATE TABLE `meal_sizes` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`plan_id` text NOT NULL,
	`tier` text NOT NULL,
	`components` text DEFAULT '[]' NOT NULL,
	`kcal_min` integer NOT NULL,
	`kcal_max` integer NOT NULL,
	`protein_g` integer,
	`carbs_g` integer,
	`fat_g` integer,
	`base_price` integer NOT NULL,
	`cost_price` integer,
	`trial` integer DEFAULT false NOT NULL,
	`allowed_days` text,
	`active` integer DEFAULT true NOT NULL,
	`custom` integer DEFAULT false NOT NULL,
	`composition_key` text,
	`metadata` text DEFAULT '{}' NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "meal_sizes_tier_enum" CHECK("meal_sizes"."tier" IN ('budget', 'medium', 'premium'))
);

--> statement-breakpoint
CREATE INDEX `meal_sizes_plan_idx` ON `meal_sizes` (`plan_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `meal_sizes_composition_key_unique` ON `meal_sizes` (`composition_key`) WHERE "meal_sizes"."custom";
--> statement-breakpoint
CREATE UNIQUE INDEX `meal_sizes_key_uq` ON `meal_sizes` (`key`);
--> statement-breakpoint
CREATE TABLE `member` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text,
	`user_id` text,
	`role` text NOT NULL,
	`created_at` integer NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX `member_org_user_unique` ON `member` (`organization_id`,`user_id`);
--> statement-breakpoint
CREATE INDEX `member_user_idx` ON `member` (`user_id`);
--> statement-breakpoint
CREATE TABLE `menu_day_sides` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`menu_week_id` text NOT NULL,
	`day_of_week` text NOT NULL,
	`category_id` text,
	`role` text NOT NULL,
	`source_category_id` text,
	`dish_id` text,
	`organization_id` text,
	FOREIGN KEY (`menu_week_id`) REFERENCES `menu_weeks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_category_id`) REFERENCES `dish_categories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`dish_id`) REFERENCES `dishes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "menu_day_sides_one_source" CHECK(("menu_day_sides"."source_category_id" is null) <> ("menu_day_sides"."dish_id" is null)),
	CONSTRAINT "menu_day_sides_dayOfWeek_enum" CHECK("menu_day_sides"."day_of_week" IN ('mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun')),
	CONSTRAINT "menu_day_sides_role_enum" CHECK("menu_day_sides"."role" IN ('main', 'side_1', 'side_2'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `menu_day_sides_unique` ON `menu_day_sides` (`menu_week_id`,`day_of_week`,`category_id`,`role`);
--> statement-breakpoint
CREATE TABLE `menu_items` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`menu_week_id` text NOT NULL,
	`day_of_week` text NOT NULL,
	`category_id` text,
	`dish_id` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`menu_week_id`) REFERENCES `menu_weeks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`dish_id`) REFERENCES `dishes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "menu_items_dayOfWeek_enum" CHECK("menu_items"."day_of_week" IN ('mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `menu_items_unique` ON `menu_items` (`menu_week_id`,`day_of_week`,`category_id`,`dish_id`);
--> statement-breakpoint
CREATE INDEX `menu_items_dish_idx` ON `menu_items` (`dish_id`);
--> statement-breakpoint
CREATE INDEX `menu_items_category_idx` ON `menu_items` (`category_id`);
--> statement-breakpoint
CREATE TABLE `menu_side_defaults` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`category_id` text,
	`role` text NOT NULL,
	`source_category_id` text,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "menu_side_defaults_role_enum" CHECK("menu_side_defaults"."role" IN ('main', 'side_1', 'side_2'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `menu_side_defaults_unique` ON `menu_side_defaults` (`category_id`,`role`);
--> statement-breakpoint
CREATE TABLE `menu_weeks` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`week_start` text NOT NULL,
	`food_category` text DEFAULT 'tiffin' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`order_cutoff` integer NOT NULL,
	`released_at` integer,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "menu_weeks_status_enum" CHECK("menu_weeks"."status" IN ('draft', 'ready', 'released'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `menu_weeks_week_food_category_unique` ON `menu_weeks` (`week_start`,`food_category`);
--> statement-breakpoint
CREATE TABLE `message_suppression` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`address` text NOT NULL,
	`channel` text NOT NULL,
	`scope` text DEFAULT 'all' NOT NULL,
	`reason` text NOT NULL,
	`source` text,
	`campaign_id` text,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaign`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "message_suppression_channel_enum" CHECK("message_suppression"."channel" IN ('email', 'in_app', 'sms', 'whatsapp')),
	CONSTRAINT "message_suppression_scope_enum" CHECK("message_suppression"."scope" IN ('all', 'marketing'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `message_suppression_address_channel_scope_idx` ON `message_suppression` (`address`,`channel`,`scope`);
--> statement-breakpoint
CREATE TABLE `notification_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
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
	CONSTRAINT "notification_outbox_event_enum" CHECK("notification_outbox"."event" IN ('order_created', 'order_activated', 'order_completed', 'order_cancelled', 'order_paused', 'payment_received', 'refund_issued', 'menu_released', 'wallet_credited', 'wallet_redeemed', 'inquiry_created', 'inquiry_follow_up', 'inquiry_converted', 'inquiry_reinquiry', 'ticket_created', 'ticket_reply', 'ticket_resolved', 'signup', 'manual_adjustment', 'email_verification_link', 'email_otp_password_reset', 'email_otp_verification', 'account_deletion_confirm', 'password_changed', 'new_login_alert', 'review_nudge', 'staff_invitation', 'customer_invitation', 'payment_reminder', 'payment_approved', 'order_complimentary', 'holiday_declared', 'holiday_removed', 'referral_referrer', 'referral_friend', 'order_renewal_reminder', 'order_renewal_reminder_meals', 'order_receipt', 'cutoff_changed')),
	CONSTRAINT "notification_outbox_status_enum" CHECK("notification_outbox"."status" IN ('pending', 'processing', 'sent', 'failed'))
);

--> statement-breakpoint
CREATE INDEX `notification_outbox_due_idx` ON `notification_outbox` (`kind`,`status`,`next_attempt_at`);
--> statement-breakpoint
CREATE INDEX `notification_outbox_campaign_idx` ON `notification_outbox` (`campaign_id`,`status`);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_outbox_dedupe_idx` ON `notification_outbox` (`dedupe_key`);
--> statement-breakpoint
CREATE INDEX `notification_outbox_recipient_idx` ON `notification_outbox` (`recipient_id`);
--> statement-breakpoint
CREATE INDEX `notification_outbox_pending_idx` ON `notification_outbox` (`next_attempt_at`) WHERE "notification_outbox"."status" = 'pending';
--> statement-breakpoint
CREATE INDEX `notification_outbox_provider_message_idx` ON `notification_outbox` (`provider_message_id`) WHERE "notification_outbox"."provider_message_id" is not null;
--> statement-breakpoint
CREATE INDEX `notification_outbox_dedupe_prefix_idx` ON `notification_outbox` (`dedupe_key`);
--> statement-breakpoint
CREATE INDEX `notification_outbox_created_idx` ON `notification_outbox` (`created_at`);
--> statement-breakpoint
CREATE INDEX `notification_outbox_recipient_event_idx` ON `notification_outbox` (`recipient_email`,`event`,`created_at`);
--> statement-breakpoint
CREATE TABLE `notification_prefs` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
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
CREATE UNIQUE INDEX `notification_prefs_user_channel_kind_idx` ON `notification_prefs` (`user_id`,`channel`,`kind`);
--> statement-breakpoint
CREATE TABLE `notification_template` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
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
	CONSTRAINT "notification_template_event_enum" CHECK("notification_template"."event" IN ('order_created', 'order_activated', 'order_completed', 'order_cancelled', 'order_paused', 'payment_received', 'refund_issued', 'menu_released', 'wallet_credited', 'wallet_redeemed', 'inquiry_created', 'inquiry_follow_up', 'inquiry_converted', 'inquiry_reinquiry', 'ticket_created', 'ticket_reply', 'ticket_resolved', 'signup', 'manual_adjustment', 'email_verification_link', 'email_otp_password_reset', 'email_otp_verification', 'account_deletion_confirm', 'password_changed', 'new_login_alert', 'review_nudge', 'staff_invitation', 'customer_invitation', 'payment_reminder', 'payment_approved', 'order_complimentary', 'holiday_declared', 'holiday_removed', 'referral_referrer', 'referral_friend', 'order_renewal_reminder', 'order_renewal_reminder_meals', 'order_receipt', 'cutoff_changed')),
	CONSTRAINT "notification_template_channel_enum" CHECK("notification_template"."channel" IN ('email', 'in_app', 'sms', 'whatsapp')),
	CONSTRAINT "notification_template_locale_enum" CHECK("notification_template"."locale" IN ('en', 'fr'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `notification_template_key_idx` ON `notification_template` (`event`,`channel`,`locale`);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`user_id` text NOT NULL,
	`event` text,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`href` text,
	`read_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "notifications_event_enum" CHECK("notifications"."event" IN ('order_created', 'order_activated', 'order_completed', 'order_cancelled', 'order_paused', 'payment_received', 'refund_issued', 'menu_released', 'wallet_credited', 'wallet_redeemed', 'inquiry_created', 'inquiry_follow_up', 'inquiry_converted', 'inquiry_reinquiry', 'ticket_created', 'ticket_reply', 'ticket_resolved', 'signup', 'manual_adjustment', 'email_verification_link', 'email_otp_password_reset', 'email_otp_verification', 'account_deletion_confirm', 'password_changed', 'new_login_alert', 'review_nudge', 'staff_invitation', 'customer_invitation', 'payment_reminder', 'payment_approved', 'order_complimentary', 'holiday_declared', 'holiday_removed', 'referral_referrer', 'referral_friend', 'order_renewal_reminder', 'order_renewal_reminder_meals', 'order_receipt', 'cutoff_changed'))
);

--> statement-breakpoint
CREATE INDEX `notifications_user_created_idx` ON `notifications` (`user_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE `order_activities` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`order_id` text NOT NULL,
	`type` text NOT NULL,
	`note` text,
	`from_status` text,
	`to_status` text,
	`delivery_id` text,
	`organization_id` text,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "order_activities_type_enum" CHECK("order_activities"."type" IN ('created', 'status_change', 'paused', 'resumed', 'cancelled', 'activated', 'meal_pick', 'note', 'skipped', 'unskipped', 'delivery_address_changed', 'pool_scheduled', 'payment_claimed', 'payment_verified', 'payment_rejected', 'route_pushed', 'route_completed', 'category_swap_applied', 'category_swap_removed', 'complimentary_granted', 'payment_failed', 'payment_refunded', 'payment_disputed')),
	CONSTRAINT "order_activities_fromStatus_enum" CHECK("order_activities"."from_status" IN ('pending', 'active', 'waitlisted', 'cancelled', 'paused', 'completed')),
	CONSTRAINT "order_activities_toStatus_enum" CHECK("order_activities"."to_status" IN ('pending', 'active', 'waitlisted', 'cancelled', 'paused', 'completed'))
);

--> statement-breakpoint
CREATE INDEX `order_activities_order_created_idx` ON `order_activities` (`order_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `order_activities_organization_idx` ON `order_activities` (`organization_id`);
--> statement-breakpoint
CREATE INDEX `order_activities_delivery_idx` ON `order_activities` (`delivery_id`);
--> statement-breakpoint
CREATE TABLE `order_addons` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`order_id` text NOT NULL,
	`addon_key` text NOT NULL,
	`addon_name` text NOT NULL,
	`category` text NOT NULL,
	`plan_id` text NOT NULL,
	`fallback_plan_ids` text DEFAULT '[]' NOT NULL,
	`tu_amount` integer NOT NULL,
	`price_per_tiffin` integer NOT NULL,
	`qty` integer DEFAULT 1 NOT NULL,
	`amount` integer NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE INDEX `order_addons_order_idx` ON `order_addons` (`order_id`);
--> statement-breakpoint
CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`user_id` text,
	`current_owner` text,
	`plan_id` text NOT NULL,
	`meal_size_id` text NOT NULL,
	`frequency_id` text NOT NULL,
	`persons` integer DEFAULT 1 NOT NULL,
	`meal_slots` text DEFAULT '["lunch"]' NOT NULL,
	`category_counts` text DEFAULT '{}' NOT NULL,
	`eating_days` text,
	`include_saturday` integer DEFAULT false NOT NULL,
	`include_sunday` integer DEFAULT false NOT NULL,
	`duration_weeks` integer NOT NULL,
	`trial_length` integer,
	`trial_weekdays` text,
	`start_date` text NOT NULL,
	`tiffin_count` integer NOT NULL,
	`pooled_tiffin_count` integer DEFAULT 0 NOT NULL,
	`complimentary_tiffins` integer DEFAULT 0 NOT NULL,
	`auto_move_paused` integer DEFAULT false NOT NULL,
	`per_tiffin_price` integer NOT NULL,
	`pricing_snapshot` text NOT NULL,
	`total` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`ordering` text DEFAULT 'days' NOT NULL,
	`units_per_delivery` text,
	`draft_dish_picks` text,
	`deployment_id` text NOT NULL,
	`zone_id` text,
	`address_id` text,
	`full_name` text NOT NULL,
	`address_line` text NOT NULL,
	`address_unit` text,
	`delivery_instructions` text,
	`delivery_charge` integer DEFAULT '0.00' NOT NULL,
	`delivery_strategy_id` text,
	`delivery_strategy_ids` text DEFAULT '[]' NOT NULL,
	`delivery_tag_id` text,
	`address_tag_id` text,
	`city` text NOT NULL,
	`postal_code` text NOT NULL,
	`latitude` real,
	`longitude` real,
	`organization_id` text,
	`look_out_at` integer,
	`look_out_by` text,
	`look_out_note` text,
	`meta_attribution` text,
	`meta_purchase_eligible` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`current_owner`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`meal_size_id`) REFERENCES `meal_sizes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`frequency_id`) REFERENCES `delivery_frequencies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`zone_id`) REFERENCES `delivery_zones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`address_id`) REFERENCES `customer_addresses`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`delivery_strategy_id`) REFERENCES `delivery_strategies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`delivery_tag_id`) REFERENCES `delivery_strategy_groups`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`address_tag_id`) REFERENCES `address_tags`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`look_out_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "orders_quantity_has_split" CHECK("orders"."ordering" <> 'quantity' OR coalesce(json_array_length("orders"."units_per_delivery"), 0) > 0),
	CONSTRAINT "orders_status_enum" CHECK("orders"."status" IN ('pending', 'active', 'waitlisted', 'cancelled', 'paused', 'completed')),
	CONSTRAINT "orders_ordering_enum" CHECK("orders"."ordering" IN ('days', 'quantity'))
);

--> statement-breakpoint
CREATE INDEX `orders_look_out_idx` ON `orders` (`look_out_at`) WHERE "orders"."look_out_at" is not null;
--> statement-breakpoint
CREATE INDEX `orders_user_created_idx` ON `orders` (`user_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `orders_current_owner_idx` ON `orders` (`current_owner`);
--> statement-breakpoint
CREATE INDEX `orders_organization_idx` ON `orders` (`organization_id`);
--> statement-breakpoint
CREATE INDEX `orders_status_created_idx` ON `orders` (`status`,`created_at`);
--> statement-breakpoint
CREATE INDEX `orders_plan_idx` ON `orders` (`plan_id`);
--> statement-breakpoint
CREATE INDEX `orders_zone_idx` ON `orders` (`zone_id`);
--> statement-breakpoint
CREATE INDEX `orders_meal_size_idx` ON `orders` (`meal_size_id`);
--> statement-breakpoint
CREATE INDEX `orders_frequency_idx` ON `orders` (`frequency_id`);
--> statement-breakpoint
CREATE INDEX `orders_delivery_strategy_idx` ON `orders` (`delivery_strategy_id`);
--> statement-breakpoint
CREATE INDEX `orders_address_tag_idx` ON `orders` (`address_tag_id`);
--> statement-breakpoint
CREATE INDEX `orders_delivery_tag_idx` ON `orders` (`delivery_tag_id`);
--> statement-breakpoint
CREATE INDEX `orders_address_idx` ON `orders` (`address_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `orders_deploymentId_uq` ON `orders` (`deployment_id`);
--> statement-breakpoint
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
	`latitude` real,
	`longitude` real,
	`timezone` text,
	`cutoff_hour` integer,
	`default_max_pauses` integer,
	`default_max_pause_days_total` integer,
	`default_max_pause_stretch_days` integer,
	`currency` text,
	`default_country` text,
	`lead_assignment` text,
	`meal_types` text,
	`discount_policy` text,
	`payment_config` text,
	`integrations_config` text,
	`max_wallet_balance` integer,
	`is_default_location` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`parent_organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `organization_client_code_unique` ON `organization` (`client_code`);
--> statement-breakpoint
CREATE INDEX `organization_parent_idx` ON `organization` (`parent_organization_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `organization_slug_uq` ON `organization` (`slug`);
--> statement-breakpoint
CREATE TABLE `organization_role` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text,
	`role` text NOT NULL,
	`permission` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX `organization_role_org_role_unique` ON `organization_role` (`organization_id`,`role`);
--> statement-breakpoint
CREATE TABLE `otp_throttle` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`count` integer NOT NULL,
	`window_start` integer NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX `otp_throttle_key_pk` ON `otp_throttle` (`key`);
--> statement-breakpoint
CREATE TABLE `owner_pool` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`entity` text DEFAULT 'inquiry' NOT NULL,
	`user_id` text NOT NULL,
	`source_id` text,
	`weight` integer DEFAULT 1 NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `lead_sources`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "owner_pool_entity_enum" CHECK("owner_pool"."entity" IN ('inquiry', 'order', 'ticket'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `owner_pool_entity_user_source_unique` ON `owner_pool` (`entity`,`user_id`,`source_id`);
--> statement-breakpoint
CREATE INDEX `owner_pool_source_idx` ON `owner_pool` (`source_id`);
--> statement-breakpoint
CREATE INDEX `owner_pool_organization_idx` ON `owner_pool` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `payment_effects` (
	`id` text PRIMARY KEY NOT NULL,
	`payment_id` text NOT NULL,
	`step` text NOT NULL,
	`done_at` integer NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX `payment_effects_payment_step_idx` ON `payment_effects` (`payment_id`,`step`);
--> statement-breakpoint
CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`order_id` text NOT NULL,
	`status` text DEFAULT 'simulated_paid' NOT NULL,
	`method` text DEFAULT 'simulated' NOT NULL,
	`amount` integer NOT NULL,
	`captured_at` integer,
	`reference` text,
	`proof` text,
	`claimed_at` integer,
	`note` text,
	`provider_ref` text,
	`provider_event_id` text,
	`provider_checked_at` integer,
	`card_brand` text,
	`card_last4` text,
	`surcharge_amount` integer DEFAULT '0.00' NOT NULL,
	`tax_calculation_id` text,
	`tax_source` text,
	`charge_attempt` integer DEFAULT 0 NOT NULL,
	`expires_at` integer,
	`addon_request` text,
	`organization_id` text,
	`meta_purchase_sent_at` integer,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "payments_status_enum" CHECK("payments"."status" IN ('simulated_paid', 'pending', 'refunded', 'awaiting_payment', 'pending_verification', 'paid', 'rejected')),
	CONSTRAINT "payments_method_enum" CHECK("payments"."method" IN ('simulated', 'cash', 'etransfer', 'manual', 'stripe'))
);

--> statement-breakpoint
CREATE INDEX `payments_provider_ref_idx` ON `payments` (`provider_ref`);
--> statement-breakpoint
CREATE UNIQUE INDEX `payments_provider_event_idx` ON `payments` (`provider_event_id`);
--> statement-breakpoint
CREATE INDEX `payments_order_idx` ON `payments` (`order_id`);
--> statement-breakpoint
CREATE INDEX `payments_organization_idx` ON `payments` (`organization_id`);
--> statement-breakpoint
CREATE INDEX `payments_status_idx` ON `payments` (`status`);
--> statement-breakpoint
CREATE TABLE `phone_verification` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`phone` text NOT NULL,
	`code_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`consumed_at` integer
);

--> statement-breakpoint
CREATE INDEX `phone_verification_phone_idx` ON `phone_verification` (`phone`,`expires_at`);
--> statement-breakpoint
CREATE TABLE `plans` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`food_category` text DEFAULT 'tiffin' NOT NULL,
	`plan_type` text DEFAULT 'tiffin' NOT NULL,
	`allowed_start_days` text DEFAULT '["mon","tue","wed","thu","fri"]' NOT NULL,
	`tag_label` text,
	`tag_color` text,
	`active` integer DEFAULT true NOT NULL,
	`organization_id` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "plans_planType_enum" CHECK("plans"."plan_type" IN ('tiffin', 'healthy'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `plans_key_uq` ON `plans` (`key`);
--> statement-breakpoint
CREATE TABLE `promotions` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`organization_id` text,
	`title` text NOT NULL,
	`blurb` text,
	`badge` text,
	`body` text,
	`html` text,
	`image_url` text,
	`coupon_code` text,
	`cta_label` text DEFAULT 'Claim offer' NOT NULL,
	`cta_href` text,
	`placements` text DEFAULT '[]' NOT NULL,
	`starts_at` integer,
	`ends_at` integer,
	`active` integer DEFAULT true NOT NULL,
	`priority` integer DEFAULT 0 NOT NULL,
	`site` text DEFAULT 'tiffingrab' NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE INDEX `promotions_active_idx` ON `promotions` (`active`,`priority`);
--> statement-breakpoint
CREATE TABLE `public_faqs` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`question` text NOT NULL,
	`answer` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`organization_id` text,
	`site` text DEFAULT 'tiffingrab' NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE TABLE `rate_limit` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`count` integer NOT NULL,
	`last_request` integer NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX `rate_limit_key_uq` ON `rate_limit` (`key`);
--> statement-breakpoint
CREATE TABLE `referrals` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`referrer_user_id` text NOT NULL,
	`referred_user_id` text NOT NULL,
	`status` text DEFAULT 'joined' NOT NULL,
	`qualifying_order_id` text,
	`referrer_coins` integer DEFAULT 0 NOT NULL,
	`friend_coins` integer DEFAULT 0 NOT NULL,
	`skip_reason` text,
	FOREIGN KEY (`referrer_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`referred_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`qualifying_order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "referrals_status_enum" CHECK("referrals"."status" IN ('joined', 'ordered', 'rewarded', 'reversed'))
);

--> statement-breakpoint
CREATE INDEX `referrals_referrer_idx` ON `referrals` (`referrer_user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `referrals_referredUserId_uq` ON `referrals` (`referred_user_id`);
--> statement-breakpoint
CREATE TABLE `relay_block_queue` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`reason` text NOT NULL,
	`stream` text,
	`source` text,
	`campaign_ref` text,
	`campaign_name` text,
	`created_at` integer NOT NULL
);

--> statement-breakpoint
CREATE TABLE `relay_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`updated_at` integer NOT NULL,
	`idempotency_key` text NOT NULL,
	`event` text,
	`recipient_id` text,
	`recipient_email` text NOT NULL,
	`stream` text NOT NULL,
	`payload` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer NOT NULL,
	`last_error` text,
	`relay_message_id` text,
	`sent_at` integer,
	FOREIGN KEY (`recipient_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "relay_outbox_event_enum" CHECK("relay_outbox"."event" IN ('order_created', 'order_activated', 'order_completed', 'order_cancelled', 'order_paused', 'payment_received', 'refund_issued', 'menu_released', 'wallet_credited', 'wallet_redeemed', 'inquiry_created', 'inquiry_follow_up', 'inquiry_converted', 'inquiry_reinquiry', 'ticket_created', 'ticket_reply', 'ticket_resolved', 'signup', 'manual_adjustment', 'email_verification_link', 'email_otp_password_reset', 'email_otp_verification', 'account_deletion_confirm', 'password_changed', 'new_login_alert', 'review_nudge', 'staff_invitation', 'customer_invitation', 'payment_reminder', 'payment_approved', 'order_complimentary', 'holiday_declared', 'holiday_removed', 'referral_referrer', 'referral_friend', 'order_renewal_reminder', 'order_renewal_reminder_meals', 'order_receipt', 'cutoff_changed'))
);

--> statement-breakpoint
CREATE INDEX `relay_outbox_due_idx` ON `relay_outbox` (`next_attempt_at`) WHERE "relay_outbox"."status" = 'pending';
--> statement-breakpoint
CREATE INDEX `relay_outbox_key_prefix_idx` ON `relay_outbox` (`idempotency_key`);
--> statement-breakpoint
CREATE INDEX `relay_outbox_recipient_idx` ON `relay_outbox` (`recipient_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `relay_outbox_recipient_event_idx` ON `relay_outbox` (`recipient_email`,`event`,`created_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `relay_outbox_idempotencyKey_uq` ON `relay_outbox` (`idempotency_key`);
--> statement-breakpoint
CREATE TABLE `review_nudges` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`sent_at` integer,
	`done_at` integer,
	`created_at` integer NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX `review_nudges_email_unique` ON `review_nudges` (`email`);
--> statement-breakpoint
CREATE INDEX `review_nudges_sent_idx` ON `review_nudges` (`sent_at`);
--> statement-breakpoint
CREATE TABLE `runtime_leases` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`holder` text,
	`expires_at` integer,
	`value` text,
	`updated_at` integer NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX `runtime_leases_key_pk` ON `runtime_leases` (`key`);
--> statement-breakpoint
CREATE TABLE `section_seen` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`user_id` text NOT NULL,
	`section` text NOT NULL,
	`seen_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "section_seen_section_enum" CHECK("section_seen"."section" IN ('tickets', 'inquiries', 'customers', 'payments'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `section_seen_user_section_idx` ON `section_seen` (`user_id`,`section`);
--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`token` text NOT NULL,
	`expires_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`impersonated_by` text,
	`active_organization_id` text,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);

--> statement-breakpoint
CREATE INDEX `session_user_id_idx` ON `session` (`user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_uq` ON `session` (`token`);
--> statement-breakpoint
CREATE TABLE `short_links` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`code` text NOT NULL,
	`target` text NOT NULL
);

--> statement-breakpoint
CREATE UNIQUE INDEX `short_links_code_unique` ON `short_links` (`code`);
--> statement-breakpoint
CREATE TABLE `stripe_events` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`type` text NOT NULL,
	`payment_id` text,
	`payload` text NOT NULL,
	`received_at` integer NOT NULL,
	`processed_at` integer,
	`error` text,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE INDEX `stripe_events_received_idx` ON `stripe_events` (`received_at`);
--> statement-breakpoint
CREATE INDEX `stripe_events_payment_idx` ON `stripe_events` (`payment_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `stripe_events_eventId_pk` ON `stripe_events` (`event_id`);
--> statement-breakpoint
CREATE TABLE `subscription_pauses` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`order_id` text NOT NULL,
	`from_date` text NOT NULL,
	`until_date` text NOT NULL,
	`is_indefinite` integer DEFAULT false NOT NULL,
	`delivery_dates` text,
	`released_dates` text DEFAULT '[]' NOT NULL,
	`resumed_at` integer,
	`resumed_by` text,
	`organization_id` text,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`resumed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE INDEX `subscription_pauses_order_idx` ON `subscription_pauses` (`order_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `subscription_pauses_one_open_unique` ON `subscription_pauses` (`order_id`) WHERE resumed_at is null;
--> statement-breakpoint
CREATE INDEX `subscription_pauses_organization_idx` ON `subscription_pauses` (`organization_id`);
--> statement-breakpoint
CREATE INDEX `subscription_pauses_resumed_by_idx` ON `subscription_pauses` (`resumed_by`);
--> statement-breakpoint
CREATE TABLE `ticket_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`ticket_id` text NOT NULL,
	`author_id` text NOT NULL,
	`author_type` text NOT NULL,
	`body` text NOT NULL,
	`attachments` text,
	`organization_id` text,
	FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ticket_messages_authorType_enum" CHECK("ticket_messages"."author_type" IN ('customer', 'staff', 'system'))
);

--> statement-breakpoint
CREATE INDEX `ticket_messages_ticket_created_idx` ON `ticket_messages` (`ticket_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `ticket_messages_organization_idx` ON `ticket_messages` (`organization_id`);
--> statement-breakpoint
CREATE INDEX `ticket_messages_author_idx` ON `ticket_messages` (`author_id`);
--> statement-breakpoint
CREATE TABLE `tickets` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`raised_by` text NOT NULL,
	`subject` text NOT NULL,
	`category` text NOT NULL,
	`subcategory` text,
	`status` text DEFAULT 'open' NOT NULL,
	`priority` text DEFAULT 'normal' NOT NULL,
	`current_owner` text,
	`order_id` text,
	`closed_at` integer,
	`rating` integer,
	`rating_note` text,
	`rated_at` integer,
	`organization_id` text,
	FOREIGN KEY (`raised_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`current_owner`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "tickets_rating_range" CHECK("tickets"."rating" is null or "tickets"."rating" between 1 and 5),
	CONSTRAINT "tickets_category_enum" CHECK("tickets"."category" IN ('order', 'billing', 'catering', 'general', 'food_meal', 'delivery', 'plan_subscription', 'packaging', 'account_website', 'feedback')),
	CONSTRAINT "tickets_status_enum" CHECK("tickets"."status" IN ('open', 'in_progress', 'waiting_on_customer', 'resolved', 'closed')),
	CONSTRAINT "tickets_priority_enum" CHECK("tickets"."priority" IN ('low', 'normal', 'high', 'urgent'))
);

--> statement-breakpoint
CREATE INDEX `tickets_raised_by_idx` ON `tickets` (`raised_by`);
--> statement-breakpoint
CREATE INDEX `tickets_owner_idx` ON `tickets` (`current_owner`);
--> statement-breakpoint
CREATE INDEX `tickets_status_idx` ON `tickets` (`status`);
--> statement-breakpoint
CREATE INDEX `tickets_created_idx` ON `tickets` (`created_at`);
--> statement-breakpoint
CREATE INDEX `tickets_organization_idx` ON `tickets` (`organization_id`);
--> statement-breakpoint
CREATE INDEX `tickets_order_idx` ON `tickets` (`order_id`);
--> statement-breakpoint
CREATE TABLE `trial_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`delivery_frequency_id` text,
	`max_days` integer,
	`food_category` text DEFAULT 'tiffin' NOT NULL,
	`min_units` integer,
	`organization_id` text,
	FOREIGN KEY (`delivery_frequency_id`) REFERENCES `delivery_frequencies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE no action
);

--> statement-breakpoint
CREATE UNIQUE INDEX `trial_settings_organization_category_unique` ON `trial_settings` (case when "organization_id" is null then '' else "organization_id" end,case when "food_category" is null then '' else "food_category" end);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`name` text,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`phone_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`phone` text,
	`stripe_customer_id` text,
	`role` text DEFAULT 'user' NOT NULL,
	`platform_role` text,
	`status` text DEFAULT 'active' NOT NULL,
	`referral_code` text,
	`referred_by_user_id` text,
	`pin_hash` text,
	`pin_attempts` integer DEFAULT 0 NOT NULL,
	`password_set` integer DEFAULT true NOT NULL,
	`username` text,
	`display_username` text,
	`is_anonymous` integer DEFAULT false NOT NULL,
	`is_system` integer DEFAULT false NOT NULL,
	`address_line` text,
	`address_unit` text,
	`city` text,
	`postal_code` text,
	`province` text,
	`delivery_strategy_id` text,
	`address_tag_id` text,
	`dietary_notes` text,
	`allergens` text,
	`delivery_notes` text,
	`notify_email` integer DEFAULT true NOT NULL,
	`notify_sms` integer DEFAULT false NOT NULL,
	`locale` text DEFAULT 'en' NOT NULL,
	`banned` integer DEFAULT false,
	`ban_reason` text,
	`ban_expires` integer,
	`bauth_created_at` integer NOT NULL,
	`bauth_updated_at` integer NOT NULL,
	FOREIGN KEY (`referred_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`delivery_strategy_id`) REFERENCES `delivery_strategies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`address_tag_id`) REFERENCES `address_tags`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "users_role_enum" CHECK("users"."role" IN ('admin', 'member', 'user')),
	CONSTRAINT "users_status_enum" CHECK("users"."status" IN ('active', 'inactive', 'suspended', 'deleted')),
	CONSTRAINT "users_locale_enum" CHECK("users"."locale" IN ('en', 'fr'))
);

--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_phone_unique` ON `users` (`phone`) WHERE "users"."phone" is not null;
--> statement-breakpoint
CREATE INDEX `users_created_idx` ON `users` (`created_at`);
--> statement-breakpoint
CREATE INDEX `users_address_tag_idx` ON `users` (`address_tag_id`);
--> statement-breakpoint
CREATE INDEX `users_delivery_strategy_idx` ON `users` (`delivery_strategy_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_stripeCustomerId_uq` ON `users` (`stripe_customer_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_referralCode_uq` ON `users` (`referral_code`);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_uq` ON `users` (`username`);
--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer
);

--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);
--> statement-breakpoint
CREATE TABLE `wallet_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text,
	`public_id` text GENERATED ALWAYS AS ("id") VIRTUAL NOT NULL,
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
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "wallet_ledger_direction_check" CHECK("wallet_ledger"."direction" IN ('debit', 'credit')),
	CONSTRAINT "wallet_ledger_event_type_check" CHECK("wallet_ledger"."event_type" IS NULL OR "wallet_ledger"."event_type" IN ('order_created', 'order_activated', 'order_completed', 'order_cancelled', 'order_paused', 'payment_received', 'refund_issued', 'menu_released', 'wallet_credited', 'wallet_redeemed', 'inquiry_created', 'inquiry_follow_up', 'inquiry_converted', 'inquiry_reinquiry', 'ticket_created', 'ticket_reply', 'ticket_resolved', 'signup', 'manual_adjustment', 'email_verification_link', 'email_otp_password_reset', 'email_otp_verification', 'account_deletion_confirm', 'password_changed', 'new_login_alert', 'review_nudge', 'staff_invitation', 'customer_invitation', 'payment_reminder', 'payment_approved', 'order_complimentary', 'holiday_declared', 'holiday_removed', 'referral_referrer', 'referral_friend', 'order_renewal_reminder', 'order_renewal_reminder_meals', 'order_receipt', 'cutoff_changed'))
);

--> statement-breakpoint
CREATE INDEX `wallet_user_created_idx` ON `wallet_ledger` (`user_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `wallet_reserved_until_idx` ON `wallet_ledger` (`reserved_until`);
--> statement-breakpoint
CREATE UNIQUE INDEX `wallet_earn_idempotent_idx` ON `wallet_ledger` (`source_type`,`source_id`,`event_type`);
--> statement-breakpoint
CREATE INDEX `wallet_order_idx` ON `wallet_ledger` (`order_id`);