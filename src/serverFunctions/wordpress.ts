import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { WordpressService } from "@/server/features/wordpress/WordpressService";
import { requireProjectContext } from "@/serverFunctions/middleware";

// The check-up page's WordPress actions. Every write is a user's explicit click
// (Connect, Apply, Undo); nothing here runs on a schedule.

const projectOnly = z.object({ projectId: z.string().min(1) });

export const getWordpressConnection = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectOnly)
  .handler(async ({ context }) => {
    const [connection, changes] = await Promise.all([
      WordpressService.getConnection(context.projectId),
      WordpressService.listChanges(context.projectId),
    ]);
    return { connection, changes };
  });

export const connectWordpress = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    projectOnly.extend({
      siteUrl: z.string().trim().min(1).max(2048),
      key: z.string().trim().min(1).max(200),
    }),
  )
  .handler(async ({ data, context }) =>
    WordpressService.connect({
      projectId: context.projectId,
      siteUrl: data.siteUrl,
      key: data.key,
      userId: context.userId,
    }),
  );

export const disconnectWordpress = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectOnly)
  .handler(async ({ context }) => {
    await WordpressService.disconnect(context.projectId);
    return { disconnected: true };
  });

export const readWordpressPage = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectOnly.extend({ pageUrl: z.string().url().max(2048) }))
  .handler(async ({ data, context }) =>
    WordpressService.readPage(context.projectId, data.pageUrl),
  );

export const applyWordpressChange = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    projectOnly.extend({
      pageUrl: z.string().url().max(2048),
      field: z.enum(["title", "description"]),
      value: z.string().trim().min(1).max(400),
    }),
  )
  .handler(async ({ data, context }) =>
    WordpressService.applyChange({
      projectId: context.projectId,
      pageUrl: data.pageUrl,
      field: data.field,
      value: data.value,
      userId: context.userId,
    }),
  );

export const undoWordpressChange = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectOnly.extend({ changeId: z.string().min(1).max(100) }))
  .handler(async ({ data, context }) =>
    WordpressService.undoChange(context.projectId, data.changeId),
  );
