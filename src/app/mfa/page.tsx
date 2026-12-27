import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { MfaForm } from "./MfaForm";

export default async function MfaPage() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (!user && !authError) redirect("/login");
  if (!user) {
    return (
      <main className="p-6" role="alert">
        Sign in again or reload if authentication is unavailable.{" "}
        <a href="/login">Sign in</a>
      </main>
    );
  }
  const { data, error } = await supabase.rpc("staff_mfa_status");
  if (data === "not_staff") redirect("/dashboard");
  if (error || !data || !["optional", "required", "verified"].includes(data)) {
    return (
      <main className="p-6" role="alert">
        Account verification is temporarily unavailable. Please reload.
      </main>
    );
  }
  return <MfaForm status={data as "optional" | "required" | "verified"} />;
}
