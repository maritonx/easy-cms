-- Easy CMS migration 20261216042903_deep_pages (postgres)
-- Generated from the config; review before deploying.
CREATE INDEX "ecms_users_created_at_id_idx" ON "ecms_users" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_media_created_at_id_idx" ON "ecms_media" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_media_folders_created_at_id_idx" ON "ecms_media_folders" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_categories_created_at_id_idx" ON "ecms_categories" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_posts_created_at_id_status_idx" ON "ecms_posts" USING btree ("created_at","id","status");
--> statement-breakpoint
CREATE INDEX "ecms_sessions_created_at_id_idx" ON "ecms_sessions" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_login_attempts_created_at_id_idx" ON "ecms_login_attempts" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_document_versions_created_at_id_idx" ON "ecms_document_versions" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_rate_limits_created_at_id_idx" ON "ecms_rate_limits" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_database_backups_created_at_id_idx" ON "ecms_database_backups" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_admin_settings_created_at_id_idx" ON "ecms_admin_settings" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_bulk_operations_created_at_id_idx" ON "ecms_bulk_operations" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_saved_views_created_at_id_idx" ON "ecms_saved_views" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_user_roles_created_at_id_idx" ON "ecms_user_roles" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_audit_logs_created_at_id_idx" ON "ecms_audit_logs" USING btree ("created_at","id");
--> statement-breakpoint
DROP INDEX "ecms_users_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_media_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_media_folders_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_categories_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_posts_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_sessions_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_login_attempts_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_document_versions_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_rate_limits_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_database_backups_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_admin_settings_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_bulk_operations_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_saved_views_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_user_roles_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_audit_logs_created_at_idx";
