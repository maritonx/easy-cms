-- Easy CMS migration 20261222095621_authenticator_apps (postgres)
-- Generated from the config; review before deploying.
CREATE TABLE "ecms_user_totp" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	"user" integer,
	"secret" text,
	"last_step" double precision,
	"recovery_salt" text,
	"recovery_codes" jsonb,
	"last_used_at" text,
	"revision" double precision
);

--> statement-breakpoint
CREATE INDEX "ecms_user_totp_created_at_id_idx" ON "ecms_user_totp" USING btree ("created_at","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "ecms_user_totp_user_unique" ON "ecms_user_totp" USING btree ("user");
