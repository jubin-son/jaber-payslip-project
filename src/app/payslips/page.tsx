import { PageShell } from "@/components/common/page-shell";
import { PayslipsClient } from "./payslips-client";

export default function PayslipsPage() {
  return (
    <PageShell
      step="급여명세서 작성 · 3단계 급여대장"
      title="전체 급여명세서"
      description="직원을 누르면 명세서를 볼 수 있어요."
    >
      <PayslipsClient />
    </PageShell>
  );
}
