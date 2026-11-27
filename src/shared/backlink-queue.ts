import { z } from "zod";

/** The local backlink outreach queue file (BACKLINK_QUEUE_PATH), as written
 *  by the outreach scripts. Every field is optional: the file is external. */
export const backlinkQueueFileSchema = z.object({
  site: z.object({ url: z.string().optional() }).optional(),
  history: z
    .array(z.object({ backlink_url: z.string().optional() }))
    .optional(),
  directories: z
    .array(
      z.object({
        status: z.string().optional(),
        live_url: z.string().optional(),
      }),
    )
    .optional(),
});
