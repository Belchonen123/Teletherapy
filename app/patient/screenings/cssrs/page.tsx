import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { CssrsScreening } from "@/components/patient-screenings/cssrs-screening";

export default async function CssrsScreeningPage() {
  const user = await currentUser();

  if (!user) {
    redirect("/sign-in");
  }

  return <CssrsScreening />;
}
