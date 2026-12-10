import { PageShell } from "@/components/common/page-shell";
import { LedgerClient } from "./ledger-client";

export default function LedgerPage() {
  return (
    <PageShell step="급여명세서 작성 · 3단계" title="급여대장" description="올린 급여대장을 직원별로 정리했어요. 직원 이름을 누르면 그 직원이 받을 명세서를 볼 수 있어요." width="full">
      <LedgerClient />
    </PageShell>
  );
}
