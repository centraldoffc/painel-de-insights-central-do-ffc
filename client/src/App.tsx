import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshStatusLine } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
Activity,
ArrowDownRight,
ArrowUpRight,
BarChart3,
Bookmark,
CalendarDays,
Check,
CircleDollarSign,
CircleUserRound,
Clapperboard,
Clock3,
Eye,
Facebook,
Heart,
Images,
Instagram,
Layers,
LayoutGrid,
Lock,
MessageCircle,
MousePointerClick,
Pencil,
Plus,
RefreshCw,
Repeat2,
Search,
Share2,
Target,
Trash2,
TrendingUp,
Trophy,
UserMinus,
UserPlus,
Users,
Zap,
type LucideIcon,
} from "lucide-react";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import centralDoFfcLogo from "./assets/central-do-ffc-logo.jpg";

const FIELDS = actionFields<typeof Actions>();

type Dashboard = ApiResponse<typeof api, "getDashboard">;
type BonusProgram = NonNullable<Dashboard["bonus"]>;
type BonusMonth = BonusProgram["months"][number];
type Post = Dashboard["posts"][number];
type Milestone = Dashboard["milestones"][number];
type PeriodKey = "7" | "30" | "90" | "365";
type Tab = "geral" | "posts" | "seguidores" | "publico" | "facebook";
type SortKey = "views" | "comments" | "likes" | "shares" | "reposts" | "latest";
type MetricMap = Map<string, { value: number | null; previous: number | null }>;

const nf = new Intl.NumberFormat("pt-BR");
const nfCompact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });

function fmt(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : nf.format(value);
}
function fmtCompact(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : nfCompact.format(value);
}
function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "sem registro";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
}
function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
function changeOf(
  value: number | null,
  previous: number | null,
): { text: string; up: boolean } | null {
  if (value === null || previous === null) return null;
  if (previous === 0) return value > 0 ? { text: "novo", up: true } : null;
  const pct = ((value - previous) / Math.abs(previous)) * 100;
  const sign = pct > 0 ? "+" : "";
  return {
    text: `${sign}${pct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`,
    up: pct >= 0,
  };
}
function periodLabel(key: PeriodKey): string {
  return key === "365" ? "1 ano" : `${key} dias`;
}
function fmtUsd(value: number): string {
  const text = Number.isInteger(value)
    ? nf.format(value)
    : value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `US$${text}`;
}
function fmtDayMonth(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }).replace(".", "");
}
function fmtDayMonthNumeric(iso: string): string {
  const [, m = "", d = ""] = iso.split("-");
  return `${d}/${m}`;
}
// Calendar "today" in the account's timezone, as YYYY-MM-DD.
function todaySaoPaulo(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
// Whole days from a to b (both YYYY-MM-DD); negative when b is past.
function daysBetween(a: string, b: string): number {
  const ms = new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime();
  return Math.round(ms / 86_400_000);
}
function pluralDays(n: number): string {
  return n === 1 ? "1 dia" : `${n} dias`;
}

const METRIC_LABELS: Record<string, string> = {
  views: "Visualizações",
  facebook_views: "Views no Facebook",
  viewers: "Espectadores",
  total_interactions: "Interações",
  accounts_engaged: "Contas engajadas",
  likes: "Curtidas",
  comments: "Comentários",
  shares: "Compartilhamentos",
  saves: "Salvamentos",
  reposts: "Reposts",
  replies: "Respostas",
  followers_total: "Seguidores",
  follows: "Novos seguidores",
  unfollows: "Deixaram de seguir",
  net_followers: "Saldo de seguidores",
  profile_visits: "Visitas ao perfil",
  bio_link_taps: "Toques no link da bio",
  posts_published: "Posts publicados",
  reels_published: "Reels publicados",
  stories_published: "Stories publicados",
};

const METRIC_ICONS: Record<string, LucideIcon> = {
  views: Eye,
  facebook_views: Facebook,
  viewers: Users,
  total_interactions: Zap,
  accounts_engaged: Activity,
  likes: Heart,
  comments: MessageCircle,
  shares: Share2,
  saves: Bookmark,
  reposts: Repeat2,
  followers_total: Users,
  follows: UserPlus,
  unfollows: UserMinus,
  net_followers: TrendingUp,
  profile_visits: CircleUserRound,
  bio_link_taps: MousePointerClick,
  posts_published: Images,
  reels_published: Clapperboard,
  stories_published: Layers,
};

const FORMAT_LABELS: Record<string, string> = {
  post: "Post",
  reel: "Reel",
  story: "Story",
  carousel: "Carrossel",
  live_video: "Live",
};

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("geral");
  const [periodKey, setPeriodKey] = useState<PeriodKey>("30");

  const dashboard = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => api.getDashboard({}),
    refetchInterval: (query) => (query.state.data?.status.running ? 5000 : false),
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  const refresh = useMutation({
    mutationFn: () => api.refreshInsights({}),
    onError: () => {},
    onSettled: invalidate,
  });

  // First open with nothing saved yet: fetch right away instead of waiting
  // for a tap (or the daily schedule). One automatic attempt per open, and
  // only when the last attempt is not recent, so a failure doesn't loop.
  const autoRefreshTried = useRef(false);
  const dashboardData = dashboard.data;
  useEffect(() => {
    if (autoRefreshTried.current || !dashboardData || dashboardData.payload) return;
    if (dashboardData.status.running) return;
    const attemptedAt = dashboardData.status.attemptedAt
      ? new Date(dashboardData.status.attemptedAt).getTime()
      : 0;
    if (Date.now() - attemptedAt < 15 * 60 * 1000) return;
    autoRefreshTried.current = true;
    refresh.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dashboardData]);

  const data = dashboard.data;
  const payload = data?.payload ?? null;
  const period = payload?.periods.find((p) => p.key === periodKey) ?? payload?.periods[0] ?? null;
  const metrics = useMemo<MetricMap>(() => {
    const map: MetricMap = new Map();
    for (const m of period?.metrics ?? []) map.set(m.id, { value: m.value, previous: m.previous });
    return map;
  }, [period]);

  const followers =
    metrics.get("followers_total")?.value ??
    data?.followerDays[data.followerDays.length - 1]?.followers ??
    null;

  const tabs: { key: Tab; label: string; icon: LucideIcon }[] = [
    { key: "geral", label: "Geral", icon: LayoutGrid },
    { key: "posts", label: "Posts", icon: Trophy },
    { key: "seguidores", label: "Seguidores", icon: Users },
    { key: "publico", label: "Público", icon: BarChart3 },
    { key: "facebook", label: "Facebook", icon: Facebook },
  ];
  const refreshing = refresh.isPending || Boolean(data?.status.running);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--bg)]/90 pt-safe backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-2 gap-y-2 px-3 py-2.5 sm:flex-nowrap sm:px-6">
          <img
            src={centralDoFfcLogo}
            alt="Central do FFC"
            className="order-1 h-11 w-auto shrink-0 rounded-lg sm:h-12"
          />
          <nav
            aria-label="Seções do painel"
            className="order-3 flex w-full rounded-full border border-[var(--border)] bg-[var(--surface)] p-1 sm:order-2 sm:w-auto sm:flex-1"
          >
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTab(t.key)}
                  className={`flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1.5 text-[10px] font-bold leading-none transition-colors min-[480px]:flex-row min-[480px]:gap-1.5 min-[480px]:text-[13px] sm:text-sm ${
                    active
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "text-[var(--dim)] hover:text-[var(--text)]"
                  }`}
                >
                  <Icon size={16} strokeWidth={2.4} aria-hidden className="shrink-0" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </nav>
          <button
            type="button"
            onClick={() => refresh.mutate()}
            disabled={refreshing}
            aria-label="Atualizar insights agora"
            className="order-2 ml-auto flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-bold text-[var(--accent-strong)] disabled:opacity-50 sm:order-3 sm:ml-0"
          >
            <RefreshCw size={16} strokeWidth={2.4} aria-hidden className={refreshing ? "animate-spin" : ""} />
            <span className="hidden sm:inline">{refreshing ? "Atualizando…" : "Atualizar"}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        <RefreshStatusLine
          status={data?.status}
          mutation={refresh}
          locale="pt-BR"
          text={{
            refreshing: "Buscando os insights mais recentes do Instagram…",
            updated: "Atualizado {time}",
            lastUpdated: "Última atualização {time}",
            failed: "A atualização falhou; mostrando os últimos dados salvos.",
            slow: "A atualização está demorando; os dados salvos continuam aqui.",
          }}
          className="pt-3 text-xs font-medium text-[var(--dim)]"
        />

        {dashboard.isPending && (
          <div className="py-24 text-center">
            <RefreshCw size={28} aria-hidden className="mx-auto animate-spin text-[var(--accent)]" />
            <p className="mt-3 font-semibold text-[var(--dim)]">Carregando o painel…</p>
          </div>
        )}
        {dashboard.error && (
          <p className="py-24 text-center font-semibold text-[var(--red)]">
            Não foi possível carregar o painel. Tente de novo em instantes.
          </p>
        )}

        {data && tab === "geral" && <BonusProgramSection data={data} />}

        {data && !payload && (
          <section className="py-14 text-center">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--surface-2)] text-[var(--accent)]">
              <Instagram size={28} aria-hidden />
            </span>
            <h1 className="mt-4 text-2xl font-black tracking-tight">Insights do @centraldoffc</h1>
            <p className="mx-auto mt-2 max-w-md text-[var(--dim)]">
              {refreshing
                ? "Buscando os insights do Instagram… leva alguns segundos. Assim que terminar, os números aparecem aqui."
                : "Ainda não há dados salvos. Toque no botão abaixo para buscar os insights do Instagram pela primeira vez."}
            </p>
            {!refreshing && (
              <button
                type="button"
                onClick={() => refresh.mutate()}
                className="mt-5 rounded-full bg-[var(--accent)] px-5 py-2.5 font-bold text-[var(--on-accent)]"
              >
                Buscar insights agora
              </button>
            )}
            <div className="mt-10 text-left">
              <MilestonesSection data={data} platform="instagram" followers={followers} />
            </div>
          </section>
        )}

        {data && payload && period && (
          <>
            {tab === "geral" && (
              <Scoreboard
                username={payload.username}
                followers={followers}
                views={metrics.get("views") ?? null}
                interactions={metrics.get("total_interactions") ?? null}
                comments={metrics.get("comments") ?? null}
                periodKey={period.key}
                onPeriodChange={setPeriodKey}
                since={period.since}
                until={period.until}
              />
            )}
            {tab === "geral" && (
              <Overview
                data={data}
                metrics={metrics}
                periodKey={period.key}
                onSeePosts={() => setTab("posts")}
              />
            )}
            {tab === "posts" && <PostsSection posts={data.posts} />}
            {tab === "seguidores" && (
              <FollowersSection data={data} followers={followers} metrics={metrics} />
            )}
            {tab === "publico" && <AudienceSection data={data} />}
            {tab === "facebook" && (
              <FacebookSection data={data} metrics={metrics} periodKey={period.key} />
            )}
          </>
        )}
      </main>
    </div>
  );
}

