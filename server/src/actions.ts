import {
defineAction,
finishBackgroundRefresh,
refreshData,
refreshStatus,
refreshStatusSchema,
z,
type ActionsModule,
type Ctx,
} from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import { contracts } from "@space/privileged";
import { payloadSchema, postSchema, snapshotPayloadSchema, type Payload } from "./payload";
import * as schema from "./schema";

const REFRESH_KEY = "instagram-insights";

// Facebook creator bonus ("Programa de Crescimento Rápido para Criadores").
// Three monthly goals paid in USD for posting reels on enough different
// days. The reels go to Instagram and Facebook, so per the user the counts
// are derived automatically from the Instagram reels stored by each refresh
// (see withAutoCounts); only goals/dates/outcomes/weekly are edited in the
// panel. Goals are nullable because the screenshot only shows month 2's.
//
// Facebook sometimes counts reels/days that do not appear on Instagram
// (posted only on Facebook, or deleted/archived on Instagram after
// crossposting). Month 2 is the verified case: on 2026-12-12 Facebook
// showed 14 reels / 14 sharing days while Instagram had 13 reels on 12
// days in the same window. reelsOffset/daysOffset carry that verified
// difference (Facebook − Instagram) so the automatic Instagram count
// matches Facebook and keeps rising with each new reel; the user can
// recalibrate them in the panel if Facebook diverges again.
const bonusMonthSchema = z.object({
  amountUsd: z.number().min(0).max(100_000),
  startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use uma data válida."),
  endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use uma data válida."),
  outcome: z.enum(["pending", "earned", "not_earned"]),
  reelsPosted: z.number().int().min(0).max(10_000).nullable(),
  reelsGoal: z.number().int().min(1).max(10_000).nullable(),
  sharingDays: z.number().int().min(0).max(10_000).nullable(),
  sharingGoal: z.number().int().min(1).max(10_000).nullable(),
  reelsOffset: z.number().int().min(-100).max(100).default(0),
  daysOffset: z.number().int().min(-100).max(100).default(0),
});

const bonusProgramSchema = z.object({
  months: z.tuple([bonusMonthSchema, bonusMonthSchema, bonusMonthSchema]),
  weeklyDone: z.number().int().min(0).max(100),
  weeklyGoal: z.number().int().min(1).max(100),
  // Snapshot semantics: days left as shown by Facebook on weeklyUpdatedOn;
  // the client subtracts the days elapsed since.
  weeklyDaysLeft: z.number().int().min(0).max(31),
  weeklyUpdatedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use uma data válida."),
});

type BonusProgram = z.infer<typeof bonusProgramSchema>;

// Exact values from the user's Facebook screenshot sent on 2026-12-12:
// earned US$0 so far; month 1 not earned; month 2 at 14/20 reels and
// 14/20 sharing days with 16 days left; month 3 locked; weekly 0/1 with
// 3 days left. Month 2's offsets (+1 reel, +2 days) are the verified
// Facebook-vs-Instagram difference on that date (Instagram: 13 reels on
// 12 days), so the automatic count reads 14/14 like the screenshot.
const BONUS_SEED: BonusProgram = {
  months: [
    {
      amountUsd: 25,
      startsOn: "2026-10-29",
      endsOn: "2026-11-28",
      outcome: "not_earned",
      reelsPosted: null,
      reelsGoal: null,
      sharingDays: null,
      sharingGoal: null,
      reelsOffset: 0,
      daysOffset: 0,
    },
    {
      amountUsd: 25,
      startsOn: "2026-11-28",
      endsOn: "2026-12-28",
      outcome: "pending",
      reelsPosted: 14,
      reelsGoal: 20,
      sharingDays: 14,
      sharingGoal: 20,
      reelsOffset: 1,
      daysOffset: 2,
    },
    {
      amountUsd: 25,
      startsOn: "2026-12-29",
      endsOn: "2027-01-28",
      outcome: "pending",
      reelsPosted: null,
      reelsGoal: null,
      sharingDays: null,
      sharingGoal: null,
      reelsOffset: 0,
      daysOffset: 0,
    },
  ],
  weeklyDone: 0,
  weeklyGoal: 1,
  weeklyDaysLeft: 3,
  weeklyUpdatedOn: "2026-12-12",
};


