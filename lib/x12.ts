// Minimal ANSI X12 builder utilities.
// This is a placeholder generator for dev/test flows; production will require full 5010 validation.

export type X12Options = {
  elementSeparator?: string; // default "*"
  segmentTerminator?: string; // default "~"
  subElementSeparator?: string; // default ":"
};

export function x12Seg(
  tag: string,
  elements: Array<string | number | null | undefined>,
  opts?: X12Options,
) {
  const elSep = opts?.elementSeparator ?? "*";
  const segTerm = opts?.segmentTerminator ?? "~";
  const cleaned = elements.map((e) =>
    e === null || e === undefined ? "" : String(e),
  );
  return `${tag}${elSep}${cleaned.join(elSep)}${segTerm}`;
}

export function x12NowYYMMDD() {
  const d = new Date();
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yy}${mm}${dd}`;
}

export function x12NowHHMM() {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}${mm}`;
}
