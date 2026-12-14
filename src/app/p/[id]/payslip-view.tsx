"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PayslipCard, useStatementContext } from "@/app/payslips/payslip-card";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useReturnTarget } from "@/components/common/return-bar";
import { recordOpened } from "@/app/send/send-store";
import { periodText, useReviewed } from "@/app/payslips/use-reviewed";
import { Button } from "@/components/ui/button";
import { PdfHint } from "@/components/common/pdf-hint";
import { rosterStore } from "@/lib/hr-store";
import { usePdfEnv, useSavePdf } from "@/lib/pdf/save-pdf";
import { box, IdentityGate, SecretForm } from "./identity-gate";
import { openShare, payloadOf, sendRemoteInquiry, shareExists, type SharePayload } from "@/lib/share/client";
import { inquiryCountOf, recordInquiry } from "@/app/send/inquiry-store";
import { MAX_INQUIRIES_PER_SLIP, type InquiryInput } from "@/lib/inquiry";
import { InquiryForm, type SendResult } from "./inquiry-form";
import { LangBar, useLang } from "./lang";
import { htmlLang, MESSAGES } from "@/lib/payslip-i18n";
import type { StatementContext } from "@/lib/wage-statement";
import type { EmployeePay, PayrollBatch } from "@/types/payroll";

/** 담당자가 목록에서 여는 미리보기(?preview=1)인지 */
function useIsPreview(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => new URLSearchParams(window.location.search).has("preview"),
    () => false,
  );
}

function PayslipWithActions({
  batch,
  employee,
  signature,
  context,
  sendInquiry,
}: {
  batch: PayrollBatch;
  employee: EmployeePay;
  /** 같은 브라우저에서 열 때만: 열람 기록을 이 브라우저에 남긴다. 다른 기기에서 열면 서버가 기록한다 */
  signature?: string;
  context?: StatementContext;
  /** 담당자에게 문의 보내기. 같은 브라우저면 이 브라우저에, 다른 기기면 서버에 남긴다 */
  sendInquiry: (input: InquiryInput) => Promise<SendResult>;
}) {
  const lang = useLang();
  const t = MESSAGES[lang];
  const pdfEnv = usePdfEnv();
  const preview = useIsPreview();
  const fileName = `${periodText(batch.payPeriod)} 급여명세서_${employee.name}`;
  // 다른 기기에서 열면 보낼 때 정해 둔 기준, 같은 브라우저면 기본 관리·임직원 관리 기준
  const localCtx = useStatementContext(batch).forEmployee(employee);
  const pdf = useSavePdf();

  // 직원이 링크로 열면 열람 시각을 남긴다. 담당자가 목록에서 여는 미리보기(?preview=1)는 직원이 본 게 아니라서 남기지 않는다.
  // (시연: 지금은 같은 브라우저 탭 안에서만 기록된다. 직원 기기에서 열린 걸 알려면 저장소(Supabase)가 필요하다)
  const recorded = useRef(false);
  useEffect(() => {
    if (recorded.current) return;
    recorded.current = true;
    if (!signature || new URLSearchParams(window.location.search).has("preview")) return;
    recordOpened(signature, employee.id);
  }, [signature, employee.id]);

  return (
    <>
      {/* React가 <head>의 제목으로 올려 준다. Next.js 기본 제목보다 우선한다 */}
      <title>{fileName}</title>
      <PayslipCard batch={batch} employee={employee} context={context} lang={lang} />
      {/* 인쇄·PDF에는 나오지 않는 영역 */}
      <div lang={htmlLang(lang)} className="mx-auto mt-4 flex w-full max-w-2xl flex-col items-center gap-2 print:hidden">
        <Button disabled={pdf.busy} onClick={() => void pdf.save(fileName, [payloadOf(batch, employee, context ?? localCtx)])}>
          {pdf.busy ? t.savingPdf : t.savePdf}
        </Button>
        {pdf.error && <p role="alert" className="text-xs text-destructive">{lang === "ko" ? pdf.error : t.pdfError}</p>}
        {/* signature가 있으면 이 브라우저에 있는 명세서(담당자 미리보기 등)라 다른 브라우저에서는 안 열린다 */}
        {lang !== "ko" && <p className="text-center text-xs text-muted-foreground">{t.pdfNote}</p>}
        {/* 앱 안의 브라우저에서는 '다른 브라우저로 열기' 같은 버튼이 필요해서 언어와 상관없이 보여 준다 (이 안내는 아직 한국어만) */}
        {(lang === "ko" || pdfEnv.app) && <PdfHint localOnly={Boolean(signature)} />}
      </div>
      <div className="mx-auto mt-6 w-full max-w-2xl print:hidden">
        <InquiryForm employee={employee} preview={preview} onSend={sendInquiry} />
      </div>
    </>
  );
}

