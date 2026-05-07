import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { PatientDependentManager } from "@/components/patient-dependents/dependent-manager";

export default async function PatientDependentsPage() {
  const user = await currentUser();

  if (!user) {
    redirect("/sign-in");
  }

  return <PatientDependentManager />;
}
