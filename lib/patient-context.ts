const patientContextCookieName = "teletherapy_active_patient";

export type PatientContextMode = "self" | "dependent";

export type PatientContextCookieValue = {
  activePatientId?: string;
  mode: PatientContextMode;
};

export function defaultPatientContextCookieValue(): PatientContextCookieValue {
  return {
    mode: "self",
  };
}

export function getPatientContextCookieName() {
  return patientContextCookieName;
}

export function normalizePatientContextCookieValue(
  value?: string,
): PatientContextCookieValue {
  if (!value) {
    return defaultPatientContextCookieValue();
  }

  try {
    const parsed = JSON.parse(value) as Partial<PatientContextCookieValue>;
    return {
      mode:
        parsed.mode === "dependent"
          ? "dependent"
          : defaultPatientContextCookieValue().mode,
      activePatientId:
        typeof parsed.activePatientId === "string" && parsed.activePatientId
          ? parsed.activePatientId
          : undefined,
    };
  } catch {
    return defaultPatientContextCookieValue();
  }
}

export function serializePatientContextCookieValue(
  value: PatientContextCookieValue,
) {
  return JSON.stringify({
    mode: value.mode,
    activePatientId: value.activePatientId,
  });
}
