import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { RequestDetail } from "@/components/portal/RequestDetail";
import { isTransientAuthError } from "@/lib/auth-errors";
import { getRequestHistoryPage } from "@/lib/request-history";
import { getWorkspaceContract } from "@/lib/contract-workspace";
import { requestColumns, parseServiceRequest } from "@/lib/requests";

export default async function RequestPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  )
    notFound();
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (isTransientAuthError(authError))
    throw new Error(
      "Authentication is temporarily unavailable. Please try again.",
    );
  if (authError || !user) redirect("/login");
  const [request, events, staff] = await Promise.all([
    supabase
      .from("service_requests")
      .select(requestColumns)
      .eq("id", id)
      .maybeSingle(),
    getRequestHistoryPage(supabase, id),
    supabase
      .from("service_staff")
      .select("user_id, display_name, is_active")
      .order("display_name"),
  ]);
  if (request.error || staff.error)
    throw new Error("The request could not be loaded. Please try again.");
  if (!request.data) notFound();
  const isStaff = (staff.data ?? []).some(
    (member) => member.user_id === user.id && member.is_active,
  );
  const scopedStaff =
    request.data.contract_id && isStaff
      ? await supabase.rpc("context_assignees", {
          p_request_id: request.data.id,
        })
      : null;
  if (scopedStaff?.error)
    throw new Error(
      "Eligible engineers could not be loaded. Please try again.",
    );
  const members = scopedStaff?.data ?? staff.data ?? [];
  const contract =
    request.data.site_id && request.data.contract_id
      ? await getWorkspaceContract(
          request.data.site_id,
          request.data.contract_id,
        )
      : null;
  const photos =
    request.data.contract_id && isStaff
      ? await supabase.rpc("list_defect_photos", {
          p_request_id: request.data.id,
        })
      : null;
  if (photos?.error)
    throw new Error("Defect photos could not be loaded. Please try again.");
  return (
    <RequestDetail
      key={request.data.id}
      request={parseServiceRequest(request.data)}
      contractLabel={
        contract ? `${contract.contract_number} · ${contract.title}` : null
      }
      history={events}
      staff={members}
      isStaff={isStaff}
      photos={photos?.data ?? []}
    />
  );
}
