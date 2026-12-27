"use client";

import { RetryablePageError } from "@/components/portal/RetryablePageError";

export default function DashboardError({ reset }: { reset: () => void }) {
  return <RetryablePageError reset={reset} />;
}
