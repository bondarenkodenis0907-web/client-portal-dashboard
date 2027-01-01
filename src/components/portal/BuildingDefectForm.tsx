"use client";

import { type FormEvent, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { inputLimits } from "@/lib/input-limits";
import { finishSubmission, pendingSubmission } from "@/lib/request-submission";
import { isRequestPriority, type RequestPriority } from "@/lib/requests";

type Saved = { id: string; userId: string; key: string };

export function BuildingDefectForm({
  siteId,
  contractId,
  buildingId,
}: {
  siteId: string;
  contractId: string;
  buildingId: string;
}) {
  const router = useRouter();
  const [client] = useState(createClient);
  const scope = [siteId, contractId, buildingId].join(":").toLowerCase();
  const busy = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [system, setSystem] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<RequestPriority>("medium");
  const [notice, setNotice] = useState("");
  const [saved, setSaved] = useState<Saved | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || saved) return;
    if (!system.trim() || !location.trim() || !description.trim()) {
      setNotice("Complete all required fields.");
      return;
    }
    busy.current = true;
    setSubmitting(true);
    setNotice("");
    try {
      const {
        data: { user },
        error: authError,
      } = await client.auth.getUser();
      if (authError || !user) throw Error("Authentication required");
      const key = pendingSubmission(sessionStorage, user.id, undefined, scope);
      const result = await client
        .rpc("create_building_defect", {
          p_operation_key: key,
          p_site_id: siteId,
          p_contract_id: contractId,
          p_building_id: buildingId,
          p_system: system.trim(),
          p_equipment_location: location.trim(),
          p_description: description.trim(),
          p_priority: priority,
        })
        .select("id, site_id, contract_id, building_id")
        .single();
      if (result.error) {
        if (result.error.code === "PT409") {
          const previous = await client
            .from("service_requests")
            .select("id")
            .eq("user_id", user.id)
            .eq("operation_key", key)
            .eq("site_id", siteId)
            .eq("contract_id", contractId)
            .eq("building_id", buildingId)
            .maybeSingle();
          if (previous.data) {
            setSaved({ id: previous.data.id, userId: user.id, key });
            setNotice(
              "An earlier attempt saved different details. Open it to check before starting a separate defect.",
            );
            return;
          }
        }
        if (result.error.code === "PT429") {
          setNotice(
            "Daily defect limit reached. Your details remain here. Contact your portal administrator if this is urgent.",
          );
          return;
        }
        if (result.error.code === "PT404") {
          setNotice(
            "This contract building is no longer available for new defects.",
          );
          return;
        }
        if (result.error.code === "42501") {
          setNotice("Active staff access is required. Check your session.");
          return;
        }
        throw result.error;
      }
      const row = result.data;
      if (
        !row ||
        [row.site_id, row.contract_id, row.building_id]
          .join(":")
          .toLowerCase() !== scope
      )
        throw Error("Unconfirmed saved context");
      setSaved({ id: row.id, userId: user.id, key });
      try {
        finishSubmission(sessionStorage, user.id, key, scope);
      } catch {
        setNotice(
          "Defect saved. Open the saved request; browser storage could not be cleared.",
        );
        return;
      }
      router.push(`/dashboard/requests/${row.id}`);
      router.refresh();
    } catch {
      setNotice(
        "Unable to confirm the defect. Your details are still here. Retry with the same details to avoid duplication.",
      );
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  }

  function startSeparate() {
    if (!saved) return;
    try {
      finishSubmission(sessionStorage, saved.userId, saved.key, scope);
      setSaved(null);
      setNotice("");
    } catch {
      setNotice(
        "Unable to clear the saved operation. Check your browser storage.",
      );
    }
  }

  const field =
    "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-sm font-normal";
  return (
    <form
      onSubmit={submit}
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
      aria-busy={submitting}
    >
      <h3 className="font-semibold">Report a defect</h3>
      <p className="text-sm text-slate-600">
        The current contract and building are attached automatically. Describe
        what you observed, even if the cause is unknown.
      </p>
      <fieldset disabled={submitting || !!saved} className="space-y-4">
        <label className="block text-sm font-semibold">
          Technical system
          <input
            required
            value={system}
            onChange={(e) => setSystem(e.target.value)}
            maxLength={inputLimits.system}
            className={field}
            placeholder="CCTV, fire alarm..."
          />
        </label>
        <label className="block text-sm font-semibold">
          Equipment / location
          <input
            required
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            maxLength={inputLimits.equipmentLocation}
            className={field}
            placeholder="Device, room or floor"
          />
        </label>
        <label className="block text-sm font-semibold">
          Observed fault
          <textarea
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={inputLimits.description}
            className={field}
            rows={4}
            placeholder="What did you observe during maintenance?"
          />
        </label>
        <label className="block text-sm font-semibold">
          Priority
          <select
            value={priority}
            onChange={(e) => {
              if (isRequestPriority(e.target.value))
                setPriority(e.target.value);
            }}
            className={field}
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </label>
        <button
          type="submit"
          className="min-h-12 w-full rounded-lg bg-blue-700 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60"
        >
          {submitting ? "Saving defect..." : "Create defect"}
        </button>
      </fieldset>
      {notice && (
        <p
          role="alert"
          className="rounded bg-amber-50 p-3 text-sm text-amber-900"
        >
          {notice}
        </p>
      )}
      {saved && (
        <div className="flex flex-wrap gap-3 text-sm">
          <Link
            className="font-semibold text-blue-700 underline"
            href={`/dashboard/requests/${saved.id}`}
          >
            Open saved request
          </Link>
          {notice && (
            <button
              type="button"
              className="rounded border px-3 py-2"
              onClick={startSeparate}
            >
              Start a separate defect
            </button>
          )}
        </div>
      )}
    </form>
  );
}
