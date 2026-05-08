"use client";

import { useMemo, useState, useTransition } from "react";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Props = {
  canCreate: boolean;
  /**
   * Self-create mode: preload and lock the email field to the current user.
   * Used on /staff/therapists/profile when a therapist has no row yet.
   */
  lockedEmail?: string;
  triggerLabel?: string;
};

function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function AddTherapistDialog({
  canCreate,
  lockedEmail,
  triggerLabel,
}: Props) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState(lockedEmail ?? "");
  const [shortBio, setShortBio] = useState("");
  const [bio, setBio] = useState("");
  const [credentials, setCredentials] = useState("");
  const [treatmentApproach, setTreatmentApproach] = useState("");

  const disabledReason = useMemo(() => {
    if (!canCreate) {
      return "Only supervisors and admins can add therapists.";
    }
    if (!displayName.trim()) {
      return "Enter a therapist name.";
    }
    if (!normalizeEmail(email).includes("@")) {
      return "Enter a valid email address.";
    }
    return null;
  }, [canCreate, displayName, email]);

  async function submit() {
    setError(null);
    const payload = {
      displayName: displayName.trim(),
      email: normalizeEmail(email),
      shortBio: shortBio.trim() ? shortBio.trim() : undefined,
      bio: bio.trim() ? bio.trim() : undefined,
      credentials: credentials.trim() ? credentials.trim() : undefined,
      treatmentApproach: treatmentApproach.trim()
        ? treatmentApproach.trim()
        : undefined,
    };

    const res = await fetch("/api/staff/therapists/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as
        | { error?: string }
        | null;
      setError(body?.error ?? "Unable to add therapist.");
      return;
    }

    setOpen(false);
    // Reload to re-run the server component query listForManagement.
    window.location.reload();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setError(null);
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button disabled={!canCreate} title={!canCreate ? "Supervisor/Admin only" : undefined}>
          <Plus className="size-4" aria-hidden="true" />
          {triggerLabel ?? "Add therapist"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>Add therapist profile</DialogTitle>
          <DialogDescription>
            Creates the therapist profile used by the staff directory and
            scheduling workflows. Use the same email as their Clerk account.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="therapistName">Display name</Label>
            <Input
              id="therapistName"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Jane Doe, LMSW"
              autoComplete="off"
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="therapistEmail">Email</Label>
            <Input
              id="therapistEmail"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jane@clinic.com"
              autoComplete="email"
              readOnly={Boolean(lockedEmail)}
              disabled={Boolean(lockedEmail)}
            />
            {lockedEmail ? (
              <p className="text-xs text-muted-foreground">
                Locked to your sign-in email so the profile links to your
                account.
              </p>
            ) : null}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="therapistCredentials">Credentials (optional)</Label>
            <Input
              id="therapistCredentials"
              value={credentials}
              onChange={(e) => setCredentials(e.target.value)}
              placeholder="LMSW, CBT-I"
              autoComplete="off"
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="therapistShortBio">Short bio (optional)</Label>
            <Textarea
              id="therapistShortBio"
              value={shortBio}
              onChange={(e) => setShortBio(e.target.value)}
              placeholder="One or two sentences patients will see in search."
              rows={3}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="therapistApproach">Treatment approach (optional)</Label>
            <Textarea
              id="therapistApproach"
              value={treatmentApproach}
              onChange={(e) => setTreatmentApproach(e.target.value)}
              placeholder="How you typically work with patients."
              rows={3}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="therapistBio">Full bio (optional)</Label>
            <Textarea
              id="therapistBio"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Longer profile details."
              rows={6}
            />
          </div>
        </div>

        {error ? (
          <p className="text-sm font-medium text-destructive">{error}</p>
        ) : null}

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={Boolean(disabledReason) || isPending}
            onClick={() => startTransition(submit)}
            title={disabledReason ?? undefined}
          >
            Create therapist
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
