<div align="center">

# XiKeOx-Web

[![Version](https://img.shields.io/badge/Version-0.2.0-yellow)](https://github.com/XiKeOx/XiKeOx-Web/tree/v0.2.0)
[![Copyright](https://img.shields.io/badge/Copyright-XiKeOx-0066AA)](./COPYRIGHT)
[![License](https://img.shields.io/badge/License-Apache--2.0-green)](./LICENSE)

</div>

西科牛 · 校内学生跑腿互助平台。

---

## 功能

- 普通用户发布求助与接单, 求助经审核后进入求助大厅, 鉴权与状态迁移全部在服务端完成
- 四类角色: 普通用户, 审核员, 管理员, 开发者; 审核员负责内容审核与违规处置, 管理员负责账号与求助治理, 开发者拥有全部权限并承担系统运维
- 举报, 账号申诉, 求助争议, 认证申请与系统反馈统一为工单, 支持认领, 转派, 补充材料与复制
- 站内信与按职责分层的系统通知, 导航红点由服务端聚合
- 分级系统日志落盘与日志面板, 按身份层级裁剪可见范围
- 求助完成互评: 双方各评一次, 支持星级, 标签与说明; 个人主页汇总求助记录与信用信息
- 超时求助自动下架, 接单与求助大厅同步拦截过期求助
- 正式页面全部使用接口与账号体系, 另设独立演示入口 `/demo`, 数据仅保存在浏览器
- 注册需学号与邮箱验证码, 个人设置可凭验证码与当前口令更换邮箱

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
├── AGENTS.project.md   # 项目信息文档
├── CONTRIBUTING.md     # 贡献流程指引
├── COPYRIGHT           # 版权文件
├── LICENSE             # 许可证文件
├── README.md           # 本文档
├── docs/               # 项目文档
│   ├── course-task/    # 课程任务书与作业下发说明
│   ├── deploy/         # 部署流程说明
│   ├── developer/      # 小组协作与角色分工
│   ├── spec/           # 设计规范
│   ├── v0.1.0-客户端与管理端设计规范.md   # v0.1.0 客户端与管理端设计规范
│   └── v0.2.0-*.md     # v0.2.0 版本文档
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
