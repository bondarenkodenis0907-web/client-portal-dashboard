import { ContractEditorPage } from "@/components/portal/ContractEditorPage";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ draft?: string | string[] }>;
}) {
  const { siteId } = await params;
  const { draft } = await searchParams;
  return ContractEditorPage({ siteId, draft });
}
