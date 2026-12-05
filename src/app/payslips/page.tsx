import { PageShell } from "@/components/common/page-shell";
import { PayslipsClient } from "./payslips-client";

export default function PayslipsPage() {
  return (
    <PageShell
      step="급여명세서 작성 · 3단계"
      title="명세서 변환" width="wide"
      description="직원마다 명세서를 만들었어요. 직원을 누르면 미리 볼 수 있어요."
    >
      <PayslipsClient />
    </PageShell>
  );
}
