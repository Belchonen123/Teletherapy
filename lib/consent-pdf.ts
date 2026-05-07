import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

function wrapText(text: string, maxChars = 88) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    if (`${current} ${word}`.trim().length > maxChars) {
      lines.push(current);
      current = word;
    } else {
      current = `${current} ${word}`.trim();
    }
  }

  if (current) {
    lines.push(current);
  }

  return lines;
}

export async function buildConsentPdf(args: {
  title: string;
  version: string;
  body: string[];
  signedName: string;
  signedAt: Date;
  ipAddress: string;
  signatureDataUrl: string;
}) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const signatureBytes = Buffer.from(
    args.signatureDataUrl.replace("data:image/png;base64,", ""),
    "base64",
  );
  const signature = await pdf.embedPng(signatureBytes);
  let page = pdf.addPage([612, 792]);
  const margin = 54;
  let y = 738;

  function ensureSpace(height: number) {
    if (y - height > 72) {
      return;
    }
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
  y -= 24;
  page.drawText(`Version: ${args.version}`, {
    x: margin,
    y,
    size: 9,
    font,
    color: rgb(0.35, 0.45, 0.48),
  });
  y -= 28;

  for (const paragraph of args.body) {
    const lines = wrapText(paragraph);
    ensureSpace(lines.length * 14 + 16);
    for (const line of lines) {
      page.drawText(line, {
        x: margin,
        y,
        size: 10.5,
        font,
        color: rgb(0.12, 0.16, 0.18),
      });
      y -= 14;
    }
    y -= 10;
  }

  ensureSpace(160);
  y -= 8;
  page.drawText("Electronic signature", {
    x: margin,
    y,
    size: 13,
    font: bold,
    color: rgb(0.1, 0.22, 0.28),
  });
  y -= 78;
  page.drawImage(signature, {
    x: margin,
    y,
    width: 220,
    height: 64,
  });
  y -= 22;

  const attestation = [
    `Signed by: ${args.signedName}`,
    `Signed at: ${args.signedAt.toISOString()}`,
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
