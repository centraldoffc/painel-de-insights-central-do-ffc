import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { Glance, Progress, WidgetFrame } from "./widget-kit";
import { widgetId } from "./spaceTarget";

const nf = new Intl.NumberFormat("pt-BR");
const nfCompact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });

export function Widget() {
  const dashboard = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => api.getDashboard({}),
  });
  const data = dashboard.data;
  const period30 = data?.payload?.periods.find((p) => p.key === "30");
  const metric = (id: string) => period30?.metrics.find((m) => m.id === id)?.value ?? null;
  const followers =
    metric("followers_total") ??
    data?.followerDays[data.followerDays.length - 1]?.followers ??
    null;
  const views = metric("views");
  const comments = metric("comments");
  const topPost = [...(data?.posts ?? [])]
    .filter((p) => p.views !== null)
    .sort((a, b) => (b.views ?? 0) - (a.views ?? 0))[0];
  const bonus = data?.bonus ?? null;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const bonusIndex = bonus
    ? Math.max(
        0,
        bonus.months.findIndex((m) => today >= m.startsOn && today <= m.endsOn),
      )
    : -1;
  const bonusMonth = bonus && bonusIndex >= 0 ? bonus.months[bonusIndex] : undefined;
  const bonusDaysLeft = bonusMonth
    ? Math.round(
        (new Date(`${bonusMonth.endsOn}T12:00:00Z`).getTime() -
          new Date(`${today}T12:00:00Z`).getTime()) /
          86_400_000,
      )
    : null;

  return (
    <WidgetFrame>
      <div data-widget={widgetId ?? "default"} style={{ display: "contents" }}>
        {followers === null ? (
          <Glance
            label="@centraldoffc"
            value="—"
            caption={dashboard.isPending ? "Carregando insights…" : "Abra o painel para atualizar"}
          />
        ) : (
          <Progress
            label="Seguidores"
            value={followers}
            goal={(Math.floor(followers / 1000) + 1) * 1000}
            caption={`Faltam ${nf.format((Math.floor(followers / 1000) + 1) * 1000 - followers)} para o próximo milhar`}
            rows={[
              ...(bonusMonth && bonusMonth.reelsGoal !== null
                ? [
                    {
                      id: "bonus",
                      title: `Bônus Facebook · mês ${bonusIndex + 1}`,
                      detail: `${bonusMonth.reelsPosted ?? 0}/${bonusMonth.reelsGoal} reels${
                        bonusDaysLeft !== null && bonusDaysLeft >= 0
                          ? ` · ${bonusDaysLeft} dias`
                          : ""
                      }`,
                    },
                  ]
                : []),
              { id: "views", title: "Visualizações · 30 dias", detail: views !== null ? nfCompact.format(views) : "—" },
              { id: "comments", title: "Comentários · 30 dias", detail: comments !== null ? nf.format(comments) : "—" },
              ...(topPost
                ? [
                    {
                      id: "top",
                      title: "Post mais visto",
                      detail: `${nfCompact.format(topPost.views ?? 0)} views`,
                    },
                  ]
                : []),
            ]}
          />
        )}
      </div>
    </WidgetFrame>
  );
}
