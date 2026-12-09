import { PageShell } from "@/components/common/page-shell";
import { SendClient } from "./send-client";

export default function SendPage() {
  return (
    <PageShell
      step="급여명세서 작성 · 4단계"
      title="명세서 발송하기"
      description="보내기를 누르면 끝이에요."
    >
      <SendClient />
    </PageShell>
  );
}
