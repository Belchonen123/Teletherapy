import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { InsuranceCapture } from "@/components/patient-insurance/insurance-capture";

export default async function PatientInsurancePage() {
  const user = await currentUser();

  if (!user) {
    redirect("/sign-in");
  }

  return <InsuranceCapture />;
}
