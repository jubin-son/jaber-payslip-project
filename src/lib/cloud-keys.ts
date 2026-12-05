// 서버(Supabase owner_data)에 저장하는 브라우저 데이터 이름. 서버 API와 브라우저가 같이 쓴다.
// 여기 없는 이름은 서버가 받지 않는다.
export const CLOUD_KEYS = [
  "jaber.hr.settings.v2", // 기본 관리 (사업장 정보·엑셀 항목 연결·상시근로자 수)
  "jaber.hr.accounts.v1", // 내 사업장 목록
  "jaber.hr.newCompanies.v1", // 새로 등록한 사업장
  "jaber.hr.roster.v1", // 임직원 명부
  "jaber.archive.v1", // 월별 명세서 기록
  "jaber.insurance-done.v1", // 4대보험 신고 '신고했어요' 표시
] as const;

export type CloudKey = (typeof CLOUD_KEYS)[number];
