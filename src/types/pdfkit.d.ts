// pdfkit은 타입 파일이 없다. PDF 기본 글꼴 등록(src/lib/pdf/payslip-pdf.tsx)에 쓰는 것만 적어 둔다
declare module "pdfkit" {
  export function registerStdFonts(...fonts: object[]): void;
}
declare module "pdfkit/standard-fonts/*" {
  const font: object;
  export default font;
}