/**
 * 담당자가 급여대장 등에서 열었을 때만 나오는 '돌아가기' 줄.
 * 이 화면은 맨 아래에 PDF·문의 버튼이 있어서, 아래에 떠 있는 ReturnBar 대신 맨 위에 붙여 가리지 않게 한다.
 */
function ReturnHeader() {
  const t = useReturnTarget();
  if (!t) return null;
  // 받침이 있으면 '으로'(급여대장으로), 없으면 '로'(급여명세서로)
  const ro = (t.label.charCodeAt(t.label.length - 1) - 0xac00) % 28 > 0 ? "으로" : "로";
  return (
    <div className="sticky top-0 z-30 -mx-4 -mt-6 mb-4 border-b bg-background px-4 py-2 sm:-mt-10 sm:mb-6 print:hidden">
      <div className="mx-auto w-full max-w-2xl">
        <Link
          href={t.href}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-neutral-900 px-4 text-sm font-semibold text-white hover:bg-neutral-800"
        >
          <ArrowLeft className="size-4" /> {t.label}{ro} 돌아가기
        </Link>
      </div>
    </div>
  );
}

export function PayslipView({ id }: { id: string }) {
  return (
    <>
      <ReturnHeader />
      <LangBar />
      <PayslipBody id={id} />
    </>
  );
}

function PayslipBody({ id }: { id: string }) {
  const t = MESSAGES[useLang()];
  const reviewed = useReviewed();
  // 임직원 관리 명부. 급여대장 파일에 생년월일이 없는 직원은 여기 등록된 생년월일로 본인 확인한다
  const roster = rosterStore.use();

  if (reviewed.status === "loading") {
    return <p className="mx-auto max-w-md text-center text-sm text-muted-foreground">{t.loading}</p>;
  }

  if (reviewed.status === "ready") {
    for (const batch of reviewed.batches) {
      const employee = batch.employees.find((e) => e.id === id);
      // 오류가 없는 직원의 명세서만 열린다
      if (employee && reviewed.issuable.has(employee.id)) {
        return (
          <IdentityGate
            employee={employee}
            registryBirth={roster?.find((r) => r.memberId === employee.match?.memberId)?.birthDate}
          >
            <PayslipWithActions
              batch={batch}
              employee={employee}
              signature={reviewed.signature}
              sendInquiry={async (input) => {
                if (inquiryCountOf(reviewed.signature, employee.id) >= MAX_INQUIRIES_PER_SLIP) return "limit";
                recordInquiry(reviewed.signature, employee.id, input);
                return "ok";
              }}
            />
          </IdentityGate>
        );
      }
    }
  }

  // 이 브라우저에 없으면 서버(다른 기기로 보낸 명세서)에서 찾는다
  return <RemoteView id={id} />;
}

/** 다른 기기에서 여는 명세서: 비밀번호를 서버에서 확인하고 맞으면 내용을 받아 온다 */
function RemoteView({ id }: { id: string }) {
  const t = MESSAGES[useLang()];
  const [exists, setExists] = useState<boolean | null>(null);
  const [payload, setPayload] = useState<SharePayload | null>(null);
  // 명세서를 열 때 맞힌 비밀번호. 문의를 보낼 때 서버가 본인인지 다시 확인한다
  const [secret, setSecret] = useState("");

  useEffect(() => {
    let alive = true;
    shareExists(id).then((ok) => alive && setExists(ok));
    return () => {
      alive = false;
    };
  }, [id]);

  if (payload) {
    return (
      <PayslipWithActions
        batch={payload.batch}
        employee={payload.employee}
        context={payload.context}
        sendInquiry={(input) => sendRemoteInquiry(id, secret, input.items, input.message)}
      />
    );
  }
  if (exists === null) return <p className="mx-auto max-w-md text-center text-sm text-muted-foreground">{t.loading}</p>;
  if (exists) {
    return (
      <SecretForm
        onSubmit={async (value) => {
          const r = await openShare(id, value);
          if (r.status === "ok") {
            setSecret(value);
            setPayload(r.payload);
            return "ok";
          }
          return r.status === "not-found" ? "error" : r.status;
        }}
      />
    );
  }
  return (
    <div className={`${box} text-center`}>
      <h1 className="text-lg font-semibold">{t.notFoundTitle}</h1>
      <p className="text-sm text-muted-foreground">{t.notFoundText}</p>
    </div>
  );
}
