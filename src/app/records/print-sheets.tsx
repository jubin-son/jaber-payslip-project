"use client";
// 월별 기록에서 PDF로 저장: 명세서를 화면 밖(body 바로 아래)에 한 장씩 그려 두고 브라우저 인쇄 창을 연다.
// 인쇄할 때는 이 영역만 나오게 globals.css에서 나머지를 숨긴다. 직원 한 명이 한 쪽을 쓴다.
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { PayslipCard } from "@/app/payslips/payslip-card";
import type { EmployeePay, PayrollBatch } from "@/types/payroll";

export function PrintSheets({
  batch,
  employees,
  fileName,
  onDone,
}: {
  batch: PayrollBatch;
  employees: EmployeePay[];
  /** 인쇄 창은 페이지 제목을 PDF 기본 파일 이름으로 쓴다 */
  fileName: string;
  onDone: () => void;
}) {
  useEffect(() => {
    const title = document.title;
    window.addEventListener("afterprint", onDone);
    // 명세서가 화면에 그려진 다음에 인쇄 창을 연다
    const timer = setTimeout(() => {
      document.title = fileName;
      window.print();
    }, 100);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("afterprint", onDone);
      document.title = title;
    };
  }, [fileName, onDone]);

  return createPortal(
    <div className="print-sheets">
      {employees.map((e) => (
        <div key={e.id} className="print-sheet">
          <PayslipCard batch={batch} employee={e} />
        </div>
      ))}
    </div>,
    document.body,
  );
}
