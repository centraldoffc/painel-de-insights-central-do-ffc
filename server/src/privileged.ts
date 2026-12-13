import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { definePrivilegedContracts, definePrivilegedHandlers, z } from "@hatch/space-sdk";
import type { Payload } from "./payload";

// Host-side fetch of @centraldoffc Instagram insights via the connected
// instagram-cli. This runs in the privileged bundle (never imported by
// action code) so refreshInsights can fetch and save in one step instead of
// depending on a background agent task relaying a large payload.

const execFileAsync = promisify(execFile);
const CLI = "/opt/hatch/bin/instagram-cli";
const USERNAME = "centraldoffc";

// The build extracts this contract spec into a generated module that only
// imports { definePrivilegedContracts, z }, so the spec must be
// self-contained: the response is validated against payloadSchema in the
// action instead.
export const contracts = definePrivilegedContracts({
  fetchInstagramInsights: {
    request: z.object({}),
    response: z.unknown(),
    timeoutMs: 180_000,
  },
});

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Json)
    : {};
}
function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}
function asNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value !== "") {
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

async function runCli(args: string[]): Promise<Json> {
  let stdout: string;
  try {
    const result = await execFileAsync(CLI, args, {
      timeout: 60_000,
      maxBuffer: 32 * 1024 * 1024,
    });
    stdout = result.stdout;
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; message?: string };
    const detail = `${err.stdout ?? ""} ${err.stderr ?? ""} ${err.message ?? ""}`;
    if (detail.includes("429")) {
      throw new Error("O Instagram limitou as consultas agora (429). Tente de novo mais tarde.");
    }
    if (/not connected|reconnect/i.test(detail)) {
      throw new Error("A conta do Instagram não está conectada. Reconecte pelo Meta Accounts Center.");
    }
    throw new Error(`Falha ao consultar o Instagram (${args[0] ?? "cli"}).`);
  }
  try {
    return asRecord(JSON.parse(stdout) as unknown);
  } catch {
    throw new Error(`Resposta inesperada do Instagram (${args[0] ?? "cli"}).`);
  }
}

const METRIC_IDS = [
  "views",
  "facebook_views",
  "viewers",
  "total_interactions",
  "accounts_engaged",
  "likes",
  "comments",
  "shares",
  "saves",
  "reposts",
  "replies",
  "followers_total",
  "follows",
  "unfollows",
  "net_followers",
  "profile_visits",
  "bio_link_taps",
  "posts_published",
  "reels_published",
  "stories_published",
];

function metricById(account: Json, id: string): Json {
  for (const raw of asArray(account.metrics)) {
    const metric = asRecord(raw);
    if (metric.id === id) return metric;
  }
  return {};
}

function slices(items: unknown, limit: number): Payload["activeTimes"] {
  const out: Payload["activeTimes"] = [];
  for (const raw of asArray(items).slice(0, limit)) {
    const item = asRecord(raw);
    const label = asString(item.label);
    const value = asNumber(item.value);
    if (!label || value === null) continue;
    out.push({
      label,
      value,
      share: typeof item.share === "string" ? item.share : null,
    });
  }
  return out;
}

