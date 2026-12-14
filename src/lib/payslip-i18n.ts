// 직원이 여는 명세서(/p/[id])의 다국어 글. 외국인 직원이 자기 명세서를 읽을 수 있게 한다.
// - 미리 정해 둔 번역표만 쓴다. AI나 외부 번역 서비스를 부르지 않아 급여 정보가 밖으로 나가지 않는다.
// - 금액은 바꾸지 않는다. 항목은 번역한 이름 옆에 급여대장의 원래 이름을 같이 보여 준다 (담당자와 이야기할 때 필요하다).
// - Messages에 칸을 추가하면 네 언어를 모두 채워야 타입 검사를 통과한다.
// - PDF는 한국어로만 만든다.
import { dateText, periodText, won } from "@/lib/format";
import type { PayCategory, PayItem } from "@/types/payroll";

export const LANGS = [
  { code: "ko", label: "한국어" },
  { code: "en", label: "English" },
  { code: "vi", label: "Tiếng Việt" },
  { code: "zh", label: "中文" },
] as const;
export type Lang = (typeof LANGS)[number]["code"];
type Foreign = Exclude<Lang, "ko">;

export const isLang = (v: unknown): v is Lang => LANGS.some((l) => l.code === v);
/** HTML lang 속성. 글꼴과 화면 읽기 프로그램이 언어를 알아보게 한다 */
export const htmlLang = (lang: Lang) => (lang === "zh" ? "zh-CN" : lang);

type Messages = {
  chooseLang: string;
  loading: string;
  notFoundTitle: string;
  notFoundText: string;
  // 본인 확인
  gateTitle: string;
  gateTextBefore: string;
  gateTextBold: string;
  gateTextAfter: string;
  gatePlaceholder: string;
  gateExample: string;
  gateConfirm: string;
  gateChecking: string;
  gateWrong: string;
  gateLocked: string;
  gateError: string;
  gateNoBirthTitle: string;
  gateNoBirthText: string;
  // 명세서
  payslip: string;
  businessPayslip: string;
  payDate: string;
  netPay: string;
  earnings: string;
  deductions: string;
  totalEarnings: string;
  totalDeductions: string;
  noItems: string;
  taxFree: string;
  overtimeRule: string;
  askManager: string;
  employeeNo: string;
  birthDate: string;
  hireDate: string;
  workDays: (n: number) => string;
  workHours: (n: number) => string;
  overtimeHours: (n: number) => string;
  hourlyWage: (amount: string) => string;
  // PDF
  savePdf: string;
  savingPdf: string;
  pdfError: string;
  pdfNote: string;
  // 문의
  inquiryOpen: string;
  inquiryAgain: string;
  inquiryTitle: string;
  inquiryText: string;
  inquiryEarnings: string;
  inquiryDeductions: string;
  inquiryMessage: string;
  inquiryPlaceholder: string;
  inquiryClose: string;
  inquirySend: string;
  inquirySending: string;
  inquirySent: (n: number) => string;
  inquirySentText: string;
  inquiryPreview: string;
  inquiryLimit: string;
  inquiryError: string;
};

