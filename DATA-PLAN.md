# Data Plan

## Context provenance
- `faça um tipo de sistema que me ajuda olhar o ighirths do Instagram e Facebook, ver posts com mais visualizações, quando a central bateu cada 1k de seguidores, posts com mais comentários e etc...` (verbatim request; defines rankings, follower milestones, IG+FB)
- Declared capability: Instagram read (analytics/content/interactions) for @centraldoffc; refresh trigger: daily.
- User runs Central do FFC covering football in Feira de Santana (memory); UI in PT-BR.
- Header logo: user-supplied Central do FFC logo (`workspace/user/files/1005913318_7_u1vz.png`, 1563x1563 JPEG bytes), copied to `client/src/assets/central-do-ffc-logo.jpg` with only the uniform dark-green margin trimmed (plus a small border in the same color) so the wordmark stays legible at header size. Shown in the sticky panel header; no data or metrics changed.

## Tested sources
### Instagram connector (instagram-cli)
**Used by**: refreshInsights (privileged host fetch via instagram-cli, server/src/privileged.ts) -> savePayload; daily cron + manual button + post-submit first load + auto-fetch on first open with no saved data. (Originally a background agent task relaying the payload to saveInsights; it ended without saving, leaving the panel empty, so the fetch moved into the action itself. saveInsights remains as a manual fallback.)
**Test commands**:
- `/opt/hatch/bin/instagram-cli accounts` -> one professional account `centraldoffc` (user_fbid used only inside the agent task, resolved fresh via `accounts` each refresh, never hard-coded in UI)
- `insights-account --time-range last_30_days` -> period 2026-11-11..2026-12-10; views 2,660,996 (+443.5%), facebook_views 737,153, viewers 293,983, interactions 55,906, likes 44,434, comments 2,404, shares 7,591, saves 1,142, followers_total 32,656, follows 1,612, unfollows 1,425, net +187, profile_visits 45,685, posts 26/reels 19/stories 81; breakdowns by content_type/date/follower_status/platform; demographics + most-active-times included
- `insights-account --time-range last_365_days` -> views 23,574,624; daily follower series has values only from 2026-07-07 (32,669) to 2026-12-10 (32,657), peak 34,188 on 2026-08-03; first crossings in-window: 33k on 2026-07-19, 34k on 2026-07-24. Earlier 1k..32k dates are NOT available from the API (365-day cap), so milestones before the window are user-editable manual entries, clearly labeled; auto-detected ones labeled as detected from daily series.
- `insights-media-list --content-type all --sort-by views --time-range last_365_days --limit 10` -> rows with media_id, caption, format, permalink, published_at, metrics {views,likes,comments,shares,reposts}; top reel 17,067,842 views / 4,618 comments (2026-07-19). No thumbnails in this response, so post rows are typographic with format badges and permalink links (no remote images).
- `insights-media-list --sort-by comments ...` -> same shape, top comments 4,618 / 583 / 516.
**Processing**: the privileged handler runs accounts + insights-account (7/30/90/365d summaries + 365d follower daily series + demographics/active times from 30d) + insights-media-list top-20 by views/comments/likes/shares (365d) and latest 20, merges posts by media_id, calls saveInsights with one structured payload. Server stores: snapshot row (payload JSON + headline numbers), post rows (upsert by media_id), daily follower points (upsert by date), auto milestones (first crossing per 1k threshold, never overwriting manual entries).

### Facebook connector (facebook-cli)
**Used by**: none at runtime yet
**Test command**: `/opt/hatch/bin/facebook-cli pages list --limit 20` -> exit 3, `facebook connector is not connected; reconnect required`
**Processing**: Facebook Page insights are unavailable until the user connects Facebook. The Facebook section shows the real crossposted-to-Facebook views that Instagram itself reports (facebook_views 737,153 in 30d; platform split in views breakdown), an honest not-connected state with how to connect (ask Neto Lima / Meta Accounts Center), and manual milestone logging for the Facebook Page so the user can record each 1k there too. No invented Facebook numbers.

