/**
 * Connect a project to its WordPress site and apply approved SEO title and
 * description changes through the Site Check-up Connector plugin.
 *
 * Nothing is applied without an explicit call from the user (the Apply button
 * on the check-up page). Every change is recorded here and in the plugin, and
 * can be undone while nobody has edited that text since.
 */
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { wordpressChanges, wordpressConnections } from "@/db/schema";
import { AppError } from "@/server/lib/errors";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { MIN_BETTER_AUTH_SECRET_LENGTH } from "@/shared/selfhost-checks";
import {
  callConnector,
  changeResultSchema,
  checkedSiteRoot,
  pageSchema,
  statusSchema,
  type ConnectorTarget,
} from "./connectorClient";

/** Local development only: lets the connector be tried before a secret is set. */
const DEV_ONLY_KEY = "dev-only-wordpress-connector-key-not-for-production";

const isLocalDev = import.meta.env.DEV === true;

async function encryptionKey(): Promise<{ key: string; devKey: boolean }> {
  for (const name of ["WORDPRESS_CONNECTOR_SECRET", "BETTER_AUTH_SECRET"]) {
    const value = (await getOptionalEnvValue(name))?.trim();
    if (value && value.length >= MIN_BETTER_AUTH_SECRET_LENGTH) {
      return { key: value, devKey: false };
    }
  }
  if (isLocalDev) return { key: DEV_ONLY_KEY, devKey: true };
  throw new AppError(
    "AUTH_CONFIG_MISSING",
    `Set WORDPRESS_CONNECTOR_SECRET (at least ${MIN_BETTER_AUTH_SECRET_LENGTH} characters) to connect WordPress sites. It encrypts their connection keys.`,
  );
}

async function loadTarget(projectId: string): Promise<ConnectorTarget> {
  const [row] = await db
    .select()
    .from(wordpressConnections)
    .where(eq(wordpressConnections.projectId, projectId))
    .limit(1);
  if (!row) {
    throw new AppError("NOT_FOUND", "Connect your WordPress site first.");
  }
  const { key } = await encryptionKey();
  return {
    siteUrl: row.siteUrl,
    key: await symmetricDecrypt({ key, data: row.keyCiphertext }),
    allowLoopback: isLocalDev,
  };
}

function hostOf(url: string): string {
  return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
}

async function getConnection(projectId: string) {
  const [row] = await db
    .select({
      siteUrl: wordpressConnections.siteUrl,
      seoPlugin: wordpressConnections.seoPlugin,
      pluginVersion: wordpressConnections.pluginVersion,
      createdAt: wordpressConnections.createdAt,
    })
    .from(wordpressConnections)
    .where(eq(wordpressConnections.projectId, projectId))
    .limit(1);
  const { devKey } = await encryptionKey().catch(() => ({ devKey: false }));
  return row ? { ...row, devKey } : null;
}

async function connect(input: {
  projectId: string;
  siteUrl: string;
  key: string;
  userId: string;
}) {
  const key = input.key.trim();
  if (!/^scc_[A-Za-z0-9]{20,}$/.test(key)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "That isn't a connection key. Copy the key from Settings → Site Check-up in WordPress.",
    );
  }
  const siteUrl = await checkedSiteRoot(input.siteUrl, isLocalDev);
  const status = await callConnector(
    { siteUrl, key, allowLoopback: isLocalDev },
    { method: "GET", path: "/status" },
    statusSchema,
  );
  const { key: secret } = await encryptionKey();
  const nowIso = new Date().toISOString();
  const values = {
    siteUrl,
    keyCiphertext: await symmetricEncrypt({ key: secret, data: key }),
    seoPlugin: status.seoPlugin,
    pluginVersion: status.version,
    connectedByUserId: input.userId,
    updatedAt: nowIso,
  };
  await db
    .insert(wordpressConnections)
    .values({ projectId: input.projectId, createdAt: nowIso, ...values })
    .onConflictDoUpdate({ target: wordpressConnections.projectId, set: values });
  return getConnection(input.projectId);
}

async function disconnect(projectId: string) {
  await db
    .delete(wordpressConnections)
    .where(eq(wordpressConnections.projectId, projectId));
}

async function readPage(projectId: string, pageUrl: string) {
  const target = await loadTarget(projectId);
  if (hostOf(pageUrl) !== hostOf(target.siteUrl)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "That page isn't on the connected WordPress site.",
    );
  }
  return callConnector(target, { method: "POST", path: "/page", body: { url: pageUrl } }, pageSchema);
}

async function applyChange(input: {
  projectId: string;
  pageUrl: string;
  field: "title" | "description";
  value: string;
  userId: string;
}) {
  const target = await loadTarget(input.projectId);
  if (hostOf(input.pageUrl) !== hostOf(target.siteUrl)) {
    throw new AppError("VALIDATION_ERROR", "That page isn't on the connected WordPress site.");
  }
  const result = await callConnector(
    target,
    {
      method: "POST",
      path: "/apply",
      body: { url: input.pageUrl, field: input.field, value: input.value },
    },
    changeResultSchema,
  );
  await db.insert(wordpressChanges).values({
    id: result.change.id,
    projectId: input.projectId,
    pageUrl: input.pageUrl,
    field: result.change.field,
    beforeValue: result.change.before,
    afterValue: result.change.after,
    appliedByUserId: input.userId,
    appliedAt: result.change.appliedAt,
  });
  return result;
}

async function undoChange(projectId: string, changeId: string) {
  const [change] = await db
    .select()
    .from(wordpressChanges)
    .where(eq(wordpressChanges.id, changeId))
    .limit(1);
  if (!change || change.projectId !== projectId) {
    throw new AppError("NOT_FOUND", "That change isn't in this project's history.");
  }
  const target = await loadTarget(projectId);
  const result = await callConnector(
    target,
    { method: "POST", path: "/undo", body: { changeId } },
    changeResultSchema,
  );
  await db
    .update(wordpressChanges)
    .set({ undoneAt: result.change.undoneAt ?? new Date().toISOString() })
    .where(eq(wordpressChanges.id, changeId));
  return result;
}

async function listChanges(projectId: string, limit = 50) {
  return db
    .select()
    .from(wordpressChanges)
    .where(eq(wordpressChanges.projectId, projectId))
    .orderBy(desc(wordpressChanges.appliedAt))
    .limit(limit);
}

export const WordpressService = {
  getConnection,
  connect,
  disconnect,
  readPage,
  applyChange,
  undoChange,
  listChanges,
} as const;