export const MESSAGES: Record<Lang, Messages> = {
  ko: {
    chooseLang: "언어 선택",
    loading: "불러오는 중…",
    notFoundTitle: "명세서를 찾을 수 없어요",
    notFoundText: "링크가 잘못됐거나 기간이 지난 명세서예요. 담당자에게 문의해 주세요.",
    gateTitle: "본인 확인",
    gateTextBefore: "급여명세서는 개인정보라서 본인만 볼 수 있어요. ",
    gateTextBold: "생년월일 6자리",
    gateTextAfter: "를 입력해 주세요.",
    gatePlaceholder: "생년월일 6자리",
    gateExample: "예) 1979년 1월 26일생이면 790126",
    gateConfirm: "확인",
    gateChecking: "확인 중…",
    gateWrong: "맞지 않아요. 생년월일 6자리를 다시 확인해 주세요.",
    gateLocked: "비밀번호를 여러 번 틀려서 잠겼어요. 담당자에게 문의해 주세요.",
    gateError: "확인하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.",
    gateNoBirthTitle: "본인 확인을 할 수 없어요",
    gateNoBirthText: "이 직원은 생년월일이 등록되어 있지 않아서 열 수 없어요. 담당자에게 문의해 주세요.",
    payslip: "급여명세서",
    businessPayslip: "사업소득 지급명세서",
    payDate: "지급일",
    netPay: "실지급액",
    earnings: "지급 내역",
    deductions: "공제 내역",
    totalEarnings: "지급 합계",
    totalDeductions: "공제 합계",
    noItems: "항목이 없어요",
    taxFree: "비과세",
    overtimeRule: "연장·야간·휴일근로 가산율: 통상임금의 50%",
    askManager: "문의는 급여 담당자에게 해 주세요.",
    employeeNo: "사번",
    birthDate: "생년월일",
    hireDate: "입사일",
    workDays: (n) => `근무 ${n}일`,
    workHours: (n) => `근로 ${n}시간`,
    overtimeHours: (n) => `연장 ${n}시간`,
    hourlyWage: (a) => `시급 ${a}`,
    savePdf: "PDF로 저장",
    savingPdf: "PDF 만드는 중…",
    pdfError: "PDF를 만들지 못했어요. 잠시 후 다시 눌러 주세요.",
    pdfNote: "PDF는 한국어로 저장돼요.",
    inquiryOpen: "급여 담당자에게 문의하기",
    inquiryAgain: "다른 문의 보내기",
    inquiryTitle: "급여 담당자에게 문의",
    inquiryText: "궁금한 항목을 고르고 내용을 적어 주세요. 급여 담당자에게 전달돼요.",
    inquiryEarnings: "지급 항목",
    inquiryDeductions: "공제 항목",
    inquiryMessage: "내용",
    inquiryPlaceholder: "예: 이번 달 연장수당이 지난달보다 적은 이유가 궁금해요.",
    inquiryClose: "닫기",
    inquirySend: "보내기",
    inquirySending: "보내는 중…",
    inquirySent: (n) => `문의를 보냈어요${n > 1 ? ` (${n}건)` : ""}`,
    inquirySentText: "급여 담당자가 확인한 뒤 따로 연락드려요.",
    inquiryPreview: "담당자 미리보기라서 문의가 보내지지 않아요. 직원이 링크로 열면 보낼 수 있어요.",
    inquiryLimit: "이 명세서로 보낼 수 있는 문의 수를 넘었어요. 급여 담당자에게 직접 연락해 주세요.",
    inquiryError: "문의를 보내지 못했어요. 잠시 뒤에 다시 보내 주세요.",
  },
  en: {
    chooseLang: "Choose language",
    loading: "Loading…",
    notFoundTitle: "Payslip not found",
    notFoundText: "The link is wrong or the payslip has expired. Please ask your manager.",
    gateTitle: "Confirm it's you",
    gateTextBefore: "Your payslip is private, so only you can open it. Enter your ",
    gateTextBold: "6-digit date of birth (YYMMDD)",
    gateTextAfter: ".",
    gatePlaceholder: "YYMMDD",
    gateExample: "Example: born January 26, 1979 → 790126",
    gateConfirm: "Confirm",
    gateChecking: "Checking…",
    gateWrong: "That doesn't match. Check the 6 digits (year, month, day) and try again.",
    gateLocked: "Locked after too many wrong tries. Please ask your manager.",
    gateError: "We couldn't check it. Check your internet connection and try again.",
    gateNoBirthTitle: "We can't confirm it's you",
    gateNoBirthText: "Your date of birth isn't registered, so this payslip can't be opened. Please ask your manager.",
    payslip: "Payslip",
    businessPayslip: "Business income statement",
    payDate: "Pay date",
    netPay: "Net pay (amount you receive)",
    earnings: "Earnings",
    deductions: "Deductions",
    totalEarnings: "Total earnings",
    totalDeductions: "Total deductions",
    noItems: "No items",
    taxFree: "Tax-free",
    overtimeRule: "Extra rate for overtime, night and holiday work: 50% of the ordinary wage",
    askManager: "If you have a question, please ask your payroll manager.",
    employeeNo: "Employee no.",
    birthDate: "Date of birth",
    hireDate: "Start date",
    workDays: (n) => `Days worked: ${n}`,
    workHours: (n) => `Hours worked: ${n}`,
    overtimeHours: (n) => `Overtime hours: ${n}`,
    hourlyWage: (a) => `Hourly wage: ${a}`,
    savePdf: "Save as PDF",
    savingPdf: "Making the PDF…",
    pdfError: "We couldn't make the PDF. Please try again in a moment.",
    pdfNote: "The PDF is saved in Korean. If it doesn't save inside an app such as KakaoTalk, open this page in Chrome or Safari.",
    inquiryOpen: "Ask the payroll manager",
    inquiryAgain: "Send another question",
    inquiryTitle: "Ask the payroll manager",
    inquiryText: "Choose the items you want to ask about. Item names are sent in Korean; your message is sent exactly as you write it.",
    inquiryEarnings: "Earnings",
    inquiryDeductions: "Deductions",
    inquiryMessage: "Message",
    inquiryPlaceholder: "Example: Why is my overtime pay lower than last month?",
    inquiryClose: "Close",
    inquirySend: "Send",
    inquirySending: "Sending…",
    inquirySent: (n) => (n > 1 ? `Questions sent (${n})` : "Question sent"),
    inquirySentText: "Your payroll manager will check it and contact you.",
    inquiryPreview: "This is the manager's preview, so questions can't be sent. Employees can send them from their own link.",
    inquiryLimit: "You've reached the limit of questions for this payslip. Please contact your payroll manager directly.",
    inquiryError: "We couldn't send your question. Please try again in a moment.",
  },
  vi: {
    chooseLang: "Chọn ngôn ngữ",
    loading: "Đang tải…",
    notFoundTitle: "Không tìm thấy phiếu lương",
    notFoundText: "Đường dẫn không đúng hoặc phiếu lương đã hết hạn. Vui lòng hỏi người phụ trách.",
    gateTitle: "Xác nhận danh tính",
    gateTextBefore: "Phiếu lương là thông tin cá nhân nên chỉ bạn mới xem được. Hãy nhập ",
    gateTextBold: "6 số ngày sinh (năm-tháng-ngày)",
    gateTextAfter: ".",
    gatePlaceholder: "6 số ngày sinh",
    gateExample: "Ví dụ: sinh ngày 26 tháng 1 năm 1979 → 790126",
    gateConfirm: "Xác nhận",
    gateChecking: "Đang kiểm tra…",
    gateWrong: "Không đúng. Hãy kiểm tra lại 6 số theo thứ tự năm, tháng, ngày.",
    gateLocked: "Đã bị khóa vì nhập sai nhiều lần. Vui lòng hỏi người phụ trách.",
    gateError: "Không kiểm tra được. Hãy kiểm tra kết nối mạng và thử lại.",
    gateNoBirthTitle: "Không thể xác nhận danh tính",
    gateNoBirthText: "Ngày sinh của bạn chưa được đăng ký nên không mở được phiếu lương. Vui lòng hỏi người phụ trách.",
    payslip: "Phiếu lương",
    businessPayslip: "Bảng kê thu nhập kinh doanh",
    payDate: "Ngày trả lương",
    netPay: "Thực lĩnh (số tiền bạn nhận)",
    earnings: "Các khoản được trả",
    deductions: "Các khoản khấu trừ",
    totalEarnings: "Tổng được trả",
    totalDeductions: "Tổng khấu trừ",
    noItems: "Không có khoản nào",
    taxFree: "Miễn thuế",
    overtimeRule: "Mức cộng thêm khi làm thêm giờ, làm đêm, làm ngày nghỉ: 50% tiền lương thông thường",
    askManager: "Nếu có thắc mắc, vui lòng hỏi người phụ trách lương.",
    employeeNo: "Mã nhân viên",
    birthDate: "Ngày sinh",
    hireDate: "Ngày vào làm",
    workDays: (n) => `Số ngày làm: ${n}`,
    workHours: (n) => `Số giờ làm: ${n}`,
    overtimeHours: (n) => `Số giờ làm thêm: ${n}`,
    hourlyWage: (a) => `Lương theo giờ: ${a}`,
    savePdf: "Lưu PDF",
    savingPdf: "Đang tạo PDF…",
    pdfError: "Không tạo được PDF. Vui lòng thử lại sau.",
    pdfNote: "PDF được lưu bằng tiếng Hàn. Nếu không lưu được trong ứng dụng như KakaoTalk, hãy mở trang này bằng Chrome hoặc Safari.",
    inquiryOpen: "Hỏi người phụ trách lương",
    inquiryAgain: "Gửi câu hỏi khác",
    inquiryTitle: "Hỏi người phụ trách lương",
    inquiryText: "Hãy chọn khoản bạn muốn hỏi. Tên khoản được gửi bằng tiếng Hàn, còn nội dung được gửi đúng như bạn viết.",
    inquiryEarnings: "Khoản được trả",
    inquiryDeductions: "Khoản khấu trừ",
    inquiryMessage: "Nội dung",
    inquiryPlaceholder: "Ví dụ: Vì sao tiền làm thêm giờ tháng này ít hơn tháng trước?",
    inquiryClose: "Đóng",
    inquirySend: "Gửi",
    inquirySending: "Đang gửi…",
    inquirySent: (n) => `Đã gửi câu hỏi${n > 1 ? ` (${n})` : ""}`,
    inquirySentText: "Người phụ trách lương sẽ kiểm tra và liên lạc với bạn.",
    inquiryPreview: "Đây là bản xem trước của người phụ trách nên không gửi được câu hỏi. Nhân viên có thể gửi từ đường dẫn của mình.",
    inquiryLimit: "Đã vượt quá số câu hỏi cho phiếu lương này. Vui lòng liên lạc trực tiếp với người phụ trách lương.",
    inquiryError: "Không gửi được câu hỏi. Vui lòng thử lại sau.",
  },
  zh: {
    chooseLang: "选择语言",
    loading: "加载中…",
    notFoundTitle: "找不到工资单",
    notFoundText: "链接有误，或工资单已过期。请咨询负责人。",
    gateTitle: "本人确认",
    gateTextBefore: "工资单属于个人信息，只有本人可以查看。请输入",
    gateTextBold: "6位出生日期（年月日）",
    gateTextAfter: "。",
    gatePlaceholder: "6位出生日期",
    gateExample: "例：1979年1月26日出生 → 790126",
    gateConfirm: "确认",
    gateChecking: "确认中…",
    gateWrong: "不一致。请按年、月、日的顺序重新确认6位数字。",
    gateLocked: "输入错误次数过多，已被锁定。请咨询负责人。",
    gateError: "无法确认。请检查网络连接后重试。",
    gateNoBirthTitle: "无法进行本人确认",
    gateNoBirthText: "您的出生日期尚未登记，无法打开工资单。请咨询负责人。",
    payslip: "工资单",
    businessPayslip: "经营所得支付明细",
    payDate: "发薪日",
    netPay: "实发金额（您收到的金额）",
    earnings: "应发项目",
    deductions: "扣除项目",
    totalEarnings: "应发合计",
    totalDeductions: "扣除合计",
    noItems: "没有项目",
    taxFree: "免税",
    overtimeRule: "加班、夜班、节假日工作的加算比例：通常工资的50%",
    askManager: "如有疑问，请咨询工资负责人。",
    employeeNo: "工号",
    birthDate: "出生日期",
    hireDate: "入职日期",
    workDays: (n) => `出勤${n}天`,
    workHours: (n) => `工作${n}小时`,
    overtimeHours: (n) => `加班${n}小时`,
    hourlyWage: (a) => `时薪 ${a}`,
    savePdf: "保存为PDF",
    savingPdf: "正在生成PDF…",
    pdfError: "无法生成PDF。请稍后重试。",
    pdfNote: "PDF以韩语保存。如果在KakaoTalk等应用内无法保存，请用Chrome或Safari打开此页面。",
    inquiryOpen: "咨询工资负责人",
    inquiryAgain: "发送其他问题",
    inquiryTitle: "咨询工资负责人",
    inquiryText: "请选择想咨询的项目。项目名称会以韩语发送，内容会按您输入的原文发送。",
    inquiryEarnings: "应发项目",
    inquiryDeductions: "扣除项目",
    inquiryMessage: "内容",
    inquiryPlaceholder: "例：这个月的加班费为什么比上个月少？",
    inquiryClose: "关闭",
    inquirySend: "发送",
    inquirySending: "发送中…",
    inquirySent: (n) => `问题已发送${n > 1 ? `（${n}条）` : ""}`,
    inquirySentText: "工资负责人确认后会与您联系。",
    inquiryPreview: "这是负责人预览，无法发送问题。员工可以从自己的链接发送。",
    inquiryLimit: "已超过此工资单可发送的问题数量。请直接联系工资负责人。",
    inquiryError: "无法发送问题。请稍后重试。",
  },
};