### Facebook creator bonus (user screenshot, 2026-12-12)
**Used by**: BonusProgramSection hero at the top of the Geral tab + top of the Facebook tab + widget row; stored in `bonus_program` (one JSON row), seeded once by the `seedBonusProgram` post-submit action (insert-if-absent, never overwrites edits) and edited via `saveBonusProgram` (steppers + full form).
**Source**: screenshot of Facebook "Programa de Crescimento Rápido para Criadores" sent by the user on 2026-12-12: earned US$0 over 3 months; month 1 US$25, 29 Oct–28 Nov 2026, "Não ganho"; month 2 (current) US$25, 28 Nov–28 Dec 2026, 16 days left, Facebook reels posted 14/20, different sharing days 14/20; month 3 US$25, 29 Dec 2026–28 Jan 2027, locked; weekly progress 0/1, 3 days left.
**Processing**: month 1/3 goals and counts are not visible in the screenshot, so they are stored as null (never invented) and become editable when Facebook shows them. Days left in the current month are computed from its end date (28 Dec − 12 Dec = 16, matching the screenshot). Weekly days-left is a snapshot dated 2026-12-12; the client subtracts elapsed days, and saving the form re-dates the snapshot. Total earned is derived from months marked "earned". Because Facebook is not connected, counts are manual — the card says so and offers +/− steppers for posting days.

## Long-term data behavior
- **Refresh policy**: daily cron schedule on refreshInsights + manual "Atualizar agora" button + post-submit first load. Background refresh helpers keep last good data on failure and surface status in PT-BR.
- **Growth**: one snapshot per refresh (pruned to latest + daily follower points accumulate, so milestones keep being detected even after the API's 365-day window slides); posts upserted by media_id; milestones unique per (platform, threshold).
- **Ordering**: rankings sorted client-side by chosen metric; milestones ascending by threshold; follower chart chronological.
- **Time semantics**: metric windows labeled with the period Instagram returns; post dates rendered in America/Sao_Paulo; milestone dates are calendar dates.

## Rejected approaches
- **Tried**: Facebook Page insights via facebook-cli
  **Why rejected**: connector not connected (verified above); shown honestly instead of faking data.
- **Tried**: post thumbnails from insights-media-list
  **Why rejected**: response carries no image URLs; remote CDN URLs would expire anyway. Typographic ranking rows with permalinks instead.

### Bonus auto-count from Instagram reels (2026-12-12)
**Change**: user asked to remove the +/− steppers — "ele vai olhar automaticamente… Só ele olhar os vídeos postados do Instagram".
**Processing**: refreshInsights now also paginates `insights-media-list --content-type reels --sort-by latest --time-range last_365_days` (10/page, deduped by media_id, stops past ~130 days ago) and stores every recent reel in `posts`. getDashboard derives each bonus month's reelsPosted/sharingDays from stored reels whose America/Sao_Paulo posting day falls inside the month (distinct days for sharingDays). Verified against the live account on 2026-12-12: month 2 (28 Nov–28 Dec) has 13 Instagram reels on 12 distinct days, vs 14/14 on the Facebook screenshot — the panel labels the count as Instagram-based and notes Facebook may count more if a reel was posted only there. Goals/dates/outcomes/weekly remain editable in "Atualizar números"; weekly progress is read-only in the card (no steppers).

### Bonus count calibration vs Facebook screenshot (2026-12-12)
**Issue**: user asked why the screenshot shows 14 and the panel 13. Verified live via instagram-cli on 2026-12-12: month 2 window (28 Nov–28 Dec, America/Sao_Paulo) has exactly 13 Instagram reels on 12 distinct days (29, 30 Nov; 1, 3–11 Dec, with two reels on 9 Dec; no reel on 28 Nov or 2 Dec; feed posts/stories checked too). Facebook shows 14 reels / 14 sharing days, so it counted 1 reel and 2 days that do not appear on Instagram (posted only on Facebook, or removed/archived on Instagram after crossposting) — not recoverable from the Instagram API.
**Fix**: per-month `reelsOffset`/`daysOffset` (Facebook − Instagram) added to the automatic Instagram count in `withAutoCounts`. Month 2 calibrated +1 reel / +2 days from the screenshot, so the panel reads 14/20 and 14/20 and keeps rising automatically with each new Instagram reel. Offsets are editable in "Atualizar números" for recalibration; the card footnote discloses the adjustment. `applyBonusCalibration` (post-submit, once) writes the calibration into the already-stored program only if no offset is set yet; the seed carries it for fresh installs.
