import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { Phq9Screening } from "@/components/patient-screenings/phq9-screening";

export default async function Phq9ScreeningPage() {
  const user = await currentUser();

  if (!user) {
    redirect("/sign-in");
  }

  return <Phq9Screening />;
}