// Reels posted and distinct posting days (America/Sao_Paulo) per bonus
// month, counted from the Instagram reels saved by the insights refresh.
const saoPauloDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function withAutoCounts(
  program: BonusProgram,
  postRows: { format: string; publishedAt: string }[],
): BonusProgram {
  const reelDays = postRows
    .filter((post) => post.format === "reel")
    .map((post) => {
      const published = new Date(post.publishedAt);
      return Number.isNaN(published.getTime()) ? null : saoPauloDay.format(published);
    })
    .filter((day): day is string => day !== null);
  const months = program.months.map((month) => {
    const inMonth = reelDays.filter((day) => day >= month.startsOn && day <= month.endsOn);
    return {
      ...month,
      reelsPosted: Math.max(0, inMonth.length + month.reelsOffset),
      sharingDays: Math.max(0, new Set(inMonth).size + month.daysOffset),
    };
  }) as BonusProgram["months"];
  return { ...program, months };
}

const milestoneSchema = z.object({
  id: z.number(),
  platform: z.enum(["instagram", "facebook"]),
  threshold: z.number(),
  reachedOn: z.string().nullable(),
  source: z.enum(["auto", "manual"]),
  note: z.string(),
});

async function savePayload(ctx: Ctx, payload: Payload): Promise<void> {
  const db = ctx.db<typeof schema>();
  const now = new Date();
  const { posts, followerSeries, ...snapshotPayload } = payload;
  await db.insert(schema.snapshots).values({
    username: payload.username,
    payload: JSON.stringify(snapshotPayload),
    fetchedAt: now,
  });
  // Keep only the newest few snapshots; follower_days/posts carry history.
  const old = await db
    .select({ id: schema.snapshots.id })
    .from(schema.snapshots)
    .orderBy(desc(schema.snapshots.id))
    .limit(50)
    .offset(3);
  for (const row of old) {
    await db.delete(schema.snapshots).where(eq(schema.snapshots.id, row.id));
  }
  for (const post of posts) {
    const values = {
      mediaId: post.mediaId,
      caption: post.caption.slice(0, 600),
      format: post.format,
      permalink: post.permalink,
      publishedAt: post.publishedAt,
      views: post.views,
      likes: post.likes,
      comments: post.comments,
      shares: post.shares,
      reposts: post.reposts,
      updatedAt: now,
    };
    await db
      .insert(schema.posts)
      .values(values)
      .onConflictDoUpdate({ target: schema.posts.mediaId, set: values });
  }
  for (const point of followerSeries) {
    await db
      .insert(schema.followerDays)
      .values({ date: point.date, followers: point.followers })
      .onConflictDoUpdate({
        target: schema.followerDays.date,
        set: { followers: point.followers },
      });
  }
  await detectMilestones(ctx);
}

// First day the daily total reached each 1k threshold. Manual entries are
// never overwritten; auto entries move earlier if fuller data appears.
async function detectMilestones(ctx: Ctx): Promise<void> {
  const db = ctx.db<typeof schema>();
  const days = await db.select().from(schema.followerDays).orderBy(asc(schema.followerDays.date));
  const firstCrossing = new Map<number, string>();
  let previous: number | null = null;
  for (const day of days) {
    if (previous !== null && day.followers > previous) {
      for (let k = (Math.floor(previous / 1000) + 1) * 1000; k <= day.followers; k += 1000) {
        if (!firstCrossing.has(k)) firstCrossing.set(k, day.date);
      }
    }
    previous = day.followers;
  }
  const existing = await db.select().from(schema.milestones);
  for (const [threshold, date] of firstCrossing) {
    const row = existing.find((m) => m.platform === "instagram" && m.threshold === threshold);
    if (!row) {
      await db.insert(schema.milestones).values({
        platform: "instagram",
        threshold,
        reachedOn: date,
        source: "auto",
        note: "",
      });
    } else if (row.source === "auto" && (row.reachedOn === null || date < row.reachedOn)) {
      await db
        .update(schema.milestones)
        .set({ reachedOn: date })
        .where(eq(schema.milestones.id, row.id));
    }
  }
}

