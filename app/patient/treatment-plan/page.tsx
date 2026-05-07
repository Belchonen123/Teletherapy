import Link from "next/link";

import { Button } from "@/components/ui/button";
import { PatientTreatmentPlanScreen } from "@/components/treatment-plan/patient-treatment-plan-screen";
import { requireRole } from "@/lib/auth/server";

export default async function PatientTreatmentPlanPage() {
  await requireRole(["patient"]);

  return (
    <>
      <PatientTreatmentPlanScreen />
      <div className="fixed bottom-6 right-6">
        <Button asChild variant="outline">
          <Link href="/account">Back</Link>
        </Button>
      </div>
    </>
  );
}

