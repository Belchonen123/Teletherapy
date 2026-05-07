import Link from "next/link";

import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/auth/server";
import { PatientHomeworkList } from "@/components/homework/patient-homework-list";

export default async function PatientHomeworkPage() {
  await requireRole(["patient"]);

  return (
    <>
      <PatientHomeworkList />
      <div className="fixed bottom-6 right-6">
        <Button asChild variant="outline">
          <Link href="/account">Back</Link>
        </Button>
      </div>
    </>
  );
}

