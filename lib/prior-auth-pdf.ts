import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export type PriorAuthPacketPdfArgs = {
  payerName: string;
  state: string;
  serviceTypes: string[];
  authorizedUnits: number | null;
  startDateIso: string | null;
  endDateIso: string | null;
  medicalNecessity: string;
  generatedAtUtcMs: number;
};

function wrapLines(text: string, maxLen: number) {
  const lines: string[] = [];
  const raw = (text ?? "").replace(/\r\n/g, "\n").split("\n");
  for (const paragraph of raw) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let cur = "";
    for (const w of words) {
      if (!cur) {
        cur = w;
        continue;
      }
      if ((cur + " " + w).length <= maxLen) {
        cur += " " + w;
      } else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
  }
  return lines;
}

export async function buildPriorAuthPacketPdf(args: PriorAuthPacketPdfArgs) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]); // US Letter

  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const margin = 48;
  let y = 792 - margin;

  const title = "Prior Authorization Request Packet (Draft)";
  page.drawText(title, {
    x: margin,
    y,
    size: 16,
    font: fontBold,
    color: rgb(0.05, 0.1, 0.15),
  });
  y -= 24;

  const meta = [
    `Payer: ${args.payerName}`,
    `State: ${args.state}`,
    `Service types: ${args.serviceTypes.join(", ") || "n/a"}`,
    `Units requested: ${typeof args.authorizedUnits === "number" ? String(args.authorizedUnits) : "n/a"}`,
    `Date range: ${args.startDateIso ?? "n/a"} - ${args.endDateIso ?? "n/a"}`,
    `Generated: ${new Date(args.generatedAtUtcMs).toISOString()}`,
  ];
  for (const line of meta) {
    page.drawText(line, {
      x: margin,
      y,
      size: 10,
      font,
      color: rgb(0.25, 0.3, 0.35),
    });
    y -= 14;
  }

  y -= 10;
  page.drawLine({
    start: { x: margin, y },
    end: { x: 612 - margin, y },
    thickness: 1,
    color: rgb(0.85, 0.87, 0.9),
  });
  y -= 18;

  page.drawText("Medical Necessity Narrative (Clinician review required)", {
    x: margin,
    y,
    size: 12,
    font: fontBold,
    color: rgb(0.05, 0.1, 0.15),
  });
  y -= 18;

  const lines = wrapLines(args.medicalNecessity, 95);
  for (const line of lines) {
    if (y < margin + 24) {
      // new page
      y = 792 - margin;
      doc.addPage([612, 792]);
      // NOTE: keep it simple; packets are short and this is a placeholder generator.
      // If multi-page packets are needed later, we can render headers/footers properly.
      break;
    }
    page.drawText(line, {
      x: margin,
      y,
      size: 10,
      font,
      color: rgb(0.1, 0.12, 0.14),
    });
    y -= 13;
  }

  return await doc.save();
}
