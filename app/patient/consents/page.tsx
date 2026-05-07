import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { ConsentFormsScreen } from "@/components/patient-consents/consent-forms-screen";

export default async function PatientConsentsPage() {
  const user = await currentUser();

  if (!user) {
    redirect("/sign-in");
  }

  return <ConsentFormsScreen />;
}
