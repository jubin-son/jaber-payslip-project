"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, Check, Copy, Loader2, TriangleAlert, Mail, MessageSquare, CheckCircle2, FileQuestion, FileSpreadsheet, FileText, Info, Trash2, Upload, X } from "lucide-react";
import { detectKind, readFile, type RawFile } from "@/lib/parser/read-file";
import { extractFiles } from "@/lib/parser/extract";
import { saveParseResult } from "@/lib/store";
import { takePendingFiles } from "@/lib/pending-files";
import { companyOf, getOwner, nextMemberId, ownerStore, rosterStore, settingsStore, updateBusiness, useOwner } from "@/lib/hr-store";
import { AUTO_SWITCH_WORKPLACE, findOtherWorkplace, linkEmployee } from "@/lib/jaber-match";
import { whenSwitched } from "@/lib/cloud-sync";
import { normalizeLabel } from "@/lib/parser/dictionary";
import type { JaberEmployee } from "@/lib/jaber-db";
import type { PayrollBatch } from "@/types/payroll";
import { archiveKeyOf, hasArchivedFor } from "@/lib/archive-store";
import { autoMapping, employeeKeyOf, MappingSteps, type MappingResult } from "./mapping-steps";
import { fixesOf } from "@/app/check/fixes";
import { isEmail, isPhone, mailtoLink, smsLink, numberProblems } from "@/lib/accountant-mail";
import { setCustomLinks } from "@/lib/parser/dictionary";
import { Button } from "@/components/ui/button";
import { AUTO_MAPPED_KEY } from "@/lib/auto-mapped";
import { addSampleLastMonth, SAMPLE_FILE, withoutSampleItem, withSampleContact } from "@/lib/sample-demo";

const ACCEPT = ".xlsx,.xls,.csv,.pdf";

// unsupported: xlsx·csv·pdf가 아니라 읽지 않은 파일, error: 읽다가 실패한 파일
type Item = {
  id: string;
  status: "reading" | "done" | "error" | "unsupported";
  file?: RawFile;
  name: string;
  size: number;
  error?: string;
};

/** 스캔한 PDF: 읽기는 끝났지만 글자가 없어 표를 하나도 못 찾은 PDF */
const isScannedPdf = (i: Item) => i.status === "done" && i.file?.kind === "pdf" && i.file.sheets.length === 0;

/** 같은 파일인지: 이름과 크기가 모두 같으면 같은 파일로 본다 */
const fileKey = (name: string, size: number) => `${name.normalize("NFC")}::${size}`;

