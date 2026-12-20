/* eslint-disable max-lines -- the one repository for Better Auth tables */
import {
  aliasedTable,
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gt,
  inArray,
  lt,
  ne,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/db";
import { runBatch } from "@/db/runBatch";
import {
  account,
  ga4Connections,
  gscConnections,
  invitation,
  member,
  organization,
  projects,
  user as authUser,
  userSignupCampaigns,
} from "@/db/schema";

type DelegatedOrganizationInput = {
  id: string;
  name: string;
  slug: string;
};

async function upsertDelegatedOrganization(input: DelegatedOrganizationInput) {
  await db
    .insert(organization)
    .values({
      id: input.id,
      name: input.name,
      slug: input.slug,
      logo: null,
      createdAt: new Date(),
      metadata: null,
    })
    .onConflictDoUpdate({
      target: organization.id,
      set: {
        name: input.name,
        slug: input.slug,
      },
    });
}

async function findFirstOrganizationIdForUser(userId: string) {
  const [existingMembership] = await db
    .select({ organizationId: member.organizationId })
    .from(member)
    .where(eq(member.userId, userId))
    .orderBy(asc(member.createdAt))
    .limit(1);

  return existingMembership?.organizationId ?? null;
}

// Founded = the user is the org's earliest member (its creator), not merely
// an owner: a later-promoted invitee must never count as founding an org.
async function findFirstFoundedOrganizationIdForUser(userId: string) {
  const earlierMember = aliasedTable(member, "earlier_member");
  const [foundedMembership] = await db
    .select({ organizationId: member.organizationId })
    .from(member)
    .where(
      and(
        eq(member.userId, userId),
        eq(member.role, "owner"),
        notExists(
          db
            .select({ id: earlierMember.id })
            .from(earlierMember)
            .where(
              and(
                eq(earlierMember.organizationId, member.organizationId),
                lt(earlierMember.createdAt, member.createdAt),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(member.createdAt))
    .limit(1);

  return foundedMembership?.organizationId ?? null;
}

async function getHostedUser(userId: string) {
  return db.query.user.findFirst({
    columns: {
      id: true,
      email: true,
      name: true,
    },
    where: eq(authUser.id, userId),
  });
}

async function getOrganizationOwner(organizationId: string) {
  const [owner] = await db
    .select({ id: authUser.id, email: authUser.email })
    .from(member)
    .innerJoin(authUser, eq(authUser.id, member.userId))
    .where(
      and(eq(member.organizationId, organizationId), eq(member.role, "owner")),
    )
    .limit(1);
  return owner ?? null;
}

/** Names for a set of user ids in one query; missing ids are simply absent. */
async function getHostedUserNames(userIds: string[]) {
  if (userIds.length === 0) return [];
  return db
    .select({ id: authUser.id, name: authUser.name })
    .from(authUser)
    .where(inArray(authUser.id, userIds));
}

// The per-request membership check: session.activeOrganizationId is only an
// identity hint, this row is the authorization fact. Returns null when the
// user is not (or no longer) a member.
async function getMembership(userId: string, organizationId: string) {
  const [membership] = await db
    .select({ role: member.role })
    .from(member)
    .where(
      and(eq(member.userId, userId), eq(member.organizationId, organizationId)),
    )
    .limit(1);

  return membership ?? null;
}

async function getMemberInOrganization(
  memberId: string,
  organizationId: string,
) {
  const [membership] = await db
    .select({ userId: member.userId, role: member.role })
    .from(member)
    .where(
      and(eq(member.id, memberId), eq(member.organizationId, organizationId)),
    )
    .limit(1);

  return membership ?? null;
}

// Promotes the new owner and demotes the current owner to admin in one atomic
// batch. Each update re-checks the other member row, so a concurrent removal
// or role change turns the whole transfer into a no-op instead of leaving the
// org with two owners or none. Naming the owner's own member row is a no-op too.
async function transferOwnership(input: {
  organizationId: string;
  ownerUserId: string;
  newOwnerMemberId: string;
}) {
  const currentOwner = aliasedTable(member, "current_owner");
  const newOwner = aliasedTable(member, "new_owner");

  await runBatch((tx) => [
    // Row-lock both members first. Postgres runs the batch as a READ
    // COMMITTED transaction, so without this a concurrent transfer could
    // promote a second member, or a removal could land between the two
    // updates. A blocked transaction resumes after this one commits and its
    // re-checks then see the new roles. No-op write on D1, whose batch is
    // already serialized.
    tx
      .update(member)
      .set({ role: sql`${member.role}` })
      .where(
        and(
          eq(member.organizationId, input.organizationId),
          or(
            eq(member.userId, input.ownerUserId),
            eq(member.id, input.newOwnerMemberId),
          ),
        ),
      ),
    tx
      .update(member)
      .set({ role: "owner" })
      .where(
        and(
          eq(member.id, input.newOwnerMemberId),
          eq(member.organizationId, input.organizationId),
          exists(
            tx
              .select({ id: currentOwner.id })
              .from(currentOwner)
              .where(
                and(
                  eq(currentOwner.organizationId, input.organizationId),
                  eq(currentOwner.userId, input.ownerUserId),
                  eq(currentOwner.role, "owner"),
                ),
              ),
          ),
        ),
      ),
    tx
      .update(member)
      .set({ role: "admin" })
      .where(
        and(
          eq(member.organizationId, input.organizationId),
          eq(member.userId, input.ownerUserId),
          eq(member.role, "owner"),
          exists(
            tx
              .select({ id: newOwner.id })
              .from(newOwner)
              .where(
                and(
                  eq(newOwner.id, input.newOwnerMemberId),
                  eq(newOwner.organizationId, input.organizationId),
                  ne(newOwner.userId, input.ownerUserId),
                  eq(newOwner.role, "owner"),
                ),
              ),
          ),
        ),
      ),
  ]);
}

// Fallback active-org choice when there is no valid last-active pointer: the
// most recently joined org, so a just-accepted invitation wins over the
// signup-minted personal workspace.
async function findNewestMembershipForUser(userId: string) {
  const [membership] = await db
    .select({ organizationId: member.organizationId, role: member.role })
    .from(member)
    .where(eq(member.userId, userId))
    .orderBy(desc(member.createdAt))
    .limit(1);

  return membership ?? null;
}

async function listMembershipsForUser(userId: string) {
  return db
    .select({
      organizationId: member.organizationId,
      organizationName: organization.name,
      role: member.role,
    })
    .from(member)
    .innerJoin(organization, eq(member.organizationId, organization.id))
    .where(eq(member.userId, userId))
    .orderBy(asc(member.createdAt));
}

// Case-insensitive on purpose: better-auth lowercases the address when it
// mails an invite, but the stored row keeps whatever the inviter typed.
async function hasPendingInvitationForEmail(email: string) {
  const [pending] = await db
    .select({ id: invitation.id })
    .from(invitation)
    .where(
      and(
        eq(sql`lower(${invitation.email})`, email.trim().toLowerCase()),
        eq(invitation.status, "pending"),
        gt(invitation.expiresAt, new Date()),
      ),
    )
    .limit(1);

  return pending !== undefined;
}

async function hasAnyUser() {
  const [first] = await db.select({ id: authUser.id }).from(authUser).limit(1);
  return first !== undefined;
}

async function getLastActiveOrganizationId(userId: string) {
  const record = await db.query.user.findFirst({
    columns: { lastActiveOrganizationId: true },
    where: eq(authUser.id, userId),
  });

  return record?.lastActiveOrganizationId ?? null;
}

async function setLastActiveOrganization(
  userId: string,
  organizationId: string,
) {
  await db
    .update(authUser)
    .set({ lastActiveOrganizationId: organizationId })
    .where(eq(authUser.id, userId));
}

async function isAnalyticsOptedOut(userId: string) {
  const [record] = await db
    .select({ analyticsOptedOut: authUser.analyticsOptedOut })
    .from(authUser)
    .where(eq(authUser.id, userId))
    .limit(1);
  return record?.analyticsOptedOut === true;
}

async function saveSignupCampaign(
  userId: string,
  campaign: {
    entry: "mcp" | "app";
    wasGuest: boolean;
    agent: string | null;
    utmMedium: string | null;
    utmSource: string | null;
    utmCampaign: string | null;
    utmContent: string | null;
  },
) {
  await db.insert(userSignupCampaigns).values({ userId, ...campaign });
}

async function setTermsAcceptance(
  userId: string,
  version: string,
  acceptedAt: Date,
) {
  await db
    .update(authUser)
    .set({ termsAcceptedVersion: version, termsAcceptedAt: acceptedAt })
    .where(eq(authUser.id, userId));
}

async function setProductUpdatesOptIn(
  userId: string,
  optIn: boolean,
  changedAt: Date,
) {
  await db
    .update(authUser)
    .set({ productUpdatesOptIn: optIn, productUpdatesChangedAt: changedAt })
    .where(eq(authUser.id, userId));
}

async function countOrganizationMembers(organizationId: string) {
  const [row] = await db
    .select({ value: count() })
    .from(member)
    .where(eq(member.organizationId, organizationId));
  return row?.value ?? 0;
}

async function getFounderUserId(): Promise<string | null> {
  const [realUser] = await db
    .select({ id: authUser.id })
    .from(authUser)
    .where(ne(authUser.id, "local-admin"))
    .orderBy(asc(authUser.createdAt), asc(authUser.id))
    .limit(1);
  return realUser?.id ?? null;
}

export type OrganizationSummaryRow = {
  id: string;
  name: string;
  slug: string;
  createdAt: Date;
  memberCount: number;
  projectCount: number;
  pendingInvitationId: string | null;
  pendingInvitationEmail: string | null;
  pendingInvitationExpiresAt: Date | null;
};

async function listAllOrganizationsSummary(): Promise<
  OrganizationSummaryRow[]
> {
  const orgs = await db
    .select({
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      createdAt: organization.createdAt,
    })
    .from(organization)
    .orderBy(asc(organization.createdAt));

  if (orgs.length === 0) return [];

  const orgIds = orgs.map((org) => org.id);
  const now = new Date();

  const [memberRows, projectRows, pendingInvites] = await Promise.all([
    db
      .select({ organizationId: member.organizationId })
      .from(member)
      .where(inArray(member.organizationId, orgIds)),
    db
      .select({
        organizationId: projects.organizationId,
        archivedAt: projects.archivedAt,
      })
      .from(projects)
      .where(inArray(projects.organizationId, orgIds)),
    db
      .select({
        id: invitation.id,
        organizationId: invitation.organizationId,
        email: invitation.email,
        expiresAt: invitation.expiresAt,
        createdAt: invitation.createdAt,
      })
      .from(invitation)
      .where(
        and(
          inArray(invitation.organizationId, orgIds),
          eq(invitation.status, "pending"),
          gt(invitation.expiresAt, now),
        ),
      )
      .orderBy(desc(invitation.createdAt)),
  ]);

  const memberCountByOrg = new Map<string, number>();
  for (const row of memberRows) {
    memberCountByOrg.set(
      row.organizationId,
      (memberCountByOrg.get(row.organizationId) ?? 0) + 1,
    );
  }

  const projectCountByOrg = new Map<string, number>();
  for (const row of projectRows) {
    if (row.archivedAt !== null) continue;
    projectCountByOrg.set(
      row.organizationId,
      (projectCountByOrg.get(row.organizationId) ?? 0) + 1,
    );
  }

  const latestInviteByOrg = new Map<
    string,
    { id: string; email: string; expiresAt: Date }
  >();
  for (const inv of pendingInvites) {
    if (!latestInviteByOrg.has(inv.organizationId)) {
      latestInviteByOrg.set(inv.organizationId, {
        id: inv.id,
        email: inv.email,
        expiresAt: inv.expiresAt,
      });
    }
  }

  return orgs.map((org) => {
    const latestInvite = latestInviteByOrg.get(org.id) ?? null;
    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      createdAt: org.createdAt,
      memberCount: memberCountByOrg.get(org.id) ?? 0,
      projectCount: projectCountByOrg.get(org.id) ?? 0,
      pendingInvitationId: latestInvite?.id ?? null,
      pendingInvitationEmail: latestInvite?.email ?? null,
      pendingInvitationExpiresAt: latestInvite?.expiresAt ?? null,
    };
  });
}

function buildWorkspaceSlug(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 6);
  return `${base || "workspace"}-${suffix}`;
}

async function createIsolatedClientWorkspaceWithInvite(input: {
  name: string;
  clientEmail: string;
  inviterUserId: string;
}) {
  const organizationId = crypto.randomUUID();
  const invitationId = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
  const normalizedEmail = input.clientEmail.trim().toLowerCase();
  const slug = buildWorkspaceSlug(input.name);

  await runBatch((tx) => [
    tx.insert(organization).values({
      id: organizationId,
      name: input.name.trim(),
      slug,
      logo: null,
      createdAt: now,
      metadata: null,
    }),
    tx.insert(invitation).values({
      id: invitationId,
      organizationId,
      email: normalizedEmail,
      role: "admin",
      status: "pending",
      expiresAt,
      createdAt: now,
      inviterId: input.inviterUserId,
    }),
  ]);

  return {
    organizationId,
    organizationName: input.name.trim(),
    slug,
    invitationId,
    clientEmail: normalizedEmail,
    expiresAt,
  };
}

async function reissueClientWorkspaceInvitation(input: {
  organizationId: string;
  clientEmail: string;
  inviterUserId: string;
}) {
  const [org] = await db
    .select({ id: organization.id, name: organization.name })
    .from(organization)
    .where(eq(organization.id, input.organizationId))
    .limit(1);
  if (!org) return null;

  const invitationId = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
  const normalizedEmail = input.clientEmail.trim().toLowerCase();

  await runBatch((tx) => [
    tx
      .update(invitation)
      .set({ status: "canceled" })
      .where(
        and(
          eq(invitation.organizationId, input.organizationId),
          eq(invitation.status, "pending"),
        ),
      ),
    tx.insert(invitation).values({
      id: invitationId,
      organizationId: input.organizationId,
      email: normalizedEmail,
      role: "admin",
      status: "pending",
      expiresAt,
      createdAt: now,
      inviterId: input.inviterUserId,
    }),
  ]);

  return {
    organizationId: org.id,
    organizationName: org.name,
    invitationId,
    clientEmail: normalizedEmail,
    expiresAt,
  };
}

/**
 * If the deployment previously ran in `local_noauth` and already owns projects
 * under `delegated-local-admin`, attach the first registered founder account as
 * its owner so switching to `password` mode keeps existing projects intact.
 */
async function adoptDelegatedLocalWorkspaceForFounder(
  userId: string,
): Promise<string | null> {
  const localOrgId = "delegated-local-admin";
  const [org] = await db
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.id, localOrgId))
    .limit(1);
  if (!org) return null;

  const [existingMember, existingProject] = await Promise.all([
    db
      .select({ id: member.id })
      .from(member)
      .where(eq(member.organizationId, localOrgId))
      .limit(1),
    db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.organizationId, localOrgId))
      .limit(1),
  ]);

  if (existingMember.length > 0 || existingProject.length === 0) return null;

  const existingGrant = aliasedTable(account, "existing_grant");
  await runBatch((tx) => [
    tx.insert(member).values({
      id: crypto.randomUUID(),
      organizationId: localOrgId,
      userId,
      role: "owner",
      createdAt: new Date(),
    }),
    tx
      .update(authUser)
      .set({ lastActiveOrganizationId: localOrgId })
      .where(eq(authUser.id, userId)),
    tx
      .update(gscConnections)
      .set({ connectedByUserId: userId })
      .where(
        and(
          eq(gscConnections.organizationId, localOrgId),
          eq(gscConnections.connectedByUserId, "local-admin"),
        ),
      ),
    tx
      .update(ga4Connections)
      .set({ connectedByUserId: userId })
      .where(
        and(
          eq(ga4Connections.organizationId, localOrgId),
          eq(ga4Connections.connectedByUserId, "local-admin"),
        ),
      ),
    tx
      .update(account)
      .set({ userId })
      .where(
        and(
          eq(account.userId, "local-admin"),
          inArray(account.providerId, [
            "google-search-console",
            "google-analytics",
          ]),
          notExists(
            db
              .select({ id: existingGrant.id })
              .from(existingGrant)
              .where(
                and(
                  eq(existingGrant.userId, userId),
                  eq(existingGrant.providerId, account.providerId),
                  eq(existingGrant.accountId, account.accountId),
                ),
              ),
          ),
        ),
      ),
  ]);

  return localOrgId;
}

export const AuthRepository = {
  upsertDelegatedOrganization,
  findFirstOrganizationIdForUser,
  findFirstFoundedOrganizationIdForUser,
  findNewestMembershipForUser,
  getMembership,
  getMemberInOrganization,
  transferOwnership,
  listMembershipsForUser,
  getLastActiveOrganizationId,
  setLastActiveOrganization,
  setTermsAcceptance,
  setProductUpdatesOptIn,
  getHostedUser,
  getHostedUserNames,
  getOrganizationOwner,
  hasPendingInvitationForEmail,
  hasAnyUser,
  isAnalyticsOptedOut,
  saveSignupCampaign,
  getFounderUserId,
  countOrganizationMembers,
  listAllOrganizationsSummary,
  createIsolatedClientWorkspaceWithInvite,
  reissueClientWorkspaceInvitation,
  adoptDelegatedLocalWorkspaceForFounder,
} as const;
