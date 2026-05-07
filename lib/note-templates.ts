export type NoteTemplateType = "soap" | "dap" | "birp";

export type SoapFields = {
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
};

export type DapFields = {
  data: string;
  assessment: string;
  plan: string;
};

export type BirpFields = {
  behavior: string;
  intervention: string;
  response: string;
  plan: string;
};

export function emptyFields(
  template: NoteTemplateType,
): Record<string, string> {
  if (template === "soap") {
    const f: SoapFields = {
      subjective: "",
      objective: "",
      assessment: "",
      plan: "",
    };
    return f;
  }
  if (template === "dap") {
    const f: DapFields = { data: "", assessment: "", plan: "" };
    return f;
  }
  const f: BirpFields = {
    behavior: "",
    intervention: "",
    response: "",
    plan: "",
  };
  return f;
}

export function templateLabel(t: NoteTemplateType) {
  if (t === "soap") return "SOAP";
  if (t === "dap") return "DAP";
  return "BIRP";
}

export function sectionLabel(key: string) {
  const map: Record<string, string> = {
    subjective: "Subjective",
    objective: "Objective",
    assessment: "Assessment",
    plan: "Plan",
    data: "Data",
    behavior: "Behavior",
    intervention: "Intervention",
    response: "Response",
  };
  return map[key] ?? key;
}
