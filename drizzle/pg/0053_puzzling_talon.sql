CREATE TABLE "billing_trial_redemptions" (
	"key" text PRIMARY KEY NOT NULL,
	"plan_id" text NOT NULL,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
