-- Easy CMS migration 20261223050517_session_activity (sqlite)
-- Generated from the config; review before deploying.
ALTER TABLE `ecms_sessions` ADD `last_used_at` text;
--> statement-breakpoint
ALTER TABLE `ecms_sessions` ADD `confirmed_at` text;
--> statement-breakpoint
ALTER TABLE `ecms_sessions` ADD `user_agent` text;