export const Actions = {
  getDashboard: defineAction({
    description:
      "Returns the stored Instagram insights for @centraldoffc: latest snapshot, ranked posts, daily follower series, 1k milestones and refresh status.",
    request: z.object({}),
    response: z.object({
      username: z.string().nullable(),
      fetchedAt: z.string().nullable(),
      payload: snapshotPayloadSchema.nullable(),
      posts: z.array(postSchema),
      followerDays: z.array(z.object({ date: z.string(), followers: z.number() })),
      milestones: z.array(milestoneSchema),
      bonus: bonusProgramSchema.nullable(),
      bonusUpdatedAt: z.string().nullable(),
      status: refreshStatusSchema,
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [snapshot] = await db
        .select()
        .from(schema.snapshots)
        .orderBy(desc(schema.snapshots.id))
        .limit(1);
      const postRows = await db.select().from(schema.posts).orderBy(desc(schema.posts.views));
      const days = await db
        .select()
        .from(schema.followerDays)
        .orderBy(asc(schema.followerDays.date));
      const milestoneRows = await db
        .select()
        .from(schema.milestones)
        .orderBy(asc(schema.milestones.platform), asc(schema.milestones.threshold));
      let payload: z.infer<typeof snapshotPayloadSchema> | null = null;
      if (snapshot) {
        const parsed = snapshotPayloadSchema.safeParse(JSON.parse(snapshot.payload) as unknown);
        payload = parsed.success ? parsed.data : null;
      }
      const [bonusRow] = await db
        .select()
        .from(schema.bonusProgram)
        .where(eq(schema.bonusProgram.id, 1))
        .limit(1);
      let bonus: BonusProgram | null = null;
      if (bonusRow) {
        const parsed = bonusProgramSchema.safeParse(JSON.parse(bonusRow.payload) as unknown);
        bonus = parsed.success ? withAutoCounts(parsed.data, postRows) : null;
      }
      return {
        username: snapshot?.username ?? null,
        fetchedAt: snapshot ? snapshot.fetchedAt.toISOString() : null,
        payload,
        posts: postRows.map((p) => ({
          mediaId: p.mediaId,
          caption: p.caption,
          format: p.format,
          permalink: p.permalink,
          publishedAt: p.publishedAt,
          views: p.views,
          likes: p.likes,
          comments: p.comments,
          shares: p.shares,
          reposts: p.reposts,
        })),
        followerDays: days,
        milestones: milestoneRows.map((m) => ({
          id: m.id,
          platform: m.platform,
          threshold: m.threshold,
          reachedOn: m.reachedOn,
          source: m.source,
          note: m.note,
        })),
        bonus,
        bonusUpdatedAt: bonusRow ? bonusRow.updatedAt.toISOString() : null,
        status: await refreshStatus(ctx, REFRESH_KEY),
      };
    },
  }),

  seedBonusProgram: defineAction({
    description:
      "Registers the Facebook creator bonus program (Programa de Crescimento Rápido) with the values from the user's screenshot, only if it is not registered yet.",
    request: z.object({}),
    response: z.object({ seeded: z.boolean() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.bonusProgram)
        .values({ id: 1, payload: JSON.stringify(BONUS_SEED), updatedAt: new Date() })
        .onConflictDoNothing({ target: schema.bonusProgram.id })
        .returning({ id: schema.bonusProgram.id });
      ctx.invalidateQueries();
      return { seeded: inserted.length > 0 };
    },
  }),

  applyBonusCalibration: defineAction({
    description:
      "Calibrates month 2 of the Facebook bonus counter with the verified difference from the user's 2026-12-12 screenshot (Facebook 14 reels/14 days vs Instagram 13/12), only if no calibration is set yet.",
    request: z.object({}),
    response: z.object({ calibrated: z.boolean() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.bonusProgram)
        .where(eq(schema.bonusProgram.id, 1))
        .limit(1);
      if (!row) {
        await db
          .insert(schema.bonusProgram)
          .values({ id: 1, payload: JSON.stringify(BONUS_SEED), updatedAt: new Date() })
          .onConflictDoNothing({ target: schema.bonusProgram.id });
        ctx.invalidateQueries();
        return { calibrated: true };
      }
      const parsed = bonusProgramSchema.safeParse(JSON.parse(row.payload) as unknown);
      if (!parsed.success) return { calibrated: false };
      const month2 = parsed.data.months[1];
      if (month2.reelsOffset !== 0 || month2.daysOffset !== 0) {
        return { calibrated: false };
      }
      const program: BonusProgram = {
        ...parsed.data,
        months: [
          parsed.data.months[0],
          { ...month2, reelsOffset: 1, daysOffset: 2 },
          parsed.data.months[2],
        ],
      };
      await db
        .update(schema.bonusProgram)
        .set({ payload: JSON.stringify(program), updatedAt: new Date() })
        .where(eq(schema.bonusProgram.id, 1));
      ctx.invalidateQueries();
      return { calibrated: true };
    },
  }),

  saveBonusProgram: defineAction({
    description:
      "Saves the Facebook creator bonus program tracker: monthly amounts, dates, outcomes, reels/sharing-day counts and weekly progress.",
    // Flat month fields (not an array) so the client's form inputs can take
    // their limits straight from this schema.
    request: z.object({
      month1: bonusMonthSchema,
      month2: bonusMonthSchema,
      month3: bonusMonthSchema,
      weeklyDone: bonusProgramSchema.shape.weeklyDone,
      weeklyGoal: bonusProgramSchema.shape.weeklyGoal,
      weeklyDaysLeft: bonusProgramSchema.shape.weeklyDaysLeft,
      weeklyUpdatedOn: bonusProgramSchema.shape.weeklyUpdatedOn,
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const program: BonusProgram = {
        months: [args.month1, args.month2, args.month3],
        weeklyDone: args.weeklyDone,
        weeklyGoal: args.weeklyGoal,
        weeklyDaysLeft: args.weeklyDaysLeft,
        weeklyUpdatedOn: args.weeklyUpdatedOn,
      };
      const values = {
        id: 1,
        payload: JSON.stringify(program),
        updatedAt: new Date(),
      };
      await db
        .insert(schema.bonusProgram)
        .values(values)
        .onConflictDoUpdate({
          target: schema.bonusProgram.id,
          set: { payload: values.payload, updatedAt: values.updatedAt },
        });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  refreshInsights: defineAction({
    description:
      "Fetches @centraldoffc Instagram insights directly (account metrics, top posts, follower series) and saves them to the panel.",
    request: z.object({}),
    response: z.object({ status: refreshStatusSchema }),
    privileged: [contracts.fetchInstagramInsights],
    async handler(ctx) {
      const status = await refreshData(ctx, REFRESH_KEY, {
        label: "insights do Instagram",
        timeoutMs: 180_000,
        fetch: async () =>
          payloadSchema.parse(await ctx.executePrivileged(contracts.fetchInstagramInsights, {})),
        save: (payload) => savePayload(ctx, payload),
      });
      ctx.invalidateQueries();
      return { status };
    },
  }),

  saveInsights: defineAction({
    description:
      "Saves a fresh Instagram insights payload for @centraldoffc: snapshot, posts, daily followers and auto-detected 1k milestones.",
    request: z.object({ payload: payloadSchema }),
    response: z.object({ status: refreshStatusSchema }),
    async handler(ctx, args) {
      const status = await finishBackgroundRefresh(ctx, REFRESH_KEY, {
        data: args.payload,
        label: "insights do Instagram",
        save: (payload) => savePayload(ctx, payload),
      });
      ctx.invalidateQueries();
      return { status };
    },
  }),

  upsertMilestone: defineAction({
    description:
      "Records or corrects a 1k follower milestone date for Instagram or Facebook (manual entry, e.g. older milestones or the Facebook Page).",
    request: z.object({
      platform: z.enum(["instagram", "facebook"]),
      threshold: z.number().int().min(1000).max(100_000_000),
      reachedOn: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Use uma data válida.")
        .nullable(),
      note: z.string().trim().max(200).default(""),
    }),
    response: z.object({ milestone: milestoneSchema }),
    async handler(ctx, args) {
      if (args.threshold % 1000 !== 0) {
        throw new Error("O marco precisa ser um múltiplo de 1.000 (ex.: 10000, 33000).");
      }
      const db = ctx.db<typeof schema>();
      const values = {
        platform: args.platform,
        threshold: args.threshold,
        reachedOn: args.reachedOn,
        source: "manual" as const,
        note: args.note,
      };
      const [row] = await db
        .insert(schema.milestones)
        .values(values)
        .onConflictDoUpdate({
          target: [schema.milestones.platform, schema.milestones.threshold],
          set: { reachedOn: values.reachedOn, source: "manual", note: values.note },
        })
        .returning();
      if (!row) throw new Error("Não foi possível salvar o marco.");
      ctx.invalidateQueries();
      return {
        milestone: {
          id: row.id,
          platform: row.platform,
          threshold: row.threshold,
          reachedOn: row.reachedOn,
          source: row.source,
          note: row.note,
        },
      };
    },
  }),

  deleteMilestone: defineAction({
    description: "Deletes a recorded 1k follower milestone.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.milestones).where(eq(schema.milestones.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
