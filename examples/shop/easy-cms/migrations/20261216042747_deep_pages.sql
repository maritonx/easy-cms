-- Easy CMS migration 20261216042747_deep_pages (sqlite)
-- Generated from the config; review before deploying.
CREATE INDEX `ecms_users_created_at_id_idx` ON `ecms_users` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_media_created_at_id_idx` ON `ecms_media` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_products_created_at_id_status_idx` ON `ecms_products` (`created_at`,`id`,`status`);
--> statement-breakpoint
CREATE INDEX `ecms_variant_types_created_at_id_idx` ON `ecms_variant_types` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_variant_options_created_at_id_idx` ON `ecms_variant_options` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_variants_created_at_id_idx` ON `ecms_variants` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_carts_created_at_id_idx` ON `ecms_carts` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_addresses_created_at_id_idx` ON `ecms_addresses` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_orders_created_at_id_idx` ON `ecms_orders` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_transactions_created_at_id_idx` ON `ecms_transactions` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_shop_counters_created_at_id_idx` ON `ecms_shop_counters` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_consent_records_created_at_id_idx` ON `ecms_consent_records` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_analytics_hits_created_at_id_idx` ON `ecms_analytics_hits` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_sessions_created_at_id_idx` ON `ecms_sessions` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_login_attempts_created_at_id_idx` ON `ecms_login_attempts` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_email_deliveries_created_at_id_idx` ON `ecms_email_deliveries` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_email_log_created_at_id_idx` ON `ecms_email_log` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_email_suppressions_created_at_id_idx` ON `ecms_email_suppressions` (`created_at`,`id`);
--> statement-breakpoint
CREATE INDEX `ecms_job_runs_created_at_id_idx` ON `ecms_job_runs` (`created_at`,`id`);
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
DROP INDEX `ecms_users_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_media_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_products_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_variant_types_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_variant_options_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_variants_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_carts_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_addresses_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_orders_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_transactions_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_shop_counters_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_consent_records_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_analytics_hits_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_sessions_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_login_attempts_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_email_deliveries_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_email_log_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_email_suppressions_created_at_idx`;
--> statement-breakpoint
DROP INDEX `ecms_job_runs_created_at_idx`;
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