/* ---------------------------------- shared --------------------------------- */

function Panel({
  title,
  description,
  children,
  className = "",
}: {
  title?: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] ${className}`}
    >
      {title && (
        <div className="border-b border-[var(--border)] px-4 py-3 sm:px-5">
          <h3 className="font-black tracking-tight">{title}</h3>
          {description && <p className="mt-0.5 text-sm text-[var(--dim)]">{description}</p>}
        </div>
      )}
      {children}
    </section>
  );
}

function SectionHeading({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="text-xl font-black tracking-tight">{title}</h2>
        {description && <p className="mt-0.5 max-w-2xl text-sm text-[var(--dim)]">{description}</p>}
      </div>
      {action}
    </div>
  );
}

function DeltaPill({
  value,
  previous,
  invert = false,
  dark = false,
}: {
  value: number | null;
  previous: number | null;
  invert?: boolean;
  dark?: boolean;
}) {
  const change = changeOf(value, previous);
  if (!change) return null;
  const good = change.up !== invert;
  const Icon = change.up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      title="Comparado ao período anterior"
      className="num inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-black leading-none"
      style={
        dark
          ? {
              backgroundColor: good ? "rgba(163,230,53,0.18)" : "rgba(248,113,113,0.2)",
              color: good ? "#bef264" : "#fca5a5",
            }
          : {
              backgroundColor: good
                ? "color-mix(in srgb, var(--accent) 14%, transparent)"
                : "color-mix(in srgb, var(--red) 12%, transparent)",
              color: good ? "var(--lime)" : "var(--red)",
            }
      }
    >
      <Icon size={12} strokeWidth={3} aria-hidden />
      {change.text}
    </span>
  );
}

/* --------------------------------- scoreboard ------------------------------ */

function Scoreboard(props: {
  username: string;
  followers: number | null;
  views: { value: number | null; previous: number | null } | null;
  interactions: { value: number | null; previous: number | null } | null;
  comments: { value: number | null; previous: number | null } | null;
  periodKey: PeriodKey;
  onPeriodChange: (p: PeriodKey) => void;
  since: string;
  until: string;
}) {
  const followers = props.followers;
  const next = followers !== null ? (Math.floor(followers / 1000) + 1) * 1000 : null;
  const missing = followers !== null && next !== null ? next - followers : null;
  const progress = followers !== null ? (followers % 1000) / 10 : 0;
  const options: { key: PeriodKey; label: string }[] = [
    { key: "7", label: "7 dias" },
    { key: "30", label: "30 dias" },
    { key: "90", label: "90 dias" },
    { key: "365", label: "1 ano" },
  ];
  return (
    <section
      aria-label="Placar principal"
      className="relative mt-3 overflow-hidden rounded-[20px] text-white shadow-lg shadow-emerald-950/20"
      style={{ backgroundImage: "linear-gradient(130deg, #04170d 0%, #0b3d24 58%, #14532d 100%)" }}
    >
      {/* linhas do campo */}
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.13]">
        <div className="absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white" />
        <div className="absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 bg-white" />
      </div>

      <div className="relative px-5 pb-5 pt-5 sm:px-7 sm:pt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 font-black tracking-tight">
            <Instagram size={18} aria-hidden className="text-lime-300" />
            @{props.username}
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-emerald-100">
              Instagram
            </span>
          </p>
          <p className="text-xs font-medium text-emerald-100/70">
            {fmtDate(props.since)} – {fmtDate(props.until)}
          </p>
        </div>

        <div className="mt-6 grid gap-6 sm:grid-cols-3 sm:gap-0">
          <div className="sm:pr-7">
            <p className="text-xs font-bold uppercase tracking-widest text-emerald-100/70">Seguidores</p>
            <p className="num mt-1 text-5xl font-black leading-none tracking-tight">{fmt(followers)}</p>
            {next !== null && missing !== null && (
              <>
                <div
                  className="mt-3.5 h-2 overflow-hidden rounded-full bg-white/15"
                  role="progressbar"
                  aria-valuenow={Math.round(progress)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`Progresso para ${fmt(next)} seguidores`}
                >
                  <div className="h-full rounded-full bg-lime-400" style={{ width: `${progress}%` }} />
                </div>
                <p className="mt-2 flex items-center gap-1.5 text-sm font-bold text-lime-300">
                  <Target size={15} aria-hidden />
                  Faltam {fmt(missing)} para os {fmtCompact(next)}
                </p>
              </>
            )}
          </div>

          <div className="grid grid-cols-2 gap-6 sm:col-span-2 sm:gap-0">
            <div className="sm:border-l sm:border-white/10 sm:px-7">
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-100/70">
                Visualizações
              </p>
              <p className="num mt-1 text-4xl font-black leading-none tracking-tight sm:text-5xl">
                {fmtCompact(props.views?.value)}
              </p>
              <p className="mt-2.5 flex flex-wrap items-center gap-2">
                <span className="num text-sm text-emerald-100/80">{fmt(props.views?.value)}</span>
                {props.views && (
                  <DeltaPill value={props.views.value} previous={props.views.previous} dark />
                )}
              </p>
            </div>
            <div className="sm:border-l sm:border-white/10 sm:pl-7">
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-100/70">Interações</p>
              <p className="num mt-1 text-4xl font-black leading-none tracking-tight sm:text-5xl">
                {fmtCompact(props.interactions?.value)}
              </p>
              <p className="mt-2.5 flex flex-wrap items-center gap-2">
                <span className="num text-sm text-emerald-100/80">
                  {fmt(props.comments?.value)} comentários
                </span>
                {props.interactions && (
                  <DeltaPill
                    value={props.interactions.value}
                    previous={props.interactions.previous}
                    dark
                  />
                )}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-6 flex items-center gap-3 border-t border-white/10 pt-4">
          <span className="hidden text-xs font-bold uppercase tracking-widest text-emerald-100/70 sm:inline">
            Período
          </span>
          <div
            className="flex flex-1 rounded-full bg-white/10 p-1 sm:max-w-md"
            role="group"
            aria-label="Período dos números"
          >
            {options.map((o) => (
              <button
                key={o.key}
                type="button"
                aria-pressed={props.periodKey === o.key}
                onClick={() => props.onPeriodChange(o.key)}
                className={`flex-1 rounded-full px-2 py-1.5 text-sm font-bold transition-colors ${
                  props.periodKey === o.key
                    ? "bg-lime-400 text-emerald-950"
                    : "text-emerald-50/80 hover:text-white"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <span className="hidden text-xs text-emerald-100/60 md:inline">
            variação vs. período anterior
          </span>
        </div>
      </div>
    </section>
  );
}

/* --------------------- programa de crescimento (bônus) --------------------- */

