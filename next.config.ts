import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PDF 만들기(api/pdf)는 react-pdf를 번들하지 않고 node_modules에서 그대로 쓴다
  serverExternalPackages: ["@react-pdf/renderer"],
  // 배포할 때 PDF용 한글 폰트 파일을 함께 올린다
  outputFileTracingIncludes: {
    "/api/pdf": ["./src/fonts/*.ttf"],
  },
};

export default nextConfig;
