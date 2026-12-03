function pad(value: string | number, length: number) {
  return String(value).replace(/\D/g, "").slice(-length).padStart(length, "0");
}

export function createClaimControlNumber(seed = Date.now()) {
  return pad(seed, 9);
}

export function createBatchControlNumber(seed = Date.now()) {
  return `BATCH-${pad(seed, 9)}`;
}

export function normalizeX12ControlNumber(
  value: string | number | undefined,
  length: number,
) {
  return value === undefined ? pad(Date.now(), length) : pad(value, length);
}