function bonusToInput(program: BonusProgram) {
  return {
    month1: program.months[0],
    month2: program.months[1],
    month3: program.months[2],
    weeklyDone: program.weeklyDone,
    weeklyGoal: program.weeklyGoal,
    weeklyDaysLeft: program.weeklyDaysLeft,
    weeklyUpdatedOn: program.weeklyUpdatedOn,
  };
}

function bonusCurrentIndex(months: BonusProgram["months"], today: string): number {
  const inRange = months.findIndex((m) => today >= m.startsOn && today <= m.endsOn);
  if (inRange >= 0) return inRange;
  const future = months.findIndex((m) => today < m.startsOn);
  return future >= 0 ? future : months.length - 1;
}

function BonusProgress({
  icon: Icon,
  label,
  value,
  goal,
  barClass,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  goal: number;
  barClass: string;
}) {
  const missing = Math.max(0, goal - value);
  const pct = goal > 0 ? Math.min(100, (value / goal) * 100) : 0;
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 flex-1 items-center gap-2 text-sm font-bold leading-tight">
          <Icon size={16} strokeWidth={2.4} aria-hidden className="shrink-0 text-lime-300" />
          <span className="min-w-0">{label}</span>
        </p>
        <span className="num shrink-0 text-[15px] font-black">
          {value}
          <span className="font-bold text-emerald-100/50">/{goal}</span>
        </span>
      </div>
      <div
        className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/12"
        role="progressbar"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={goal}
        aria-label={`${label}: ${value} de ${goal}`}
      >
        <div
          className={`h-full rounded-full transition-[width] ${missing === 0 ? "bg-lime-400" : barClass}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="mt-1.5 text-xs font-semibold text-emerald-100/70">
        {missing === 0 ? (
          <span className="flex items-center gap-1 font-bold text-lime-300">
            <Check size={13} strokeWidth={3} aria-hidden /> Meta batida
          </span>
        ) : (
          `Faltam ${missing}`
        )}
      </p>
    </div>
  );
}

function BonusMonthCard({
  month,
  index,
  today,
  isCurrent,
}: {
  month: BonusMonth;
  index: number;
  today: string;
  isCurrent: boolean;
}) {
  const daysLeft = daysBetween(today, month.endsOn);
  let pill: { text: string; className: string; icon?: LucideIcon };
  if (month.outcome === "earned") {
    pill = { text: "Ganho", className: "bg-lime-400/20 text-lime-300", icon: Check };
  } else if (month.outcome === "not_earned") {
    pill = { text: "Não ganho", className: "bg-red-400/20 text-red-300" };
  } else if (today > month.endsOn) {
    pill = { text: "Marcar resultado", className: "bg-amber-400/20 text-amber-300" };
  } else if (today < month.startsOn) {
    pill = { text: "Bloqueado", className: "bg-white/10 text-emerald-100/70", icon: Lock };
  } else {
    pill = {
      text: daysLeft === 0 ? "Termina hoje" : `${pluralDays(daysLeft)} restantes`,
      className: "bg-lime-400/25 text-lime-200",
    };
  }
  const PillIcon = pill.icon;
  return (
    <li
      className={`rounded-2xl border p-3 sm:p-3.5 ${
        isCurrent ? "border-lime-300/60 bg-lime-400/10" : "border-white/10 bg-white/5"
      }`}
    >
      <p className="flex items-center justify-between gap-1 text-[11px] font-bold uppercase tracking-wider text-emerald-100/60">
        Mês {index + 1}
        {isCurrent && <span className="text-lime-300">Atual</span>}
      </p>
      <p className="num mt-1 text-xl font-black leading-none text-amber-300 sm:text-2xl">
        {fmtUsd(month.amountUsd)}
      </p>
      <p className="num mt-1.5 text-xs font-medium text-emerald-100/70">
        {fmtDayMonthNumeric(month.startsOn)} a {fmtDayMonthNumeric(month.endsOn)}
      </p>
      <p
        className={`mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-black leading-tight ${pill.className}`}
      >
        {PillIcon && <PillIcon size={11} strokeWidth={3} aria-hidden />}
        {pill.text}
      </p>
    </li>
  );
}

function BonusProgramSection({ data }: { data: Dashboard }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  const onSaveError = (error: unknown) =>
    setNotice(error instanceof Error ? error.message : "Não foi possível salvar. Tente de novo.");
  const saveForm = useMutation({
    mutationFn: (program: BonusProgram) => api.saveBonusProgram(bonusToInput(program)),
    onSuccess: () => {
      setEditing(false);
      setNotice("Programa atualizado.");
    },
    onError: onSaveError,
    onSettled: invalidate,
  });
  const seed = useMutation({
    mutationFn: () => api.seedBonusProgram({}),
    onError: onSaveError,
    onSettled: invalidate,
  });

  const bonus = data.bonus;
  const cardStyle = {
    backgroundImage: "linear-gradient(130deg, #04170d 0%, #0b3d24 58%, #14532d 100%)",
  };

  if (!bonus) {
    return (
      <section
        aria-label="Programa de Crescimento Rápido para Criadores"
        className="relative mt-3 overflow-hidden rounded-[20px] text-white shadow-lg shadow-green-950/25"
        style={cardStyle}
      >
        <div className="relative px-5 py-6 sm:px-7">
          <p className="flex items-center gap-2.5 font-black tracking-tight">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-400 text-amber-950">
              <CircleDollarSign size={22} aria-hidden />
            </span>
            <span className="text-lg leading-tight">
              Programa de Crescimento Rápido
              <span className="block text-sm font-semibold text-emerald-100/70">
                Bônus do Facebook pelos reels do Instagram e do Facebook
              </span>
            </span>
          </p>
          <p className="mt-4 max-w-xl text-sm text-emerald-100/80">
            Registre o programa para acompanhar aqui as metas de cada mês: quantos reels faltam, os
            dias de compartilhamento e quanto está em jogo.
          </p>
          <button
            type="button"
            disabled={seed.isPending}
            onClick={() => seed.mutate()}
            className="mt-4 rounded-full bg-amber-400 px-5 py-2.5 font-black text-amber-950 disabled:opacity-50"
          >
            {seed.isPending ? "Registrando…" : "Registrar o programa"}
          </button>
          {notice && (
            <p role="status" className="mt-3 text-sm font-bold text-red-300">
              {notice}
            </p>
          )}
        </div>
      </section>
    );
  }

  const today = todaySaoPaulo();
  const currentIdx = bonusCurrentIndex(bonus.months, today);
  const current = bonus.months[currentIdx] as BonusMonth;
  const daysLeft = daysBetween(today, current.endsOn);
  const earned = bonus.months
    .filter((m) => m.outcome === "earned")
    .reduce((sum, m) => sum + m.amountUsd, 0);
  const totalPossible = bonus.months.reduce((sum, m) => sum + m.amountUsd, 0);
  const weeklyDaysLeft = Math.max(
    0,
    bonus.weeklyDaysLeft - daysBetween(bonus.weeklyUpdatedOn, today),
  );
  const reelsMissing =
    current.reelsGoal !== null ? Math.max(0, current.reelsGoal - (current.reelsPosted ?? 0)) : null;
  const sharingMissing =
    current.sharingGoal !== null
      ? Math.max(0, current.sharingGoal - (current.sharingDays ?? 0))
      : null;
  const goalsMet = reelsMissing === 0 && sharingMissing === 0;
  const programOver = today > (bonus.months[bonus.months.length - 1] as BonusMonth).endsOn;

  let insight: string;
  if (programOver) {
    insight = `Programa encerrado. Você ganhou ${fmtUsd(earned)} de ${fmtUsd(totalPossible)} nos 3 meses.`;
  } else if (current.outcome === "earned") {
    insight = `Bônus deste mês garantido: ${fmtUsd(current.amountUsd)}.`;
  } else if (goalsMet) {
    insight = `Metas do mês batidas! Agora é esperar o fechamento em ${fmtDayMonth(current.endsOn)} para receber os ${fmtUsd(current.amountUsd)}.`;
  } else if (reelsMissing !== null && sharingMissing !== null && daysLeft >= 0) {
    const neededDays = Math.max(reelsMissing, sharingMissing);
    if (sharingMissing > daysLeft) {
      insight = `Neste mês não fecha mais: faltam ${sharingMissing} dias de postagem e só restam ${pluralDays(daysLeft)}. Foque em começar o próximo mês postando todo dia.`;
    } else if (neededDays <= daysLeft) {
      insight = `Faltam ${reelsMissing} reels e ${sharingMissing} dias de postagem. Postando em ${neededDays} dos próximos ${pluralDays(daysLeft)}, você bate as duas metas e leva os ${fmtUsd(current.amountUsd)}.`;
    } else {
      insight = `Faltam ${reelsMissing} reels em ${pluralDays(daysLeft)} — vai precisar postar mais de um reel em alguns dias para bater a meta e levar os ${fmtUsd(current.amountUsd)}.`;
    }
  } else if (today < current.startsOn) {
    insight = `O próximo mês do programa começa em ${fmtDayMonth(current.startsOn)}, valendo ${fmtUsd(current.amountUsd)}.`;
  } else {
    insight =
      "As metas deste mês ainda não foram registradas. Quando o Facebook mostrar, toque em “Atualizar números”.";
  }


  return (
    <div className="mt-3">
      <section
        aria-label="Programa de Crescimento Rápido para Criadores"
        className="relative overflow-hidden rounded-[20px] text-white shadow-lg shadow-green-950/25"
        style={cardStyle}
      >
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.1]">
          <div className="absolute -right-16 -top-24 h-72 w-72 rounded-full border-2 border-white" />
          <div className="absolute -right-4 -top-12 h-72 w-72 rounded-full border border-white" />
        </div>
        <div className="relative px-5 pb-5 pt-5 sm:px-7 sm:pt-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="flex items-center gap-2.5 font-black tracking-tight">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-400 text-amber-950">
                <CircleDollarSign size={22} aria-hidden />
              </span>
              <span className="text-lg leading-tight">
                Programa de Crescimento Rápido
                <span className="block text-[13px] font-semibold text-emerald-100/70">
                  Bônus do Facebook pelos reels do Instagram e do Facebook
                </span>
              </span>
            </p>
            <span className="rounded-full bg-amber-400 px-3 py-1 text-[13px] font-black text-amber-950">
              {programOver
                ? "Programa encerrado"
                : `Mês ${currentIdx + 1} de 3 · ${
                    daysLeft < 0
                      ? "fechando"
                      : daysLeft === 0
                        ? "termina hoje"
                        : `${pluralDays(daysLeft)} restantes`
                  }`}
            </span>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-10">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-100/60">
                Em jogo neste mês
              </p>
              <p className="num mt-1 text-5xl font-black leading-none tracking-tight text-amber-300">
                {fmtUsd(current.amountUsd)}
              </p>
              <p className="mt-2.5 text-sm font-semibold text-emerald-100/80">
                Ganhou até agora:{" "}
                <strong className="num text-white">{fmtUsd(earned)}</strong> de{" "}
                <span className="num">{fmtUsd(totalPossible)}</span> em 3 meses
              </p>
              <p className="num mt-1 text-xs font-medium text-emerald-100/60">
                Mês {currentIdx + 1}: {fmtDayMonth(current.startsOn)} a {fmtDayMonth(current.endsOn)}
              </p>
            </div>

            <div className="min-w-0 space-y-5">
              {current.reelsGoal !== null && (
                <BonusProgress
                  icon={Clapperboard}
                  label="Reels do Facebook postados"
                  value={current.reelsPosted ?? 0}
                  goal={current.reelsGoal}
                  barClass="bg-lime-400"
                />
              )}
              {current.sharingGoal !== null && (
                <BonusProgress
                  icon={CalendarDays}
                  label="Dias diferentes de compartilhamento"
                  value={current.sharingDays ?? 0}
                  goal={current.sharingGoal}
                  barClass="bg-lime-400"
                />
              )}
              {current.reelsGoal === null && current.sharingGoal === null && (
                <p className="text-sm font-semibold text-emerald-100/80">
                  As metas deste mês ainda não foram registradas.
                </p>
              )}
            </div>
          </div>

          <p className="mt-6 flex items-start gap-2 rounded-2xl bg-white/8 px-4 py-3 text-sm font-semibold leading-snug text-emerald-50">
            <Zap size={16} strokeWidth={2.6} aria-hidden className="mt-0.5 shrink-0 text-amber-300" />
            {insight}
          </p>

          <ol className="mt-4 grid grid-cols-3 gap-2.5 sm:gap-3" aria-label="Meses do programa">
            {bonus.months.map((month, i) => (
              <BonusMonthCard
                key={i}
                month={month}
                index={i}
                today={today}
                isCurrent={i === currentIdx && !programOver}
              />
            ))}
          </ol>

          <div className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-4">
            <BonusProgress
              icon={CalendarDays}
              label="Progresso semanal"
              value={bonus.weeklyDone}
              goal={bonus.weeklyGoal}
              barClass="bg-amber-400"
            />
            <p className="mt-1 text-xs font-semibold text-emerald-100/70">
              {bonus.weeklyDone >= bonus.weeklyGoal
                ? "Semana concluída."
                : `${bonus.weeklyDone}/${bonus.weeklyGoal} concluídos · ${pluralDays(weeklyDaysLeft)} restantes nesta semana`}
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3.5">
            <p className="text-xs font-medium text-emerald-100/60">
              Contagem automática pelos reels postados no Instagram, a cada atualização do
              painel.
              {(current.reelsOffset !== 0 || current.daysOffset !== 0) &&
                ` Inclui o ajuste conferido na tela do Facebook: ${
                  current.reelsOffset >= 0 ? "+" : ""
                }${current.reelsOffset} ${Math.abs(current.reelsOffset) === 1 ? "reel" : "reels"} e ${
                  current.daysOffset >= 0 ? "+" : ""
                }${current.daysOffset} ${
                  Math.abs(current.daysOffset) === 1 ? "dia" : "dias"
                } que o Facebook contou e não aparecem no Instagram. Se divergir de novo, corrija em “Atualizar números”.`}
            </p>
            <button
              type="button"
              aria-expanded={editing}
              onClick={() => setEditing((open) => !open)}
              className="flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1.5 text-sm font-bold text-white transition-colors hover:bg-white/20"
            >
              <Pencil size={14} strokeWidth={2.4} aria-hidden />
              Atualizar números
            </button>
          </div>
          {notice && (
            <p role="status" className="mt-2 text-sm font-bold text-amber-300">
              {notice}
            </p>
          )}
        </div>
      </section>

      {editing && (
        <BonusEditForm
          key={data.bonusUpdatedAt ?? "bonus"}
          bonus={bonus}
          saving={saveForm.isPending}
          onCancel={() => setEditing(false)}
          onSave={(program) => saveForm.mutate(program)}
        />
      )}
    </div>
  );
}

function BonusEditForm({
  bonus,
  saving,
  onCancel,
  onSave,
}: {
  bonus: BonusProgram;
  saving: boolean;
  onCancel: () => void;
  onSave: (program: BonusProgram) => void;
}) {
  const [draft, setDraft] = useState<BonusProgram>(bonus);
  const [error, setError] = useState("");
  const setMonth = (index: number, patch: Partial<BonusMonth>) =>
    setDraft((prev) => ({
      ...prev,
      months: prev.months.map((m, i) => (i === index ? { ...m, ...patch } : m)) as BonusProgram["months"],
    }));
  const nullableNumber = (raw: string): number | null =>
    raw.trim() === "" ? null : Math.max(0, Math.round(Number(raw) || 0));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    for (const [i, month] of draft.months.entries()) {
      if (!month.startsOn || !month.endsOn || month.endsOn < month.startsOn) {
        setError(`Confira as datas do mês ${i + 1}: o fim precisa ser depois do início.`);
        return;
      }
    }
    setError("");
    onSave({ ...draft, weeklyUpdatedOn: todaySaoPaulo() });
  };

  const inputClass =
    "num mt-1 block w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5";
  const monthFieldsFor = (i: number) =>
    i === 0
      ? FIELDS.saveBonusProgram.month1
      : i === 1
        ? FIELDS.saveBonusProgram.month2
        : FIELDS.saveBonusProgram.month3;

  return (
    <form
      onSubmit={submit}
      className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5"
      aria-label="Atualizar números do programa de bônus"
    >
      <h3 className="font-black tracking-tight">Atualizar o programa</h3>
      <p className="mt-0.5 text-sm text-[var(--dim)]">
        A contagem de reels e dias é automática, pelos vídeos postados no Instagram. Aqui você
        ajusta valores, metas, datas e resultados conforme a tela do Facebook. Deixe a meta
        vazia quando o Facebook ainda não mostrar a daquele mês. Se o Facebook mostrar um
        número maior que o do Instagram (reel postado só lá), some a diferença no ajuste de
        reels/dias do mês: a contagem continua automática e passa a bater com a tela dele.
      </p>
      {draft.months.map((month, i) => (
        <fieldset key={i} className="mt-5 border-t border-[var(--border)] pt-4">
          <legend className="pr-2 text-sm font-black">Mês {i + 1}</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="text-sm font-semibold">
              Valor (US$)
              <input
                {...monthFieldsFor(i).amountUsd}
                aria-label={`Valor do mês ${i + 1} em dólares`}
                value={month.amountUsd}
                onChange={(e) => setMonth(i, { amountUsd: Number(e.target.value) || 0 })}
                className={inputClass}
              />
            </label>
            <label className="text-sm font-semibold">
              Resultado
              <select
                aria-label={`Resultado do mês ${i + 1}`}
                value={month.outcome}
                onChange={(e) =>
                  setMonth(i, { outcome: e.target.value as BonusMonth["outcome"] })
                }
                className="mt-1 block w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 font-semibold"
              >
                <option value="pending">Em andamento</option>
                <option value="earned">Ganho</option>
                <option value="not_earned">Não ganho</option>
              </select>
            </label>
            <label className="text-sm font-semibold">
              Início
              <input
                type="date"
                aria-label={`Início do mês ${i + 1}`}
                value={month.startsOn}
                onChange={(e) => setMonth(i, { startsOn: e.target.value })}
                className={inputClass}
              />
            </label>
            <label className="text-sm font-semibold">
              Fim
              <input
                type="date"
                aria-label={`Fim do mês ${i + 1}`}
                value={month.endsOn}
                onChange={(e) => setMonth(i, { endsOn: e.target.value })}
                className={inputClass}
              />
            </label>
            <label className="text-sm font-semibold">
              Meta de reels
              <input
                {...monthFieldsFor(i).reelsGoal}
                required={false}
                aria-label={`Meta de reels do mês ${i + 1}`}
                value={month.reelsGoal ?? ""}
                onChange={(e) => setMonth(i, { reelsGoal: nullableNumber(e.target.value) })}
                className={inputClass}
              />
            </label>
            <label className="text-sm font-semibold">
              Meta de dias
              <input
                {...monthFieldsFor(i).sharingGoal}
                required={false}
                aria-label={`Meta de dias do mês ${i + 1}`}
                value={month.sharingGoal ?? ""}
                onChange={(e) => setMonth(i, { sharingGoal: nullableNumber(e.target.value) })}
                className={inputClass}
              />
            </label>
            <label className="text-sm font-semibold">
              Ajuste de reels
              <input
                {...monthFieldsFor(i).reelsOffset}
                aria-label={`Ajuste de reels do mês ${i + 1} (Facebook menos Instagram)`}
                value={month.reelsOffset}
                onChange={(e) =>
                  setMonth(i, {
                    reelsOffset: Math.max(-100, Math.min(100, Math.round(Number(e.target.value) || 0))),
                  })
                }
                className={inputClass}
              />
            </label>
            <label className="text-sm font-semibold">
              Ajuste de dias
              <input
                {...monthFieldsFor(i).daysOffset}
                aria-label={`Ajuste de dias do mês ${i + 1} (Facebook menos Instagram)`}
                value={month.daysOffset}
                onChange={(e) =>
                  setMonth(i, {
                    daysOffset: Math.max(-100, Math.min(100, Math.round(Number(e.target.value) || 0))),
                  })
                }
                className={inputClass}
              />
            </label>
          </div>
        </fieldset>
      ))}
      <fieldset className="mt-5 border-t border-[var(--border)] pt-4">
        <legend className="pr-2 text-sm font-black">Progresso semanal</legend>
        <div className="grid grid-cols-3 gap-3">
          <label className="text-sm font-semibold">
            Concluídos
            <input
              {...FIELDS.saveBonusProgram.weeklyDone}
              aria-label="Passos semanais concluídos"
              value={draft.weeklyDone}
              onChange={(e) =>
                setDraft({ ...draft, weeklyDone: Math.max(0, Math.round(Number(e.target.value) || 0)) })
              }
              className={inputClass}
            />
          </label>
          <label className="text-sm font-semibold">
            Meta da semana
            <input
              {...FIELDS.saveBonusProgram.weeklyGoal}
              aria-label="Meta semanal"
              value={draft.weeklyGoal}
              onChange={(e) =>
                setDraft({ ...draft, weeklyGoal: Math.max(1, Math.round(Number(e.target.value) || 1)) })
              }
              className={inputClass}
            />
          </label>
          <label className="text-sm font-semibold">
            Dias restantes
            <input
              {...FIELDS.saveBonusProgram.weeklyDaysLeft}
              aria-label="Dias restantes na semana"
              value={draft.weeklyDaysLeft}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  weeklyDaysLeft: Math.max(0, Math.round(Number(e.target.value) || 0)),
                })
              }
              className={inputClass}
            />
          </label>
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="mt-3 text-sm font-bold text-[var(--red)]">
          {error}
        </p>
      )}
      <div className="mt-5 flex gap-2">
        <button
          type="submit"
          disabled={saving}
          className="rounded-full bg-[var(--accent)] px-4 py-2 font-bold text-[var(--on-accent)] disabled:opacity-50"
        >
          {saving ? "Salvando…" : "Salvar programa"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full bg-[var(--surface-2)] px-4 py-2 font-bold text-[var(--dim)]"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}

/* ---------------------------------- overview ------------------------------- */

const METRIC_GROUPS: { title: string; description: string; ids: string[] }[] = [
  {
    title: "Alcance",
    description: "Quantas pessoas viram o conteúdo",
    ids: ["views", "viewers", "profile_visits", "bio_link_taps", "facebook_views"],
  },
  {
    title: "Engajamento",
    description: "Como o público reagiu",
    ids: ["total_interactions", "accounts_engaged", "likes", "comments", "shares", "saves", "reposts"],
  },
  {
    title: "Seguidores e publicações",
    description: "Crescimento e ritmo de postagem",
    ids: ["follows", "unfollows", "net_followers", "posts_published", "reels_published", "stories_published"],
  },
];

function MetricGroup({ title, description, ids, metrics }: (typeof METRIC_GROUPS)[number] & { metrics: MetricMap }) {
  const rows = ids
    .map((id) => ({ id, metric: metrics.get(id) }))
    .filter((r) => r.metric && r.metric.value !== null);
  if (rows.length === 0) return null;
  return (
    <Panel title={title} description={description}>
      <ul className="divide-y divide-[var(--border)]">
        {rows.map(({ id, metric }) => {
          const Icon = METRIC_ICONS[id] ?? Activity;
          const value = metric?.value ?? null;
          return (
            <li key={id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--surface-2)] text-[var(--accent)]">
                <Icon size={17} strokeWidth={2.3} aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{METRIC_LABELS[id] ?? id}</span>
                <span className="num block text-xs text-[var(--dim)]">{fmt(value)}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span className="num text-lg font-black leading-none">{fmtCompact(value)}</span>
                <DeltaPill value={value} previous={metric?.previous ?? null} invert={id === "unfollows"} />
              </span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function BarRows({
  title,
  rows,
}: {
  title: string;
  rows: { label: string; value: number; share?: string | null }[];
}) {
  if (rows.length === 0) return null;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <Panel title={title}>
      <ul className="space-y-3.5 px-4 py-4 sm:px-5">
        {rows.map((r) => (
          <li key={r.label}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-semibold">{translateSlice(r.label)}</span>
              <span className="num shrink-0 text-[var(--dim)]">
                <strong className="text-[var(--text)]">{fmtCompact(r.value)}</strong>
                {r.share ? ` · ${r.share.replace(".", ",")}` : ""}
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
              <div
                className="h-full rounded-full bg-[var(--accent)]"
                style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function translateSlice(label: string): string {
  const map: Record<string, string> = {
    Posts: "Posts",
    Reels: "Reels",
    Stories: "Stories",
    Followers: "Seguidores",
    "Non-followers": "Não seguidores",
    Instagram: "Instagram",
    Facebook: "Facebook",
    Men: "Homens",
    Women: "Mulheres",
    Brazil: "Brasil",
    Portugal: "Portugal",
    Spanish: "Espanhol",
    Portuguese: "Português",
  };
  return map[label] ?? label;
}

function Overview({
  data,
  metrics,
  periodKey,
  onSeePosts,
}: {
  data: Dashboard;
  metrics: MetricMap;
  periodKey: PeriodKey;
  onSeePosts: () => void;
}) {
  const payload = data.payload;
  const daily = payload?.dailyViews30 ?? [];
  const maxDaily = Math.max(...daily.map((d) => d.value), 1);
  const avgDaily = daily.length ? daily.reduce((sum, d) => sum + d.value, 0) / daily.length : 0;
  const peakDay = daily.reduce(
    (a, b) => (b.value > a.value ? b : a),
    daily[0] ?? { date: "", value: 0 },
  );
  const topPosts = [...data.posts]
    .filter((p) => p.views !== null)
    .sort((a, b) => (b.views ?? 0) - (a.views ?? 0))
    .slice(0, 3);

  return (
    <div className="mt-8 space-y-8">
      <section aria-label="Métricas do período">
        <SectionHeading
          title={`Resumo · ${periodLabel(periodKey)}`}
          description="Todos os números do período, agrupados por tema. As porcentagens comparam com o período anterior de mesma duração."
        />
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-3">
          {METRIC_GROUPS.map((group) => (
            <MetricGroup key={group.title} {...group} metrics={metrics} />
          ))}
        </div>
      </section>

      {daily.length > 0 && (
        <Panel
          title="Visualizações por dia"
          description={`Últimos 30 dias · média de ${fmtCompact(Math.round(avgDaily))} por dia`}
        >
          <div className="px-4 py-4 sm:px-5">
            <div className="relative">
              <div
                aria-hidden
                className="absolute inset-x-0 border-t border-dashed border-[var(--dim)]/50"
                style={{ bottom: `${(avgDaily / maxDaily) * 100}%` }}
              />
              <div className="flex h-36 items-end gap-[3px]">
                {daily.map((d) => (
                  <div
                    key={d.date}
                    title={`${fmtDate(d.date)}: ${fmt(d.value)} visualizações`}
                    className="min-w-0 flex-1 rounded-t-[3px]"
                    style={{
                      height: `${Math.max(2, (d.value / maxDaily) * 100)}%`,
                      backgroundColor:
                        d.date === peakDay.date ? "var(--lime)" : "var(--accent)",
                      opacity: d.date === peakDay.date ? 1 : 0.72,
                    }}
                  />
                ))}
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap justify-between gap-2 text-xs text-[var(--dim)]">
              <span>{fmtDate(daily[0]?.date)}</span>
              <span>
                Pico de <strong className="num text-[var(--text)]">{fmtCompact(maxDaily)}</strong> em{" "}
                {fmtDate(peakDay.date)} · linha tracejada = média
              </span>
              <span>{fmtDate(daily[daily.length - 1]?.date)}</span>
            </div>
          </div>
        </Panel>
      )}

      {payload && (
        <section aria-label="De onde vieram as visualizações">
          <SectionHeading
            title="De onde vieram as views"
            description="Recorte dos últimos 30 dias."
          />
          <div className="mt-4 grid items-start gap-4 md:grid-cols-3">
            <BarRows title="Por formato" rows={payload.viewsBreakdown30.contentType} />
            <BarRows title="Por plataforma" rows={payload.viewsBreakdown30.platform} />
            <BarRows title="Quem assistiu" rows={payload.viewsBreakdown30.followerStatus} />
          </div>
        </section>
      )}

      {topPosts.length > 0 && (
        <section aria-label="Posts mais vistos">
          <SectionHeading
            title="Os 3 mais vistos"
            description="Entre os posts do último ano, com visualizações acumuladas até hoje."
            action={
              <button
                type="button"
                onClick={onSeePosts}
                className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-sm font-bold text-[var(--accent-strong)]"
              >
                Ver ranking completo
              </button>
            }
          />
          <Panel className="mt-4">
            <ol className="divide-y divide-[var(--border)]">
              {topPosts.map((post, i) => (
                <PostRow key={post.mediaId} post={post} rank={i + 1} highlight="views" />
              ))}
            </ol>
          </Panel>
        </section>
      )}
    </div>
  );
}

/* ----------------------------------- posts --------------------------------- */

const RANK_STYLES: Record<number, { bg: string; color: string }> = {
  1: { bg: "#f59e0b", color: "#1c1005" },
  2: { bg: "#cbd5e1", color: "#1e293b" },
  3: { bg: "#d97706", color: "#fff7ed" },
};

function PostRow({ post, rank, highlight }: { post: Post; rank: number; highlight: SortKey }) {
  const firstLine = post.caption.split("\n").find((l) => l.trim()) ?? "(sem legenda)";
  const stats: { key: SortKey; label: string; value: number | null; icon: LucideIcon }[] = [
    { key: "views", label: "views", value: post.views, icon: Eye },
    { key: "comments", label: "comentários", value: post.comments, icon: MessageCircle },
    { key: "likes", label: "curtidas", value: post.likes, icon: Heart },
    { key: "shares", label: "compart.", value: post.shares, icon: Share2 },
    { key: "reposts", label: "reposts", value: post.reposts, icon: Repeat2 },
  ];
  const medal = RANK_STYLES[rank];
  return (
    <li className="flex items-start gap-3.5 px-4 py-4 sm:px-5">
      <span
        className="num flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[15px] font-black"
        style={
          medal
            ? { backgroundColor: medal.bg, color: medal.color }
            : { backgroundColor: "var(--surface-2)", color: "var(--dim)" }
        }
        aria-label={`Posição ${rank}`}
      >
        {rank}
      </span>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 font-semibold leading-snug">{firstLine}</p>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--dim)]">
          <span className="rounded-full bg-[var(--surface-2)] px-2 py-0.5 font-bold uppercase tracking-wide text-[var(--accent-strong)]">
            {FORMAT_LABELS[post.format] ?? post.format}
          </span>
          <span>{fmtDate(post.publishedAt)}</span>
          {post.permalink && (
            <a
              href={post.permalink}
              target="_blank"
              rel="noreferrer"
              className="font-bold text-[var(--accent-strong)] underline decoration-2 underline-offset-2"
              aria-label={`Abrir no Instagram: ${firstLine.slice(0, 60)}`}
            >
              Abrir no Instagram
            </a>
          )}
        </p>
        <dl className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5">
          {stats.map((s) => {
            const Icon = s.icon;
            const active = highlight === s.key;
            return (
              <div
                key={s.key}
                className={`flex items-center gap-1.5 ${active ? "text-[var(--accent-strong)]" : "text-[var(--dim)]"}`}
              >
                <Icon size={14} strokeWidth={2.4} aria-hidden />
                <dd className={`num ${active ? "text-base font-black" : "text-sm font-bold"}`}>
                  {fmtCompact(s.value)}
                </dd>
                <dt className="text-xs">{s.label}</dt>
              </div>
            );
          })}
        </dl>
      </div>
    </li>
  );
}

function PostsSection({ posts }: { posts: Post[] }) {
  const [sort, setSort] = useState<SortKey>("views");
  const [format, setFormat] = useState<string>("all");
  const [query, setQuery] = useState("");
  const sorts: { key: SortKey; label: string; icon: LucideIcon }[] = [
    { key: "views", label: "Mais vistos", icon: Eye },
    { key: "comments", label: "Comentários", icon: MessageCircle },
    { key: "likes", label: "Curtidas", icon: Heart },
    { key: "shares", label: "Compartilhados", icon: Share2 },
    { key: "reposts", label: "Reposts", icon: Repeat2 },
    { key: "latest", label: "Recentes", icon: Clock3 },
  ];
  const formats = useMemo(() => [...new Set(posts.map((p) => p.format))], [posts]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = posts.filter(
      (p) =>
        (format === "all" || p.format === format) &&
        (q === "" || p.caption.toLowerCase().includes(q)),
    );
    return [...filtered].sort((a, b) => {
      if (sort === "latest") return b.publishedAt.localeCompare(a.publishedAt);
      return (b[sort] ?? -1) - (a[sort] ?? -1);
    });
  }, [posts, sort, format, query]);

  return (
    <div className="mt-8">
      <SectionHeading
        title="Ranking de posts"
        description="Posts e reels publicados no último ano, com números acumulados até hoje — os mais antigos tiveram mais tempo para acumular."
      />
      <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Ordenar posts por">
        {sorts.map((s) => {
          const Icon = s.icon;
          const active = sort === s.key;
          return (
            <button
              key={s.key}
              type="button"
              aria-pressed={active}
              onClick={() => setSort(s.key)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold transition-colors ${
                active
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)] hover:text-[var(--text)]"
              }`}
            >
              <Icon size={15} strokeWidth={2.4} aria-hidden />
              {s.label}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <label className="flex items-center gap-2 text-sm font-semibold">
          Formato
          <select
            aria-label="Filtrar por formato"
            value={format}
            onChange={(e) => setFormat(e.target.value)}
            className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 font-semibold"
          >
            <option value="all">Todos</option>
            {formats.map((f) => (
              <option key={f} value={f}>
                {FORMAT_LABELS[f] ?? f}
              </option>
            ))}
          </select>
        </label>
        <label className="relative min-w-44 flex-1">
          <Search
            size={16}
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--dim)]"
          />
          <input
            type="search"
            aria-label="Buscar na legenda dos posts"
            placeholder="Buscar na legenda…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--surface)] py-1.5 pl-9 pr-3"
          />
        </label>
      </div>
      {visible.length === 0 ? (
        <Panel className="mt-4">
          <p className="px-5 py-12 text-center font-semibold text-[var(--dim)]">
            Nenhum post encontrado com esse filtro.
          </p>
        </Panel>
      ) : (
        <Panel className="mt-4">
          <ol className="divide-y divide-[var(--border)]">
            {visible.slice(0, 30).map((post, i) => (
              <PostRow key={post.mediaId} post={post} rank={i + 1} highlight={sort} />
            ))}
          </ol>
        </Panel>
      )}
      {visible.length > 30 && (
        <p className="mt-3 text-center text-sm text-[var(--dim)]">
          Mostrando os 30 primeiros de {visible.length}. Use a busca para encontrar um post específico.
        </p>
      )}
    </div>
  );
}

