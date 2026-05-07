import { Badge } from "@/components/ui/badge";

type TrendPoint = {
  _id: string;
  screeningType: "phq9" | "gad7" | "cssrs";
  totalScore: number;
  completedAt: number;
};

function pointsFor(type: "phq9" | "gad7", screenings: TrendPoint[]) {
  return screenings.filter(
    (screening): screening is TrendPoint & { screeningType: "phq9" | "gad7" } =>
      screening.screeningType === type,
  );
}

function pathFor(points: TrendPoint[], maxScore: number) {
  if (points.length === 0) {
    return "";
  }

  return points
    .map((point, index) => {
      const x =
        points.length === 1 ? 150 : 20 + (index / (points.length - 1)) * 260;
      const y = 90 - (point.totalScore / maxScore) * 70;

      return `${index === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}

export function ScreeningTrendChart({
  screenings,
}: {
  screenings: TrendPoint[];
}) {
  const phq9 = pointsFor("phq9", screenings);
  const gad7 = pointsFor("gad7", screenings);
  const latestPhq9 = phq9.at(-1);
  const latestGad7 = gad7.at(-1);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Badge variant="secondary">
          PHQ-9: {latestPhq9?.totalScore ?? "none"}
        </Badge>
        <Badge variant="secondary">
          GAD-7: {latestGad7?.totalScore ?? "none"}
        </Badge>
      </div>
      <div className="rounded-lg border border-border bg-background p-4">
        <svg
          viewBox="0 0 300 110"
          className="h-56 w-full"
          role="img"
          aria-label="Trend lines showing PHQ-9 and GAD-7 screening scores over time"
        >
          {[20, 55, 90].map((y) => (
            <line
              key={y}
              x1="20"
              x2="280"
              y1={y}
              y2={y}
              className="stroke-border"
              strokeWidth="1"
            />
          ))}
          <path
            d={pathFor(phq9, 27)}
            fill="none"
            className="stroke-primary"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="3"
          />
          <path
            d={pathFor(gad7, 21)}
            fill="none"
            className="stroke-accent"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="3"
          />
          {phq9.map((point, index) => (
            <circle
              key={point._id}
              cx={
                phq9.length === 1 ? 150 : 20 + (index / (phq9.length - 1)) * 260
              }
              cy={90 - (point.totalScore / 27) * 70}
              r="4"
              className="fill-primary"
            />
          ))}
          {gad7.map((point, index) => (
            <circle
              key={point._id}
              cx={
                gad7.length === 1 ? 150 : 20 + (index / (gad7.length - 1)) * 260
              }
              cy={90 - (point.totalScore / 21) * 70}
              r="4"
              className="fill-accent"
            />
          ))}
        </svg>
        <div className="mt-3 flex gap-5 text-xs text-muted-foreground">
          <span className="flex items-center gap-2">
            <span className="size-3 rounded-full bg-primary" />
            PHQ-9
          </span>
          <span className="flex items-center gap-2">
            <span className="size-3 rounded-full bg-accent" />
            GAD-7
          </span>
        </div>
      </div>
    </div>
  );
}
