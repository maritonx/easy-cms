-- Easy CMS migration 20261216042745_deep_pages (postgres)
-- Generated from the config; review before deploying.
CREATE INDEX "ecms_users_created_at_id_idx" ON "ecms_users" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_media_created_at_id_idx" ON "ecms_media" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_categories_created_at_id_idx" ON "ecms_categories" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_posts_created_at_id_status_idx" ON "ecms_posts" USING btree ("created_at","id","status");
--> statement-breakpoint
CREATE INDEX "ecms_pages_created_at_id_status_idx" ON "ecms_pages" USING btree ("created_at","id","status");
--> statement-breakpoint
CREATE INDEX "ecms_forms_created_at_id_status_idx" ON "ecms_forms" USING btree ("created_at","id","status");
--> statement-breakpoint
CREATE INDEX "ecms_form_submissions_created_at_id_idx" ON "ecms_form_submissions" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_notify_messages_created_at_id_idx" ON "ecms_notify_messages" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_social_posts_created_at_id_idx" ON "ecms_social_posts" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_redirects_created_at_id_idx" ON "ecms_redirects" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_sessions_created_at_id_idx" ON "ecms_sessions" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_login_attempts_created_at_id_idx" ON "ecms_login_attempts" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_document_versions_created_at_id_idx" ON "ecms_document_versions" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_scheduled_jobs_created_at_id_idx" ON "ecms_scheduled_jobs" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_api_keys_created_at_id_idx" ON "ecms_api_keys" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_email_deliveries_created_at_id_idx" ON "ecms_email_deliveries" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_email_log_created_at_id_idx" ON "ecms_email_log" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_email_suppressions_created_at_id_idx" ON "ecms_email_suppressions" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_job_runs_created_at_id_idx" ON "ecms_job_runs" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_realtime_events_created_at_id_idx" ON "ecms_realtime_events" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_database_backups_created_at_id_idx" ON "ecms_database_backups" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_admin_settings_created_at_id_idx" ON "ecms_admin_settings" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_bulk_operations_created_at_id_idx" ON "ecms_bulk_operations" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_saved_views_created_at_id_idx" ON "ecms_saved_views" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_connections_created_at_id_idx" ON "ecms_connections" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_ai_usage_created_at_id_idx" ON "ecms_ai_usage" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_user_roles_created_at_id_idx" ON "ecms_user_roles" USING btree ("created_at","id");
--> statement-breakpoint
CREATE INDEX "ecms_audit_logs_created_at_id_idx" ON "ecms_audit_logs" USING btree ("created_at","id");
--> statement-breakpoint
DROP INDEX "ecms_users_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_media_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_categories_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_posts_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_pages_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_forms_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_form_submissions_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_notify_messages_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_social_posts_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_redirects_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_sessions_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_login_attempts_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_document_versions_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_scheduled_jobs_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_api_keys_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_email_deliveries_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_email_log_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_email_suppressions_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_job_runs_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_realtime_events_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_database_backups_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_admin_settings_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_bulk_operations_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_saved_views_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_connections_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_ai_usage_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_user_roles_created_at_idx";
--> statement-breakpoint
DROP INDEX "ecms_audit_logs_created_at_idx";
