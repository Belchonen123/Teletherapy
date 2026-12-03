import Link from "next/link";
import {
  Building2,
  ClipboardCheck,
  FileText,
  MapPin,
  ShieldAlert,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

const setupItems = [
  "Rendering provider NPI, taxonomy, state license number, and license-level modifier when required: HO, HN, AH, AJ, etc.",
  "Group or billing NPI and Tax ID on file.",
  "Medicaid enrollment in the state where the patient is located at the time of service.",
  "MCO, MHP, PIHP, or CMHSP credentialing for the member's actual plan/routing path.",
  "HIPAA-compliant teletherapy platform attested to the payer.",
];

const sessionItems = [
  "Member Medicaid ID, DOB, and eligibility verified for the date of service.",
  "Patient physical location during the session: home drives POS 10, non-home location drives POS 02.",
  "Provider distant-site location.",
  "Modality used: audio-video or audio-only, with reason documented for audio-only.",
  "Patient verbal consent to teletherapy documented in the note.",
  "Start and stop times supporting 90832, 90834, 90837, crisis, family, group, or E/M add-on coding.",
  "Diagnosis, treatment plan reference, clinical content, and safety or risk assessment.",
  "Prior authorization number when required, plus unit tracking.",
  "Technology interruptions or mid-session switches from video to audio.",
];

const claimItems = [
  "CPT code: 90791/90792, 90832/90834/90837, 90846/90847/90853, 90839/90840, 90785, or 90833/90836/90838 as applicable.",
  "POS 10 for patient at home, POS 02 for patient somewhere other than home.",
  "Modifier 95 for synchronous audio-video; modifier 93 for audio-only when accepted by the payer.",
  "License-level modifier in the correct sequence when state Medicaid requires one.",
  "ICD-10 diagnosis pointer and units/time matched to the CPT descriptor.",
];

const michiganItems = [
  "Confirm patient location and clinician licensure for Michigan when the member is located in MI.",
  "Use the MDHHS specialty behavioral health telemedicine and audio-only databases as the authoritative code/modifier list.",
  "Route specialty BH encounters through PIHP/CMHSP; route mild-to-moderate BH through the member's MHP.",
  "Watch parity and rate assumptions, including non-facility telehealth reimbursement behavior.",
];

const denialItems = [
  "Wrong POS 02 vs 10, causing denial or silent underpayment.",
  "Missing or wrong modifier combination: 95 vs 93 plus license-level modifier.",
  "Provider not credentialed with the specific MCO, MHP, PIHP, or CMHSP on DOS.",
  "Eligibility lapsed because eligibility was not rechecked for the service date.",
  "Missing prior authorization or exceeded authorized units.",
  "Documentation missing modality, patient location, provider location, consent, or technology interruption notes.",
];

function ChecklistSection({
  title,
  icon: Icon,
  items,
  tone = "secondary",
}: {
  title: string;
  icon: typeof Building2;
  items: string[];
  tone?: "secondary" | "outline";
}) {
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <Icon className="size-4 text-primary" aria-hidden="true" />
        <p className="text-sm font-semibold">{title}</p>
        <Badge variant={tone}>{items.length} checks</Badge>
      </div>
      <ul className="space-y-2 text-sm leading-6 text-muted-foreground">
        {items.map((item) => (
          <li key={item} className="flex gap-2">
            <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function MedicaidClaimReadiness({
  compact = false,
}: {
  compact?: boolean;
}) {
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">Medicaid teletherapy</Badge>
              <Badge variant="outline">Claim readiness</Badge>
            </div>
            <h2 className="text-lg font-semibold tracking-tight">
              Data needed before a claim is comfortable to process
            </h2>
            <p className="max-w-4xl text-sm leading-6 text-muted-foreground">
              Use this as the billing-side map for provider setup, session
              documentation, CMS-1500 coding, Michigan routing, and denial
              prevention. The linked work queues below are where these fields
              should be checked while processing.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href="/staff/billing/ar">A/R</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/staff/billing/authorizations">Authorizations</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/staff/billing/scrub">Billing Bot</Link>
            </Button>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChecklistSection
          title="Provider and agency setup"
          icon={Building2}
          items={setupItems}
        />
        <ChecklistSection
          title="Per-session documentation"
          icon={ClipboardCheck}
          items={sessionItems}
        />
        <ChecklistSection
          title="CMS-1500 claim coding"
          icon={FileText}
          items={claimItems}
        />
        <ChecklistSection
          title="Michigan routing notes"
          icon={MapPin}
          items={michiganItems}
          tone="outline"
        />
      </div>

      <Card className="p-4">
        <div className="mb-3 flex items-center gap-2">
          <ShieldAlert className="size-4 text-amber-600" aria-hidden="true" />
          <p className="text-sm font-semibold">Denial drivers to engineer against</p>
          <Badge variant="outline">{denialItems.length} risks</Badge>
        </div>
        <div
          className={[
            "grid gap-2 text-sm text-muted-foreground",
            compact ? "md:grid-cols-2" : "md:grid-cols-3",
          ].join(" ")}
        >
          {denialItems.map((item) => (
            <div key={item} className="rounded-md border p-3 leading-6">
              {item}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