// ---------- 지급·공제 항목 ----------

/** 표준 항목 + 이름으로만 알 수 있는 항목(연말정산·가불금) */
type ItemKey = PayCategory | "연말정산" | "가불금";
/** [이름, 한 줄 설명] */
type ItemText = readonly [name: string, desc: string];

export const ITEMS: Record<Foreign, Record<ItemKey, ItemText>> = {
  en: {
    기본급: ["Base pay", "Your regular pay for the agreed work."],
    연장근로수당: ["Overtime pay", "Pay for hours worked beyond your regular hours."],
    야간근로수당: ["Night work pay", "Extra pay for work between 10 p.m. and 6 a.m."],
    휴일근로수당: ["Holiday work pay", "Pay for working on a holiday."],
    주휴수당: ["Weekly holiday pay", "Pay for your weekly paid day off."],
    식대: ["Meal allowance", "Money for meals."],
    차량유지비: ["Car allowance", "Money for using your own car for work."],
    직책수당: ["Position allowance", "Extra pay for your role or duties."],
    상여금: ["Bonus", "Extra pay on top of your regular pay."],
    강사료: ["Teaching fee", "Pay for the classes you taught."],
    기타지급: ["Other pay", "Ask your manager what this item is for."],
    국민연금: ["National Pension", "Pension contribution for your old age."],
    건강보험: ["Health insurance", "Covers part of your hospital and medicine costs."],
    장기요양보험: ["Long-term care insurance", "Supports care for older people. Paid together with health insurance."],
    고용보험: ["Employment insurance", "Used for benefits such as unemployment pay."],
    소득세: ["Income tax", "Tax on your pay, paid to the national government."],
    지방소득세: ["Local income tax", "Tax on your pay, paid to the local government."],
    기타공제: ["Other deduction", "Ask your manager what this item is for."],
    연말정산: ["Year-end tax settlement", "Corrects the tax you paid last year. A minus amount is money returned to you."],
    가불금: ["Salary advance", "Pay you already received in advance."],
  },
  vi: {
    기본급: ["Lương cơ bản", "Tiền lương cho công việc đã thỏa thuận."],
    연장근로수당: ["Tiền làm thêm giờ", "Tiền cho số giờ làm ngoài giờ quy định."],
    야간근로수당: ["Phụ cấp làm đêm", "Tiền cộng thêm khi làm từ 10 giờ tối đến 6 giờ sáng."],
    휴일근로수당: ["Tiền làm ngày nghỉ", "Tiền cho việc đi làm vào ngày nghỉ."],
    주휴수당: ["Tiền nghỉ hằng tuần", "Tiền lương cho ngày nghỉ có lương mỗi tuần."],
    식대: ["Tiền ăn", "Tiền hỗ trợ bữa ăn."],
    차량유지비: ["Phụ cấp xe", "Tiền hỗ trợ khi dùng xe riêng cho công việc."],
    직책수당: ["Phụ cấp chức vụ", "Tiền cộng thêm theo chức vụ hoặc nhiệm vụ."],
    상여금: ["Tiền thưởng", "Tiền trả thêm ngoài lương thường."],
    강사료: ["Thù lao giảng dạy", "Tiền cho các buổi bạn đã dạy."],
    기타지급: ["Khoản trả khác", "Hãy hỏi người phụ trách khoản này là gì."],
    국민연금: ["Hưu trí quốc dân", "Tiền đóng để nhận lương hưu khi về già."],
    건강보험: ["Bảo hiểm y tế", "Chi trả một phần tiền khám bệnh và tiền thuốc."],
    장기요양보험: ["Bảo hiểm chăm sóc dài hạn", "Hỗ trợ chăm sóc người cao tuổi. Đóng cùng bảo hiểm y tế."],
    고용보험: ["Bảo hiểm việc làm", "Dùng cho các trợ cấp như trợ cấp thất nghiệp."],
    소득세: ["Thuế thu nhập", "Thuế tính trên tiền lương, nộp cho nhà nước."],
    지방소득세: ["Thuế thu nhập địa phương", "Thuế tính trên tiền lương, nộp cho địa phương."],
    기타공제: ["Khoản khấu trừ khác", "Hãy hỏi người phụ trách khoản này là gì."],
    연말정산: ["Quyết toán thuế cuối năm", "Điều chỉnh thuế đã nộp năm trước. Số âm là tiền được trả lại cho bạn."],
    가불금: ["Tiền ứng lương", "Tiền lương bạn đã nhận trước."],
  },
  zh: {
    기본급: ["基本工资", "按约定工作支付的工资。"],
    연장근로수당: ["加班费", "超出规定工作时间的工资。"],
    야간근로수당: ["夜班津贴", "晚上10点至早上6点工作的加算工资。"],
    휴일근로수당: ["节假日工作津贴", "在休息日工作的工资。"],
    주휴수당: ["周休津贴", "每周带薪休息日的工资。"],
    식대: ["餐费补贴", "用餐补助。"],
    차량유지비: ["车辆补贴", "因工作使用私家车的补助。"],
    직책수당: ["职务津贴", "按职务支付的津贴。"],
    상여금: ["奖金", "平时工资之外的额外工资。"],
    강사료: ["讲课费", "授课报酬。"],
    기타지급: ["其他应发", "具体内容请咨询负责人。"],
    국민연금: ["国民年金", "为老年生活缴纳的养老金。"],
    건강보험: ["健康保险", "用于承担部分医疗费和药费。"],
    장기요양보험: ["长期疗养保险", "用于老年人护理，与健康保险一起缴纳。"],
    고용보험: ["雇佣保险", "用于失业补助等。"],
    소득세: ["所得税", "按工资向国家缴纳的税。"],
    지방소득세: ["地方所得税", "按工资向地方政府缴纳的税。"],
    기타공제: ["其他扣除", "具体内容请咨询负责人。"],
    연말정산: ["年末税款结算", "调整去年已缴的税款。负数表示退还给您的金额。"],
    가불금: ["预支工资", "您已提前领取的工资。"],
  },
};

