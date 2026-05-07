import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { PresentingConcernsWizard } from "@/components/patient-intake/presenting-concerns-wizard";

export default async function PresentingConcernsPage() {
  const user = await currentUser();

  if (!user) {
    redirect("/sign-in");
  }

  return <PresentingConcernsWizard />;
}