/* --------------------------------- followers ------------------------------- */

function StatTile({ id, metrics }: { id: string; metrics: MetricMap }) {
  const m = metrics.get(id);
  const Icon = METRIC_ICONS[id] ?? Activity;
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--dim)]">
        <Icon size={14} strokeWidth={2.4} aria-hidden className="shrink-0 text-[var(--accent)]" />
        <span className="truncate">{METRIC_LABELS[id] ?? id}</span>
      </p>
      <p className="num mt-1.5 text-3xl font-black leading-none tracking-tight">
        {fmtCompact(m?.value)}
      </p>
      <p className="mt-2 flex items-center gap-2">
        <span className="num text-xs text-[var(--dim)]">{fmt(m?.value)}</span>
        {m && <DeltaPill value={m.value} previous={m.previous} invert={id === "unfollows"} />}
      </p>
    </div>
  );
}

function FollowerChart({ days }: { days: { date: string; followers: number }[] }) {
  if (days.length < 2) return null;
  const values = days.map((d) => d.followers);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = Math.max((max - min) * 0.15, 50);
  const lo = min - pad;
  const hi = max + pad;
  const w = 720;
  const h = 220;
  const x = (i: number) => (i / (days.length - 1)) * w;
  const y = (v: number) => h - ((v - lo) / (hi - lo)) * h;
  const line = days.map((d, i) => `${x(i).toFixed(1)},${y(d.followers).toFixed(1)}`).join(" ");
  const area = `0,${h} ${line} ${w},${h}`;
  const peakIndex = values.indexOf(max);
  const peak = days[peakIndex] as (typeof days)[number];
  const first = days[0] as (typeof days)[number];
  const last = days[days.length - 1] as (typeof days)[number];
  const diff = last.followers - first.followers;
  return (
    <Panel
      title="Evolução de seguidores"
      description={`${fmtDate(first.date)} – ${fmtDate(last.date)} · ${diff >= 0 ? "+" : ""}${fmt(diff)} no período`}
    >
      <div className="px-4 py-4 sm:px-5">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="w-full"
          role="img"
          aria-label={`Seguidores de ${fmt(first.followers)} para ${fmt(last.followers)}, pico de ${fmt(peak.followers)} em ${fmtDate(peak.date)}`}
        >
          <polygon points={area} fill="var(--accent)" opacity="0.14" />
          <polyline
            points={line}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="3"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <circle cx={x(peakIndex)} cy={y(peak.followers)} r="5" fill="var(--lime)" />
          <circle cx={x(days.length - 1)} cy={y(last.followers)} r="5" fill="var(--accent)" />
        </svg>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
          <div className="rounded-[10px] bg-[var(--surface-2)] px-2 py-2">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Início</p>
            <p className="num font-black">{fmt(first.followers)}</p>
          </div>
          <div className="rounded-[10px] bg-[var(--surface-2)] px-2 py-2">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Pico</p>
            <p className="num font-black">
              {fmt(peak.followers)}{" "}
              <span className="text-xs font-semibold text-[var(--dim)]">{fmtDate(peak.date)}</span>
            </p>
          </div>
          <div className="rounded-[10px] bg-[var(--surface-2)] px-2 py-2">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Hoje</p>
            <p className="num font-black">{fmt(last.followers)}</p>
          </div>
        </div>
      </div>
    </Panel>
  );
}