function itemKeyOf(it: Pick<PayItem, "label" | "category">): ItemKey {
  const label = it.label.replace(/\s/g, "");
  if (/연말정산|^정산.*(소득세|주민세|지방세)/.test(label)) return "연말정산";
  if (/가불/.test(label)) return "가불금";
  return it.category;
}

/** 항목 이름. 한국어면 급여대장에 적힌 이름 그대로, 다른 언어면 번역한 이름과 원래 이름·설명을 같이 준다 */
export function itemText(it: Pick<PayItem, "label" | "category">, lang: Lang): { name: string; original?: string; desc?: string } {
  if (lang === "ko") return { name: it.label };
  const [name, desc] = ITEMS[lang][itemKeyOf(it)];
  return { name, original: it.label, desc };
}

// ---------- 금액·날짜·계산방법 ----------

/** 금액. 외국어에서는 '원' 대신 ₩를 붙인다 */
export function moneyText(n: number, lang: Lang): string {
  if (lang === "ko") return won(n);
  return `${n < 0 ? "-" : ""}₩${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** 귀속월 "2026-11" */
export function periodIn(period: string, lang: Lang): string {
  const m = /^(\d{4})-(\d{1,2})$/.exec(period);
  const month = m ? Number(m[2]) : 0;
  if (lang === "ko" || !m || month < 1 || month > 12) return periodText(period);
  if (lang === "en") return `${MONTHS[month - 1]} ${m[1]}`;
  return lang === "vi" ? `tháng ${month}/${m[1]}` : `${m[1]}年${month}月`;
}

/** 명세서 제목. 언어마다 달과 '급여명세서'의 순서가 다르다 */
export function titleIn(period: string, doc: string, lang: Lang): string {
  if (lang === "en") return `${doc} – ${periodIn(period, lang)}`;
  if (lang === "vi") return `${doc} ${periodIn(period, lang)}`;
  return `${periodIn(period, lang)} ${doc}`;
}

/** 지급일 "2026-11-25" */
export function dateIn(date: string | undefined, lang: Lang): string {
  if (lang === "ko") return dateText(date);
  if (!date) return "-";
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(date);
  const month = m ? Number(m[2]) : 0;
  if (!m || month < 1 || month > 12) return date;
  const day = Number(m[3]);
  if (lang === "en") return `${MONTHS[month - 1]} ${day}, ${m[1]}`;
  return lang === "vi" ? `${day}/${month}/${m[1]}` : `${m[1]}年${month}月${day}日`;
}

/** wage-statement.ts의 calcMethodOf가 만드는 문구에 나오는 말. 긴 말(통상시급)을 먼저 바꾼다 */
const METHOD_WORDS: Record<Foreign, [RegExp, string][]> = {
  en: [
    [/통상시급/g, "ordinary hourly wage"],
    [/시급/g, "hourly wage"],
    [/일급/g, "daily wage"],
    [/연장/g, "overtime"],
    [/([\d.,]+)시간/g, "$1 h"],
    [/([\d.,]+)일/g, "$1 d"],
  ],
  vi: [
    [/통상시급/g, "lương giờ thông thường"],
    [/시급/g, "lương giờ"],
    [/일급/g, "lương ngày"],
    [/연장/g, "làm thêm"],
    [/([\d.,]+)시간/g, "$1 giờ"],
    [/([\d.,]+)일/g, "$1 ngày"],
  ],
  zh: [
    [/통상시급/g, "通常时薪"],
    [/시급/g, "时薪"],
    [/일급/g, "日薪"],
    [/연장/g, "加班"],
    [/([\d.,]+)시간/g, "$1小时"],
    [/([\d.,]+)일/g, "$1天"],
  ],
};

/** 계산방법 문구("209시간 × 시급 10,320원")를 옮긴다. 못 옮긴 말이 남으면 섞어 보이지 않게 원문 그대로 준다 */
export function methodIn(text: string, lang: Lang): string {
  if (lang === "ko") return text;
  let out = text.replace(/([\d.,]+)원/g, "₩$1");
  for (const [from, to] of METHOD_WORDS[lang]) out = out.replace(from, to);
  return /[가-힣]/.test(out) ? text : out;
}
