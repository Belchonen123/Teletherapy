import { Badge } from "@/components/ui/badge";

export function AiDraftProvenance({
  model,
  promptVersion,
}: {
  model?: string | null;
  promptVersion?: string | null;
}) {
  return (
    <div className="rounded-md border border-primary/20 bg-primary/5 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold">AI draft, clinician review required</p>
        <Badge variant="secondary">{model ?? "Scribe"}</Badge>
        {promptVersion ? <Badge variant="outline">{promptVersion}</Badge> : null}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        This draft is not signed clinical documentation. Every section must be
        reviewed and edited by a clinician before final signature.
      </p>
    </div>
  );
}
