-- Easy CMS migration 20261223051014_session_activity (postgres)
-- Generated from the config; review before deploying.
ALTER TABLE "ecms_sessions" ADD COLUMN "last_used_at" text;
--> statement-breakpoint
ALTER TABLE "ecms_sessions" ADD COLUMN "confirmed_at" text;
--> statement-breakpoint
ALTER TABLE "ecms_sessions" ADD COLUMN "user_agent" text;
