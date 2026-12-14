"""첫 화면 '샘플로 해보기'용 급여대장 2개를 만든다 (모두 가상 데이터).
- sample-payroll.xlsx          11월: 사전에 없는 '우수사원포상금' 열이 있어 업로드 때 AI 추천이 나온다
- sample-payroll-2026-10.xlsx  10월: 대시보드(전월 대비)와 4대보험(입사·퇴사)에 쓰는 지난달 기록
사용법: 11월 원본(포상금 열이 없는 파일)을 주고 실행한다
  git show a52563a:public/samples/sample-payroll.xlsx > 원본.xlsx
  python3 scripts/make-sample-payroll.py 원본.xlsx
"""
import sys
from copy import copy

import openpyxl

SRC = sys.argv[1]
OUT = "public/samples"
AWARD = "우수사원포상금"

# 열 번호 (포상금 열을 넣은 뒤)
NO, NAME, HIRE, DAYS, HOURS, BASE, AWARD_COL, GROSS = 1, 2, 4, 5, 6, 10, 16, 17
TAX, LOCAL, ADVANCE, DEDUCT, NET = 22, 23, 24, 25, 26


def copy_style(a, b):
    b.font, b.fill, b.border = copy(a.font), copy(a.fill), copy(a.border)
    b.alignment, b.number_format = copy(a.alignment), a.number_format


def totals(ws, first, total):
    """지급액계·공제액계·차인지급액과 맨 아래 합계를 다시 계산한다"""
    val = lambda r, c: ws.cell(r, c).value or 0
    for r in range(first, total):
        ws.cell(r, GROSS).value = sum(val(r, c) for c in range(BASE, GROSS))
        ws.cell(r, DEDUCT).value = sum(val(r, c) for c in range(GROSS + 1, DEDUCT))
        ws.cell(r, NET).value = val(r, GROSS) - val(r, DEDUCT)
    for c in range(BASE, NET + 1):
        ws.cell(total, c).value = sum(val(r, c) for r in range(first, total))


# ---------- 11월 ----------
wb = openpyxl.load_workbook(SRC)
ws = wb["급여대장"]
merged = [str(m) for m in ws.merged_cells.ranges]
for m in merged:
    ws.unmerge_cells(m)
ws.insert_cols(AWARD_COL)
for r in range(6, 13):
    copy_style(ws.cell(r, AWARD_COL - 1), ws.cell(r, AWARD_COL))
    if r >= 8:
        ws.cell(r, AWARD_COL).value = 0
ws.cell(7, AWARD_COL).value = AWARD
shift = {"J6:P6": "J6:Q6", "Q6:X6": "R6:Y6", "Y6:Y7": "Z6:Z7"}
for m in merged:
    ws.merge_cells(shift.get(m, m))
ws.column_dimensions["P"].width = 15
# 노하윤: 기본급 250만 + 포상금 10만 (지급액계·세금은 원본과 같다)
ws.cell(9, BASE).value = 2_500_000
ws.cell(9, AWARD_COL).value = 100_000
totals(ws, 8, 12)
wb.save(f"{OUT}/sample-payroll.xlsx")

# ---------- 10월 ----------
ws["A1"], ws["B3"], ws["B4"] = "2026년 10월분 급여대장", "2026년 10월", "2026년 10월 23일"
# 신연인: 가불금 없음 / 노하윤: 포상금 없음 (과세 250만원이라 소득세도 낮다)
ws.cell(8, ADVANCE).value = 0
ws.cell(9, AWARD_COL).value = 0
ws.cell(9, TAX).value, ws.cell(9, LOCAL).value = 35_600, 3_560
# 제도인: 48시간
ws.cell(11, DAYS).value, ws.cell(11, HOURS).value, ws.cell(11, BASE).value = 12, 48, 48 * 10_500
# 오세린: 10월까지 일하고 퇴사 (11월에는 없다 → 4대보험 상실 신고 할 일). 근무 시간·금액은 한태영과 같다
ws.unmerge_cells("A12:D12")
for c in range(1, NET + 1):
    copy_style(ws.cell(12, c), ws.cell(13, c))
    copy_style(ws.cell(10, c), ws.cell(12, c))
    ws.cell(13, c).value = None
    ws.cell(12, c).value = ws.cell(10, c).value
ws.cell(13, 1).value = "합계"
ws.merge_cells("A13:D13")
ws.cell(12, NO).value, ws.cell(12, NAME).value, ws.cell(12, HIRE).value = "5", "오세린", "2026-03-05"
# 10월에는 포상금이 없어서 열도 없다
for m in [str(m) for m in ws.merged_cells.ranges]:
    ws.unmerge_cells(m)
totals(ws, 8, 13)
ws.delete_cols(AWARD_COL)
ws.column_dimensions["P"].width = 12
for m in merged:
    ws.merge_cells("A13:D13" if m == "A12:D12" else m)

# 일용직: 변수람만 5일 (하민인은 11월에 처음 나온다)
d = wb["일용직"]
d["A1"] = "2026년 10월 일용근로자 지급대장"
for c, v in enumerate([5, 170000, 850000, 750000, 100000, 2700, 270, 7650, 10620, 839380], start=4):
    d.cell(3, c).value = v
d["C3"], d["G3"], d["H3"] = "10/3,10/4,10/10,10/11,10/17", 750000, 100000
d.delete_rows(4)
wb.save(f"{OUT}/sample-payroll-2026-10.xlsx")
