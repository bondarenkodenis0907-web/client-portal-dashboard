import { ContractEditorPage } from "@/components/portal/ContractEditorPage";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string; contractId: string }>;
  searchParams: Promise<{ draft?: string | string[] }>;
}) {
  const { siteId, contractId } = await params;
  const { draft } = await searchParams;
  return ContractEditorPage({ siteId, contractId, draft });
}
