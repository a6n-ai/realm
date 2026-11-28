DROP INDEX "menu_weeks_week_unique";--> statement-breakpoint
ALTER TABLE "menu_weeks" ADD COLUMN "plan_type" "plan_type" DEFAULT 'tiffin' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "menu_weeks_week_plan_type_unique" ON "menu_weeks" USING btree ("week_start","plan_type");