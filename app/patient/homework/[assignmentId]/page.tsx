import Link from "next/link";

import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/auth/server";
import { PatientHomeworkAssignment } from "@/components/homework/patient-homework-assignment";

export default async function PatientHomeworkAssignmentPage(props: {
  params: Promise<{ assignmentId: string }>;
}) {
  await requireRole(["patient"]);
  const { assignmentId } = await props.params;

  return (
    <>
      <PatientHomeworkAssignment assignmentId={assignmentId} />
      <div className="fixed bottom-6 right-6">
        <Button asChild variant="outline">
          <Link href="/patient/homework">Back</Link>
        </Button>
      </div>
    </>
  );
}

