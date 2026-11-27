# Security audit

Scope: code review of auth, tenancy, billing, crawling, secrets, plus the
fixes made on 27.11.2026. Not a penetration test. No compliance
certification (GDPR, ISO 27001, SOC 2) is claimed; the controls below are
building blocks for one.

## Fixed in this pass

| Issue                                                                           | Fix                                                                       | Test                                                       |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------- |
| First registered account became platform super-admin                            | Hosted mode: only `PLATFORM_ADMIN_EMAILS`                                 | `workspaceVault.test.ts`                                   |
| Vault encrypted customer API keys with a source-code key when no secret was set | Hosted mode throws instead                                                | `workspaceVault.test.ts`                                   |
| SSH runner auto-accepted unknown host keys (MITM)                               | `known_hosts` or pinned `SHA256:` fingerprint, else `HOST_KEY_UNVERIFIED` | Python check of the policy (accept pinned, reject unknown) |
| Repeat free trials via new workspace or Gmail aliases                           | Card required; one trial per org and per canonical email                  | `team-plan.test.ts`                                        |
| Live Hugging Face token in an untracked script                                  | Kept out of Git via `.git/info/exclude`                                   | — **Revoke it**                                            |
| First hosted sign-up could adopt the local admin's workspace                    | Password mode only                                                        | full suite                                                 |
| Docker edition opened public registration by default                            | Closed by default; operator opt-in                                        | `sign-up.test.ts`                                          |
| GDPR erasure failed without PostHog configured                                  | PostHog step skipped when never configured                                | `vendors.test.ts`                                          |

## Controls verified in code

- **Passwords**: Better Auth (scrypt hashing), rate-limited sign-in, reset
  tokens 1 h, sessions revoked on reset, email verification required.
- **Authorization**: server functions derive user/org/role on the server;
  role changes to owner blocked; billing actions need `billing:manage`.
- **Tenant isolation**: queries scoped by `organizationId`; MCP API keys
  bound to one organization at creation; Playwright isolation suite exists
  (`tests/mcp-tenant-isolation.spec.ts`, not run in this pass).
- **SQL injection**: Drizzle parameterised queries throughout.
- **XSS**: React escaping; external links through `safeHttpUrl`.
- **CSRF**: Better Auth origin checks (`trustedOrigins`); server functions are
  POST with JSON.
- **SSRF**: Workers `global_fetch_strictly_public`; Docker gateway with DNS
  pinning; redirects re-validated per hop.
- **Webhooks**: Autumn webhooks verified with Svix HMAC.
- **Secrets**: provider keys stored AES-256-GCM encrypted; `.env*` ignored by
  Git; secrets set as Cloudflare secrets.
- **Abuse**: Turnstile captcha, disposable-email block, credit holds before
  paid data calls, audit crawl limits.
- **GDPR**: account deletion with grace period; trial records hold only
  SHA-256 hashes (kept indefinitely for fraud prevention: document this in
  your privacy policy as legitimate interest).

## Open items

1. (Fixed) Unsafe JSON casts in the vault now parse with Zod.
2. The vault uses `BETTER_AUTH_SECRET` as encryption key when
   `STORAGE_SECRET_KEY` is unset; rotating the auth secret would make stored
   keys unreadable. Set a separate `STORAGE_SECRET_KEY`.
3. Agency features that write to customers' live sites (WordPress, SSH):
   approval, backup and verification exist, but they need a dedicated review
   before being offered to customers.
4. Dependency scanning: run `pnpm audit` in CI (not done in this pass).
5. Backups: D1 has Time Travel (30-day point-in-time restore on paid plan);
   Postgres needs provider backups. No restore drill was performed.