export function UploadClient() {
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const [notice, setNotice] = useState<string | null>(null);
  const [converting, setConverting] = useState(false);
  // '확인하고 있어요' 화면의 진행: 몇 번째 확인 중인지, 끝난 뒤 결과(문제 없음/확인 필요)
  const [stage, setStage] = useState(0);
  const [outcome, setOutcome] = useState<"ok" | "ask" | null>(null);
  // 3/5 직원 연결 · 4/5 수당 매핑 단계에 보여 줄, 미리 읽어 본 급여대장
  const [mapping, setMapping] = useState<PayrollBatch[] | null>(null);
  // addFiles 안에서 최신 목록으로 중복을 확인하려고 둔다
  const itemsRef = useRef<Item[]>([]);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // 화면에 들어오자마자 미리 준비해 둔다: 다음 화면(확인·수정)과 PDF 읽기 도구.
  // PDF 읽기 도구는 처음 불러올 때 1초 넘게 걸려서, 파일을 올린 뒤가 아니라 지금 불러 둔다.
  useEffect(() => {
    router.prefetch("/ledger");
    router.prefetch("/check");
    import("@/lib/parser/pdf-table")
      .then((m) => m.preloadPdfReader())
      .catch(() => {
        // 미리 못 불러와도 PDF를 올릴 때 다시 불러온다
      });
  }, [router]);

  const addFiles = useCallback(async (files: FileList | File[]) => {
    const seen = new Set(itemsRef.current.map((it) => fileKey(it.name, it.size)));
    const skipped: string[] = [];
    const list = Array.from(files).filter((f) => {
      const key = fileKey(f.name, f.size);
      if (seen.has(key)) {
        skipped.push(f.name.normalize("NFC"));
        return false;
      }
      seen.add(key);
      return true;
    });
    setNotice(skipped.length ? `이미 올린 파일이라 빼 두었어요: ${skipped.join(", ")}` : null);
    if (list.length === 0) return;

    const pending: Item[] = list.map((f, i) => {
      const name = f.name.normalize("NFC");
      return {
        id: `${Date.now()}-${i}-${name}`,
        name,
        size: f.size,
        status: detectKind(name) === "unknown" ? "unsupported" : "reading",
      };
    });
    setItems((prev) => [...prev, ...pending]);
    await Promise.all(
      list.map(async (f, i) => {
        const { id, status } = pending[i];
        if (status === "unsupported") return;
        try {
          const raw = await readFile(f);
          setItems((prev) => prev.map((it) => (it.id === id ? { ...it, status: "done", file: raw } : it)));
        } catch (e) {
          const msg = readErrorMessage(e);
          setItems((prev) => prev.map((it) => (it.id === id ? { ...it, status: "error", error: msg } : it)));
        }
      }),
    );
  }, []);

  // 첫 화면의 '파일 없이 샘플로 해보기'(/upload?sample=1): 샘플 급여대장을 올린 상태로 시작한다
  const sampleLoaded = useRef(false);
  useEffect(() => {
    if (sampleLoaded.current || new URLSearchParams(window.location.search).get("sample") !== "1") return;
    sampleLoaded.current = true;
    fetch("/samples/sample-payroll.xlsx")
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.blob();
      })
      .then(async (b) => {
        await addFiles([new File([b], SAMPLE_FILE, { type: b.type })]);
        setNotice("샘플 급여대장을 올려 두었어요. 아래 '명세서 변환하기'를 눌러 보세요.");
      })
      .catch(() => setNotice("샘플 파일을 불러오지 못했어요. 급여대장 파일을 직접 올려 주세요."));
  }, [addFiles]);

  // 첫 화면에서 놓은 파일: 받아서 읽고, 문제가 없으면 '명세서 변환하기'까지 이어서 누른다
  const autoConvert = useRef(false);
  useEffect(() => {
    const fromHome = takePendingFiles();
    if (fromHome.length === 0) return;
    autoConvert.current = true;
    void addFiles(fromHome);
  }, [addFiles]);

  const scanned = items.filter(isScannedPdf);
  const done = items.filter((i) => i.status === "done" && !isScannedPdf(i));
  const reading = items.filter((i) => i.status === "reading");
  // 스캔 PDF도 빼야 진행한다. 그냥 넘어가면 그 파일 직원들이 말없이 빠지기 때문
  const problems = items.filter((i) => i.status === "error" || i.status === "unsupported" || isScannedPdf(i));
  const canOrganize = done.length > 0 && reading.length === 0 && problems.length === 0;
  const blockReason =
    reading.length > 0
      ? `파일 ${reading.length}개를 읽는 중이에요. 잠시만 기다려 주세요.`
      : problems.length > 0
        ? `변환할 수 없는 파일 ${problems.length}개를 빼야 진행할 수 있어요.`
        : null;
  const isSample = done.length > 0 && done.every((i) => i.name === SAMPLE_FILE);
  const allSelected = items.length > 0 && selected.size === items.length;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** '명세서 변환하기': 지금 사전·명부로 한 번 읽어 보고, 직원 연결·수당 매핑 단계를 보여 준다 */
  async function convert() {
    const files = done.map((i) => i.file!);
    let switchedTo: string | null = null;
    // 로그인 전 임시: 파일이 다른 사업장 것이면 그 사업장으로 바꾼 뒤 읽는다 (안 바꾸면 직원이 전부 '못 찾음'이 된다)
    if (AUTO_SWITCH_WORKPLACE) {
      try {
        const before = getOwner();
        setCustomLinks(before?.business.itemLinks ?? []);
        const probe = extractFiles(files, rosterStore.get());
        const other = before ? findOtherWorkplace(probe.batches, before.workplaces) : undefined;
        if (other) {
          ownerStore.set(() => other.code);
          await whenSwitched();
          switchedTo = other.name;
        }
      } catch (e) {
        console.error("사업장 자동 전환 실패:", e);
      }
    }
    const owner = getOwner();
    const links = owner?.business.itemLinks ?? [];
    setCustomLinks(isSample ? withoutSampleItem(links) : links);
    try {
      const result = extractFiles(files, rosterStore.get(), owner?.workplaces);
      if (result.batches.length === 0) {
        const why = result.skipped.map((x) => `${x.fileName}: ${x.reason}`).join(" / ");
        setNotice(`급여 표를 찾지 못했어요. ${why}`);
        return;
      }
      setNotice(switchedTo ? `파일에 적힌 상호를 보고 사업장을 ${switchedTo}(으)로 바꿨어요.` : null);
      try {
        sessionStorage.removeItem(AUTO_MAPPED_KEY);
      } catch {}
      // 첫 달은 직접 확인하고, 이미 변환해 둔 사업장이라 직원·항목이 전부 자동으로 이어지면 이 단계를 건너뛴다
      const known = result.batches.every((b) => hasArchivedFor(archiveKeyOf(b).split("|")[0]));
      // 샘플로 해보기는 기능을 구경하는 자리라, 여러 번 해도 이 단계를 늘 보여 준다
      const auto = known && !isSample ? autoMapping(result.batches) : null;
      if (auto) {
        try {
          sessionStorage.setItem(AUTO_MAPPED_KEY, JSON.stringify({ employees: auto.employeeCount, items: auto.itemCount }));
        } catch {}
        void applyMapping(auto.result);
        return;
      }
      setMapping(result.batches);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      console.error("급여대장 읽기 실패:", e);
      setNotice("파일을 정리하다가 문제가 생겼어요. 파일을 확인하고 다시 시도해 주세요.");
    }
  }

  /**
   * 직원 연결·수당 매핑에서 고른 대로 명부와 '엑셀 항목 연결'을 저장하고, 다시 읽어 명세서로 변환한다.
   * 숫자가 안 맞는 직원이 없으면 바로 급여대장 화면으로, 있으면 세무사에게 보낼 문의 내용 화면으로 간다.
   */
  async function applyMapping(r: MappingResult) {
    const owner = getOwner();
    // 1) 신규 생성 직원을 임직원 명부에 등록한다
    const before = rosterStore.get() ?? [];
    const roster = isSample ? before.map(withSampleContact) : [...before];
    const today = new Date().toISOString().slice(0, 10);
    const linkTo = new Map<string, JaberEmployee>();
    for (const { row, choice } of r.employees) {
      if ("memberId" in choice) {
        const s = roster.find((x) => x.memberId === choice.memberId);
        if (s) linkTo.set(row.key, s);
        continue;
      }
      const code = row.companyCode ?? owner?.login;
      if (!code) continue;
      const created: JaberEmployee = {
        memberId: nextMemberId(roster),
        companyCode: code,
        companyName: row.companyName,
        name: row.name,
        ...(row.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(row.birthDate) ? { birthDate: row.birthDate } : {}),
        kakaoConsent: false,
        registeredAt: today,
      };
      const added = isSample ? withSampleContact(created) : created;
      roster.push(added);
      linkTo.set(row.key, added);
    }
    if (roster.length !== before.length || roster.some((e, n) => e !== before[n])) rosterStore.set(() => roster);

    // 2) 고른 계정과목 연결을 기본 관리 '엑셀 항목 연결'에 더한다 (같은 표기는 새 값으로)
    if (owner && r.links.length > 0) {
      const keys = new Set(r.links.map((l) => normalizeLabel(l.label)));
      updateBusiness(owner.login, (b) => ({ ...b, itemLinks: [...b.itemLinks.filter((l) => !keys.has(normalizeLabel(l.label))), ...r.links] }));
    }

    setMapping(null);
    setConverting(true);
    setStage(0);
    setOutcome(null);
    // 팝업이 화면에 한 번 그려진 다음에 계산을 시작한다
    await new Promise<void>((res) => requestAnimationFrame(() => requestAnimationFrame(() => res())));
    try {
      const latest = getOwner();
      const saved = latest?.business.itemLinks ?? [];
      // 지운 항목은 이번 변환에서만 '명세서에서 빼기'로 읽는다 (열을 읽지 않으니 합계·검산도 그에 맞게 된다)
      setCustomLinks([...saved, ...r.removedItems.map((label) => ({ label, category: "무시" as const }))]);
      let result;
      try {
        result = extractFiles(
          done.map((i) => i.file!),
          rosterStore.get(),
          latest?.workplaces,
        );
      } finally {
        setCustomLinks(saved);
      }
      // 3) 지운 직원 줄을 빼고, 담당자가 고른 직원으로 잇고(동명이인·이름 표기가 다른 경우), 고친 이름을 넣는다
      const removed = new Set(r.removedEmployees);
      const renamed = new Map(r.employees.map(({ row }) => [row.key, row.name]));
      for (const b of result.batches) {
        b.employees = b.employees.filter((e) => !removed.has(employeeKeyOf(b, e)));
        for (const e of b.employees) {
          const key = employeeKeyOf(b, e);
          const pick = linkTo.get(key);
          if (pick) linkEmployee(e, pick);
          const name = renamed.get(key);
          if (name && name !== e.name) e.name = name;
          for (const i of [...e.earnings, ...e.deductions]) {
            const label = r.itemLabels[normalizeLabel(i.label)];
            if (label) i.label = label;
          }
        }
      }
      result.batches = result.batches.filter((b) => b.employees.length > 0);
      saveParseResult(result);
      // 샘플은 지난달 기록도 넣어, 대시보드의 전월 비교와 4대보험 할 일이 바로 보이게 한다
      if (isSample) await addSampleLastMonth().catch((e) => console.error("샘플 지난달 기록 넣기 실패:", e));
      // 계산은 금방 끝나지만 '확인하는 중'이라는 느낌이 들도록 단계를 하나씩 보여 준다
      for (let n = 1; n <= CHECK_STEPS.length; n++) {
        await sleep(STEP_MS);
        setStage(n);
      }
      const ask = result.batches.some((b) => (numberProblems(b).length > 0 || fixesOf(b).length > 0));
      setOutcome(ask ? "ask" : "ok");
      await sleep(RESULT_MS);
      // 팝업은 다음 화면이 뜰 때까지 그대로 둔다(converting을 끄지 않음)
      router.push(ask ? "/check" : "/ledger");
    } catch (e) {
      console.error("명세서 변환 실패:", e);
      setConverting(false);
      setNotice("변환하다가 문제가 생겼어요. 파일을 확인하고 다시 시도해 주세요.");
    }
  }

  useEffect(() => {
    if (!autoConvert.current || converting || reading.length > 0 || items.length === 0) return;
    // 한 번만 시도한다. 변환할 수 없는 파일이 섞였으면 목록에서 이유를 보고 직접 고르게 둔다
    autoConvert.current = false;
    if (canOrganize) void convert();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- convert는 지금 목록으로 돌면 된다
  }, [items, converting, reading.length, canOrganize]);

  function remove(ids: Set<string>) {
    setItems((prev) => prev.filter((p) => !ids.has(p.id)));
    setSelected((prev) => new Set([...prev].filter((id) => !ids.has(id))));
  }

  if (mapping) {
    return (
      <div className="flex flex-col gap-4">
        {notice && (
          <div role="status" className="flex items-start gap-3 rounded-2xl bg-sky-50 px-5 py-4 text-sm text-sky-800">
            <Info className="mt-0.5 size-4 shrink-0" />
            <span className="flex-1">{notice}</span>
          </div>
        )}
        <MappingSteps
          batches={mapping}
          roster={rosterStore.get() ?? []}
          onCancel={() => setMapping(null)}
          onDone={(r) => void applyMapping(r)}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files);
        }}
        className={`flex cursor-pointer flex-col items-center gap-2 rounded-3xl border-2 border-dashed bg-white p-12 text-center transition-colors ${
          dragging ? "border-indigo-500 bg-indigo-50" : "border-neutral-300 hover:border-indigo-400 hover:bg-indigo-50/40"
        }`}
      >
        <span className="mb-2 flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-indigo-300 text-white">
          <Upload className="size-7" />
        </span>
        <span className="text-lg font-semibold">급여대장 파일을 끌어다 놓거나 눌러서 고르세요</span>
        <span className="text-sm text-muted-foreground">엑셀(xlsx), CSV, PDF · 여러 파일 한 번에 가능</span>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT}
          className="sr-only"
          onChange={(e) => {
            if (e.target.files?.length) void addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </label>

      {notice && (
        <div role="status" className="flex items-start gap-3 rounded-2xl bg-sky-50 px-5 py-4 text-sm text-sky-800">
          <Info className="mt-0.5 size-4 shrink-0" />
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="안내 닫기" className="text-sky-600 hover:text-sky-900">
            <X className="size-4" />
          </button>
        </div>
      )}

      {items.length > 0 && (
        <section className="overflow-hidden rounded-3xl bg-white shadow-[0_4px_24px_rgba(0,0,0,0.05)] ring-1 ring-neutral-200/70">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 px-5 py-4">
            <label className="flex cursor-pointer items-center gap-3 text-sm font-semibold">
              <input
                type="checkbox"
                className="size-4 accent-neutral-900"
                checked={allSelected}
                onChange={() => setSelected(allSelected ? new Set() : new Set(items.map((i) => i.id)))}
                aria-label="전체 선택"
              />
              올린 파일 {items.length}개
              {selected.size > 0 && <span className="font-medium text-indigo-600">· {selected.size}개 선택</span>}
            </label>
            <Button variant="outline" size="sm" disabled={selected.size === 0} onClick={() => remove(selected)}>
              <Trash2 /> 선택 삭제
            </Button>
          </div>

          <ul className="divide-y divide-neutral-100">
            {items.map((it) => (
              <FileRow
                key={it.id}
                item={it}
                checked={selected.has(it.id)}
                onToggle={() => toggle(it.id)}
                onRemove={() => remove(new Set([it.id]))}
              />
            ))}
          </ul>
        </section>
      )}

      {scanned.length > 0 && <ScanRequest names={scanned.map((s) => s.name)} />}

      {items.length > 0 && (
        <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-end">
          {blockReason && (
            <div className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-2 text-sm sm:justify-end">
              <span className={`flex items-center gap-1.5 ${problems.length > 0 && reading.length === 0 ? "text-destructive" : "text-muted-foreground"}`}>
                <AlertCircle className="size-4 shrink-0" />
                {blockReason}
              </span>
              {problems.length > 0 && reading.length === 0 && (
                <Button variant="outline" size="sm" onClick={() => remove(new Set(problems.map((p) => p.id)))}>
                  문제 있는 파일 빼기
                </Button>
              )}
            </div>
          )}
          <Button size="lg" disabled={!canOrganize || converting} onClick={() => void convert()}>
            명세서 변환하기 <ArrowRight />
          </Button>
        </div>
      )}

      {converting && <ConvertingDialog stage={stage} outcome={outcome} />}
    </div>
  );
}

