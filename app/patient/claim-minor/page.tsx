import { Suspense } from "react";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { ClaimMinorFlow } from "@/components/patient-dependents/claim-minor-flow";

export default async function ClaimMinorPage() {
  const user = await currentUser();

  if (!user) {
    redirect("/sign-in");
  }

  return (
    <Suspense fallback={<div>Loading claim flow...</div>}>
      <ClaimMinorFlow />
    </Suspense>
  );
}
