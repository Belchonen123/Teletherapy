import { DevRoleSwitcher } from "@/components/dev-role-switcher";
import { getDevRoleOverride } from "@/lib/auth/server";

export default async function DevRolesPage() {
  if (process.env.NODE_ENV === "production") {
    return null;
  }

  const devRole = await getDevRoleOverride();

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6 text-foreground">
      <section className="w-full max-w-xl">
        <h1 className="text-3xl font-semibold tracking-normal">
          Test role access
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Set a local development-only role override, then open protected routes
          such as `/admin/users` to verify redirects.
        </p>
        <div className="mt-6">
          <DevRoleSwitcher currentRole={devRole} />
        </div>
      </section>
    </main>
  );
}
