import { facilityClient, facilityPageSize } from "./facility-directory";

export async function workspaceAccess() {
  const client = await facilityClient();
  const r = await client.rpc("workspace_access");
  if (r.error)
    throw Error("Workspace access could not be checked. Please retry.");
  return r.data === true;
}

export async function listWorkspaceContracts(siteId: string, page: number) {
  const client = await facilityClient();
  const r = await client
    .rpc("workspace_contracts", { p_site_id: siteId }, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id")
    .range((page - 1) * facilityPageSize, page * facilityPageSize - 1)
    .retry(false);
  if (r.error)
    throw Error("Workspace contracts could not be loaded. Please retry.");
  return { items: r.data ?? [], total: r.count ?? 0 };
}

export async function getWorkspaceContract(siteId: string, contractId: string) {
  const client = await facilityClient();
  const r = await client
    .rpc("workspace_contracts", { p_site_id: siteId })
    .eq("id", contractId)
    .maybeSingle()
    .retry(false);
  if (r.error)
    throw Error("Workspace contract could not be loaded. Please retry.");
  return r.data;
}

export async function workspaceBuildings(
  siteId: string,
  contractId: string,
  page: number,
  linked = true,
) {
  const client = await facilityClient();
  const r = await client
    .rpc(
      "workspace_buildings",
      { p_site_id: siteId, p_contract_id: contractId, p_linked: linked },
      { count: "exact" },
    )
    .order("name")
    .order("id")
    .range((page - 1) * facilityPageSize, page * facilityPageSize - 1)
    .retry(false);
  if (r.error)
    throw Error("Workspace buildings could not be loaded. Please retry.");
  return { items: r.data ?? [], total: r.count ?? 0 };
}

export async function getWorkspaceBuilding(
  siteId: string,
  contractId: string,
  buildingId: string,
) {
  const client = await facilityClient();
  const r = await client
    .rpc("workspace_buildings", {
      p_site_id: siteId,
      p_contract_id: contractId,
      p_linked: true,
    })
    .eq("id", buildingId)
    .maybeSingle()
    .retry(false);
  if (r.error)
    throw Error("Workspace building could not be loaded. Please retry.");
  return r.data;
}
