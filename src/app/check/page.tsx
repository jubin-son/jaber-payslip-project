import { PageShell } from "@/components/common/page-shell";
import { CheckClient } from "./check-client";

export default function CheckPage() {
  return (
    <PageShell
      step="급여명세서 작성 · 2단계"
      title="확인이 필요한 곳이 있어요"
      description="급여대장을 만든 곳에 물어볼 내용을 자동으로 써 뒀어요."
    >
      <CheckClient />
    </PageShell>
  );
}
