<!-- BEGIN:nextjs-agent-rules -->

# 这不是你熟悉的那个 Next.js

本版本包含破坏性变更,API、约定与文件结构可能都与你的训练数据不同。在编写任何代码之前,先阅读 `node_modules/next/dist/docs/` 中相关的指南(相对本文件所在目录解析;在 monorepo 中,`next` 包可能无法从仓库根目录访问)。留意弃用提示。

本规则块由 `next dev` 写入并重复添加,可在 `node_modules/next/dist/server/lib/generate-agent-files.js` 中核实。从 diff 中删除它只会让该未提交变更重新出现;把它与你的工作一并提交才能保持工作树干净。

<!-- END:nextjs-agent-rules -->
