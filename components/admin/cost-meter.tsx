import { Card } from "@/components/ui/card";
import { formatCents } from "@/lib/compliance/evidence-pack";

type CostWorker = {
  workerSlug: string;
  displayName: string;
  totalCostCents: number;
  todayCostCents: number;
  costCeilingCentsDaily?: number;
  costCeilingBreached: boolean;
};

export function CostMeter({
  workers,
  totalCostCents,
}: {
  workers: CostWorker[];
  totalCostCents: number;
}) {
  const max = Math.max(
    1,
    ...workers.map((worker) =>
      Math.max(worker.todayCostCents, worker.costCeilingCentsDaily ?? 0),
    ),
  );

  return (
    <Card className="p-4">
      <div className="mb-4">
        <p className="text-xs text-muted-foreground">AI spend window</p>
        <p className="text-2xl font-semibold">{formatCents(totalCostCents)}</p>
      </div>
      <div className="space-y-3">
        {workers.slice(0, 8).map((worker) => {
          const width = Math.max(3, Math.round((worker.todayCostCents / max) * 100));
          return (
            <div key={worker.workerSlug}>
              <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                <span className="font-medium">{worker.displayName}</span>
                <span className="text-muted-foreground">
                  {formatCents(worker.todayCostCents)}
                  {typeof worker.costCeilingCentsDaily === "number"
                    ? ` / ${formatCents(worker.costCeilingCentsDaily)}`
                    : " / no ceiling"}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className={
                    worker.costCeilingBreached
                      ? "h-full bg-destructive"
                      : "h-full bg-primary"
                  }
                  style={{ width: `${width}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
