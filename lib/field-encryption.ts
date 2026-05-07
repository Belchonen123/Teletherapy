import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "crypto";

const algorithm = "aes-256-gcm";

function getKey() {
  const configured = process.env.APP_ENCRYPTION_KEY;

  if (configured) {
    return createHash("sha256").update(configured).digest();
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("APP_ENCRYPTION_KEY is required in production.");
  }

  return createHash("sha256")
    .update("teletherapy-local-development-field-encryption-key")
    .digest();
}

export function encryptField(value: string | undefined) {
  if (!value) {
    return undefined;
  }

  const iv = randomBytes(12);
  const cipher = createCipheriv(algorithm, getKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return [
    iv.toString("base64"),
    tag.toString("base64"),
    ciphertext.toString("base64"),
  ].join(".");
}

export function decryptField(value: string | undefined) {
  if (!value) {
    return undefined;
  }

  const [ivText, tagText, ciphertextText] = value.split(".");

  if (!ivText || !tagText || !ciphertextText) {
    return undefined;
  }

  const decipher = createDecipheriv(
    algorithm,
    getKey(),
    Buffer.from(ivText, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tagText, "base64"));

  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextText, "base64")),
    decipher.final(),
  ]).toString("utf8");
}
