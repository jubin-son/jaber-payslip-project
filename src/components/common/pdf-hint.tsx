"use client";
// 'PDF 저장' 버튼 옆 안내. PDF는 서버가 파일로 만들어 내려준다(src/lib/pdf/save-pdf.ts).
// 어디서 열었는지에 따라 저장되는 곳·방법이 달라서 그에 맞게 알려 준다.
// 카카오톡·네이버 같은 앱 안의 브라우저는 PDF 화면이 열리고 거기서 공유 버튼으로 저장한다.
// 안드로이드 앱 안 브라우저는 그마저 막힌 경우가 있어 Chrome에서 열도록 알려 준다.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { usePdfEnv } from "@/lib/pdf/save-pdf";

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
  localOnly = false,
  className = "",
}: {
  /** 이 브라우저에만 저장된 데이터라 다른 브라우저에서는 안 보이는 화면 */
  localOnly?: boolean;
  className?: string;
}) {
  const env = usePdfEnv();
  const [copied, setCopied] = useState<boolean | null>(null);

  if (!env.app) {
    const text =
      env.os === "ios"
        ? "PDF 파일로 내려받아요. ‘파일’ 앱의 다운로드 폴더에서 찾을 수 있어요."
        : env.os === "android"
          ? "PDF 파일로 내려받아요. ‘내 파일’의 다운로드 폴더에서 찾을 수 있어요."
          : "PDF 파일로 바로 내려받아요.";
    return <p className={`text-xs text-muted-foreground ${className}`}>{text}</p>;
  }

  const warn = env.os === "android";
  return (
    <div
      className={`flex flex-col items-start gap-2 rounded-lg border p-3 text-xs ${
        warn ? "border-amber-300 bg-amber-50 text-amber-900" : "bg-muted/50 text-muted-foreground"
      } ${className}`}
    >
      <p>
        {warn ? (
          <>
            <b>카카오톡·네이버 같은 앱 안에서는 PDF 저장이 안 될 수 있어요.</b> 안 되면 Chrome에서 열어 저장해 주세요.
          </>
        ) : (
          <>PDF 화면이 열리면 공유 버튼을 눌러 ‘파일에 저장’을 골라 주세요. 안 되면 Safari에서 열어 저장해 주세요.</>
        )}
        {localOnly && " 이 화면은 지금 브라우저에만 저장돼 있어서 다른 브라우저로 열면 보이지 않아요."}
      </p>
      <div className="flex flex-wrap gap-2">
        {/* 이 브라우저에만 있는 기록은 다른 브라우저에서 열면 '찾을 수 없어요'가 나와서 버튼을 숨긴다 */}
        {env.app === "kakao" && !localOnly && (
          <Button
            size="xs"
            variant="outline"
            onClick={() => {
              window.location.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(window.location.href)}`;
            }}
          >
            다른 브라우저로 열기
          </Button>
        )}
        <Button size="xs" variant="outline" onClick={() => void copy(window.location.href).then(setCopied)}>
          주소 복사
        </Button>
      </div>
      {copied !== null && (
        <p role="status">{copied ? "복사했어요. 브라우저 주소창에 붙여 넣어 주세요." : "복사하지 못했어요. 앱 메뉴에서 ‘URL 복사’를 눌러 주세요."}</p>
      )}
    </div>
  );
}
