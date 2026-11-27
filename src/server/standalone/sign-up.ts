import { APIError } from "better-auth/api";
import { z } from "zod";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { getPortalBrandConfig } from "@/server/portal/workspaceVault";
import { isOperatorRequest } from "@/server/standalone/operator-auth";

const signUpBodySchema = z.object({ email: z.string() });

// In standalone password mode, either open self-serve SaaS registration is
// enabled (portal brand `allowSelfServeSignup`), or signup is limited to the
// first account (administrator) and invited emails.
export async function isFirstAccountOpen(): Promise<boolean> {
  return (await AuthRepository.getFounderUserId()) === null;
}

export async function isStandaloneSignUpOpen(
  email: string | undefined,
): Promise<boolean> {
  if (await isFirstAccountOpen()) return true;
  const brand = await getPortalBrandConfig();
  if (brand.allowSelfServeSignup !== false) return true;
  if (!email) return false;
  return AuthRepository.hasPendingInvitationForEmail(email);
}

// The Better Auth sign-up hook. The operator command, which carries the
// operator secret, may always create an account.
export async function assertStandaloneSignUpOpen(
  headers: Headers | undefined,
  body: unknown,
): Promise<void> {
  if (isOperatorRequest(headers)) return;
  const parsed = signUpBodySchema.safeParse(body);
  if (
    await isStandaloneSignUpOpen(parsed.success ? parsed.data.email : undefined)
  )
    return;
  throw new APIError("FORBIDDEN", {
    message: "Registration is closed. Ask an administrator for an invitation.",
  });
}
