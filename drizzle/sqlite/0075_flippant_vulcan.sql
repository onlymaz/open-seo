CREATE TABLE `billing_trial_redemptions` (
	`key` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL
);
