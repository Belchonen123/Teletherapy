import { ConvexError, v } from "convex/values";
import { action, type ActionCtx } from "./_generated/server";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

type SessionInternal = {
  dailyRoomName: string | null;
  dailyRoomUrl: string | null;
} | null;

type RoomInfo = { roomName: string; roomUrl: string };

function requireDailyKey() {
  const rawKey = process.env.DAILY_CO_API_KEY ?? process.env.DAILY_API_KEY;
  const key = rawKey?.trim().replace(/^["']|["']$/g, "");
  if (!key) {
    throw new ConvexError("Missing DAILY_CO_API_KEY.");
  }
  if (/[\r\n]/.test(key)) {
    throw new ConvexError("DAILY_CO_API_KEY contains an invalid newline.");
  }
  return key;
}

async function dailyFetch(
  path: string,
  init: RequestInit = {},
): Promise<unknown> {
  const key = requireDailyKey();
  const resp = await fetch(`https://api.daily.co/v1${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const json = await resp.json().catch(() => null);
  if (!resp.ok) {
    const msg =
      (json && (json.error ?? json.message)) ||
      `Daily API error (${resp.status})`;
    throw new ConvexError(msg);
  }
  return json;
}

function roomNameForSession(sessionId: Id<"sessions">) {
  return `teletherapy_${String(sessionId)}`;
}

async function ensureRoom(
  ctx: ActionCtx,
  sessionId: Id<"sessions">,
): Promise<RoomInfo> {
  const current = (await ctx.runQuery(api.video.getSessionInternal, {
    sessionId,
  })) as SessionInternal;
  if (!current) throw new ConvexError("Session not found.");
  if (current.dailyRoomName && current.dailyRoomUrl) {
    return { roomName: current.dailyRoomName, roomUrl: current.dailyRoomUrl };
  }

  const name = roomNameForSession(sessionId);
  const created = (await dailyFetch("/rooms", {
    method: "POST",
    body: JSON.stringify({
      name,
      properties: {
        exp: Math.floor((Date.now() + 6 * 60 * 60 * 1000) / 1000), // 6h
        eject_at_room_exp: true,
        enable_recording: "cloud",
        max_participants: 2,
      },
    }),
  })) as { url?: unknown };

  const roomUrl = typeof created.url === "string" ? created.url : null;
  if (!roomUrl) throw new ConvexError("Daily room did not return a URL.");
  await ctx.runMutation(api.video.saveDailyRoom, {
    sessionId,
    roomName: name,
    roomUrl,
  });
  return { roomName: name, roomUrl };
}

export const ensureDailyRoom = action({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, args): Promise<RoomInfo> => {
    return await ensureRoom(ctx, args.sessionId);
  },
});

export const issueMeetingToken = action({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    devRole: v.optional(
      v.union(
        v.literal("patient"),
        v.literal("therapist"),
        v.literal("supervisor"),
        v.literal("admin"),
      ),
    ),
  },
  handler: async (ctx, args): Promise<{ roomUrl: string; token: string }> => {
    const actor = await ctx.runQuery(api.video.sessionForToken, {
      actorClerkUserId: args.actorClerkUserId,
      sessionId: args.sessionId,
      devRole: args.devRole,
    });
    if (!actor) throw new ConvexError("Not authorized.");
    if (!actor.canJoin) throw new ConvexError("Consent required.");

    const { roomName, roomUrl } = await ensureRoom(ctx, args.sessionId);

    // Meeting token scoped to the room for this actor
    const token = (await dailyFetch("/meeting-tokens", {
      method: "POST",
      body: JSON.stringify({
        properties: {
          room_name: roomName,
          user_name: actor.displayName,
          is_owner: actor.actorRole === "therapist",
          // short-lived token
          exp: Math.floor((Date.now() + 60 * 60 * 1000) / 1000),
        },
      }),
    })) as { token?: unknown };

    const tokenStr = typeof token.token === "string" ? token.token : null;
    if (!tokenStr) throw new ConvexError("Daily token creation failed.");
    return { roomUrl, token: tokenStr };
  },
});
