ALTER TABLE "dishes" ADD COLUMN "kcal_per_100g" integer;--> statement-breakpoint
ALTER TABLE "dishes" ADD COLUMN "protein_g" numeric(5, 1);--> statement-breakpoint
ALTER TABLE "dishes" ADD COLUMN "carbs_g" numeric(5, 1);--> statement-breakpoint
ALTER TABLE "dishes" ADD COLUMN "fat_g" numeric(5, 1);--> statement-breakpoint
ALTER TABLE "dishes" ADD COLUMN "fibre_g" numeric(5, 1);