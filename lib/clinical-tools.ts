export type ToolItem = {
  id: string;
  title: string;
  tags: string[];
  body: string;
};

export const DSM5TR_SNIPPETS: ToolItem[] = [
  {
    id: "dsm.mdd.criteria",
    title: "MDD (Major Depressive Disorder) criteria (quick ref)",
    tags: ["dsm", "depression", "mdd"],
    body:
      "Quick reference only. Confirm full DSM-5-TR criteria + differential diagnosis. Key elements: >=5 symptoms in same 2-week period; at least depressed mood or anhedonia; clinically significant distress/impairment; not attributable to substances/medical; not better explained by other disorders; no manic/hypomanic episode.",
  },
  {
    id: "dsm.gad.criteria",
    title: "GAD (Generalized Anxiety Disorder) criteria (quick ref)",
    tags: ["dsm", "anxiety", "gad"],
    body:
      "Quick reference only. Excessive anxiety/worry more days than not for >=6 months; difficult to control; associated symptoms (restlessness, fatigue, concentration, irritability, muscle tension, sleep disturbance); distress/impairment; not attributable to substances/medical; not better explained by another mental disorder.",
  },
  {
    id: "dsm.ptsd.criteria",
    title: "PTSD criteria (quick ref)",
    tags: ["dsm", "trauma", "ptsd"],
    body:
      "Quick reference only. Trauma exposure + intrusion + avoidance + negative alterations in cognitions/mood + alterations in arousal/reactivity; duration >1 month; distress/impairment; not attributable to substances/medical.",
  },
];

export const INTERVENTIONS: ToolItem[] = [
  {
    id: "cbt.thought_record",
    title: "CBT: Thought record (fast structure)",
    tags: ["cbt", "worksheet", "cognitive"],
    body:
      "Situation → Automatic thoughts → Emotions (0-100) → Evidence for/against → Alternative thought → Re-rate emotions. Use concrete examples and keep it collaborative.",
  },
  {
    id: "dbt.tipp",
    title: "DBT: TIPP skills (distress tolerance)",
    tags: ["dbt", "crisis", "distress"],
    body:
      "Temperature (cold water), Intense exercise, Paced breathing, Paired muscle relaxation. Brief coaching + safety check if self-harm risk is present.",
  },
  {
    id: "emdr.container",
    title: "EMDR: Container exercise (stabilization)",
    tags: ["emdr", "stabilization", "grounding"],
    body:
      "Guide the patient to imagine a secure container for distressing material, place it there temporarily, and return to present safety cues. Screen for dissociation and titrate.",
  },
];

export const CRISIS_CHECKLIST: ToolItem[] = [
  {
    id: "crisis.suicidality",
    title: "Crisis protocol: suicidality quick checklist",
    tags: ["crisis", "cssrs", "safety"],
    body:
      "1) Ask directly about suicidal thoughts. 2) If present: plan/intent/means, timeline. 3) Identify protective factors. 4) Collaborate on safety steps (remove means, support person). 5) Provide 988 + local resources. 6) Document. 7) Escalate per policy if imminent risk.",
  },
  {
    id: "crisis.homicidality",
    title: "Crisis protocol: harm to others",
    tags: ["crisis", "safety"],
    body:
      "Assess intent, plan, access to means, identifiable target, immediacy. Follow mandatory reporting / duty-to-warn rules per jurisdiction and policy. Document actions taken.",
  },
];

export type Worksheet = {
  id: string;
  title: string;
  tags: string[];
  shareText: string;
};

export const WORKSHEETS: Worksheet[] = [
  {
    id: "ws.thought_record",
    title: "Thought record (CBT)",
    tags: ["cbt", "depression", "anxiety"],
    shareText:
      "CBT Thought Record: Situation → Thoughts → Feelings → Evidence For/Against → Alternative Thought → Re-rate Feelings. If you want, we can fill one out together now.",
  },
  {
    id: "ws.behavioral_activation",
    title: "Behavioral activation (values + activities)",
    tags: ["cbt", "depression"],
    shareText:
      "Behavioral Activation: Pick 1 small activity aligned with a value, schedule it, and track mood before/after. Small steps count.",
  },
  {
    id: "ws.dbt_distress",
    title: "DBT distress tolerance (TIPP)",
    tags: ["dbt", "crisis"],
    shareText:
      "DBT TIPP: Temperature (cold water), Intense exercise, Paced breathing, Paired muscle relaxation. We can try one together.",
  },
];

