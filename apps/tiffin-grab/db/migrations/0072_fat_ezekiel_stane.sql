CREATE TABLE "food_categories" (
	"id" bigint PRIMARY KEY DEFAULT next_id() NOT NULL,
	"public_id" text NOT NULL,
	"app_id" bigint DEFAULT current_app_id() NOT NULL,
	"created_at" bigint NOT NULL,
	"created_by" bigint,
	"updated_at" bigint NOT NULL,
	"updated_by" bigint,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"image" jsonb,
	"template" "plan_type" NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"organization_id" text,
	CONSTRAINT "food_categories_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "food_categories_key_unique" UNIQUE("key")
);
--> statement-breakpoint
DROP INDEX "menu_weeks_week_plan_type_unique";--> statement-breakpoint
ALTER TABLE "delivery_frequencies" ADD COLUMN "food_category" text DEFAULT 'tiffin' NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "food_category" text DEFAULT 'tiffin' NOT NULL;--> statement-breakpoint
ALTER TABLE "menu_weeks" ADD COLUMN "food_category" text DEFAULT 'tiffin' NOT NULL;--> statement-breakpoint
ALTER TABLE "food_categories" ADD CONSTRAINT "food_categories_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "menu_weeks_week_food_category_unique" ON "menu_weeks" USING btree ("week_start","food_category");--> statement-breakpoint
ALTER TABLE "delivery_frequencies" DROP COLUMN "plan_type";--> statement-breakpoint
ALTER TABLE "menu_weeks" DROP COLUMN "plan_type";