import { FeedbackForm } from "./ui";

export default async function FeedbackPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return (
    <main className="min-h-screen bg-background px-4 py-10 text-foreground sm:px-6">
      <section className="mx-auto max-w-lg space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Quick feedback
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            This takes under 30 seconds.
          </p>
        </div>
        <FeedbackForm token={token} />
      </section>
    </main>
  );
}
