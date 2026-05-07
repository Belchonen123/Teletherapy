import { auth } from "@clerk/nextjs/server";
import JSZip from "jszip";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";

export const runtime = "nodejs";

async function fetchBytes(url: string) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error("Download failed.");
  return new Uint8Array(await resp.arrayBuffer());
}

export async function GET(req: Request) {
  const { userId } = await auth();
  if (!userId) return new Response("Unauthorized", { status: 401 });

  const url = new URL(req.url);
  const token = url.searchParams.get("token");
  if (!token) return new Response("Missing token", { status: 400 });

  const convex = getConvexServerClient();
  const packet = await convex.query(
    api.credentialing.getPacketByTokenForActor,
    { actorClerkUserId: userId, token },
  );
  if (!packet) return new Response("Not found", { status: 404 });

  const therapist = await convex.query(api.therapists.getByIdInternal, {
    therapistId: packet.therapistId as Id<"therapists">,
  });
  if (!therapist) return new Response("Not found", { status: 404 });

  // Pull latest profile docs.
  const profileRows = await convex.query(
    api.credentialing.internalGetProfileForPacket,
    { actorClerkUserId: userId, therapistId: packet.therapistId },
  );
  const profile = profileRows;

  const docIds: Array<{ label: string; id: Id<"fileAssets"> | null }> = [
    { label: "CV", id: profile?.cvFileAssetId ?? null },
    { label: "License", id: profile?.licenseFileAssetId ?? null },
    { label: "Malpractice", id: profile?.malpracticeFileAssetId ?? null },
    { label: "W-9", id: profile?.w9FileAssetId ?? null },
  ];

  const zip = new JSZip();
  const meta = [
    `Provider: ${therapist.displayName}`,
    `Email: ${therapist.email}`,
    therapist.npiNumber ? `NPI: ${therapist.npiNumber}` : "NPI: (missing)",
    therapist.taxonomyCode
      ? `Taxonomy: ${therapist.taxonomyCode}`
      : "Taxonomy: (missing)",
    "",
    `Generated: ${new Date().toISOString()}`,
  ].join("\n");
  zip.file("README.txt", meta);

  for (const doc of docIds) {
    if (!doc.id) continue;
    const asset = await convex.query(
      api.credentialing.internalGetFileAssetForPacket,
      { actorClerkUserId: userId, fileAssetId: doc.id },
    );
    if (!asset?.storageId) continue;
    const fileUrl = await convex.query(api.files.getFileUrl, {
      storageId: asset.storageId,
    });
    if (!fileUrl) continue;
    const bytes = await fetchBytes(fileUrl);
    const ext = asset.contentType?.includes("pdf")
      ? "pdf"
      : asset.contentType?.includes("png")
        ? "png"
        : asset.contentType?.includes("jpeg")
          ? "jpg"
          : "bin";
    zip.file(`${doc.label}.${ext}`, bytes);
  }

  const out = await zip.generateAsync({ type: "uint8array" });
  const filenameSafe =
    therapist.displayName.replaceAll(/[^a-zA-Z0-9-_]+/g, "_").slice(0, 60) ||
    "provider";

  return new Response(Buffer.from(out), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filenameSafe}_credentialing_packet.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
