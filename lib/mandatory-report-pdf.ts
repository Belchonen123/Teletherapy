import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

import type {
  MandatoryReportForm,
  MandatoryReportType,
} from "@/lib/mandatory-reporting";

function wrapText(text: string, maxChars = 92) {
  const words = (text ?? "").split(/\s+/).filter(Boolean);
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

function typeLabel(type: MandatoryReportType) {
  if (type === "child_abuse") return "Child Abuse / Neglect Report";
  if (type === "elder_abuse") return "Elder / Vulnerable Adult Abuse Report";
  return "Duty to Warn / Duty to Protect Documentation";
}

export async function buildMandatoryReportPdf(args: {
  state: string;
  reportType: MandatoryReportType;
  patientLabel: string;
  therapistLabel: string;
  initiatedAtIso: string;
  form: MandatoryReportForm;
  transcriptSnippets: string[];
  priorNoteRefs: string[];
}) {
  // Fax-friendly: plain fonts, high contrast, no background fills.
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  let page = pdf.addPage([612, 792]);
  const margin = 54;
  let y = 738;

  function ensureSpace(height: number) {
    if (y - height > 72) return;
    page = pdf.addPage([612, 792]);
    y = 738;
  }

  function drawHeader(text: string) {
    ensureSpace(28);
    page.drawText(text, {
      x: margin,
      y,
      size: 14,
      font: bold,
      color: rgb(0, 0, 0),
    });
    y -= 18;
  }

  function drawKV(label: string, value: string | undefined) {
    ensureSpace(22);
    page.drawText(label, {
      x: margin,
      y,
      size: 10,
      font: bold,
      color: rgb(0, 0, 0),
    });
    page.drawText(value?.trim() ? value.trim() : "—", {
      x: margin + 160,
      y,
      size: 10,
      font,
      color: rgb(0, 0, 0),
    });
    y -= 14;
  }

  function drawParagraph(label: string, value: string | undefined) {
    drawHeader(label);
    const lines = wrapText((value ?? "").trim() || "—", 96);
    ensureSpace(lines.length * 13 + 12);
    for (const line of lines) {
      page.drawText(line, {
        x: margin,
        y,
        size: 10,
        font,
        color: rgb(0, 0, 0),
      });
      y -= 13;
    }
    y -= 6;
  }

  page.drawText(typeLabel(args.reportType), {
    x: margin,
    y,
    size: 18,
    font: bold,
    color: rgb(0, 0, 0),
  });
  y -= 20;
  page.drawText(`State: ${args.state}`, {
    x: margin,
    y,
    size: 10,
    font,
    color: rgb(0, 0, 0),
  });
  y -= 14;
  page.drawText(`Initiated: ${args.initiatedAtIso}`, {
    x: margin,
    y,
    size: 10,
    font,
    color: rgb(0, 0, 0),
  });
  y -= 18;

  drawKV("Patient", args.patientLabel);
  drawKV("Reporting clinician", args.therapistLabel);

  y -= 6;

  drawKV("Incident date (ISO)", args.form.incidentDateIso);
  drawKV("Incident location", args.form.incidentLocation);

  drawParagraph("Basis for report", args.form.basis);
  drawParagraph("Actions taken", args.form.actionsTaken);

  if (args.reportType !== "duty_to_warn") {
    drawParagraph("Involved parties", args.form.involvedParties);
  } else {
    drawParagraph("Threatened person", args.form.threatenedPerson);
    drawParagraph("Threat details", args.form.threatDetails);
  }

  drawParagraph(
    "Context: transcript snippets",
    args.transcriptSnippets.join("\n• "),
  );
  drawParagraph(
    "Context: prior note references",
    args.priorNoteRefs.join("\n• "),
  );

  drawHeader("Reporter details");
  drawKV("Reporter name", args.form.reporterName);
  drawKV("Reporter phone", args.form.reporterPhone);
  drawKV("Facility", args.form.reporterFacility);

  return await pdf.save({ useObjectStreams: false });
}
