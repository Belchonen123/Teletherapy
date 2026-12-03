"use client";

import {
  AlertCircle,
  Bell,
  Download,
  FileText,
  HeartPulse,
  IdCard,
  Loader2,
  LockKeyhole,
  ShieldCheck,
  Trash2,
  UserRound,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { type AppRole } from "@/lib/auth/roles";
import { type SettingsPatch } from "@/lib/settings";

type DeletionStatus =
  | "not_requested"
  | "pending_retention_review"
  | "approved_for_limited_deletion"
  | "denied_retention_required";

export type SettingsSnapshot = {
  preferredName?: string;
  email: string;
  phone: string;
  timezone: string;
  pronouns: string;
  notificationEmail: boolean;
  notificationSms: boolean;
  appointmentReminders: boolean;
  billingNotifications: boolean;
  productUpdates: boolean;
  quietHoursStartLocal: string;
  quietHoursEndLocal: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  emergencyContactRelationship: string;
  licenseType: string;
  licenseNumber: string;
  licenseState: string;
  licenseExpiresAt: string;
  npiNumber: string;
  deletionRequestedAt?: number;
  deletionStatus: DeletionStatus;
};

type SaveState = {
  loading: boolean;
  success?: string;
  error?: string;
};

type SettingsTab =
  | "profile"
  | "notifications"
  | "emergency"
  | "security"
  | "privacy"
  | "license";

const tabIcons: Record<SettingsTab, typeof UserRound> = {
  profile: UserRound,
  notifications: Bell,
  emergency: HeartPulse,
  security: LockKeyhole,
  privacy: ShieldCheck,
  license: IdCard,
};

function fieldValue(value: string | undefined) {
  return value ?? "";
}

function StatusMessage({ state }: { state: SaveState }) {
  if (state.error) {
    return (
      <Alert variant="destructive" aria-live="polite">
        <AlertCircle className="h-4 w-4" />
        <AlertTitle>Could not save</AlertTitle>
        <AlertDescription>{state.error}</AlertDescription>
      </Alert>
    );
  }

  if (state.success) {
    return (
      <Alert aria-live="polite">
        <ShieldCheck className="h-4 w-4" />
        <AlertTitle>Saved</AlertTitle>
        <AlertDescription>{state.success}</AlertDescription>
      </Alert>
    );
  }

  return null;
}

function FormRow({
  label,
  children,
  description,
}: {
  label: string;
  children: ReactNode;
  description?: string;
}) {
  return (
    <div className="grid gap-2">
      <Label>{label}</Label>
      {children}
      {description ? (
        <p className="text-xs text-muted-foreground">{description}</p>
      ) : null}
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onCheckedChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-border px-4 py-3">
      <div>
        <Label className="text-sm font-medium">{label}</Label>
        <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

export function SettingsClient({
  initialSettings,
  initialTab,
  role,
  isStaff,
}: {
  initialSettings: SettingsSnapshot;
  initialTab: string;
  role: AppRole;
  isStaff: boolean;
}) {
  const [settings, setSettings] = useState<SettingsSnapshot>(initialSettings);
  const [saveState, setSaveState] = useState<SaveState>({ loading: false });
  const [deleteNote, setDeleteNote] = useState("");
  const [exporting, setExporting] = useState(false);

  const tabs = useMemo(
    (): SettingsTab[] => [
      "profile",
      "notifications",
      "emergency",
      "security",
      "privacy",
      ...(isStaff ? (["license"] as SettingsTab[]) : []),
    ],
    [isStaff],
  );

  async function savePatch(
    patch: SettingsPatch,
    success = "Your settings were updated.",
  ) {
    const previous = settings;
    const optimistic = { ...settings, ...patch };

    setSettings(optimistic);
    setSaveState({ loading: true });

    try {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const body = (await response.json()) as {
        error?: string;
        settings?: Partial<SettingsSnapshot>;
      };

      if (!response.ok) {
        throw new Error(body.error ?? "The settings update did not complete.");
      }

      setSettings({ ...optimistic, ...body.settings });
      setSaveState({ loading: false, success });
    } catch (error) {
      setSettings(previous);
      setSaveState({
        loading: false,
        error:
          error instanceof Error
            ? error.message
            : "The settings update did not complete.",
      });
    }
  }

  async function requestDeletion() {
    const previous = settings;

    setSettings({
      ...settings,
      deletionStatus: "pending_retention_review",
      deletionRequestedAt: Date.now(),
    });
    setSaveState({ loading: true });

    try {
      const response = await fetch("/api/settings/delete-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: deleteNote }),
      });
      const body = (await response.json()) as {
        error?: string;
        settings?: Partial<SettingsSnapshot>;
      };

      if (!response.ok) {
        throw new Error(body.error ?? "The deletion request did not complete.");
      }

      setSettings({ ...settings, ...body.settings });
      setSaveState({
        loading: false,
        success: "Your deletion request was logged for retention review.",
      });
    } catch (error) {
      setSettings(previous);
      setSaveState({
        loading: false,
        error:
          error instanceof Error
            ? error.message
            : "The deletion request did not complete.",
      });
    }
  }

  async function downloadData() {
    setExporting(true);
    setSaveState({ loading: false });

    try {
      const response = await fetch("/api/settings/export");

      if (!response.ok) {
        const body = (await response.json()) as { error?: string };
        throw new Error(body.error ?? "The export could not be prepared.");
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "teletherapy-data-export.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setSaveState({
        loading: false,
        success: "Your data export was prepared and audit logged.",
      });
    } catch (error) {
      setSaveState({
        loading: false,
        error:
          error instanceof Error
            ? error.message
            : "The export could not be prepared.",
      });
    } finally {
      setExporting(false);
    }
  }

  return (
    <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6 lg:px-8">
      <section className="mx-auto max-w-6xl">
        <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3 capitalize">
              {role}
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal">Settings</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Manage profile details, contact preferences, account security, and
              HIPAA access requests.
            </p>
          </div>
          <Button asChild variant="outline">
            <a href="/account">
              <LockKeyhole className="h-4 w-4" />
              Clerk account portal
            </a>
          </Button>
        </header>

        <div className="mb-4">
          <StatusMessage state={saveState} />
        </div>

        <Tabs
          defaultValue={initialTab}
          className="grid gap-6 lg:grid-cols-[240px_1fr]"
        >
          <TabsList className="grid h-auto grid-cols-2 gap-2 rounded-lg bg-muted/60 p-2 lg:grid-cols-1">
            {tabs.map((tab) => {
              const Icon = tabIcons[tab];
              return (
                <TabsTrigger
                  key={tab}
                  value={tab}
                  className="justify-start gap-2 capitalize"
                  onClick={() => {
                    window.history.replaceState(
                      null,
                      "",
                      `/settings?tab=${tab}`,
                    );
                  }}
                >
                  <Icon className="h-4 w-4" />
                  {tab}
                </TabsTrigger>
              );
            })}
          </TabsList>

          <TabsContent value="profile" className="mt-0">
            <Card>
              <CardHeader>
                <CardTitle>Profile</CardTitle>
                <CardDescription>
                  Keep your contact details current for care team coordination.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-5">
                <div className="grid gap-5 md:grid-cols-2">
                  <FormRow label="Preferred name">
                    <Input
                      value={fieldValue(settings.preferredName)}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          preferredName: event.target.value,
                        })
                      }
                    />
                  </FormRow>
                  <FormRow
                    label="Email"
                    description="Email changes are managed through Clerk account security."
                  >
                    <Input value={settings.email} disabled />
                  </FormRow>
                  <FormRow label="Phone">
                    <Input
                      value={settings.phone}
                      onChange={(event) =>
                        setSettings({ ...settings, phone: event.target.value })
                      }
                    />
                  </FormRow>
                  <FormRow label="Timezone">
                    <Input
                      value={settings.timezone}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          timezone: event.target.value,
                        })
                      }
                    />
                  </FormRow>
                  <FormRow label="Pronouns">
                    <Input
                      value={settings.pronouns}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          pronouns: event.target.value,
                        })
                      }
                    />
                  </FormRow>
                </div>
                <Button
                  className="w-fit"
                  disabled={saveState.loading}
                  onClick={() =>
                    savePatch({
                      preferredName: settings.preferredName,
                      phone: settings.phone,
                      timezone: settings.timezone,
                      pronouns: settings.pronouns,
                    })
                  }
                >
                  {saveState.loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : null}
                  Save profile
                </Button>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="notifications" className="mt-0">
            <Card>
              <CardHeader>
                <CardTitle>Notifications</CardTitle>
                <CardDescription>
                  Choose how Teletherapy should contact you about care and
                  account activity.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4">
                <ToggleRow
                  label="Email notifications"
                  description="Care coordination, appointment, and account messages."
                  checked={settings.notificationEmail}
                  onCheckedChange={(checked) =>
                    setSettings({ ...settings, notificationEmail: checked })
                  }
                />
                <ToggleRow
                  label="SMS notifications"
                  description="Text reminders when the clinic enables SMS."
                  checked={settings.notificationSms}
                  onCheckedChange={(checked) =>
                    setSettings({ ...settings, notificationSms: checked })
                  }
                />
                <ToggleRow
                  label="Appointment reminders"
                  description="Visit reminders and schedule changes."
                  checked={settings.appointmentReminders}
                  onCheckedChange={(checked) =>
                    setSettings({ ...settings, appointmentReminders: checked })
                  }
                />

                <div className="grid gap-4 rounded-lg border border-border p-4">
                  <div>
                    <Label className="text-sm font-medium">
                      Quiet hours (SMS)
                    </Label>
                    <p className="mt-1 text-xs text-muted-foreground">
                      We will not send SMS reminders before 8am or after 9pm in
                      your selected timezone.
                    </p>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
                    <FormRow label="Quiet hours start">
                      <Input
                        value={settings.quietHoursStartLocal}
                        onChange={(event) =>
                          setSettings({
                            ...settings,
                            quietHoursStartLocal: event.target.value,
                          })
                        }
                        placeholder="21:00"
                      />
                    </FormRow>
                    <FormRow label="Quiet hours end">
                      <Input
                        value={settings.quietHoursEndLocal}
                        onChange={(event) =>
                          setSettings({
                            ...settings,
                            quietHoursEndLocal: event.target.value,
                          })
                        }
                        placeholder="08:00"
                      />
                    </FormRow>
                  </div>
                </div>
                <ToggleRow
                  label="Billing notifications"
                  description="Eligibility, claim, and payment workflow notices."
                  checked={settings.billingNotifications}
                  onCheckedChange={(checked) =>
                    setSettings({ ...settings, billingNotifications: checked })
                  }
                />
                <ToggleRow
                  label="Product updates"
                  description="Occasional non-clinical product announcements."
                  checked={settings.productUpdates}
                  onCheckedChange={(checked) =>
                    setSettings({ ...settings, productUpdates: checked })
                  }
                />
                <Button
                  className="w-fit"
                  disabled={saveState.loading}
                  onClick={() =>
                    savePatch({
                      notificationEmail: settings.notificationEmail,
                      notificationSms: settings.notificationSms,
                      appointmentReminders: settings.appointmentReminders,
                      billingNotifications: settings.billingNotifications,
                      productUpdates: settings.productUpdates,
                      quietHoursStartLocal: settings.quietHoursStartLocal,
                      quietHoursEndLocal: settings.quietHoursEndLocal,
                    })
                  }
                >
                  Save notifications
                </Button>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="emergency" className="mt-0">
            <Card>
              <CardHeader>
                <CardTitle>Emergency contact</CardTitle>
                <CardDescription>
                  Patients can keep a trusted contact on file for urgent clinic
                  workflows.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-5">
                <div className="grid gap-5 md:grid-cols-2">
                  <FormRow label="Contact name">
                    <Input
                      value={settings.emergencyContactName}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          emergencyContactName: event.target.value,
                        })
                      }
                    />
                  </FormRow>
                  <FormRow label="Relationship">
                    <Input
                      value={settings.emergencyContactRelationship}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          emergencyContactRelationship: event.target.value,
                        })
                      }
                    />
                  </FormRow>
                  <FormRow label="Phone">
                    <Input
                      value={settings.emergencyContactPhone}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          emergencyContactPhone: event.target.value,
                        })
                      }
                    />
                  </FormRow>
                </div>
                <Button
                  className="w-fit"
                  disabled={saveState.loading}
                  onClick={() =>
                    savePatch({
                      emergencyContactName: settings.emergencyContactName,
                      emergencyContactRelationship:
                        settings.emergencyContactRelationship,
                      emergencyContactPhone: settings.emergencyContactPhone,
                    })
                  }
                >
                  Save emergency contact
                </Button>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="security" className="mt-0">
            <Card>
              <CardHeader>
                <CardTitle>Password and MFA</CardTitle>
                <CardDescription>
                  Passwords, passkeys, recovery, email verification, and MFA are
                  managed by Clerk.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4">
                <Alert>
                  <ShieldCheck className="h-4 w-4" />
                  <AlertTitle>Add a backup sign-in method</AlertTitle>
                  <AlertDescription>
                    Email codes can be delayed by filters or outages. Add SMS,
                    an authenticator app, passkey, or trusted device if enabled
                    in the account portal so you are not dependent on one
                    delivery channel.
                  </AlertDescription>
                </Alert>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Button asChild variant="outline">
                    <a href="/account">
                      <LockKeyhole className="h-4 w-4" />
                      Change password
                    </a>
                  </Button>
                  <Button asChild variant="outline">
                    <a href="/account">
                      <ShieldCheck className="h-4 w-4" />
                      Manage MFA and passkeys
                    </a>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="privacy" className="mt-0">
            <Card>
              <CardHeader>
                <CardTitle>Privacy and data rights</CardTitle>
                <CardDescription>
                  Download account data or request account deletion with
                  clinical retention review.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-5">
                <Alert>
                  <FileText className="h-4 w-4" />
                  <AlertTitle>
                    Clinical records are retained by policy
                  </AlertTitle>
                  <AlertDescription>
                    Patient account deletion starts a retention review. Therapy
                    notes, billing records, consents, and audit logs generally
                    cannot be deleted on demand while legal, clinical, payer, or
                    state retention rules apply.
                  </AlertDescription>
                </Alert>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <Button
                    variant="outline"
                    disabled={exporting}
                    onClick={downloadData}
                  >
                    {exporting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4" />
                    )}
                    Download my data
                  </Button>
                  {!isStaff ? (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="destructive">
                          <Trash2 className="h-4 w-4" />
                          Delete my account
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>
                            Request account deletion?
                          </AlertDialogTitle>
                          <AlertDialogDescription>
                            This does not immediately delete clinical records.
                            The clinic must review retention, billing, audit,
                            and legal requirements before any limited deletion
                            can happen.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <Textarea
                          value={deleteNote}
                          onChange={(event) =>
                            setDeleteNote(event.target.value)
                          }
                          placeholder="Optional note for the privacy team"
                        />
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction onClick={requestDeletion}>
                            Submit review request
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  ) : null}
                </div>
                {settings.deletionStatus !== "not_requested" ? (
                  <Badge variant="outline" className="w-fit capitalize">
                    {settings.deletionStatus.replaceAll("_", " ")}
                  </Badge>
                ) : null}
              </CardContent>
            </Card>
          </TabsContent>

          {isStaff ? (
            <TabsContent value="license" className="mt-0">
              <Card>
                <CardHeader>
                  <CardTitle>License information</CardTitle>
                  <CardDescription>
                    Staff license details support credentialing, supervision,
                    and billing readiness.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-5">
                  <div className="grid gap-5 md:grid-cols-2">
                    <FormRow label="License type">
                      <Input
                        value={settings.licenseType}
                        onChange={(event) =>
                          setSettings({
                            ...settings,
                            licenseType: event.target.value,
                          })
                        }
                      />
                    </FormRow>
                    <FormRow label="License number">
                      <Input
                        value={settings.licenseNumber}
                        onChange={(event) =>
                          setSettings({
                            ...settings,
                            licenseNumber: event.target.value,
                          })
                        }
                      />
                    </FormRow>
                    <FormRow label="State">
                      <Input
                        value={settings.licenseState}
                        onChange={(event) =>
                          setSettings({
                            ...settings,
                            licenseState: event.target.value,
                          })
                        }
                      />
                    </FormRow>
                    <FormRow label="Expiration date">
                      <Input
                        type="date"
                        value={settings.licenseExpiresAt}
                        onChange={(event) =>
                          setSettings({
                            ...settings,
                            licenseExpiresAt: event.target.value,
                          })
                        }
                      />
                    </FormRow>
                    <FormRow label="NPI number">
                      <Input
                        value={settings.npiNumber}
                        onChange={(event) =>
                          setSettings({
                            ...settings,
                            npiNumber: event.target.value,
                          })
                        }
                      />
                    </FormRow>
                  </div>
                  <Button
                    className="w-fit"
                    disabled={saveState.loading}
                    onClick={() =>
                      savePatch(
                        {
                          licenseType: settings.licenseType,
                          licenseNumber: settings.licenseNumber,
                          licenseState: settings.licenseState,
                          licenseExpiresAt: settings.licenseExpiresAt,
                          npiNumber: settings.npiNumber,
                        },
                        "License information was updated.",
                      )
                    }
                  >
                    Save license info
                  </Button>
                </CardContent>
              </Card>
            </TabsContent>
          ) : null}
        </Tabs>
      </section>
    </main>
  );
}
