import { MessageSquareQuote, RefreshCcw, Sparkles, Star } from "lucide-react";

import {
  draftResponse,
  markReviewSeen,
  seedMockReviews,
  syncGoogleReviewsNow,
} from "@/app/actions/admin-marketing";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

type ReviewRow = Doc<"googleReviews">;

type DraftRow = {
  _id: string;
  tone: string;
  generatedAt: number;
  draftText: string;
};

function sentimentBadge(sentiment: "positive" | "neutral" | "negative") {
  if (sentiment === "positive") return <Badge variant="secondary">Positive</Badge>;
  if (sentiment === "neutral") return <Badge variant="outline">Neutral</Badge>;
  return <Badge variant="destructive">Negative</Badge>;
}

export default async function AdminMarketingReviewsPage() {
  await requireRole("admin");

  const reviews = await getConvexServerClient().query(api.marketingBot.listReviews, {
    limit: 100,
  });
  const draftsByReviewId = new Map<string, DraftRow[]>();
  const draftsLists = await Promise.all(
    (reviews as ReviewRow[]).map((review) =>
      getConvexServerClient().query(api.marketingBot.getDraftsForReview, {
        reviewDocId: review._id,
      }),
    ),
  );
  (reviews as ReviewRow[]).forEach((review, idx) => {
    draftsByReviewId.set(review._id, draftsLists[idx] as unknown as DraftRow[]);
  });

  return (
    <main className="min-h-screen bg-background px-6 py-10 text-foreground">
      <section className="mx-auto max-w-6xl">
        <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Admin only
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal">Reviews</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Monitoring and response drafting stay HIPAA-compliant: never confirm
              someone is a patient or discuss specifics publicly. Use the drafts
              as starting points and move the conversation to a private channel.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <form action={syncGoogleReviewsNow}>
              <Button type="submit" variant="outline" className="gap-2">
                <RefreshCcw className="size-4" aria-hidden="true" />
                Sync Google reviews
              </Button>
            </form>
            <form action={seedMockReviews}>
              <Button type="submit" variant="outline" className="gap-2">
                <Sparkles className="size-4" aria-hidden="true" />
                Seed mock reviews (dev)
              </Button>
            </form>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Latest reviews</CardTitle>
            <CardDescription>
              Pulled from the Google Business Profile API (or mocked locally).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {(reviews as ReviewRow[]).map((review) => (
              <div key={review._id} className="rounded-md border border-border p-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="font-medium">
                        {review.reviewerDisplayName ?? "Anonymous"}
                      </div>
                      <div className="flex items-center gap-1 text-sm text-muted-foreground">
                        <Star className="size-4 text-primary" aria-hidden="true" />
                        {review.starRating}/5
                      </div>
                      {sentimentBadge(review.sentiment)}
                      {review.adminSeenAt ? (
                        <Badge variant="outline">Seen</Badge>
                      ) : (
                        <Badge variant="secondary">New</Badge>
                      )}
                    </div>
                    <div className="mt-2 whitespace-pre-wrap text-sm leading-6 text-foreground">
                      {review.comment ?? <span className="text-muted-foreground">(No comment)</span>}
                    </div>
                    <div className="mt-2 text-xs text-muted-foreground">
                      Updated:{" "}
                      {new Date(review.updatedAt).toLocaleString(undefined, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {!review.adminSeenAt ? (
                      <form action={markReviewSeen}>
                        <input type="hidden" name="reviewDocId" value={review._id} />
                        <Button type="submit" size="sm" variant="outline">
                          Mark seen
                        </Button>
                      </form>
                    ) : null}
                  </div>
                </div>

                <Separator className="my-4" />

                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <MessageSquareQuote className="size-4 text-primary" aria-hidden="true" />
                    HIPAA-safe response drafts
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <form action={draftResponse}>
                      <input type="hidden" name="reviewDocId" value={review._id} />
                      <input type="hidden" name="tone" value="calm_professional" />
                      <Button type="submit" size="sm" variant="outline">
                        Calm
                      </Button>
                    </form>
                    <form action={draftResponse}>
                      <input type="hidden" name="reviewDocId" value={review._id} />
                      <input type="hidden" name="tone" value="warm_apologetic" />
                      <Button type="submit" size="sm" variant="outline">
                        Apologetic
                      </Button>
                    </form>
                    <form action={draftResponse}>
                      <input type="hidden" name="reviewDocId" value={review._id} />
                      <input type="hidden" name="tone" value="brief_neutral" />
                      <Button type="submit" size="sm" variant="outline">
                        Brief
                      </Button>
                    </form>
                  </div>
                </div>

                <div className="mt-4 space-y-3">
                  {(draftsByReviewId.get(review._id) ?? []).map((draft) => (
                    <div key={draft._id} className="rounded-md bg-muted/40 p-3">
                      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <Badge variant="outline">{draft.tone}</Badge>
                        <span>
                          {new Date(draft.generatedAt).toLocaleString(undefined, {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </span>
                      </div>
                      <pre className="whitespace-pre-wrap text-sm leading-6 text-foreground">
                        {draft.draftText}
                      </pre>
                    </div>
                  ))}

                  {(draftsByReviewId.get(review._id) ?? []).length === 0 ? (
                    <div className="text-sm text-muted-foreground">
                      No drafts yet. Generate one using the buttons above.
                    </div>
                  ) : null}
                </div>
              </div>
            ))}

            {reviews.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                No reviews found yet.
              </div>
            ) : null}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
