import { z } from "@hatch/space-sdk";

// Shared insights payload shape: produced by the privileged Instagram fetch
// (privileged.ts), stored by savePayload, and read back by getDashboard.
// Instagram reports metric values as numeric strings, so accept both and
// normalize to numbers here instead of rejecting the whole payload.
const metricValue = z
  .union([z.number(), z.string(), z.null()])
  .transform((value) => {
    if (value === null || value === "") return null;
    const num = typeof value === "number" ? value : Number(value);
    return Number.isFinite(num) ? num : null;
  });

export const metricSchema = z.object({
  id: z.string().min(1).max(60),
  value: metricValue,
  previous: metricValue,
});

export const sliceSchema = z.object({
  label: z.string().min(1).max(200),
  value: z.number(),
  share: z.string().max(40).nullable().optional(),
});

export const postSchema = z.object({
  mediaId: z.string().min(1).max(80),
  caption: z
    .string()
    .max(10000)
    .transform((caption) => caption.slice(0, 600)),
  format: z.string().min(1).max(30),
  permalink: z.string().max(500),
  publishedAt: z.string().min(1).max(60),
  views: z.number().int().nonnegative().nullable(),
  likes: z.number().int().nonnegative().nullable(),
  comments: z.number().int().nonnegative().nullable(),
  shares: z.number().int().nonnegative().nullable(),
  reposts: z.number().int().nonnegative().nullable(),
});

export const payloadSchema = z.object({
  username: z.string().min(1).max(60),
  periods: z
    .array(
      z.object({
        key: z.enum(["7", "30", "90", "365"]),
        since: z.string().max(40),
        until: z.string().max(40),
        metrics: z.array(metricSchema).max(40),
      }),
    )
    .min(1)
    .max(4),
  viewsBreakdown30: z.object({
    contentType: z.array(sliceSchema).max(10),
    platform: z.array(sliceSchema).max(10),
    followerStatus: z.array(sliceSchema).max(10),
  }),
  dailyViews30: z.array(z.object({ date: z.string().max(40), value: z.number() })).max(40),
  followerSeries: z
    .array(z.object({ date: z.string().max(40), followers: z.number().int().nonnegative() }))
    .max(800),
  demographics: z.object({
    age: z.array(sliceSchema).max(12),
    gender: z.array(sliceSchema).max(6),
    cities: z.array(sliceSchema).max(20),
    countries: z.array(sliceSchema).max(10),
  }),
  activeTimes: z.array(sliceSchema).max(200),
  posts: z.array(postSchema).min(1).max(500),
});

export type Payload = z.infer<typeof payloadSchema>;
export const snapshotPayloadSchema = payloadSchema.omit({ posts: true, followerSeries: true });
