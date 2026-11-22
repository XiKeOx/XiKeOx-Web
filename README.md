<div align="center">

# XiKeOx-Web

[![Version](https://img.shields.io/badge/Version-0.1.0-yellow)](https://github.com/XiKeOx/XiKeOx-Web/tree/v0.1.0)
[![Copyright](https://img.shields.io/badge/Copyright-XiKeOx-0066AA)](./COPYRIGHT)
[![License](https://img.shields.io/badge/License-Apache--2.0-green)](./LICENSE)

</div>

西科牛 · 校内学生跑腿互助平台。

---

## 技术栈

<!-- 无论何种授权,严禁Agent修改技术栈 -->

| 技术项 | 技术栈 |
|:---:|:---:|
| 语言环境 | `Node.js v24.21.0 LTS` |
| 前后端框架 | `Next.js v16.3.5 LTS` |
| 数据库 | `PostgreSQL`(嵌入式部署,由 `embedded-postgres` 随应用进程起停) |
| 包管理器 | `pnpm` |


## 项目目录结构

<!-- 项目目录结构由Agent维护,本处不负责展示 src/ 内部结构  -->

```
XiKeOx-Web/
├── .gitignore          # 工程级 git 忽略规则
├── .skills/            # 开发时 Agent 使用的 SKILL 集合
├── AGENTS.md           # Agent 开发协作守则
├── CONTRIBUTING.md     # 贡献流程指引
├── COPYRIGHT           # 版权文件
├── LICENSE             # 许可证文件
├── README.md           # 本文档
├── docs/               # 项目文档
│   ├── course-task/    # 课程任务书与作业下发说明
│   ├── deploy/         # 部署流程说明
│   ├── developer/      # 小组协作与角色分工
│   ├── spec/           # 设计规范
│   └── v0.1.0-客户端与管理端设计规范.md   # 客户端与管理端设计规范
├── scripts/            # 辅助脚本
└── src/                # 项目源码,其约束见 src/AGENTS.md
```

> src/ 目录结构及源码说明详见 [src/README.md](src/README.md) 。


## 项目文档

<!-- 本列表未经授权严禁Agent修改、只允许人类开发者维护 -->

| 文档文件或目录 | 用途说明 |
|:---:|:---:|
| [小组协作文档.md](./docs/developer/小组协作文档.md) | 记录小组协作的角色分配等信息 |
| [设计规范文档](./docs/spec/) | 产物运行时细节约定,以及客户端与管理端的设计规范 |
| [课程任务文档](./docs/course-task/) | 课程各次实验的任务书与作业下发说明 |
| [部署文档](./docs/deploy/) | 项目部署与本地部署测试的流程说明 |


## 关联内容

### 开发时Agent使用的SKILL列表

<!-- 本列表未经授权严禁Agent修改、只允许人类开发者维护 -->

| SKILL名称 | 用途 | 路径 | 来源 |
|:---:|:---:|:---:|:---:|
| **ui-ux-pro-max** | UI设计(结构、样式、风格) | `.skills/ui-ux-pro-max` | https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/tree/v2.15.0 |

### 其他文件或依赖

<!-- 本列表未经授权严禁Agent修改、只允许人类开发者维护 -->

| 文件或依赖 | 用途 | 路径 | 来源 |
|:---:|:---:|:---:|:---:|
| **AGENTS.md** | 定义部分规范与流程、约束Agent工作时 | `AGENTS.md` | https://github.com/JularDepick/AGENTS.md-Best-Practices |


## 贡献指南

详见 [CONTRIBUTING.md](./CONTRIBUTING.md) 。


## 版权与许可证

Copyright &copy; 2026 XiKeOx

本仓库版权详见 [COPYRIGHT](./COPYRIGHT) 。

本仓库采用 [Apache-2.0 许可证](./LICENSE) 。
