import Link from "next/link";
import { notFound } from "next/navigation";
import { getSite, isFacilityId } from "@/lib/facility-directory";
import {
  getWorkspaceBuilding,
  getWorkspaceContract,
  workspaceAccess,
} from "@/lib/contract-workspace";
import { PortalIcon } from "@/components/portal/PortalIcon";

export default async function ContractBuildingPage({
  params,
}: {
  params: Promise<{ siteId: string; contractId: string; buildingId: string }>;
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
      <h2 className="mt-8 text-xl font-semibold">Building workspace</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {[
          "Defects and service requests",
          "Battery measurements",
          "Maintenance calendar",
          "Work history",
        ].map((name) => (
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
