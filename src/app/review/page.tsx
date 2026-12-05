import { PageShell } from "@/components/common/page-shell";
import { ReviewClient } from "./review-client";

export default function ReviewPage() {
  return (
    <PageShell
      step="급여명세서 작성 · 2단계"
      title="급여명세서 확인" width="full"
      description="숫자가 맞는지 자버가 먼저 확인했어요. 빨간 표시가 있는 직원만 고치면 돼요."
    >
      <ReviewClient />
    </PageShell>
  );
}
