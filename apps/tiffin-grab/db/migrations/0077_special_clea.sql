CREATE TYPE "public"."order_ordering" AS ENUM('days', 'quantity');--> statement-breakpoint
CREATE TABLE "delivery_dish_picks" (
	"id" bigint PRIMARY KEY DEFAULT next_id() NOT NULL,
	"public_id" text NOT NULL,
	"app_id" bigint DEFAULT current_app_id() NOT NULL,
	"created_at" bigint NOT NULL,
	"created_by" bigint,
	"updated_at" bigint NOT NULL,
	"updated_by" bigint,
	"delivery_id" bigint NOT NULL,
	"dish_id" bigint NOT NULL,
	"quantity" integer DEFAULT 0 NOT NULL,
	"auto_quantity" integer DEFAULT 0 NOT NULL,
	"copied_quantity" integer,
	"organization_id" text,
	CONSTRAINT "delivery_dish_picks_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "delivery_dish_picks_delivery_dish_unique" UNIQUE("delivery_id","dish_id"),
	CONSTRAINT "delivery_dish_picks_quantity_positive" CHECK ("delivery_dish_picks"."quantity" >= 0),
	CONSTRAINT "delivery_dish_picks_auto_quantity_positive" CHECK ("delivery_dish_picks"."auto_quantity" >= 0)
);
--> statement-breakpoint
ALTER TABLE "trial_settings" DROP CONSTRAINT "trial_settings_organization_unique";--> statement-breakpoint
ALTER TABLE "food_categories" ADD COLUMN "min_units_per_week" integer;--> statement-breakpoint
ALTER TABLE "food_categories" ADD COLUMN "max_units_per_week" integer;--> statement-breakpoint
ALTER TABLE "food_categories" ADD COLUMN "base_delivery_charge" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "ordering" "order_ordering" DEFAULT 'days' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "units_per_delivery" integer[];--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "draft_dish_picks" jsonb;--> statement-breakpoint
ALTER TABLE "trial_settings" ADD COLUMN "food_category" text DEFAULT 'tiffin' NOT NULL;--> statement-breakpoint
ALTER TABLE "trial_settings" ADD COLUMN "min_units" integer;--> statement-breakpoint
ALTER TABLE "discounts" ADD COLUMN "min_tiffins" integer;--> statement-breakpoint
ALTER TABLE "discounts" ADD COLUMN "food_category" text DEFAULT 'tiffin' NOT NULL;--> statement-breakpoint
ALTER TABLE "delivery_dish_picks" ADD CONSTRAINT "delivery_dish_picks_delivery_id_deliveries_id_fk" FOREIGN KEY ("delivery_id") REFERENCES "public"."deliveries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_dish_picks" ADD CONSTRAINT "delivery_dish_picks_dish_id_dishes_id_fk" FOREIGN KEY ("dish_id") REFERENCES "public"."dishes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_dish_picks" ADD CONSTRAINT "delivery_dish_picks_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trial_settings" ADD CONSTRAINT "trial_settings_organization_category_unique" UNIQUE NULLS NOT DISTINCT("organization_id","food_category");--> statement-breakpoint
ALTER TABLE "food_categories" ADD CONSTRAINT "food_categories_min_units_positive" CHECK ("food_categories"."min_units_per_week" >= 1);--> statement-breakpoint
ALTER TABLE "food_categories" ADD CONSTRAINT "food_categories_max_units_positive" CHECK ("food_categories"."max_units_per_week" >= 1);--> statement-breakpoint
ALTER TABLE "food_categories" ADD CONSTRAINT "food_categories_delivery_charge_positive" CHECK ("food_categories"."base_delivery_charge" >= 0);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_quantity_has_split" CHECK ("orders"."ordering" <> 'quantity' OR coalesce(cardinality("orders"."units_per_delivery"), 0) > 0);