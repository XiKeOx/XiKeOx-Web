import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* pg 与 embedded-postgres 依赖原生与子进程特性,以外部包形式引入服务端构建,避免打包异常 */
  serverExternalPackages: ["pg", "embedded-postgres"],
  /* 基础安全响应头: 页面与接口统一添加, 不依赖反向代理配置 */
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
