import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PDF 만들기(api/pdf)는 react-pdf와 pdfkit을 번들하지 않고 node_modules에서 그대로 쓴다.
  // pdfkit도 넣어야 우리 코드(registerStdFonts)와 react-pdf가 같은 pdfkit을 쓴다 (src/lib/pdf/payslip-pdf.tsx)
  serverExternalPackages: ["@react-pdf/renderer", "pdfkit"],
  // 배포할 때 PDF용 한글 폰트 파일을 함께 올린다. PDF를 만드는 주소(api/pdf, api/pdf/link, api/pdf/view/…) 모두에 넣는다
  outputFileTracingIncludes: {
    "/api/pdf": ["./src/fonts/*.ttf"],
    "/api/pdf/link": ["./src/fonts/*.ttf"],
    "/api/pdf/view/[name]": ["./src/fonts/*.ttf"],
  },
};

export default nextConfig;
