import { Filter, PlusCircle, Search, User } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { seedTherapistDirectoryData } from "@/app/actions/therapists";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

function toArray(value?: string | string[]) {
  if (!value) {
    return [];
  }

  const values = Array.isArray(value) ? value : [value];
  return values
    .flatMap((entry) => entry.split(","))
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function parseSearchParams(
  searchParams: Record<string, string | string[] | undefined>,
) {
  return {
    searchText:
      searchParams.q && !Array.isArray(searchParams.q) ? searchParams.q : "",
    specialties: toArray(searchParams.specialty as string | string[]),
    languages: toArray(searchParams.language as string | string[]),
    acceptedInsurance: toArray(searchParams.insurance as string | string[]),
    gender:
      searchParams.gender && !Array.isArray(searchParams.gender)
        ? searchParams.gender
        : "",
    availability:
      searchParams.availability && !Array.isArray(searchParams.availability)
        ? searchParams.availability
        : "",
    seed: toArray(searchParams.seed as string | string[]).includes("true"),
  };
}

export default async function FindCarePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { role } = await requireRole([
    "patient",
    "therapist",
    "supervisor",
    "admin",
  ]);

  if (role === "therapist" || role === "supervisor") {
    redirect("/staff/therapists");
  }

  const filters = parseSearchParams(await searchParams);
  const convex = getConvexServerClient();

  const [filterValues, therapists] = await Promise.all([
    convex.query(api.therapists.directoryFilterValues, { status: "active" }),
    convex.query(api.therapists.listForDirectory, {
      searchText: filters.searchText || undefined,
      specialties: filters.specialties,
      languages: filters.languages,
      acceptedInsurance: filters.acceptedInsurance,
      gender: filters.gender || undefined,
      availability: filters.availability || undefined,
      limit: 50,
    }),
  ]);

  const showSeedButton = role === "admin" && therapists.length === 0;

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto flex max-w-7xl flex-col gap-6">
        <div>
          <p className="inline-flex items-center gap-2 text-sm text-muted-foreground">
            <Filter className="size-4" aria-hidden="true" />
            Therapist directory
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
            Find a therapist who fits your needs
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
            Search by specialty, language, insurance, gender preference, and
            availability. Every profile includes professional fields for safer
            patient matching.
          </p>
        </div>

        <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
          <aside className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Filters</CardTitle>
                <CardDescription>Narrow your ideal match.</CardDescription>
              </CardHeader>
              <CardContent>
                <form method="get" className="grid gap-4">
                  <label className="grid gap-1 text-sm">
                    <span className="font-medium">
                      Search name, specialty, bio
                    </span>
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <input
                        name="q"
                        defaultValue={filters.searchText}
                        placeholder="Try anxiety, CBT, trauma..."
                        className="h-11 w-full rounded-md border border-input bg-background px-3 py-2 pl-9 text-sm"
                      />
                    </div>
                  </label>

                  <label className="grid gap-2 text-sm">
                    <span className="font-medium">Gender</span>
                    <select
                      name="gender"
                      defaultValue={filters.gender}
                      className="h-11 rounded-md border border-input bg-background px-3 text-sm capitalize"
                    >
                      <option value="">Any</option>
                      {filterValues.genders.map((gender) => (
                        <option key={gender} value={gender}>
                          {gender}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="grid gap-2 text-sm">
                    <span className="font-medium">Availability</span>
                    <select
                      name="availability"
                      defaultValue={filters.availability}
                      className="h-11 rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="">Any</option>
                      {filterValues.availabilityModes.map((mode) => (
                        <option key={mode} value={mode}>
                          {mode}
                        </option>
                      ))}
                    </select>
                  </label>

                  <fieldset className="grid gap-2">
                    <legend className="text-sm font-medium">Specialty</legend>
                    <div className="grid max-h-40 gap-2 overflow-auto pr-1">
                      {filterValues.specialties.map((specialty) => (
                        <label
                          key={specialty}
                          className="flex items-center gap-2 text-sm"
                        >
                          <input
                            type="checkbox"
                            name="specialty"
                            value={specialty}
                            defaultChecked={filters.specialties.includes(
                              specialty,
                            )}
                          />
                          {specialty}
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  <fieldset className="grid gap-2">
                    <legend className="text-sm font-medium">Language</legend>
                    <div className="grid max-h-40 gap-2 overflow-auto pr-1">
                      {filterValues.languages.map((language) => (
                        <label
                          key={language}
                          className="flex items-center gap-2 text-sm"
                        >
                          <input
                            type="checkbox"
                            name="language"
                            value={language}
                            defaultChecked={filters.languages.includes(
                              language,
                            )}
                          />
                          {language}
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  <fieldset className="grid gap-2">
                    <legend className="text-sm font-medium">Insurance</legend>
                    <div className="grid max-h-40 gap-2 overflow-auto pr-1">
                      {filterValues.acceptedInsurance.map((insurance) => (
                        <label
                          key={insurance}
                          className="flex items-center gap-2 text-sm"
                        >
                          <input
                            type="checkbox"
                            name="insurance"
                            value={insurance}
                            defaultChecked={filters.acceptedInsurance.includes(
                              insurance,
                            )}
                          />
                          {insurance}
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button type="submit" className="sm:col-span-1">
                      Apply filters
                    </Button>
                    <Button asChild variant="outline">
                      <Link href="/patient/find-care">Reset</Link>
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            {showSeedButton ? (
              <form action={seedTherapistDirectoryData}>
                <Button type="submit" className="w-full">
                  <PlusCircle className="mr-2 size-4" aria-hidden="true" />
                  Seed sample therapist directory
                </Button>
              </form>
            ) : null}
          </aside>

          <section className="space-y-4">
            {therapists.length ? (
              <div className="grid gap-4 sm:grid-cols-2">
                {therapists.map((therapist) => (
                  <Card key={therapist._id} className="overflow-hidden">
                    <CardContent className="grid gap-4 p-4">
                      <div className="flex items-start gap-4">
                        {therapist.photoUrl ? (
                          <Image
                            width={88}
                            height={88}
                            src={therapist.photoUrl}
                            alt={`Profile photo of ${therapist.displayName}`}
                            className="h-22 w-22 shrink-0 rounded-md object-cover"
                          />
                        ) : (
                          <div className="flex h-22 w-22 shrink-0 items-center justify-center rounded-md border border-dashed border-border bg-muted text-muted-foreground">
                            <User className="size-6" aria-hidden="true" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <h2 className="text-lg font-semibold">
                            {therapist.displayName}
                          </h2>
                          <div className="mt-2 flex flex-wrap gap-1">
                            {therapist.specialties
                              .slice(0, 3)
                              .map((specialty) => (
                                <Badge key={specialty} variant="secondary">
                                  {specialty}
                                </Badge>
                              ))}
                          </div>
                          <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">
                            {therapist.shortBio || therapist.bio}
                          </p>
                        </div>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-3 text-sm">
                        <div>
                          <p className="text-muted-foreground">Mode</p>
                          <p>{therapist.availabilityMode || "Flexible"}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">New intake</p>
                          <p>
                            {therapist.acceptingNewPatients
                              ? "Open"
                              : "Not open"}
                          </p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">
                            Pending review
                          </p>
                          <p className="capitalize">
                            {therapist.pendingBioStatus}
                          </p>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <Button variant="outline" asChild className="w-full">
                          <Link href={`/patient/find-care/${therapist._id}`}>
                            View profile
                          </Link>
                        </Button>
                        <Button asChild className="w-full">
                          <Link href={`/patient/book/${therapist._id}`}>
                            Book with this therapist
                          </Link>
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : (
              <Card>
                <CardHeader>
                  <CardTitle>No therapists found</CardTitle>
                  <CardDescription>
                    Try a broader search or remove one of the filters.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground">
                    If you are testing this page first, ask an admin to seed
                    sample therapists.
                  </p>
                  {showSeedButton ? (
                    <form action={seedTherapistDirectoryData}>
                      <Button type="submit" className="mt-4">
                        Seed sample therapists
                      </Button>
                    </form>
                  ) : null}
                </CardContent>
              </Card>
            )}
          </section>
        </div>
      </section>
    </main>
  );
}
