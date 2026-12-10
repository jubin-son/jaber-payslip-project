import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PDF 만들기(api/pdf)는 react-pdf를 번들하지 않고 node_modules에서 그대로 쓴다
  serverExternalPackages: ["@react-pdf/renderer"],
  // 배포할 때 PDF용 한글 폰트 파일을 함께 올린다.
  // pdfkit은 기본 글꼴(Helvetica)을 실행 중에 따로 불러오는데, Vercel이 이 파일을 자동으로 챙기지 못해
  // 배포 주소에서만 PDF가 500으로 실패했다(12/10). 그래서 standard-fonts도 직접 넣는다.
  // PDF를 만드는 주소(api/pdf, api/pdf/link, api/pdf/view/…) 모두에 넣는다
  outputFileTracingIncludes: {
    "/api/pdf/**": ["./src/fonts/*.ttf", "./node_modules/pdfkit/js/standard-fonts/*.cjs", "./node_modules/pdfkit/js/data/*"],
    "/api/pdf": ["./src/fonts/*.ttf", "./node_modules/pdfkit/js/standard-fonts/*.cjs", "./node_modules/pdfkit/js/data/*"],
  },
};

export default nextConfig;
