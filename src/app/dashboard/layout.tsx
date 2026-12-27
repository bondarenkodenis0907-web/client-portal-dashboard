import type { ReactNode } from "react";
import { redirect } from "next/navigation";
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
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: status, error } = await supabase.rpc("staff_mfa_status");
  if (
    error ||
    !status ||
    !["not_staff", "optional", "verified", "required"].includes(status)
  ) {
    return (
      <main className="p-6" role="alert">
        Account verification is temporarily unavailable. Please reload.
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
