"use client";
// 브라우저 쪽: 명세서 내용을 서버(api/pdf)에 보내 PDF 파일로 받는다. 인쇄 창을 쓰지 않는다.
// - 보통 브라우저(컴퓨터·휴대폰 Safari·Chrome): 파일로 바로 내려받는다
// - 카카오톡·네이버 같은 앱 안의 브라우저: 내려받기가 막혀 있어서 PDF 화면을 그대로 연다. 거기서 공유 버튼으로 저장한다
import { useCallback, useState, useSyncExternalStore } from "react";
import type { PdfSheet } from "./payslip-pdf";

export type { PdfSheet };

/** kakao·inapp: 앱 안의 브라우저 / ios·android: 그 밖의 휴대폰 브라우저 / desktop: 컴퓨터 */
export type PdfEnv = { app: "kakao" | "inapp" | null; os: "ios" | "android" | "desktop" };

function readEnv(): PdfEnv {
  const ua = navigator.userAgent;
  const app = /KAKAOTALK/i.test(ua) ? "kakao" : /NAVER\(inapp|Instagram|FBAN|FBAV|\bLine\/|DaumApps/i.test(ua) ? "inapp" : null;
  // 아이패드 Safari는 컴퓨터처럼 'Macintosh'로 나와서 터치 지원으로 구분한다
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const os = ios ? "ios" : /Android/i.test(ua) ? "android" : "desktop";
  return { app, os };
}

const SERVER_ENV: PdfEnv = { app: null, os: "desktop" };
let cached: PdfEnv | null = null;

export function usePdfEnv(): PdfEnv {
  return useSyncExternalStore(
    () => () => {},
    () => (cached ??= readEnv()),
    () => SERVER_ENV,
  );
}

/** 앱 안의 브라우저: 폼을 제출해 PDF 화면으로 이동한다 (fetch로 받은 파일은 저장할 방법이 없다) */
function openInPage(fileName: string, sheets: PdfSheet[]) {
  const form = document.createElement("form");
  form.method = "POST";
  form.action = "/api/pdf";
  form.acceptCharset = "UTF-8";
  const input = document.createElement("input");
  input.type = "hidden";
  input.name = "data";
  input.value = JSON.stringify({ fileName, sheets, inline: true });
  form.appendChild(input);
  document.body.appendChild(form);
  form.submit();
  form.remove();
}

async function download(fileName: string, sheets: PdfSheet[]) {
  const res = await fetch("/api/pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName, sheets }),
  });
  if (!res.ok) throw new Error(`PDF 만들기 실패 (${res.status})`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileName}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // 바로 지우면 일부 브라우저(사파리)에서 내려받기가 취소된다
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** PDF 저장 버튼용. busy: 만드는 중, error: 실패 안내 */
export function useSavePdf() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = useCallback(async (fileName: string, sheets: PdfSheet[]) => {
    setError(null);
    if (readEnv().app) {
      openInPage(fileName, sheets);
      return;
    }
    setBusy(true);
    try {
      await download(fileName, sheets);
    } catch {
      setError("PDF를 만들지 못했어요. 잠시 후 다시 눌러 주세요.");
    } finally {
      setBusy(false);
    }
  }, []);

  return { save, busy, error };
}
