import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

const targets = {
  therapist: "/staff",
  supervisor: "/staff/supervision",
  admin: "/admin",
} as const;

function safeNext(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return null;
  }

  return value;
}

export async function GET(
  request: Request,
  props: { params: Promise<{ role: string }> },
) {
  const { role } = await props.params;
  if (role !== "therapist" && role !== "supervisor" && role !== "admin") {
    notFound();
  }

  const cookieStore = await cookies();
  cookieStore.set("teletherapy_dev_role", role, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
  });

  const next = safeNext(new URL(request.url).searchParams.get("next"));
  redirect(next ?? targets[role]);
}