/** 세무사·노무사에게 보낼 재요청 메일 (확인·수정 화면의 문의 메일처럼 비즈니스 말투) */
function scanRequest(names: string[], to: string, companyName?: string, ownerName?: string): { subject: string; body: string; sms: string } {
  const from = companyName ? `${companyName}${ownerName ? ` ${ownerName}` : ""}` : "";
  return {
    subject: `${companyName ? `[${companyName}] ` : ""}급여대장 파일 재요청 (스캔본)`,
    body: [
      `안녕하십니까, ${to}님.`,
      from ? `${companyName}입니다.` : "",
      `보내 주신 급여대장(${names.join(", ")})이 스캔본(이미지)으로 되어 있어 급여명세서 프로그램에서 내용을 읽을 수 없습니다.`,
      "번거로우시겠지만 급여 프로그램에서 내려받은 엑셀(xlsx) 파일이나 원본 PDF로 다시 보내 주실 수 있을까요?",
      "",
      "감사합니다.",
      from ? `${from} 드림` : "",
    ]
      .filter((l, i, a) => l !== "" || (i > 0 && a[i - 1] !== ""))
      .join("\n"),
    // 문자는 짧게: 제목·인사·서명 없이 본문만
    sms: [
      `${companyName ? `${companyName}입니다. ` : ""}보내 주신 급여대장(${names.join(", ")})이 스캔본이라 프로그램에서 읽을 수 없습니다.`,
      "번거로우시겠지만 엑셀(xlsx) 파일이나 원본 PDF로 다시 보내 주실 수 있을까요? 감사합니다.",
    ].join("\n"),
  };
}

