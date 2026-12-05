import { PageShell } from "@/components/common/page-shell";
import { SendClient } from "./send-client";

export default function SendPage() {
  return (
    <PageShell
      step="급여명세서 작성 · 4단계"
      title="명세서 발송하기"
      width="wide"
      description="보낼 직원을 확인하고 보내기를 누르면 끝이에요. 지금은 시연이라 실제 알림톡은 가지 않아요."
    >
      <SendClient />
    </PageShell>
  );
}
