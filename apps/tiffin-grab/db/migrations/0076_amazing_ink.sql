ALTER TABLE "category_cost_rates" DROP CONSTRAINT "category_cost_rates_scope_unique";--> statement-breakpoint
ALTER TABLE "category_cost_rates" ADD COLUMN "tu" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "category_cost_rates" ADD CONSTRAINT "category_cost_rates_scope_unique" UNIQUE NULLS NOT DISTINCT("category","plan_id","organization_id","tu");