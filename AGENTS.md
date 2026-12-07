# AGENTS.md

公开原型内核 `@marktowin/prototype-core` 的会话指令。可机器验证的边界、设计令牌、协作契约、打包白名单与密钥扫描已交由自动化门禁（`pnpm check` / `pnpm test` / `pnpm pack:check` / CI）强制执行；本文件仅保留自动化无法覆盖的人工约束。

## 协作与沟通

- 全程使用中文回答和注释，统一 UTF-8；日志以贴合内容的 emoji 开头；每次回复以“【🫡报告,长官】”开头。
- 编码前先说明实现思路；UI 改动先给 ASCII 布局草图并等待用户确认。
- 精准修改，不顺手重构、不加未要求能力；修改前执行 `git status --short`，未提交改动默认属于用户，不得覆盖。
- 启动本地 dev/preview 前先检查端口，结束时只关闭本次启动的进程。

## 冷启动索引

1. `HANDOFF.md`（稳定边界与现状）→ `README.md`（公共 API）→ `src/core/` 与 `src/types/prototype.ts`（公共契约）。
2. 涉及 UI/样式读 `DESIGN.md` 与 `DESIGN-TOKENS.md`（新增 UI 优先使用 `--ds-*`）；涉及消费者接入与图标规范读 `AI-PROTOTYPE-GUIDE.md`。
3. 涉及协作逻辑先读 `src/prototype/annotationClient.ts`、`collaborationStore.ts`、`collaborationPolicy.ts` 与 `src/tools/bugs/`，禁止仅凭 UI 文案修改。

## 人工红线（自动化无法覆盖）

- **产品隔离**：不把具体业务需求、消费者数据或真实凭据写入内核，也不让 `examples/basic` 演变为真实产品模板；示例只使用虚构值。
- **远端协作写入授权**：操作消费者 Gitee 远端数据前必须获得用户明确授权并声明资源类型与目标路径，仅修改本次 scope；遇权限、网络或冲突失败立即停止，不得退化为本地成功。写入后必须精确回读正文与索引/总文件，交付时分项报告本地种子、Gitee 真值、远端精确验证、构建测试与 Git 状态。远端迁移须单独确认影响范围与回滚方案。
- **发布人工禁令**：正式发布只允许通过 `.github/workflows/publish.yml`。禁止本地执行 `npm publish`、手工修改 `package.json.version` 或手工创建发布标签。失败且无需改 workflow 时，修复外部原因后仅通过 `workflow_dispatch` 恢复当前版本。发布终态必须人工核对 `origin/main`、`v<version>` 标签、npm `latest` 与 GitHub Release 四者完全一致。
- **密钥查找**：本机 npm Token 存放在用户级环境变量 `AGENT_NPM_ACCESS_TOKEN`（需排查时使用 `env-var-manager` skill），严禁将任何明文凭据写入代码、文档、日志或提交信息。

## 验证与收尾

```bash
pnpm check        # 架构/依赖/隔离/安全守卫 + 工作台设计令牌 + vue-tsc 类型检查
pnpm test         # 单元测试、存储集成测试与仓库守卫测试
pnpm build        # 全量校验 + 测试 + 构建内核与基础示例
pnpm pack:check   # 生成 .tgz 并执行发布包白名单与密钥扫描
```

- 公共 API 或类型变化时，必须用 `.tgz` 在独立消费者项目完成安装回归测试。
- 项目现状、限制或长期决策变化时，调用 `handoff-maintainer` 同步更新 `HANDOFF.md`（仅改受影响章节，待办 ≤ 3 条，刷新 `fresh-meta`）。
- 提交仅纳入本次范围且未被 `.gitignore` 忽略的文件；title 概括改动，detail 逐条列出且不超过 200 字。
