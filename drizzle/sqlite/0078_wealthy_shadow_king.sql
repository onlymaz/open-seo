DROP INDEX `credit_ledger_idempotency_uidx`;--> statement-breakpoint
CREATE UNIQUE INDEX `credit_ledger_org_idempotency_uidx` ON `credit_ledger` (`organization_id`,`idempotency_key`);--> statement-breakpoint
DROP INDEX `credit_reservations_idempotency_uidx`;--> statement-breakpoint
CREATE UNIQUE INDEX `credit_reservations_org_idempotency_uidx` ON `credit_reservations` (`organization_id`,`idempotency_key`);--> statement-breakpoint
DROP INDEX `provider_usage_idempotency_uidx`;--> statement-breakpoint
CREATE UNIQUE INDEX `provider_usage_org_idempotency_uidx` ON `provider_usage` (`organization_id`,`idempotency_key`) WHERE "provider_usage"."idempotency_key" is not null;--> statement-breakpoint
DROP INDEX `refunds_idempotency_uidx`;--> statement-breakpoint
CREATE UNIQUE INDEX `refunds_org_idempotency_uidx` ON `refunds` (`organization_id`,`idempotency_key`);