import { PageShell } from "@/components/common/page-shell";
import { InsuranceClient } from "./insurance-client";

export default function InsurancePage() {
  return (
    <PageShell
      step="급여명세서 관리"
      title="4대보험 신고 할 일"
      description="월별 명세서 기록을 지난달과 비교해 새로 들어온 직원은 취득 신고, 빠진 직원은 상실 신고로 모았어요. 신고 기한은 사유가 생긴 달의 다음 달 15일이에요."
    >
      <InsuranceClient />
    </PageShell>
  );
}
