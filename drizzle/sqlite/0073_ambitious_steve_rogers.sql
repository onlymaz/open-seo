CREATE TABLE `checkup_schedules` (
	`project_id` text PRIMARY KEY NOT NULL,
	`interval_days` integer DEFAULT 7 NOT NULL,
	`next_check_at` text NOT NULL,
	`last_audit_id` text,
	`last_error_code` text,
	`enabled_by_user_id` text NOT NULL,
	`enabled_by_email` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	`updated_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `checkup_schedules_next_check_idx` ON `checkup_schedules` (`next_check_at`);