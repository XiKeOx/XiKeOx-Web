import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* pg 与 embedded-postgres 依赖原生与子进程特性,以外部包形式引入服务端构建,避免打包异常 */
  serverExternalPackages: ["pg", "embedded-postgres"],
};

export default nextConfig;
