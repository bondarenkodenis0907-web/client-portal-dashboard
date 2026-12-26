import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { managementAccess } from "@/lib/facility-management";
import { sameOriginPost } from "@/lib/recovery-policy";
import { isFacilityId } from "@/lib/facility-directory";
import { isTransientAuthError } from "@/lib/auth-errors";
import { managementBody, record } from "@/lib/contract-policy";

const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
const reply = (message: string, status: number) =>
  NextResponse.json({ message }, { status, headers });

export async function POST(request: Request) {
  if (!sameOriginPost(request)) return reply("Request not allowed.", 403);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return reply("JSON required.", 415);
  const client = await createClient();
  const auth = await client.auth.getUser();
  if (isTransientAuthError(auth.error))
    return reply("Authentication unavailable.", 503);
  if (auth.error || !auth.data.user)
    return reply("Sign in before saving.", 401);
  try {
    if (!(await managementAccess(client)))
      return reply("Management admission required.", 403);
  } catch {
    return reply("Access could not be checked.", 503);
  }
  let body: unknown;
  try {
    body = await managementBody(request);
  } catch {
    return reply("Invalid form.", 413);
  }
  if (
    !record(body) ||
    typeof body.siteId !== "string" ||
    typeof body.contractId !== "string" ||
    typeof body.buildingId !== "string" ||
    !isFacilityId(body.siteId) ||
    !isFacilityId(body.contractId) ||
    !isFacilityId(body.buildingId)
  )
    return reply("Invalid building link.", 422);
  const r = await client.rpc("link_contract_building", {
    p_site_id: body.siteId.toLowerCase(),
    p_contract_id: body.contractId.toLowerCase(),
    p_building_id: body.buildingId.toLowerCase(),
  });
  if (r.error) {
    if (r.error.code === "42501") return reply("Link not permitted.", 403);
    if (r.error.code === "PT404" || r.error.code === "23503")
      return reply("Contract or building unavailable.", 404);
    return reply("Save not confirmed. Reload before retrying.", 503);
  }
  if (r.data !== true)
    return reply("Save not confirmed. Reload before retrying.", 503);
  return NextResponse.json({ saved: true }, { headers });
}
