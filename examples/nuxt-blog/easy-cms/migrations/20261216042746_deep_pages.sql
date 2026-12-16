-- Easy CMS migration 20261216042746_deep_pages (sqlite)
-- Generated from the config; review before deploying.
CREATE INDEX `ecms_users_created_at_id_idx` ON `ecms_users` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_media_created_at_id_idx` ON `ecms_media` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_media_folders_created_at_id_idx` ON `ecms_media_folders` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_categories_created_at_id_idx` ON `ecms_categories` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_posts_created_at_id_status_idx` ON `ecms_posts` (`created_at`,`id`,`status`);
--> statement-breakpoint
CREATE INDEX `ecms_pages_created_at_id_status_idx` ON `ecms_pages` (`created_at`,`id`,`status`);
--> statement-breakpoint
CREATE INDEX `ecms_forms_created_at_id_status_idx` ON `ecms_forms` (`created_at`,`id`,`status`);
--> statement-breakpoint
CREATE INDEX `ecms_form_submissions_created_at_id_idx` ON `ecms_form_submissions` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_consent_records_created_at_id_idx` ON `ecms_consent_records` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_analytics_hits_created_at_id_idx` ON `ecms_analytics_hits` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_redirects_created_at_id_idx` ON `ecms_redirects` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_sessions_created_at_id_idx` ON `ecms_sessions` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_login_attempts_created_at_id_idx` ON `ecms_login_attempts` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_document_versions_created_at_id_idx` ON `ecms_document_versions` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_scheduled_jobs_created_at_id_idx` ON `ecms_scheduled_jobs` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_api_keys_created_at_id_idx` ON `ecms_api_keys` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_email_deliveries_created_at_id_idx` ON `ecms_email_deliveries` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_email_log_created_at_id_idx` ON `ecms_email_log` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_email_suppressions_created_at_id_idx` ON `ecms_email_suppressions` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_job_runs_created_at_id_idx` ON `ecms_job_runs` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_realtime_events_created_at_id_idx` ON `ecms_realtime_events` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_database_backups_created_at_id_idx` ON `ecms_database_backups` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_admin_settings_created_at_id_idx` ON `ecms_admin_settings` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_bulk_operations_created_at_id_idx` ON `ecms_bulk_operations` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_saved_views_created_at_id_idx` ON `ecms_saved_views` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_connections_created_at_id_idx` ON `ecms_connections` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_user_roles_created_at_id_idx` ON `ecms_user_roles` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_audit_logs_created_at_id_idx` ON `ecms_audit_logs` (`created_at`,`id`);
--> statement-breakpoint
DROP INDEX `ecms_users_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_media_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_media_folders_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_categories_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_posts_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_pages_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_forms_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_form_submissions_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_consent_records_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_analytics_hits_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_redirects_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_sessions_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_login_attempts_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_document_versions_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_scheduled_jobs_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_api_keys_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_email_deliveries_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_email_log_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_email_suppressions_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_job_runs_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_realtime_events_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_database_backups_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_admin_settings_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_bulk_operations_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_saved_views_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_connections_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_user_roles_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_audit_logs_created_at_idx`;
