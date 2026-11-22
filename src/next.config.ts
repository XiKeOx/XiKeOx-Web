import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* mysql2 依赖原生与动态加载特性,以外部包形式引入服务端构建,避免打包异常 */
  serverExternalPackages: ["mysql2"],
};

export default nextConfig;
