import type { BetterAuthPlugin } from "better-auth";
import { APIError, getOAuthState } from "better-auth/api";
import {
  createAuthorizationURL,
  validateAuthorizationCode,
} from "better-auth/oauth2";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import { isHostedAuthMode } from "@/lib/auth-mode";
import { FeatureFlag, isFeatureFlagOn } from "@/server/lib/featureFlags";
import {
  CHATGPT_EMAIL_NOT_VERIFIED_CODE,
  CHATGPT_PROVIDER_ID,
} from "@/shared/chatgpt-sign-in";
import { BRAND_NAME } from "@/shared/brand";

// OpenAI's production OpenID configuration, as published at
// https://auth.openai.com/.well-known/openid-configuration.
const ISSUER = "https://auth.openai.com";
const AUTHORIZATION_URL = `${ISSUER}/api/accounts/authorize`;
const TOKEN_URL = `${ISSUER}/api/accounts/oauth/token`;
const jwks = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks.json`));

/** The Better Auth route OpenAI redirects back to, as hooks see it. */
const CALLBACK_PATH = "/callback/:id";

const identitySchema = z.object({
  sub: z.string().min(1),
  email: z.string().optional(),
  email_verified: z.boolean().optional(),
  name: z.string().optional(),
  picture: z.string().optional(),
  nonce: z.string().min(1),
});

const stateSchema = z.object({ idTokenNonce: z.string().min(1) });

type ChatGptEnv = {
  OPENAI_SIWC_CLIENT_ID?: string;
  OPENAI_SIWC_CLIENT_SECRET?: string;
};

/**
 * Whether Sign in with ChatGPT is on: the button shows and the server takes
 * its sign-ins. Production (the only place with feature flags) also needs its
 * flag on; local and preview builds need only a client ID.
 */
export async function isChatGptSignInOffered(
  env: ChatGptEnv & { AUTH_MODE?: string; FLAGS?: unknown },
): Promise<boolean> {
  if (!isHostedAuthMode(env.AUTH_MODE)) return false;
  if (!env.OPENAI_SIWC_CLIENT_ID?.trim()) return false;
  return !env.FLAGS || isFeatureFlagOn(FeatureFlag.ChatGptSignIn);
}

/**
 * Refuses to start or finish a ChatGPT sign-in while it is off, so hiding the
 * button is not the only thing keeping people out.
 */
export async function assertChatGptSignInOffered(
  env: Parameters<typeof isChatGptSignInOffered>[0],
  ctx: { path?: string; body?: unknown; params?: unknown },
) {
  const providerBody = z.object({ provider: z.literal(CHATGPT_PROVIDER_ID) });
  const providerParam = z.object({ id: z.literal(CHATGPT_PROVIDER_ID) });
  const isChatGpt =
    (ctx.path === "/sign-in/social" &&
      providerBody.safeParse(ctx.body).success) ||
    (ctx.path === CALLBACK_PATH && providerParam.safeParse(ctx.params).success);
  if (isChatGpt && !(await isChatGptSignInOffered(env))) {
    throw new APIError("NOT_FOUND");
  }
}

/**
 * "Continue with ChatGPT": OpenID Connect with PKCE and mandatory nonce
 * binding against OpenAI. Registered directly on Better Auth's core social
 * provider list (`/sign-in/social` and `/callback/chatgpt`) so it avoids a
 * startup discovery fetch and keeps nonce + RS256 JWKS verification explicit.
 */
export function chatGptSignInPlugins(env: ChatGptEnv): BetterAuthPlugin[] {
  const clientId = env.OPENAI_SIWC_CLIENT_ID?.trim();
  if (!clientId) return [];
  const clientSecret = env.OPENAI_SIWC_CLIENT_SECRET?.trim() || undefined;

  const plugin: BetterAuthPlugin = {
    id: "chatgpt-oidc",
    init(ctx) {
      const chatgptProvider = {
        id: CHATGPT_PROVIDER_ID,
        name: "ChatGPT",
        issuer: ISSUER,
        requiresIdTokenNonce: true,
        accountSubject: ({ profile }: { profile: unknown }) => {
          const parsed = identitySchema.safeParse(profile);
          return parsed.success ? parsed.data.sub : "";
        },
        createAuthorizationURL: (data: {
          state: string;
          codeVerifier: string;
          scopes?: string[];
          redirectURI: string;
          idTokenNonce?: string;
          loginHint?: string;
          additionalParams?: Record<string, string>;
        }) =>
          createAuthorizationURL({
            id: CHATGPT_PROVIDER_ID,
            options: { clientId, clientSecret },
            authorizationEndpoint: AUTHORIZATION_URL,
            state: data.state,
            codeVerifier: data.codeVerifier,
            scopes: ["openid", "profile", "email"],
            redirectURI: data.redirectURI,
            nonce: data.idTokenNonce,
            loginHint: data.loginHint,
            additionalParams: data.additionalParams,
          }),
        validateAuthorizationCode: async ({
          code,
          codeVerifier,
          redirectURI,
        }: {
          code: string;
          codeVerifier?: string;
          redirectURI: string;
        }) => {
          const tokens = await validateAuthorizationCode({
            code,
            codeVerifier,
            redirectURI,
            options: { clientId, clientSecret },
            tokenEndpoint: TOKEN_URL,
            // The secret travels only in the Basic header.
            authentication: clientSecret ? "basic" : "post",
            additionalParams: { client_id: clientId },
          });
          if (!tokens.idToken) {
            throw new Error("OpenAI returned no ID token");
          }
          const { payload } = await jwtVerify(tokens.idToken, jwks, {
            issuer: ISSUER,
            audience: clientId,
            algorithms: ["RS256"],
            requiredClaims: ["sub", "exp", "iat"],
            clockTolerance: 5,
          });
          const state = stateSchema.safeParse(await getOAuthState());
          if (!state.success || payload.nonce !== state.data.idTokenNonce) {
            throw new Error("The ChatGPT ID token nonce did not match");
          }
          return { raw: payload };
        },
        getUserInfo: async (tokens: {
          raw?: unknown;
          expectedIdTokenNonce?: string;
        }) => {
          const identity = identitySchema.safeParse(tokens.raw);
          if (!identity.success) return null;
          if (
            !tokens.expectedIdTokenNonce ||
            identity.data.nonce !== tokens.expectedIdTokenNonce
          ) {
            return null;
          }
          const { email, email_verified, name, picture } = identity.data;
          if (!email) return null;
          return {
            user: {
              email,
              // Better Auth links this sign-in to an existing account with
              // the same email only when this is true.
              emailVerified: email_verified === true,
              // The same fallback the email sign-up form uses.
              name: name || email.split("@")[0] || `${BRAND_NAME} User`,
              image: picture,
            },
            data: identity.data,
          };
        },
      };

      return {
        context: {
          socialProviders: [...ctx.socialProviders, chatgptProvider],
        },
      };
    },
  };

  return [plugin];
}

/**
 * Refuses a new account for a ChatGPT address OpenAI has not verified. An
 * email sign-up verifies the address before its first session; without this,
 * someone could open an account on another person's address and still hold a
 * ChatGPT sign-in to it after that person takes the account over with a
 * password reset.
 */
export function assertChatGptSignUpEmailVerified(
  user: { emailVerified?: boolean },
  path: string | undefined,
  params?: unknown,
) {
  const isChatGptCallback =
    path === CALLBACK_PATH &&
    z.object({ id: z.literal(CHATGPT_PROVIDER_ID) }).safeParse(params).success;
  if (isChatGptCallback && !user.emailVerified) {
    // Better Auth redirects to the error page with body.code as ?error=.
    throw new APIError("BAD_REQUEST", {
      code: CHATGPT_EMAIL_NOT_VERIFIED_CODE,
      message: CHATGPT_EMAIL_NOT_VERIFIED_CODE,
    });
  }
}