/** 스캔 PDF 안내: 아직 읽을 수 없으니 원본 파일을 다시 받도록 요청 문구를 복사하거나 메일로 보내게 한다 */
function ScanRequest({ names }: { names: string[] }) {
  const [copied, setCopied] = useState(false);
  const owner = useOwner();
  const settings = settingsStore.use();
  // 어느 사업장 파일인지 읽을 수 없으니, 로그인한 사업장의 세무사·노무사 정보를 쓴다
  const company = companyOf(settings, owner?.company.code) ?? owner?.company;
  const writer = company?.payrollWriter === "노무사" ? "노무사" : "세무사";
  const office = company?.payrollOffice;
  const email = company?.payrollEmail && isEmail(company.payrollEmail) ? company.payrollEmail : "";
  const phone = company?.payrollPhone && isPhone(company.payrollPhone) ? company.payrollPhone : "";
  const { subject, body, sms } = scanRequest(names, office ? `${office} ${writer}` : writer, company?.name, company?.owner);

  async function copy() {
    const text = `제목: ${subject}\n\n${body}`;
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      // 클립보드 권한이 막힌 브라우저(카카오톡 안 브라우저 등)는 예전 방식으로 복사한다
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      ok = document.execCommand("copy");
      ta.remove();
    }
    if (!ok) return; // 그래도 안 되면 아래 문구를 길게 눌러 직접 복사하면 된다
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <section className="flex flex-col gap-3 rounded-3xl bg-amber-50 px-5 py-5 text-sm text-amber-900 ring-1 ring-amber-200">
      <div className="flex items-start gap-3">
        <FileQuestion className="mt-0.5 size-5 shrink-0" />
        <div className="flex flex-col gap-1">
          <p className="font-semibold">스캔한 PDF는 아직 읽지 못해요</p>
          <p className="text-amber-800">
            종이를 스캔하거나 사진으로 만든 PDF는 글자가 아니라 그림이라서 금액을 읽을 수 없어요. {writer}님께 엑셀이나 원본 PDF로
            다시 받아 주세요. 아래 문구를 복사하거나 메일로 바로 보낼 수 있어요.
          </p>
        </div>
      </div>
      <div className="rounded-2xl bg-white px-4 py-3 text-neutral-800 ring-1 ring-amber-200">
        <p className="mb-2 border-b border-neutral-100 pb-2 font-semibold">{subject}</p>
        <p className="whitespace-pre-wrap leading-relaxed select-all">{body}</p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
        <span className="text-xs text-amber-800 sm:mr-auto">
          {email || phone
            ? `받는 사람: ${[email, phone].filter(Boolean).join(" · ")}`
            : `${writer} 연락처가 없어요. 메일·문자 앱에서 받는 사람을 넣어 주세요.`}
        </span>
        <div className="grid grid-cols-3 gap-2 sm:flex">
          <Button variant="outline" size="sm" onClick={() => void copy()}>
            {copied ? <Check /> : <Copy />} {copied ? "복사했어요" : "요청 문구 복사"}
          </Button>
          <Button variant="outline" size="sm" asChild>
            <a href={smsLink(phone, sms)} title="컴퓨터에서는 문자 앱이 열리지 않을 수 있어요">
              <MessageSquare /> 문자로 보내기
            </a>
          </Button>
          <Button size="sm" asChild>
            <a href={mailtoLink(email, subject, body)}>
              <Mail /> 메일로 보내기
            </a>
          </Button>
        </div>
      </div>
    </section>
  );
}

