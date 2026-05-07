"use client";

import { useState } from "react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const schema = z.object({
  rating: z.number().int().min(1).max(5),
  feltHeard: z.enum(["yes", "no"]),
  freeText: z.string().max(2000).optional(),
});

export function FeedbackForm({ token }: { token: string }) {
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { rating: 5, feltHeard: "yes", freeText: "" },
  });

  async function submit(values: z.infer<typeof schema>) {
    setError(null);
    const resp = await fetch("/api/feedback/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token,
        rating: values.rating,
        feltHeard: values.feltHeard === "yes",
        freeText: values.freeText?.trim() ? values.freeText.trim() : undefined,
      }),
    });
    const json = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
    } | null;
    if (!resp.ok || !json?.ok) {
      setError(json?.error ?? "Could not submit feedback.");
      return;
    }
    setDone(true);
  }

  if (done) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Thank you</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          We appreciate your feedback.
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>How was your session?</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? <p className="text-sm text-destructive">{error}</p> : null}

        <form
          onSubmit={form.handleSubmit((v) => void submit(v))}
          className="space-y-4"
        >
          <div className="space-y-2">
            <Label>Rating</Label>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <Button
                  key={n}
                  type="button"
                  variant={form.watch("rating") === n ? "default" : "outline"}
                  onClick={() => form.setValue("rating", n)}
                >
                  {n}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label>Did you feel heard?</Label>
            <div className="flex gap-2">
              <Button
                type="button"
                variant={
                  form.watch("feltHeard") === "yes" ? "default" : "outline"
                }
                onClick={() => form.setValue("feltHeard", "yes")}
              >
                Yes
              </Button>
              <Button
                type="button"
                variant={
                  form.watch("feltHeard") === "no" ? "default" : "outline"
                }
                onClick={() => form.setValue("feltHeard", "no")}
              >
                No
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="freeText">Anything else? (optional)</Label>
            <Textarea id="freeText" rows={4} {...form.register("freeText")} />
          </div>

          <Button
            type="submit"
            className="w-full"
            disabled={form.formState.isSubmitting}
          >
            Submit
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
