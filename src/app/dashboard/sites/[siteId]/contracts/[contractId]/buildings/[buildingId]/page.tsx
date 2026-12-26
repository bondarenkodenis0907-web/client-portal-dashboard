import Link from "next/link";
import { notFound } from "next/navigation";
import {
  facilityClient,
  facilityPage,
  getSite,
  isFacilityId,
} from "@/lib/facility-directory";
import {
  getWorkspaceBuilding,
  getWorkspaceContract,
  workspaceAccess,
} from "@/lib/contract-workspace";
import { BuildingDefectForm } from "@/components/portal/BuildingDefectForm";
import { DirectoryPages } from "@/components/portal/FacilityDirectory";
import { PriorityBadge, StatusBadge } from "@/components/portal/StatusBadge";
import {
  formatRequestDate,
  parseServiceRequest,
  requestColumns,
} from "@/lib/requests";
import { PortalIcon } from "@/components/portal/PortalIcon";

export default async function ContractBuildingPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string; contractId: string; buildingId: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const { siteId, contractId, buildingId } = await params;
  if (
    ![siteId, contractId, buildingId].every(isFacilityId) ||
    !(await workspaceAccess())
  )
    notFound();
  const [site, contract, building] = await Promise.all([
    getSite(siteId),
    getWorkspaceContract(siteId, contractId),
    getWorkspaceBuilding(siteId, contractId, buildingId),
  ]);
  if (!site || !contract || !building) notFound();
  const page = facilityPage((await searchParams).page);
  const client = await facilityClient();
  const result = await client
    .from("service_requests")
    .select(requestColumns, { count: "exact" })
    .eq("site_id", site.id)
    .eq("contract_id", contract.id)
    .eq("building_id", building.id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range((page - 1) * 50, page * 50 - 1)
    .retry(false);
  if (result.error)
    throw Error("Building defects could not be loaded. Please retry.");
  const defects = (result.data ?? []).map(parseServiceRequest);
  const canCreate = !site.is_archived && contract.state === "active";
  const path = `/dashboard/sites/${site.id}/contracts/${contract.id}/buildings/${building.id}`;
  return (
    <section>
      <Link
        className="text-sm text-blue-700"
        href={`/dashboard/sites/${site.id}/contracts/${contract.id}`}
      >
        {contract.title} · Buildings
      </Link>
      <h1 className="mt-5 break-words text-2xl font-semibold">
        {building.name}
      </h1>
      <p className="mt-1 text-sm text-slate-500">
        {building.address || "Address not recorded"}
      </p>
      <div className="mt-6 grid gap-5 md:grid-cols-2">
        <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-xl bg-slate-100 text-slate-500">
          <PortalIcon name="building" className="h-10 w-10" />
          <span className="text-sm">No photo added</span>
        </div>
        <dl className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <dt className="text-sm text-slate-500">Site</dt>
            <dd className="break-words font-medium">{site.name}</dd>
          </div>
          <div>
            <dt className="text-sm text-slate-500">Contract</dt>
            <dd className="break-words font-medium">
              {contract.contract_number} · {contract.title}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-slate-500">Address</dt>
            <dd className="break-words font-medium">
              {building.address || "Address not recorded"}
            </dd>
          </div>
        </dl>
      </div>
      <h2 className="mt-8 text-xl font-semibold">
        Defects and service requests
      </h2>
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        {canCreate ? (
          <BuildingDefectForm
            key={path}
            siteId={site.id}
            contractId={contract.id}
            buildingId={building.id}
          />
        ) : (
          <p className="rounded-xl border bg-white p-5 text-sm text-slate-600">
            New defects are disabled for archived sites and inactive contracts.
            Existing history is still available.
          </p>
        )}
        <section aria-label="Building defects" className="min-w-0 space-y-3">
          {defects.length === 0 && (
            <p className="rounded-xl border bg-white p-5 text-sm text-slate-600">
              {result.count
                ? "No defects on this page."
                : "No defects recorded for this contract building."}
            </p>
          )}
          {defects.map((defect) => (
            <article
              key={defect.id}
              className="rounded-xl border border-slate-200 bg-white p-4 [overflow-wrap:anywhere]"
            >
              <div className="flex flex-wrap gap-2">
                <StatusBadge status={defect.status} />
                <PriorityBadge priority={defect.priority} />
              </div>
              <Link
                href={`/dashboard/requests/${defect.id}`}
                className="mt-3 block font-semibold text-blue-700 underline"
              >
                {defect.system} · {defect.equipment_location}
              </Link>
              <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
                {defect.description}
              </p>
              {defect.resolution && (
                <p className="mt-2 whitespace-pre-wrap text-sm text-emerald-800">
                  Result: {defect.resolution}
                </p>
              )}
              <p className="mt-2 text-xs text-slate-500">
                {formatRequestDate(defect.created_at)}
              </p>
            </article>
          ))}
          <DirectoryPages path={path} page={page} total={result.count ?? 0} />
        </section>
      </div>
      <h2 className="mt-8 text-xl font-semibold">Building workspace</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {["Battery measurements", "Maintenance calendar"].map((name) => (
          <article
            key={name}
            className="rounded-xl border border-slate-200 bg-white p-5"
          >
            <h3 className="font-medium">{name}</h3>
            <p className="mt-2 text-sm text-slate-500">
              Planned for a later stage
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}
