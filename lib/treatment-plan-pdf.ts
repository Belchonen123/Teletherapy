import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

function wrapText(text: string, maxChars = 88) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    if (`${current} ${word}`.trim().length > maxChars) {
      if (current) lines.push(current);
      current = word;
    } else {
      current = `${current} ${word}`.trim();
    }
  }

  if (current) lines.push(current);
  return lines;
}

export async function buildTreatmentPlanPdf(args: {
  title: string;
  versionLabel: string;
  patientLabel: string;
  therapistLabel: string;
  effectiveAtIso: string;
  nextReviewDueIso?: string;
  summary?: string;
  diagnoses?: string[];
  goals: Array<{
    title: string;
    measure?: string;
    baseline?: string;
    target?: string;
    targetDateIso?: string;
    modalities?: string[];
    frequency?: string;
  }>;
  signedName: string;
  signedAtIso: string;
  ipAddress: string;
  signatureDataUrl?: string;
}) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const signature =
    args.signatureDataUrl &&
    args.signatureDataUrl.startsWith("data:image/png;base64,")
      ? await pdf.embedPng(
          Buffer.from(
            args.signatureDataUrl.replace("data:image/png;base64,", ""),
            "base64",
          ),
        )
      : null;

  let page = pdf.addPage([612, 792]);
  const margin = 54;
  let y = 738;

  function ensureSpace(height: number) {
    if (y - height > 72) return;
    page = pdf.addPage([612, 792]);
    y = 738;
  }

  page.drawText(args.title, {
    x: margin,
    y,
    size: 18,
    font: bold,
    color: rgb(0.1, 0.22, 0.28),
  });
  y -= 22;
  page.drawText(`Version: ${args.versionLabel}`, {
    x: margin,
    y,
    size: 9,
    font,
    color: rgb(0.35, 0.45, 0.48),
  });
  y -= 14;
  page.drawText(`Effective: ${args.effectiveAtIso}`, {
    x: margin,
    y,
    size: 9,
    font,
    color: rgb(0.35, 0.45, 0.48),
  });
  y -= 14;
  if (args.nextReviewDueIso) {
    page.drawText(`Next review due: ${args.nextReviewDueIso}`, {
      x: margin,
      y,
      size: 9,
      font,
      color: rgb(0.35, 0.45, 0.48),
    });
    y -= 14;
  }
  y -= 6;

  const header = [
    `Patient: ${args.patientLabel}`,
    `Therapist: ${args.therapistLabel}`,
  ];
  for (const line of header) {
    page.drawText(line, {
      x: margin,
      y,
      size: 10,
      font,
      color: rgb(0.12, 0.16, 0.18),
    });
    y -= 14;
  }

  if (args.diagnoses?.length) {
    y -= 6;
    page.drawText(`Diagnoses: ${args.diagnoses.join(", ")}`, {
      x: margin,
      y,
      size: 10,
      font,
      color: rgb(0.12, 0.16, 0.18),
    });
    y -= 18;
  } else {
    y -= 10;
  }

  if (args.summary?.trim()) {
    ensureSpace(60);
    page.drawText("Plan summary", {
      x: margin,
      y,
      size: 12,
      font: bold,
      color: rgb(0.1, 0.22, 0.28),
    });
    y -= 18;
    for (const line of wrapText(args.summary.trim(), 92)) {
      page.drawText(line, {
        x: margin,
        y,
        size: 10.5,
        font,
        color: rgb(0.12, 0.16, 0.18),
      });
      y -= 14;
    }
    y -= 12;
  }

  ensureSpace(40);
  page.drawText("Goals and interventions", {
    x: margin,
    y,
    size: 12,
    font: bold,
    color: rgb(0.1, 0.22, 0.28),
  });
  y -= 18;

  args.goals.forEach((goal, index) => {
    const lines: string[] = [];
    lines.push(`${index + 1}. ${goal.title}`);
    if (goal.measure) lines.push(`Measure: ${goal.measure}`);
    if (goal.baseline) lines.push(`Baseline: ${goal.baseline}`);
    if (goal.target) lines.push(`Target: ${goal.target}`);
    if (goal.targetDateIso) lines.push(`Target date: ${goal.targetDateIso}`);
    if (goal.modalities?.length)
      lines.push(`Modalities: ${goal.modalities.join(", ")}`);
    if (goal.frequency) lines.push(`Cadence: ${goal.frequency}`);

    const expanded = lines.flatMap((l) => wrapText(l, 96));
    ensureSpace(expanded.length * 14 + 18);
    for (const line of expanded) {
      page.drawText(line, {
        x: margin,
        y,
        size: 10.25,
        font,
        color: rgb(0.12, 0.16, 0.18),
      });
      y -= 14;
    }
    y -= 10;
  });

  ensureSpace(170);
  page.drawText("Patient acknowledgment", {
    x: margin,
    y,
    size: 13,
    font: bold,
    color: rgb(0.1, 0.22, 0.28),
  });
  y -= 16;
  const ack = [
    "I acknowledge that I reviewed this treatment plan and understand the goals, target dates, and interventions.",
    "I understand I can ask questions and request updates as my needs change.",
  ];
  for (const para of ack) {
    const wrapped = wrapText(para, 96);
    ensureSpace(wrapped.length * 14 + 12);
    for (const line of wrapped) {
      page.drawText(line, {
        x: margin,
        y,
        size: 10.25,
        font,
        color: rgb(0.12, 0.16, 0.18),
      });
      y -= 14;
    }
    y -= 8;
  }

  y -= 52;
  if (signature) {
    page.drawImage(signature, {
      x: margin,
      y,
      width: 220,
      height: 64,
    });
    y -= 22;
  } else {
    page.drawText("Signature: ________________________________", {
      x: margin,
      y: y + 26,
      size: 10.25,
      font,
      color: rgb(0.12, 0.16, 0.18),
    });
    y -= 18;
  }

  const attestation = [
    `Signed by: ${args.signedName}`,
    `Signed at: ${args.signedAtIso}`,
    `IP address: ${args.ipAddress}`,
  ];
  for (const line of attestation) {
    page.drawText(line, {
      x: margin,
      y,
      size: 10,
      font,
      color: rgb(0.12, 0.16, 0.18),
    });
    y -= 15;
  }

  return await pdf.save({ useObjectStreams: false });
}
