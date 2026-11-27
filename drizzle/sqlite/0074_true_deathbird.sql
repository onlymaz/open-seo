CREATE TABLE `wordpress_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`page_url` text NOT NULL,
	`field` text NOT NULL,
	`before_value` text NOT NULL,
	`after_value` text NOT NULL,
	`applied_by_user_id` text NOT NULL,
	`applied_at` text NOT NULL,
	`undone_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `wordpress_changes_project_idx` ON `wordpress_changes` (`project_id`);--> statement-breakpoint
CREATE TABLE `wordpress_connections` (
	`project_id` text PRIMARY KEY NOT NULL,
	`site_url` text NOT NULL,
	`key_ciphertext` text NOT NULL,
	`seo_plugin` text NOT NULL,
	`plugin_version` text NOT NULL,
	`connected_by_user_id` text NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	`updated_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
