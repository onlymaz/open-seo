DROP INDEX "credit_ledger_idempotency_uidx";--> statement-breakpoint
DROP INDEX "credit_reservations_idempotency_uidx";--> statement-breakpoint
DROP INDEX "provider_usage_idempotency_uidx";--> statement-breakpoint
DROP INDEX "refunds_idempotency_uidx";--> statement-breakpoint
ALTER TABLE "credit_accounts" ALTER COLUMN "available_credits" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "credit_accounts" ALTER COLUMN "reserved_credits" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "credit_accounts" ALTER COLUMN "lifetime_purchased" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "credit_accounts" ALTER COLUMN "lifetime_granted" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "credit_accounts" ALTER COLUMN "lifetime_consumed" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "provider_usage" ALTER COLUMN "provider_cost_usd_micros" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "provider_usage" ALTER COLUMN "compute_cost_usd_micros" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "provider_usage" ALTER COLUMN "billed_credits" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "provider_usage" ALTER COLUMN "billed_revenue_usd_micros" SET DATA TYPE bigint;--> statement-breakpoint
CREATE UNIQUE INDEX "credit_ledger_org_idempotency_uidx" ON "credit_ledger" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "credit_reservations_org_idempotency_uidx" ON "credit_reservations" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "provider_usage_org_idempotency_uidx" ON "provider_usage" USING btree ("organization_id","idempotency_key") WHERE "provider_usage"."idempotency_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "refunds_org_idempotency_uidx" ON "refunds" USING btree ("organization_id","idempotency_key");