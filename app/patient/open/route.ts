import { cookies } from "next/headers";
import { redirect } from "next/navigation";

function safeNext(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return null;
  }

  return value;
}

export async function GET(request: Request) {
  const cookieStore = await cookies();
  cookieStore.set("teletherapy_dev_role", "patient", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
  });

  const next = safeNext(new URL(request.url).searchParams.get("next"));
  redirect(next ?? "/account");
}
