import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { RetryablePageError } from "@/components/portal/RetryablePageError";
import { isTransientAuthError } from "@/lib/auth-errors";
import { DashboardShell } from "@/components/portal/DashboardShell";
import { createClient } from "@/lib/supabase/server";

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (isTransientAuthError(authError))
    return (
      <main className="p-6">
        <RetryablePageError />
      </main>
    );
  if (authError || !user) redirect("/login");
  const { data: status, error } = await supabase.rpc("staff_mfa_status");
  if (
    error ||
    !status ||
    !["not_staff", "optional", "verified", "required"].includes(status)
  ) {
    return (
      <main className="p-6">
        <RetryablePageError />
      </main>
    );
  }
  if (status === "required") redirect("/mfa");
  return (
    <DashboardShell isStaff={status === "optional" || status === "verified"}>
      {children}
    </DashboardShell>
  );
}
