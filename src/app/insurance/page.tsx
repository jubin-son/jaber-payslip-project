import { PageShell } from "@/components/common/page-shell";
import { InsuranceClient } from "./insurance-client";

export default function InsurancePage() {
  return (
    <PageShell
      step="급여명세서 관리"
      title="4대보험 신고 할 일"
      description="월별 명세서 기록을 지난달과 비교해 새로 들어온 직원은 취득 신고, 빠진 직원은 상실 신고로 모았어요. 건강보험은 14일 안에, 국민연금·고용·산재보험은 다음 달 15일까지 신고해야 해요."
    >
      <InsuranceClient />
    </PageShell>
  );
}
