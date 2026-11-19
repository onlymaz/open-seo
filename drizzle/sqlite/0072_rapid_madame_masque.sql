CREATE TABLE `agency_events` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`task_id` text,
	`type` text NOT NULL,
	`message` text NOT NULL,
	`data_json` text,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `agency_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `agency_tasks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `agency_events_run_id_idx` ON `agency_events` (`run_id`);--> statement-breakpoint
CREATE TABLE `agency_findings` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`task_id` text NOT NULL,
	`kind` text NOT NULL,
	`severity` text DEFAULT 'info' NOT NULL,
	`title` text NOT NULL,
	`detail` text,
	`evidence_json` text NOT NULL,
	`status` text DEFAULT 'proposed' NOT NULL,
	`qc_note` text,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `agency_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `agency_tasks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `agency_findings_run_id_idx` ON `agency_findings` (`run_id`);--> statement-breakpoint
CREATE INDEX `agency_findings_task_id_idx` ON `agency_findings` (`task_id`);--> statement-breakpoint
CREATE TABLE `agency_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`objective` text NOT NULL,
	`target_url` text NOT NULL,
	`status` text DEFAULT 'planning' NOT NULL,
	`stage` text DEFAULT 'planned' NOT NULL,
	`next_action_kind` text,
	`next_action_at` text,
	`summary_json` text,
	`last_error_code` text,
	`last_error_detail` text,
	`created_by_user_id` text NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	`updated_at` text DEFAULT (current_timestamp) NOT NULL,
	`completed_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `agency_runs_project_id_idx` ON `agency_runs` (`project_id`);--> statement-breakpoint
CREATE INDEX `agency_runs_status_idx` ON `agency_runs` (`status`);--> statement-breakpoint
CREATE TABLE `agency_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`seq` integer NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`input_json` text DEFAULT '{}' NOT NULL,
	`output_json` text,
	`provider_ref` text,
	`attempt` integer DEFAULT 0 NOT NULL,
	`error_code` text,
	`started_at` text,
	`finished_at` text,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `agency_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agency_tasks_run_seq_idx` ON `agency_tasks` (`run_id`,`seq`);--> statement-breakpoint
CREATE INDEX `agency_tasks_status_idx` ON `agency_tasks` (`status`);