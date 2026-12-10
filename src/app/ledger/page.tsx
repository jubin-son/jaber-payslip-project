import { PageShell } from "@/components/common/page-shell";
import { LedgerClient } from "./ledger-client";

export default function LedgerPage() {
  return (
    <PageShell step="급여명세서 작성 · 급여대장 등록" title="급여대장" description="올린 급여대장을 직원별로 정리했어요. 확인한 뒤 명세서를 보내면 돼요." width="full">
      <LedgerClient />
    </PageShell>
  );
}
