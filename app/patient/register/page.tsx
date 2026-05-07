import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { PatientRegistrationWizard } from "@/components/patient-registration/patient-registration-wizard";

export default async function PatientRegistrationPage() {
  const user = await currentUser();

  if (!user) {
    redirect("/sign-in");
  }

  return <PatientRegistrationWizard />;
}
