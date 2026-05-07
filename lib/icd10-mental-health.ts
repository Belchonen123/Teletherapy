export type Icd10Entry = { code: string; title: string; tags: string[] };

// Minimal starter set focused on common behavioral health diagnoses.
// This list is intentionally small and can be expanded/imported later.
export const ICD10_MH: Icd10Entry[] = [
  {
    code: "F32.0",
    title: "Major depressive disorder, single episode, mild",
    tags: ["depression", "mdd"],
  },
  {
    code: "F32.1",
    title: "Major depressive disorder, single episode, moderate",
    tags: ["depression", "mdd"],
  },
  {
    code: "F32.2",
    title:
      "Major depressive disorder, single episode, severe without psychotic features",
    tags: ["depression", "mdd"],
  },
  {
    code: "F33.0",
    title: "Major depressive disorder, recurrent, mild",
    tags: ["depression", "mdd"],
  },
  {
    code: "F33.1",
    title: "Major depressive disorder, recurrent, moderate",
    tags: ["depression", "mdd"],
  },
  {
    code: "F33.2",
    title:
      "Major depressive disorder, recurrent, severe without psychotic features",
    tags: ["depression", "mdd"],
  },
  {
    code: "F41.1",
    title: "Generalized anxiety disorder",
    tags: ["anxiety", "gad"],
  },
  {
    code: "F41.0",
    title: "Panic disorder [episodic paroxysmal anxiety]",
    tags: ["anxiety", "panic"],
  },
  {
    code: "F40.10",
    title: "Social phobia, unspecified",
    tags: ["anxiety", "social anxiety"],
  },
  {
    code: "F43.10",
    title: "Post-traumatic stress disorder, unspecified",
    tags: ["ptsd", "trauma"],
  },
  {
    code: "F43.12",
    title: "Post-traumatic stress disorder, chronic",
    tags: ["ptsd", "trauma"],
  },
  {
    code: "F43.21",
    title: "Adjustment disorder with depressed mood",
    tags: ["adjustment", "depression"],
  },
  {
    code: "F43.22",
    title: "Adjustment disorder with anxiety",
    tags: ["adjustment", "anxiety"],
  },
  {
    code: "F43.23",
    title: "Adjustment disorder with mixed anxiety and depressed mood",
    tags: ["adjustment", "anxiety", "depression"],
  },
  {
    code: "F90.0",
    title:
      "Attention-deficit hyperactivity disorder, predominantly inattentive type",
    tags: ["adhd"],
  },
  {
    code: "F90.2",
    title: "Attention-deficit hyperactivity disorder, combined type",
    tags: ["adhd"],
  },
  { code: "F50.81", title: "Binge eating disorder", tags: ["eating disorder"] },
  {
    code: "F42.2",
    title: "Mixed obsessional thoughts and acts",
    tags: ["ocd"],
  },
  {
    code: "F60.3",
    title: "Borderline personality disorder",
    tags: ["personality"],
  },
  {
    code: "F10.20",
    title: "Alcohol dependence, uncomplicated",
    tags: ["substance", "alcohol"],
  },
  {
    code: "F11.20",
    title: "Opioid dependence, uncomplicated",
    tags: ["substance", "opioid"],
  },
  {
    code: "Z63.0",
    title: "Problems in relationship with spouse or partner",
    tags: ["psychosocial"],
  },
  {
    code: "Z60.0",
    title: "Problems of adjustment to life-cycle transitions",
    tags: ["psychosocial"],
  },
  { code: "Z59.0", title: "Homelessness", tags: ["social determinants"] },
  {
    code: "Z56.0",
    title: "Unemployment, unspecified",
    tags: ["social determinants"],
  },
];

export function searchIcd10Mh(q: string, limit = 30): Icd10Entry[] {
  const term = q.trim().toLowerCase();
  if (!term) return ICD10_MH.slice(0, limit);
  const scored = ICD10_MH.map((e) => {
    const hay = `${e.code} ${e.title} ${e.tags.join(" ")}`.toLowerCase();
    let score = 0;
    if (hay.includes(term)) score += 5;
    if (e.code.toLowerCase().startsWith(term)) score += 6;
    if (e.title.toLowerCase().startsWith(term)) score += 3;
    for (const t of e.tags) {
      if (t.includes(term)) score += 2;
    }
    return { e, score };
  })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.e);
}
