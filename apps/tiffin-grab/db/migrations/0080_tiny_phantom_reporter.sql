ALTER TYPE "public"."app_event" ADD VALUE 'cutoff_changed';--> statement-breakpoint
CREATE TABLE "cutoff_changes" (
	"id" bigint PRIMARY KEY DEFAULT next_id() NOT NULL,
	"public_id" text NOT NULL,
	"app_id" bigint DEFAULT current_app_id() NOT NULL,
	"created_at" bigint NOT NULL,
	"created_by" bigint,
	"updated_at" bigint NOT NULL,
	"updated_by" bigint,
	"from_date" date NOT NULL,
	"until_date" date,
	"hour" integer NOT NULL,
	"cancelled_at" bigint,
	CONSTRAINT "cutoff_changes_public_id_unique" UNIQUE("public_id")
);
