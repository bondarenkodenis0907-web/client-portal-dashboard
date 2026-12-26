import Link from "next/link";
import { PortalIcon } from "./PortalIcon";
import { DirectoryPages } from "./FacilityDirectory";
import { ContractBuildingLink } from "./ContractBuildingLink";
import { workspaceBuildings } from "@/lib/contract-workspace";
import type { Database } from "@/lib/supabase/database.types";

type Contract =
  Database["public"]["Functions"]["workspace_contracts"]["Returns"][number];
export async function ContractWorkspace({
  site,
  contract,
  manager,
  page,
  addPage,
}: {
  site: { id: string; name: string; is_archived: boolean };
  contract: Contract;
  manager: boolean;
  page: number;
  addPage: number;
}) {
  const base = `/dashboard/sites/${site.id}/contracts/${contract.id}`;
  const buildings = await workspaceBuildings(site.id, contract.id, page);
  const canLink = manager && !site.is_archived;
  const available = canLink
    ? await workspaceBuildings(site.id, contract.id, addPage, false)
    : null;
  return (
    <section>
      <Link
        href={`/dashboard/sites/${site.id}/contracts`}
        className="text-sm text-blue-700"
      >
        {site.name} · Contracts
      </Link>
      <p className="mt-5 text-xs font-semibold uppercase tracking-wide text-slate-500">
        Contract {contract.contract_number}
      </p>
      <h1 className="mt-1 break-words text-2xl font-semibold">
        {contract.title}
      </h1>
      <p className="mt-2 text-sm text-slate-600">
        {contract.state} · {contract.starts_on}
        {contract.ends_on ? " — " + contract.ends_on : ""}
      </p>
      <nav
        aria-label="Contract workspace"
        className="mt-6 flex gap-5 border-b border-slate-200 text-sm"
      >
        <span
          aria-current="page"
          className="border-b-2 border-blue-700 pb-3 font-semibold text-blue-700"
        >
          Buildings
        </span>
        {(manager || contract.has_published_document) && (
          <Link
            href={base + "?tab=documents"}
            className="pb-3 text-slate-600 hover:text-blue-700"
          >
            Documents
          </Link>
        )}
      </nav>
      <div className="mt-6 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-semibold">Buildings in this contract</h2>
        <span className="text-sm text-slate-500">{buildings.total} linked</span>
      </div>
      {buildings.items.length ? (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {buildings.items.map((b) => (
            <Link
              key={b.id}
              href={base + "/buildings/" + b.id}
              className="group min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white transition hover:border-blue-300 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <div className="flex aspect-[16/9] flex-col items-center justify-center gap-2 bg-slate-100 text-slate-500">
                <PortalIcon name="building" className="h-10 w-10" />
                <span className="text-xs">No photo added</span>
              </div>
              <div className="p-5">
                <h3 className="break-words font-semibold group-hover:text-blue-700">
                  {b.name}
                </h3>
                <p className="mt-1 break-words text-sm text-slate-500">
                  {b.address || "Address not recorded"}
                </p>
                <span className="mt-4 inline-block text-sm font-medium text-blue-700">
                  Open building →
                </span>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <p className="mt-4 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
          {buildings.total
            ? "No buildings on this page."
            : "No buildings linked to this contract yet."}
        </p>
      )}
      <DirectoryPages
        path={base}
        page={page}
        total={buildings.total}
        query={{ addPage: String(addPage) }}
      />
      {available && (
        <section className="mt-8 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold">Manage contract buildings</h2>
          <p className="mb-4 mt-2 text-sm text-slate-500">
            Only existing buildings of this site can be linked. A building may
            belong to several contracts.
          </p>
          {available.items.length ? (
            <ContractBuildingLink
              key={available.items.map((b) => b.id).join(",")}
              siteId={site.id}
              contractId={contract.id}
              buildings={available.items}
            />
          ) : (
            <p className="text-sm text-slate-500">
              No unlinked buildings on this page.
            </p>
          )}
          <DirectoryPages
            path={base}
            page={addPage}
            total={available.total}
            pageKey="addPage"
            query={{ page: String(page) }}
          />
        </section>
      )}
    </section>
  );
}
