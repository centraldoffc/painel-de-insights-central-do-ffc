import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

// Latest Instagram insights payload (periods, breakdowns, demographics),
// one row per refresh; the read action uses the newest.
export const snapshots = sqliteTable("snapshots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull(),
  payload: text("payload").notNull(),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }).notNull(),
});

// Posts/reels with lifetime metrics, upserted by media_id on each refresh.
export const posts = sqliteTable("posts", {
  mediaId: text("media_id").primaryKey(),
  caption: text("caption").notNull(),
  format: text("format").notNull(),
  permalink: text("permalink").notNull(),
  publishedAt: text("published_at").notNull(),
  views: integer("views"),
  likes: integer("likes"),
  comments: integer("comments"),
  shares: integer("shares"),
  reposts: integer("reposts"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// Daily follower totals. Accumulates beyond the API's 365-day window so
// milestone detection keeps working as the window slides.
export const followerDays = sqliteTable("follower_days", {
  date: text("date").primaryKey(),
  followers: integer("followers").notNull(),
});

// Facebook "Programa de Crescimento Rápido para Criadores" bonus tracker:
// one row (id = 1) with the program JSON (months, goals, weekly progress).
// Counts are manual — Facebook is not connected, so the user updates them
// in the panel as reels are posted. Seeded once from the user's screenshot.
export const bonusProgram = sqliteTable("bonus_program", {
  id: integer("id").primaryKey(),
  payload: text("payload").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// Each 1k follower milestone. `auto` = first crossing detected in the daily
// series; `manual` = recorded by the user (older milestones the API no
// longer reaches, and Facebook Page milestones).
export const milestones = sqliteTable(
  "milestones",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    platform: text("platform", { enum: ["instagram", "facebook"] }).notNull(),
    threshold: integer("threshold").notNull(),
    reachedOn: text("reached_on"),
    source: text("source", { enum: ["auto", "manual"] }).notNull(),
    note: text("note").notNull().default(""),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("milestones_platform_threshold").on(table.platform, table.threshold)],
);