async function fetchPayload(): Promise<Payload> {
  const accountsResult = await runCli(["accounts"]);
  const accounts = asArray(accountsResult.accounts).map(asRecord);
  const account =
    accounts.find((a) => a.username === USERNAME) ??
    accounts.find((a) => a.is_professional === true) ??
    accounts[0];
  const accountId = account ? asString(account.user_fbid) : "";
  if (!accountId) {
    throw new Error("A conta @centraldoffc não está conectada no Instagram.");
  }

  const ranges = [
    { key: "7" as const, range: "last_7_days" },
    { key: "30" as const, range: "last_30_days" },
    { key: "90" as const, range: "last_90_days" },
    { key: "365" as const, range: "last_365_days" },
  ];
  const accountResults = await Promise.all(
    ranges.map(({ range }) =>
      runCli(["insights-account", "--account-id", accountId, "--time-range", range]),
    ),
  );
  const byKey = new Map(ranges.map(({ key }, i) => [key, accountResults[i] ?? {}]));
  const last30 = byKey.get("30") ?? {};
  const last365 = byKey.get("365") ?? {};

  const periods = ranges.map(({ key }) => {
    const result = byKey.get(key) ?? {};
    const period = asRecord(result.period);
    return {
      key,
      since: asString(period.since),
      until: asString(period.until),
      metrics: METRIC_IDS.flatMap((id) => {
        const metric = metricById(result, id);
        if (!metric.id) return [];
        return [
          {
            id,
            value: asNumber(metric.value),
            previous: asNumber(metric.previous_period_value),
          },
        ];
      }),
    };
  });

  const viewsBreakdowns = asRecord(metricById(last30, "views").breakdowns);
  const dailyViews30 = asArray(viewsBreakdowns.date).flatMap((raw) => {
    const item = asRecord(raw);
    const value = asNumber(item.value);
    return item.label && value !== null ? [{ date: asString(item.label), value }] : [];
  });

  const followerBreakdowns = asRecord(metricById(last365, "active_followers").breakdowns);
  const followerSeries = asArray(followerBreakdowns.date).flatMap((raw) => {
    const item = asRecord(raw);
    const value = asNumber(item.value);
    return item.label && value !== null
      ? [{ date: asString(item.label), followers: Math.round(value) }]
      : [];
  });

  const demographicBreakdowns = asRecord(metricById(last30, "follower_share").breakdowns);
  const activeBreakdowns = asRecord(metricById(last30, "follower_active_times").breakdowns);

  // Ranked post lists (two pages each) plus the latest posts, merged by id.
  const sorts = ["views", "comments", "likes", "shares", "latest"];
  const firstPages = await Promise.all(
    sorts.map((sort) =>
      runCli([
        "insights-media-list",
        "--account-id",
        accountId,
        "--content-type",
        "all",
        "--sort-by",
        sort,
        "--time-range",
        "last_365_days",
        "--limit",
        "10",
      ]).catch(() => ({}) as Json),
    ),
  );
  const secondPages = await Promise.all(
    sorts.map((sort, i) => {
      const cursor = asString(firstPages[i]?.next_cursor);
      if (sort === "latest" || !cursor) return Promise.resolve({} as Json);
      return runCli([
        "insights-media-list",
        "--account-id",
        accountId,
        "--content-type",
        "all",
        "--sort-by",
        sort,
        "--time-range",
        "last_365_days",
        "--limit",
        "10",
        "--after",
        cursor,
      ]).catch(() => ({}) as Json);
    }),
  );

  // Every reel posted in the last ~4 months, paginated to the end: the
  // Facebook bonus counter is derived from these (reels posted + distinct
  // posting days inside each bonus month), so a top-10 list is not enough.
  const reelPages: Json[] = [];
  const seenReelIds = new Set<string>();
  const reelsCutoff = Date.now() - 130 * 86_400_000;
  let reelsCursor = "";
  for (let page = 0; page < 25; page += 1) {
    const result = await runCli([
      "insights-media-list",
      "--account-id",
      accountId,
      "--content-type",
      "reels",
      "--sort-by",
      "latest",
      "--time-range",
      "last_365_days",
      "--limit",
      "10",
      ...(reelsCursor ? ["--after", reelsCursor] : []),
    ]).catch(() => ({}) as Json);
    const rows = asArray(result.rows).map(asRecord);
    if (rows.length === 0) break;
    reelPages.push(result);
    let fresh = 0;
    let oldest = Number.POSITIVE_INFINITY;
    for (const row of rows) {
      const mediaId = asString(row.media_id);
      if (mediaId && !seenReelIds.has(mediaId)) {
        seenReelIds.add(mediaId);
        fresh += 1;
      }
      const published = Date.parse(asString(row.published_at));
      if (Number.isFinite(published)) oldest = Math.min(oldest, published);
    }
    reelsCursor = asString(result.next_cursor);
    if (!reelsCursor || fresh === 0 || oldest < reelsCutoff) break;
  }

  const postsById = new Map<string, Payload["posts"][number]>();
  for (const page of [...firstPages, ...secondPages, ...reelPages]) {
    for (const raw of asArray(page.rows)) {
      const row = asRecord(raw);
      const mediaId = asString(row.media_id);
      if (!mediaId || postsById.has(mediaId)) continue;
      const metrics = asRecord(row.metrics);
      const intOrNull = (value: unknown) => {
        const num = asNumber(value);
        return num === null ? null : Math.max(0, Math.round(num));
      };
      postsById.set(mediaId, {
        mediaId,
        caption: asString(row.caption).slice(0, 600),
        format: asString(row.format) || "post",
        permalink: asString(row.permalink),
        publishedAt: asString(row.published_at),
        views: intOrNull(metrics.views),
        likes: intOrNull(metrics.likes),
        comments: intOrNull(metrics.comments),
        shares: intOrNull(metrics.shares),
        reposts: intOrNull(metrics.reposts),
      });
    }
  }
  const posts = [...postsById.values()].filter((post) => post.publishedAt);
  if (posts.length === 0) {
    throw new Error("O Instagram não retornou posts para montar os rankings.");
  }

  return {
    username: USERNAME,
    periods,
    viewsBreakdown30: {
      contentType: slices(viewsBreakdowns.content_type, 10),
      platform: slices(viewsBreakdowns.platform, 10),
      followerStatus: slices(viewsBreakdowns.follower_status, 10),
    },
    dailyViews30,
    followerSeries,
    demographics: {
      age: slices(demographicBreakdowns.age, 12),
      gender: slices(demographicBreakdowns.gender, 6),
      cities: slices(demographicBreakdowns.city, 10),
      countries: slices(demographicBreakdowns.country, 5),
    },
    activeTimes: slices(activeBreakdowns.weekday_hour_block, 200),
    posts,
  };
}

export const handlers = definePrivilegedHandlers(contracts, {
  fetchInstagramInsights: () => fetchPayload(),
});
