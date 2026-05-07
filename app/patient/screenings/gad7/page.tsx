import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { Gad7Screening } from "@/components/patient-screenings/gad7-screening";

export default async function Gad7ScreeningPage() {
  const user = await currentUser();

  if (!user) {
    redirect("/sign-in");
  }

  const patientName =
    user.firstName ??
    user.fullName ??
    user.primaryEmailAddress?.emailAddress ??
    "there";
  const today = new Date().toISOString().slice(0, 10);

  return <Gad7Screening patientName={patientName} today={today} />;
}