function FollowersSection({
  data,
  followers,
  metrics,
}: {
  data: Dashboard;
  followers: number | null;
  metrics: MetricMap;
}) {
  return (
    <div className="mt-8 space-y-8">
      <section>
        <SectionHeading
          title="Seguidores"
          description={`O Instagram só entrega o histórico diário do último ano — para esta conta, os dados diários começam em ${
            data.followerDays[0] ? fmtDate(data.followerDays[0].date) : "—"
          }. Marcos anteriores podem ser registrados manualmente; os próximos são detectados automaticamente.`}
        />
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile id="followers_total" metrics={metrics} />
          <StatTile id="follows" metrics={metrics} />
          <StatTile id="unfollows" metrics={metrics} />
          <StatTile id="net_followers" metrics={metrics} />
        </div>
        <div className="mt-4">
          <FollowerChart days={data.followerDays} />
        </div>
      </section>
      <MilestonesSection data={data} platform="instagram" followers={followers} />
    </div>
  );
}

/* -------------------------------- milestones ------------------------------- */

type Editing = { threshold: number; reachedOn: string; note: string; thresholdEditable: boolean };

function MilestonesSection({
  data,
  platform,
  followers,
}: {
  data: Dashboard;
  platform: "instagram" | "facebook";
  followers: number | null;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [notice, setNotice] = useState("");
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  const save = useMutation({
    mutationFn: (input: { threshold: number; reachedOn: string | null; note: string }) =>
      api.upsertMilestone({ platform, ...input }),
    onSuccess: () => {
      setEditing(null);
      setNotice("Marco salvo.");
    },
    onError: (error) => setNotice(error instanceof Error ? error.message : "Não foi possível salvar."),
    onSettled: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteMilestone({ id }),
    onSuccess: () => setNotice("Marco apagado."),
    onError: () => setNotice("Não foi possível apagar."),
    onSettled: invalidate,
  });

  const recorded = data.milestones
    .filter((m) => m.platform === platform)
    .sort((a, b) => b.threshold - a.threshold);
  const recordedSet = new Set(recorded.map((m) => m.threshold));
  const currentK =
    platform === "instagram" && followers !== null
      ? Math.floor(followers / 1000)
      : Math.max(0, ...recorded.map((m) => m.threshold / 1000));
  const nextThreshold = (currentK + 1) * 1000;
  const missing: number[] = [];
  if (platform === "instagram") {
    for (let k = currentK; k >= 1; k -= 1) {
      if (!recordedSet.has(k * 1000)) missing.push(k * 1000);
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    if (!editing.threshold || editing.threshold % 1000 !== 0) {
      setNotice("Informe o marco em milhares inteiros (ex.: 33 para 33 mil).");
      return;
    }
    if (!editing.reachedOn) {
      setNotice("Escolha a data em que o marco foi batido.");
      return;
    }
    save.mutate({ threshold: editing.threshold, reachedOn: editing.reachedOn, note: editing.note });
  };

  const startEdit = (milestone: Milestone) =>
    setEditing({
      threshold: milestone.threshold,
      reachedOn: milestone.reachedOn ?? "",
      note: milestone.note,
      thresholdEditable: false,
    });

  return (
    <section aria-label={`Marcos de seguidores ${platform === "instagram" ? "do Instagram" : "do Facebook"}`}>
      <SectionHeading
        title={`Quando bateu cada 1k ${platform === "instagram" ? "no Instagram" : "no Facebook"}`}
        description={
          platform === "instagram" && followers !== null
            ? `Próximo marco: ${fmt(nextThreshold)} — faltam ${fmt(nextThreshold - followers)} seguidores.`
            : undefined
        }
        action={
          platform === "facebook" ? (
            <button
              type="button"
              onClick={() =>
                setEditing({ threshold: nextThreshold, reachedOn: "", note: "", thresholdEditable: true })
              }
              className="flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-sm font-bold text-[var(--on-accent)]"
            >
              <Plus size={15} strokeWidth={2.6} aria-hidden />
              Registrar marco
            </button>
          ) : undefined
        }
      />
      {notice && (
        <p role="status" className="mt-2 text-sm font-bold text-[var(--accent-strong)]">
          {notice}
        </p>
      )}

      {editing && (
        <form
          onSubmit={submit}
          className="mt-4 rounded-[var(--radius)] border border-[var(--accent)]/40 bg-[var(--surface)] p-4 sm:p-5"
        >
          <p className="font-black">
            {editing.thresholdEditable
              ? "Registrar marco do Facebook"
              : `Marco de ${fmt(editing.threshold)} seguidores`}
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            {editing.thresholdEditable && (
              <label className="text-sm font-semibold">
                Marco (em milhares)
                <input
                  type="number"
                  min={1}
                  step={1}
                  aria-label="Marco em milhares de seguidores"
                  value={editing.threshold / 1000 || ""}
                  onChange={(e) =>
                    setEditing({ ...editing, threshold: Math.round(Number(e.target.value)) * 1000 })
                  }
                  className="num mt-1 block w-28 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5"
                />
              </label>
            )}
            <label className="text-sm font-semibold">
              Data em que bateu
              <input
                type="date"
                aria-label="Data em que o marco foi batido"
                value={editing.reachedOn}
                onChange={(e) => setEditing({ ...editing, reachedOn: e.target.value })}
                className="mt-1 block rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5"
              />
            </label>
            <label className="min-w-48 flex-1 text-sm font-semibold">
              Observação (opcional)
              <input
                {...FIELDS.upsertMilestone.note}
                type="text"
                aria-label="Observação do marco"
                placeholder="Ex.: depois do jogo contra o Vitória"
                value={editing.note}
                onChange={(e) => setEditing({ ...editing, note: e.target.value })}
                className="mt-1 block w-full rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5"
              />
            </label>
          </div>
          <div className="mt-4 flex gap-2">
            <button
              type="submit"
              disabled={save.isPending}
              className="rounded-full bg-[var(--accent)] px-4 py-2 font-bold text-[var(--on-accent)] disabled:opacity-50"
            >
              Salvar marco
            </button>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded-full bg-[var(--surface-2)] px-4 py-2 font-bold text-[var(--dim)]"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      {recorded.length > 0 ? (
        <Panel className="mt-4">
          <ol className="relative divide-y divide-[var(--border)]">
            {recorded.map((milestone) => (
              <li key={milestone.id} className="flex items-center gap-3.5 px-4 py-3.5 sm:px-5">
                <span
                  className="num flex h-11 w-14 shrink-0 items-center justify-center rounded-[10px] text-sm font-black"
                  style={{
                    backgroundColor: "color-mix(in srgb, var(--amber) 16%, transparent)",
                    color: "var(--amber)",
                  }}
                >
                  {fmtCompact(milestone.threshold)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{fmtDate(milestone.reachedOn)}</span>
                  <span className="block truncate text-xs text-[var(--dim)]">
                    {milestone.source === "auto" ? "Detectado automaticamente" : "Registrado por você"}
                    {milestone.note ? ` · ${milestone.note}` : ""}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label={`Editar marco de ${fmt(milestone.threshold)}`}
                  onClick={() => startEdit(milestone)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--dim)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
                >
                  <Pencil size={16} aria-hidden />
                </button>
                <button
                  type="button"
                  aria-label={`Apagar marco de ${fmt(milestone.threshold)}`}
                  onClick={() => remove.mutate(milestone.id)}
                  disabled={remove.isPending}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--dim)] hover:bg-[var(--surface-2)] hover:text-[var(--red)] disabled:opacity-50"
                >
                  <Trash2 size={16} aria-hidden />
                </button>
              </li>
            ))}
          </ol>
        </Panel>
      ) : (
        platform === "facebook" && (
          <Panel className="mt-4">
            <p className="px-5 py-8 text-center text-sm font-semibold text-[var(--dim)]">
              Nenhum marco do Facebook registrado ainda. Toque em “Registrar marco” para anotar quando a
              Página bateu cada milhar.
            </p>
          </Panel>
        )
      )}

      {missing.length > 0 && (
        <div className="mt-5">
          <h3 className="text-sm font-black">Ainda sem data registrada</h3>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            O Instagram não guarda essas datas antigas. Se você lembra de alguma, toque no marco para
            registrar.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {missing.map((threshold) => (
              <button
                key={threshold}
                type="button"
                aria-label={`Registrar data do marco de ${fmt(threshold)}`}
                onClick={() =>
                  setEditing({ threshold, reachedOn: "", note: "", thresholdEditable: false })
                }
                className="num flex items-center gap-1 rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[13px] font-bold text-[var(--dim)] hover:border-[var(--accent)] hover:text-[var(--accent-strong)]"
              >
                <Plus size={13} strokeWidth={2.6} aria-hidden />
                {fmtCompact(threshold)}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/* --------------------------------- audience -------------------------------- */

const WEEKDAYS: Record<string, string> = {
  Sunday: "Dom",
  Monday: "Seg",
  Tuesday: "Ter",
  Wednesday: "Qua",
  Thursday: "Qui",
  Friday: "Sex",
  Saturday: "Sáb",
};

function AudienceSection({ data }: { data: Dashboard }) {
  const payload = data.payload;
  if (!payload) return null;
  const { demographics, activeTimes } = payload;
  const blocks = ["12 AM–3 AM", "3 AM–6 AM", "6 AM–9 AM", "9 AM–12 PM", "12 PM–3 PM", "3 PM–6 PM", "6 PM–9 PM", "9 PM–12 AM"];
  const blockLabels = ["0h", "3h", "6h", "9h", "12h", "15h", "18h", "21h"];
  const byDay = new Map<string, Map<string, number>>();
  for (const slot of activeTimes) {
    const [day, ...rest] = slot.label.split(" ");
    const block = rest.join(" ");
    if (!day) continue;
    if (!byDay.has(day)) byDay.set(day, new Map());
    byDay.get(day)?.set(block, slot.value);
  }
  const maxActive = Math.max(...activeTimes.map((s) => s.value), 1);
  const best = activeTimes.reduce(
    (a, b) => (b.value > a.value ? b : a),
    activeTimes[0] ?? { label: "", value: 0 },
  );
  const bestDay = best.label.split(" ")[0] ?? "";
  const bestBlock = best.label.split(" ").slice(1).join(" ");
  const thousands = (v: number) =>
    (v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

  return (
    <div className="mt-8 space-y-8">
      <section>
        <SectionHeading
          title="Quem segue a Central"
          description="Perfil dos seguidores nos últimos 30 dias."
        />
        <div className="mt-4 grid items-start gap-4 md:grid-cols-2">
          <BarRows title="Idade" rows={demographics.age} />
          <BarRows title="Gênero" rows={demographics.gender} />
          <BarRows title="Cidades" rows={demographics.cities} />
          <BarRows title="Países" rows={demographics.countries} />
        </div>
      </section>

      {activeTimes.length > 0 && (
        <Panel
          title="Quando os seguidores estão online"
          description={`Pico: ${WEEKDAYS[bestDay] ?? bestDay}, faixa ${bestBlock}, com ${fmt(best.value)} seguidores ativos. Quanto mais verde, mais gente online — bom horário para postar. Valores em milhares.`}
        >
          <div className="px-4 py-4 sm:px-5">
            <table className="w-full border-separate" style={{ borderSpacing: 3 }}>
              <thead>
                <tr>
                  <th className="w-10 text-left text-xs text-[var(--dim)]" scope="col">
                    Dia
                  </th>
                  {blockLabels.map((label) => (
                    <th key={label} scope="col" className="text-xs font-bold text-[var(--dim)]">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.keys(WEEKDAYS).map((day) => (
                  <tr key={day}>
                    <th scope="row" className="pr-1 text-left text-sm font-black">
                      {WEEKDAYS[day]}
                    </th>
                    {blocks.map((block) => {
                      const value = byDay.get(day)?.get(block) ?? 0;
                      const intensity = value / maxActive;
                      const isBest = day === bestDay && block === bestBlock;
                      return (
                        <td
                          key={block}
                          title={`${WEEKDAYS[day]} ${block}: ${fmt(value)} seguidores ativos`}
                          className="num rounded-lg py-2 text-center text-[11px] font-bold"
                          style={{
                            backgroundColor: `color-mix(in srgb, var(--accent) ${Math.round(intensity * 100)}%, var(--surface-2))`,
                            color: intensity > 0.55 ? "#fff" : "var(--dim)",
                            boxShadow: isBest ? "inset 0 0 0 2px var(--lime)" : undefined,
                          }}
                        >
                          {thousands(value)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}

/* --------------------------------- facebook -------------------------------- */

function FacebookSection({
  data,
  metrics,
  periodKey,
}: {
  data: Dashboard;
  metrics: MetricMap;
  periodKey: PeriodKey;
}) {
  const fbViews = metrics.get("facebook_views");
  const platform = data.payload?.viewsBreakdown30.platform ?? [];
  return (
    <div className="space-y-8">
      <BonusProgramSection data={data} />
      <section>
        <SectionHeading
          title="Facebook"
          description="Parte do conteúdo do Instagram também aparece no Facebook, e o próprio Instagram reporta essas visualizações. Os insights completos da Página (seguidores, posts, comentários) precisam do Facebook conectado."
        />
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--dim)]">
              <Facebook size={14} strokeWidth={2.4} aria-hidden className="text-[var(--accent)]" />
              Visualizações no Facebook · {periodLabel(periodKey)}
            </p>
            <p className="num mt-2 text-4xl font-black leading-none tracking-tight">
              {fmtCompact(fbViews?.value)}
            </p>
            <p className="mt-2.5 flex items-center gap-2">
              <span className="num text-sm text-[var(--dim)]">{fmt(fbViews?.value)}</span>
              {fbViews && <DeltaPill value={fbViews.value} previous={fbViews.previous} />}
            </p>
          </div>
          {platform.length > 0 && <BarRows title="Views por plataforma · 30 dias" rows={platform} />}
        </div>

        <div className="mt-4 rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] p-5">
          <h3 className="flex items-center gap-2 font-black tracking-tight">
            <Facebook size={18} aria-hidden className="text-[var(--accent)]" />
            Conectar o Facebook para ver tudo aqui
          </h3>
          <p className="mt-1.5 max-w-2xl text-sm text-[var(--dim)]">
            O Facebook ainda não está conectado ao Muse, então não consigo ler os insights da Página do
            Central do FFC. Peça ao Neto Lima no chat: <em>“conecta meu Facebook”</em> — ele te manda o
            link da Central de Contas da Meta. Depois de conectar, peça para atualizar este painel e os
            números da Página entram aqui, ao lado dos do Instagram.
          </p>
        </div>
      </section>
      <MilestonesSection data={data} platform="facebook" followers={null} />
    </div>
  );
}
