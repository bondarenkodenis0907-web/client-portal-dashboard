import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isTransientAuthError } from "@/lib/auth-errors";
import { isFacilityId } from "@/lib/facility-directory";
import { sameOriginPost } from "@/lib/recovery-policy";
import {
  boundedPhotoBody,
  normalizeDefectPhoto,
} from "@/lib/defect-photo-server";
import { photoStoredLimit } from "@/lib/defect-photo";
export const runtime = "nodejs";
const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "sandbox; default-src 'none'",
  "X-Robots-Tag": "noindex, nofollow",
};
const reply = (message: string, status: number) =>
  NextResponse.json({ message }, { status, headers });
type Context = {
  params: Promise<{ requestId: string; phase: string; slot: string }>;
};
async function access(context: Context) {
  const { requestId, phase, slot } = await context.params;
  if (
    !isFacilityId(requestId) ||
    !["before", "after"].includes(phase) ||
    !/^[12]$/.test(slot)
  )
    return { response: reply("Photo unavailable.", 404) } as const;
  const client = await createClient();
  const auth = await client.auth.getUser();
  if (isTransientAuthError(auth.error))
    return { response: reply("Authentication unavailable.", 503) } as const;
  if (auth.error || !auth.data.user)
    return { response: reply("Sign in required.", 401) } as const;
  // A contextual record alone is not enough; validate live admission before
  // decoding uploads. The RPC and RLS repeat this check at the data boundary.
  const [staff, defect] = await Promise.all([
    client
      .from("service_staff")
      .select("user_id")
      .eq("user_id", auth.data.user.id)
      .eq("is_active", true)
      .maybeSingle(),
    client
      .from("service_requests")
      .select("id,contract_id")
      .eq("id", requestId.toLowerCase())
      .maybeSingle(),
  ]);
  if (staff.error || defect.error)
    return { response: reply("Access could not be checked.", 503) } as const;
  if (!staff.data || !defect.data?.contract_id)
    return { response: reply("Photo unavailable.", 404) } as const;
  return {
    client,
    args: {
      p_request_id: defect.data.id,
      p_phase: phase,
      p_slot: Number(slot),
    },
  } as const;
}

export async function POST(request: Request, context: Context) {
  if (!sameOriginPost(request)) return reply("Request not allowed.", 403);
  if (request.headers.get("content-type") !== "image/jpeg")
    return reply("JPEG required.", 415);
  const a = await access(context);
  if (a.response) return a.response;
  let input: Buffer;
  try {
    input = await boundedPhotoBody(request);
  } catch {
    return reply("Photo exceeds upload limit.", 413);
  }
  let bytes: Buffer;
  try {
    bytes = await normalizeDefectPhoto(input);
  } catch {
    return reply("Invalid or oversized photo. Choose another JPEG.", 422);
  }
  const r = await a.client
    .rpc("save_defect_photo", {
      ...a.args,
      p_jpeg_base64: bytes.toString("base64"),
    })
    .retry(false);
  if (r.error?.code === "PT429")
    return reply(
      "Daily photo limit reached. Keep the photo and contact your portal administrator if urgent.",
      429,
    );
  if (r.error?.code === "PT507")
    return reply(
      "Photo capacity reached. Keep the photo and contact your portal administrator.",
      507,
    );
  if (r.error?.code === "PT409")
    return reply(
      "Photo slot already occupied. Reload to see saved evidence.",
      409,
    );
  if (r.error?.code === "42501" || r.error?.code === "PT404")
    return reply("Photo unavailable.", 404);
  if (r.error?.code === "22023" || r.error?.code === "23514")
    return reply("Invalid photo.", 422);
  if (r.error || r.data !== true)
    return reply("Save not confirmed. Retry the same photo in this slot.", 503);
  return NextResponse.json({ saved: true }, { headers });
}

export async function GET(_request: Request, context: Context) {
  const a = await access(context);
  if (a.response) return a.response;
  const r = await a.client.rpc("download_defect_photo", a.args).retry(false);
  if (r.error) return reply("Photo could not be loaded.", 503);
  const photo = r.data?.[0];
  if (!photo) return reply("Photo unavailable.", 404);
  const bytes = Buffer.from(photo.jpeg_base64, "base64");
  if (
    !bytes.length ||
    bytes.length > photoStoredLimit ||
    createHash("sha256").update(bytes).digest("hex") !== photo.sha256
  )
    return reply("Photo integrity check failed.", 503);
  return new Response(new Uint8Array(bytes), {
    headers: {
      ...headers,
      "Content-Type": "image/jpeg",
      "Content-Disposition": "inline; filename=defect-photo.jpg",
    },
  });
}
