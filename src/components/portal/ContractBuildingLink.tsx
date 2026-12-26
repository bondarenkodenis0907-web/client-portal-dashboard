"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function ContractBuildingLink({
  siteId,
  contractId,
  buildings,
}: {
  siteId: string;
  contractId: string;
  buildings: { id: string; name: string; address: string }[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || error) return;
    const buildingId = new FormData(event.currentTarget).get("buildingId");
    setPending(true);
    try {
      const response = await fetch("/api/facility/contract-buildings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ siteId, contractId, buildingId }),
      });
      const data = await response.json();
      if (!response.ok || data.saved !== true)
        throw Error(data.message || "Save not confirmed.");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save not confirmed.");
    } finally {
      setPending(false);
    }
  }
  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 sm:flex-row sm:items-end"
    >
      <label className="min-w-0 flex-1 text-sm font-medium">
        Add existing building
        <select
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5"
          name="buildingId"
          required
          disabled={pending || !!error}
        >
          <option value="">Select a building</option>
          {buildings.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
              {b.address ? " · " + b.address : ""}
            </option>
          ))}
        </select>
      </label>
      <button
        className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
        disabled={pending || !!error}
      >
        {pending ? "Linking…" : "Link building"}
      </button>
      {error && (
        <div role="alert" className="text-sm text-red-700">
          {error}{" "}
          <button
            type="button"
            className="underline"
            onClick={() => window.location.reload()}
          >
            Reload
          </button>
        </div>
      )}
    </form>
  );
}
