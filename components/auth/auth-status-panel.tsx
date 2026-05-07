import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function AuthStatusPanel({
  variant,
  state,
}: {
  variant: "patient" | "staff";
  state: "loading" | "failed";
}) {
  const isStaff = variant === "staff";
  const title =
    state === "loading" ? "Loading secure sign-in" : "Sign-in did not load";
  const description =
    state === "loading"
      ? "The secure auth panel is starting. If it does not appear shortly, refresh this page."
      : "The secure auth panel could not start in this browser session. Refresh the page or use the alternate entry point.";

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-lg">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm leading-6 text-muted-foreground">
          {description}
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button asChild className="flex-1">
            <Link href={isStaff ? "/staff/sign-in" : "/sign-in"}>Refresh</Link>
          </Button>
          <Button asChild variant="outline" className="flex-1">
            <Link href={isStaff ? "/sign-in" : "/staff/sign-in"}>
              {isStaff ? "Patient sign-in" : "Staff sign-in"}
            </Link>
          </Button>
        </div>
        {process.env.NODE_ENV !== "production" ? (
          <Button asChild variant="ghost" className="w-full">
            <Link href="/dev/roles">Open dev role switcher</Link>
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
