"use client";
// 'PDF 저장' 버튼 옆 안내. PDF 저장은 인쇄 창을 쓰는데, 카카오톡·네이버 같은 앱 안의 브라우저는
// 인쇄 창을 못 여는 경우가 많아 Safari·Chrome에서 열도록 알려 준다. 아이폰은 저장하는 방법도 컴퓨터와 다르다.
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";

type Env = "kakao" | "inapp" | "ios" | "other";

function readEnv(): Env {
  const ua = navigator.userAgent;
  if (/KAKAOTALK/i.test(ua)) return "kakao";
  if (/NAVER\(inapp|Instagram|FBAN|FBAV|\bLine\/|DaumApps/i.test(ua)) return "inapp";
  if (/iPhone|iPad|iPod/.test(ua)) return "ios";
  return "other";
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 앱 안의 브라우저는 clipboard가 막혀 있기도 하다
    const area = document.createElement("textarea");
    area.value = text;
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

export function PdfHint({
  desktopText,
  localOnly = false,
  className = "",
}: {
  /** 컴퓨터(그 밖의 브라우저)에서 보여 줄 안내 */
  desktopText: string;
  /** 이 브라우저에만 저장된 데이터라 다른 브라우저에서는 안 보이는 화면 */
  localOnly?: boolean;
  className?: string;
}) {
  const env = useSyncExternalStore<Env>(
    () => () => {},
    readEnv,
    () => "other",
  );
  const [copied, setCopied] = useState<boolean | null>(null);

  if (env !== "kakao" && env !== "inapp") {
    return (
      <p className={`text-xs text-muted-foreground ${className}`}>
        {env === "ios" ? "인쇄 화면이 뜨면 위쪽 공유 버튼을 눌러 ‘파일에 저장’을 골라 주세요." : desktopText}
      </p>
    );
  }

  return (
    <div className={`flex flex-col items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 ${className}`}>
      <p>
        <b>카카오톡·네이버 같은 앱 안에서는 PDF 저장이 안 될 수 있어요.</b> Safari나 Chrome에서 열어 저장해 주세요.
        {localOnly && " 이 기록은 지금 브라우저에만 있어서, 다른 브라우저에서는 급여대장을 다시 올려야 해요."}
      </p>
      <div className="flex flex-wrap gap-2">
        {env === "kakao" && (
          <Button
            size="sm"
            onClick={() => {
              window.location.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(window.location.href)}`;
            }}
          >
            다른 브라우저로 열기
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => void copy(window.location.href).then(setCopied)}>
          주소 복사
        </Button>
      </div>
      {copied !== null && (
        <p role="status">{copied ? "복사했어요. Safari 주소창에 붙여 넣어 주세요." : "복사하지 못했어요. 앱 메뉴에서 ‘URL 복사’를 눌러 주세요."}</p>
      )}
    </div>
  );
}