const CHECK_STEPS = ["파일을 읽고 있어요", "금액이 맞는지 계산하고 있어요", "직원 정보를 맞춰 보고 있어요"];
/** 한 단계를 보여 주는 시간 */
const STEP_MS = 700;
/** 결과('문제 없어요' 등)를 보여 주는 시간 */
const RESULT_MS = 900;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 확인하는 동안 띄우는 팝업. 닫기 버튼 없이, 끝나면 다음 화면으로 넘어간다 */
function ConvertingDialog({ stage, outcome }: { stage: number; outcome: "ok" | "ask" | null }) {
  const title = outcome === "ok" ? "문제 없어요" : outcome === "ask" ? "확인이 필요한 곳이 있어요" : "확인하고 있어요";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-900/40 px-4 backdrop-blur-sm">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-busy={outcome === null}
        aria-labelledby="converting-title"
        className="flex w-full max-w-sm flex-col items-center gap-6 rounded-3xl bg-white px-8 py-10 text-center shadow-[0_24px_60px_rgba(0,0,0,0.2)]"
      >
        <span
          className={`flex size-16 items-center justify-center rounded-full transition-colors ${
            outcome === "ok" ? "bg-emerald-100 text-emerald-600" : outcome === "ask" ? "bg-amber-100 text-amber-600" : "bg-indigo-50 text-indigo-600"
          }`}
        >
          {outcome === "ok" ? <CheckCircle2 className="size-9" /> : outcome === "ask" ? <TriangleAlert className="size-8" /> : <Loader2 className="size-8 animate-spin" />}
        </span>
        <h2 id="converting-title" className="text-xl font-bold">
          {title}
        </h2>
        <ul className="flex w-full flex-col gap-3 text-left text-sm">
          {CHECK_STEPS.map((label, i) => {
            const state = i < stage ? "done" : i === stage ? "doing" : "todo";
            return (
              <li key={label} className={`flex items-center gap-3 transition-colors ${state === "todo" ? "text-neutral-300" : state === "doing" ? "font-medium text-neutral-900" : "text-neutral-500"}`}>
                <span className="flex size-5 shrink-0 items-center justify-center">
                  {state === "done" ? <Check className="size-5 text-emerald-600" /> : state === "doing" ? <Loader2 className="size-4 animate-spin text-indigo-600" /> : <span className="size-2 rounded-full bg-neutral-200" />}
                </span>
                {label}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function FileRow({
  item,
  checked,
  onToggle,
  onRemove,
}: {
  item: Item;
  checked: boolean;
  onToggle: () => void;
  onRemove: () => void;
}) {
  const f = item.file;
  const kind = f?.kind ?? kindFromName(item.name);
  const bad = item.status === "error" || item.status === "unsupported" || isScannedPdf(item);
  const Icon = item.status === "unsupported" ? FileQuestion : kind === "pdf" ? FileText : FileSpreadsheet;
  return (
    <li className={`flex items-center gap-4 px-5 py-4 transition-colors ${bad ? "bg-red-50/70" : checked ? "bg-indigo-50/60" : "hover:bg-neutral-50"}`}>
      <input
        type="checkbox"
        className="size-4 shrink-0 accent-neutral-900"
        checked={checked}
        onChange={onToggle}
        aria-label={`${item.name} 선택`}
      />
      <span
        className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
          bad ? "bg-red-100 text-red-500" : kind === "pdf" ? "bg-rose-50 text-rose-500" : kind === "csv" ? "bg-sky-50 text-sky-600" : "bg-emerald-50 text-emerald-600"
        }`}
      >
        <Icon className="size-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-semibold" title={item.name}>
          {item.name}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          <span>{kind.toUpperCase()}</span>
          <span>· {formatSize(item.size)}</span>
          {item.status === "reading" && <span>· 읽는 중…</span>}
          {item.status === "unsupported" && (
            <span className="font-medium text-destructive">· 올릴 수 없는 형식이에요 (엑셀·CSV·PDF만 가능)</span>
          )}
          {item.status === "error" && <span className="font-medium text-destructive">· {item.error}</span>}
          {f && f.kind !== "pdf" && <span>· 시트 {f.sheets.length}개</span>}
          {f && f.kind === "pdf" && f.sheets.length > 0 && <span>· 표 {f.sheets.length}쪽 읽음</span>}
          {f?.encoding && <span>· {encodingLabel(f.encoding)}</span>}
          {f?.warnings.map((w) => (
            <span key={w} className="text-amber-600">
              · {w}
            </span>
          ))}
        </span>
      </div>
      {item.status === "done" && !isScannedPdf(item) && <CheckCircle2 className="hidden size-5 shrink-0 text-indigo-500 sm:block" aria-label="읽기 완료" />}
      <Button variant="ghost" size="icon-sm" onClick={onRemove} aria-label={`${item.name} 삭제`}>
        <X />
      </Button>
    </li>
  );
}

/** 읽기 실패 이유를 담당자가 알아들을 말로 바꾼다 (원문은 콘솔에 남긴다) */
function readErrorMessage(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  console.warn("파일 읽기 실패:", raw);
  // 엑셀 암호 파일은 SheetJS가 "File is password-protected"로 알려준다. 깨진 ZIP의 "encryption" 오류와 구분한다
  if (/password/i.test(raw)) return "암호가 걸린 파일이에요. 암호를 풀고 다시 올려 주세요";
  return "파일이 손상됐거나 내용을 읽을 수 없어요";
}

function kindFromName(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return ext === "xls" ? "xlsx" : ext;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

function encodingLabel(e: NonNullable<RawFile["encoding"]>): string {
  return e === "cp949" ? "한글 CSV (CP949)" : e === "utf-8-bom" ? "UTF-8 (BOM)" : "UTF-8";
}
