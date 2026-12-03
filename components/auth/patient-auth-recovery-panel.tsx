import { HelpCircle, MailWarning, ShieldCheck, Smartphone } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

function formatPhone(value?: string) {
  const digits = value?.replace(/\D/g, "");

  if (!digits) return undefined;

  const normalized =
    digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;

  if (normalized.length !== 10) return value;

  return `(${normalized.slice(0, 3)}) ${normalized.slice(3, 6)}-${normalized.slice(6)}`;
}

export function PatientAuthRecoveryPanel({
  supportEmail,
  supportPhone,
}: {
  supportEmail?: string;
  supportPhone?: string;
}) {
  const displayPhone = formatPhone(supportPhone);
  const mailHref = supportEmail
    ? `mailto:${supportEmail}?subject=Patient%20portal%20sign-in%20help`
    : undefined;
  const telHref = supportPhone
    ? `tel:${supportPhone.replace(/[^\d+]/g, "")}`
    : undefined;

  return (
    <Card className="w-full max-w-md border-amber-200 bg-amber-50/70 text-amber-950 shadow-sm">
      <CardHeader>
        <div className="mb-2 flex size-10 items-center justify-center rounded-md bg-amber-100 text-amber-900">
          <HelpCircle className="size-5" aria-hidden="true" />
        </div>
        <CardTitle className="text-lg">Didn&apos;t receive the code?</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm leading-6">
        <div className="space-y-2">
          <p>
            Check spam, search for Clerk or Teletherapy, then use the resend
            option in the secure sign-in box. Keep this page open while waiting.
          </p>
          <p>
            If email codes still do not arrive, contact the clinic to verify
            your email and request a backup sign-in method.
          </p>
        </div>

        <Alert className="border-amber-300 bg-white/70">
          <MailWarning className="h-4 w-4" />
          <AlertTitle>Keep support messages private</AlertTitle>
          <AlertDescription>
            Include your name and callback number only. Do not send symptoms,
            diagnoses, insurance IDs, or other clinical details by email.
          </AlertDescription>
        </Alert>

        {mailHref || telHref ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {mailHref ? (
              <Button asChild variant="outline">
                <a href={mailHref}>Email support</a>
              </Button>
            ) : null}
            {telHref ? (
              <Button asChild variant="outline">
                <a href={telHref}>Call {displayPhone ?? "clinic"}</a>
              </Button>
            ) : null}
          </div>
        ) : null}

        <div className="rounded-md border border-amber-200 bg-white/70 p-3">
          <div className="flex items-start gap-2">
            <Smartphone className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>
              After you regain access, open Settings and add a second method
              such as SMS, an authenticator app, passkey, or trusted device if
              enabled for your account.
            </p>
          </div>
          <div className="mt-2 flex items-start gap-2">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>
              Staff accounts still require MFA. This panel is a recovery guide,
              not a security bypass.
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
