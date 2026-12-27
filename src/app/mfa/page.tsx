import { redirect } from "next/navigation";
import { RetryablePageError } from "@/components/portal/RetryablePageError";
import { isTransientAuthError } from "@/lib/auth-errors";
import { createClient } from "@/lib/supabase/server";
import { MfaForm } from "./MfaForm";

export default async function MfaPage() {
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
  const { data, error } = await supabase.rpc("staff_mfa_status");
  if (!error && data === "not_staff") redirect("/dashboard");
  if (error || !data || !["optional", "required", "verified"].includes(data)) {
    return (
      <main className="p-6">
        <RetryablePageError />
      </main>
    );
  }
  return <MfaForm status={data as "optional" | "required" | "verified"} />;
}
