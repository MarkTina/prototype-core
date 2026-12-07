# Prototype Core 代码减半（-50%）执行手册

> 目标：在**零功能退化、零公共 API 破坏、83+ 项自动化测试全绿**的前提下，将核心源码目录 `src/` 从当前 **16,130 行（40 个文件）** 削减至 **≤ 8,000 行（净删 ≥ 8,130 行，削减率 ≥ 50.4%）**。

---

## 1. 当前代码体量基线与膨胀诊断

基于当前工作区静态扫描（不含 `dist/`、`node_modules/`、`examples/`、`tests/`）：

| 文件 / 分组 | 当前行数 | 占 `src/` 比例 | 主要膨胀根因 |
| --- | ---: | ---: | --- |
| `src/style.css` | 4,706 | 29.2% | 520 个类选择器中 **225 个未在源码直接引用**；**113 个类已被 `workbench.css` 覆盖**；大量旧版 `.apple-*` / 冗余表单 / 按钮 / 弹窗样板未清理，未复用 Tailwind 与 CSS 变量 |
| `src/App.vue` | 2,924 | 18.1% | 单体上帝组件（Script 1,793 行 + Template 1,129 行，94 个响应式状态、102 个函数），混杂登录、顶栏、导航、画布、注释、页面描述、主题、数据源、快捷键等全部弹窗与逻辑 |
| `src/prototype/usePrototype.ts` | 1,914 | 11.9% | 主题预设硬编码、状态管理、Gitee 双文件 + manifest + SHA 兼容、JSON 同步、流程视图缩放拖拽全堆在单文件（124 个函数） |
| `src/tools/bugs/BugReportPage.vue` | 1,588 | 9.8% | Script 1,071 行 + Template 516 行，提报/编辑/状态抽屉三套表单、图片压缩上传与预览灯箱全部内联重复 |
| `src/components/flow-editor/FlowEditor.vue` | 816 | 5.1% | 手写表单与重复布局样式（Script 359 / Template 362 / Style 94） |
| `src/help/PrototypeCoreHelpPage.vue` + `PrototypeCoreThemeGuidePage.vue` | 418 | 2.6% | **99% 逐行复制粘贴**（仅标题、副标题与 Markdown 路径不同） |
| 协作层（`annotationClient` + `collaborationStore` + `collaborationPolicy` + `giteeContents` + `bugClient` + `ossClient` + `useTestCases` + `useProductBugs`） | 1,316 | 8.2% | Gitee 无事务限制导致的双文件（scope + manifest）、`main` 旧路径兼容、SHA 回读重试、localStorage v2→v3 迁移、客户端 OSS 签名与串行队列 |
| 其余 26 个文件（模型、导出、工作台 CSS、类型、手机组件等） | 2,448 | 15.2% | 结构相对紧凑，以去重和工具提取为主 |
| **合计 (`src/` 40 文件)** | **16,130** | **100%** | **前 5 大文件占总行数 74.1%（11,948 行）** |

### 减半路线总预算（目标净删 ≥ 8,150 行）

| 阶段 | 改造主题 | 预计净删行数 | 风险等级 | 依赖后端 API 迁移？ |
| --- | --- | ---: | --- | --- |
| Phase 1 | 死代码、克隆组件与 CSS 深度大瘦身 | **-3,400 ~ -3,800 行** | 低 | 否（可立即执行） |
| Phase 2 | 数据驱动重构主题预设、表单配置与重复 UI 样板 | **-1,700 ~ -2,100 行** | 中低 | 否（可立即执行） |
| Phase 3 | 通用状态/画布交互/媒体预览 Composable 抽取与 `App.vue`/`BugReportPage.vue` 压缩 | **-1,600 ~ -2,000 行** | 中 | 否（可立即执行） |
| Phase 4 | 协作层切换标准 REST API（替代 Gitee 文件/manifest/SHA/旧路径） | **-1,500 ~ -1,800 行** | 中高 | **是**（配合后端 API 文档） |
| **累计预期** | **全阶段完成** | **-8,200 ~ -9,700 行（-51% ~ -60%）** | — | — |

> **关键结论**：即便在 Phase 4 后端 API 上线前，仅执行 **Phase 1–3** 就可安全删掉 **6,700 ~ 7,900 行（42% ~ 49%）**；叠加 **Phase 4** 切换标准 API 后，总削减幅度稳定超过 **52% ~ 60%**（核心源码降至 **6,500 ~ 7,900 行**），且架构更清晰、可维护性倍增。

---

## 2. 执行红线与防回归护栏

在动任何一行代码前，必须严格遵守以下红线：

1. **公共契约零破坏**：`src/core/index.ts` 与 `src/types/prototype.ts` 的导出签名、类型名（含历史兼容别名）、`window.__PROTOTYPE_CORE__` 命令、路由哈希（`#/bugs`、`#/test-cases`、`#/prototype-core-help`、`#/prototype-core-theme`）保持 100% 兼容。
2. **禁止一次性大爆炸重写**：每个子任务独立 PR/提交，单次提交净删控制在 300–1,000 行以内，必须通过完整验证链后才进入下一步。
3. **视觉零漂移基线**：执行 Phase 1（CSS 清理）前，先启动 `pnpm dev` 对 6 个核心视图截图留底（交互模式移动/PC、全图模式、流程模式、页面描述侧栏、Bug 工作台、测试用例工作台）。
4. **每步固定验收命令**：
   ```bash
   pnpm check:architecture
   pnpm check:design
   pnpm typecheck
   pnpm test
   pnpm build
   ```

---

## 3. 分阶段可执行操作清单

### Phase 1：死代码、100% 克隆组件与 CSS 深度清理（预计净删 3,400–3,800 行）

#### Step 1.1 合并重复的 Markdown 文档页（净删 ~195 行）
- **现状**：`src/help/PrototypeCoreHelpPage.vue`（209 行）与 `src/help/PrototypeCoreThemeGuidePage.vue`（209 行）除标题、副标题、aria-label 和 `?raw` 导入外完全相同。
- **动作**：
  1. 新建通用组件 `src/help/MarkdownDocPage.vue`（约 120 行，接收 `title`、`subtitle`、`ariaLabel`、`markdown` 四个 prop，样式直接复用全局 `.pc-*` token）。
  2. 在 `src/App.vue` 中直接向 `MarkdownDocPage` 传入对应常量，删除原两个组件文件（或保留 5 行薄包装导出以防内部引用）。
- **验收**：访问 `#/prototype-core-help` 和 `#/prototype-core-theme`，验证全文渲染、一键复制与关闭返回；运行 `pnpm check:architecture` 验证帮助页隔离规则。

#### Step 1.2 `src/style.css` 死样式剔除与 `workbench.css` 去重合并（净删 3,000–3,400 行）
`src/style.css` 当前 4,706 行（1,070 条规则）是全仓最大冗余源，按以下 4 步外科手术式清理：

1. **生成精准类名使用清单**（区分静态引用与动态拼接类名如 `severity-${bug.severity}`、`status-${...}`）：
   ```bash
   node -e "
   const fs = require('fs');
   const css = fs.readFileSync('src/style.css', 'utf8');
   const defined = [...new Set([...css.matchAll(/\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g)].map(m => m[1]))];
   // 结合 src/**/*.vue, src/**/*.ts 与动态前缀白名单核对
   console.log('Total CSS classes:', defined.length);
   "
   ```
2. **删除已废弃的旧版壳层样式**（预计 -900 行）：
   - 清理已被新版「原型审阅台」取代且在模板中已不存在的 `.apple-subnav`、`.apple-hero-copy`、`.apple-side-nav`、`.top-control-group`、`.top-level-mode-btn`、`.interactive-flow-nav-tab`、`.flow-nav-row` 等历史类。
3. **消除 `style.css` 与 `workbench.css` 的 113 组双份覆盖样式**（预计 -1,200 行）：
   - 当前 `src/core/index.ts` 先导入 `style.css`，再用 `workbench.css`（364 行，已使用 `--pc-*` 令牌）覆写 `.top-chrome`、`.bug-page`、`.bug-workspace`、`.bug-submit-panel`、`.bug-list-panel`、`.mode-btn` 等 113 个类。
   - **执行原则**：以 `workbench.css` 的生效声明为准，删除 `style.css` 中被完全覆盖的同名规则块；将剩余有效的基础布局合并至一套清晰分层（`tokens` → `layout` → `components`）。
4. **抽取通用原子/复合类，消灭重复控件样板**（预计 -1,100 行）：
   - 当前 `.bug-submit-panel`、`.bug-edit-form`、`.bug-status-form`、`.test-case-*`、`.annotation-*`、`.page-description-*`、`.flow-*` 各自重复定义了相同的圆角、边框、阴影、按钮 hover/disabled、输入框 focus、滚动条、弹窗遮罩（backdrop + dialog + header + footer）。
   - 收敛为 6 个语义基础类（`.pc-card`、`.pc-dialog`、`.pc-field`、`.pc-btn`、`.pc-badge`、`.pc-scroll`），各业务模块只保留真正独特的尺寸或网格定义。
   - 使用 `postcss` / `tailwind` 已有工具类替代单属性 CSS 规则，同时确保 `pnpm check:design` 全绿。

#### Step 1.3 清理历史废弃兼容字段与孤立辅助代码（净删 ~150–200 行）
- 核查 `src/prototype/collaborationStore.ts` 中 `readLegacyCollaborationCache` 与 `migrateFileCollaborationCache` 的重复 JSON 解析；合并为统一的 `readJsonStorage` / `writeJsonStorage`（减少重复 `try/catch`）。
- 核查 `src/App.vue` 和 `src/tools/bugs/BugReportPage.vue` 中重复的工具函数（如 `formatTime`、`downloadJson`、剪贴板复制、颜色正则校验），提取至 `src/utils/dom.ts`（约 45 行）。

---

### Phase 2：数据驱动重构（消除硬编码与重复模板，预计净删 1,700–2,100 行）

#### Step 2.1 压缩 8 套主题预设声明（`src/prototype/usePrototype.ts`，净删 ~260 行）
- **现状**：`themePresets`（第 74–382 行，共 ~310 行）为每个主题重复书写完整的 `colors`、`designColors`、`typography`、`radius`、`spacing`、`shadow` 字段。
- **动作**：
  - 保留 1 份 `BASE_THEME` 完整基准定义；其余 7 套预设仅声明**差异覆盖（Delta Override）**（通常每套仅 6–12 个色值不同），通过 `createThemePreset(id, overrides)` 运行时浅合并。
  - 将预设数据移入独立轻量文件 `src/prototype/themePresets.ts`（≤ 90 行）。

#### Step 2.2 页面描述 9 字段与表单 Schema 驱动化（`src/App.vue` + `src/prototype/usePrototype.ts`，净删 ~450 行）
- **现状**：`PrototypePageDescription` 的 9 个文本字段（`purpose`、`structure`、`features`、`flowPosition`、`interactionRules`、`stateCriteria`、`edgeCases`、`acceptanceCriteria`、`developmentNotes`）在阅读栏、阅读弹窗、编辑弹窗、默认值初始化、规范化函数、空值判断中被手工复制了 **6 遍以上**！
- **动作**：
  1. 定义单一元数据数组 `PAGE_DESC_FIELDS = [{ key, label, placeholder, rows }] as const`。
  2. 阅读栏、编辑表单、规范化 `normalizePageDescriptions`、空草稿构建全部改为基于 `PAGE_DESC_FIELDS` 循环渲染与映射。

#### Step 2.3 Bug 表单（提报 / 编辑 / 状态变更）与图片上传器统一抽象（`src/tools/bugs/BugReportPage.vue`，净删 ~650–800 行）
- **现状**：`BugReportPage.vue`（1,588 行）内联了三套几乎同构的字段表单、两套图片选择/粘贴/压缩/待上传预览逻辑（`forStatus = false` vs `forStatus = true`）、一套手写图片缩放拖拽灯箱（~130 行），以及大量手工字段校验与草稿序列化代码。
- **动作**：
  1. 抽离 `useImageUploadQueue()`（统一处理文件选择、粘贴事件、图片压缩/唯一 ID、预览 URL 生命周期释放、批量上传与失败保留），消除 `clearPendingImages` / `clearStatusImages` / `forStatus` 双分支。
  2. 抽离 `BugImageLightbox.vue`（≤ 80 行，纯声明式处理上下张切换、滚轮缩放、拖拽、ESC 关闭）。
  3. 提报表单与编辑表单共用同一份字段渲染配置或 `BugFormFields.vue`（接收 `modelValue` + `mode: 'create' | 'edit'`），共享归属多选、发生侧、等级、类型、描述和附件区。
  4. 草稿读写复用通用 `createScopedDraftStore(keyFn, validator)`，删除 90 行手写逐字段校验与恢复逻辑。

#### Step 2.4 数据源健康检查、主题 Token 编辑器与流程编排数据驱动化（`src/App.vue` + `FlowEditor.vue`，净删 ~400–550 行）
- **数据源面板**：20 项环境配置检查改为单一配置表驱动渲染（`{ group, envKey, label, ready }`），替代 20 段重复模板。
- **主题面板**：`designColors` / `typography` / `radius` / `spacing` / `shadow` 的编辑控件用分组表驱动 `v-for` 渲染，替代手写逐项表单。
- **`FlowEditor.vue`（816 行 → ≤ 420 行）**：合并重复的节点新增/替换/移动操作函数为单一 `mutateFlow(fn)` 不可变更新器；清理组件内 94 行与全局重复的 `<style scoped>`；简化行/节点选择器的重复模板分支。

---

### Phase 3：`App.vue` 与 `usePrototype.ts` 瘦身（预计净删 1,600–2,000 行）

#### Step 3.1 `src/App.vue` 逻辑外移与模板去冗余（2,924 行 → ≤ 1,100 行，净删 ~1,800 行）
1. **消除双份渲染模板**：核查 `App.vue` 中移动端与 PC 端画布、交互模式与演示模式、桌面侧栏与窄屏弹窗的重复 DOM 块；用 `<Teleport>` 或响应式容器类名复用同一套内容组件（例如页面描述阅读区在桌面侧栏和窄屏弹窗共用同一子组件，不再写两遍模板）。
2. **自定义色板逻辑去重**：`loadCustomHighlightColors` / `loadCustomAnnotationColors` / `addCustomHighlightColor` / `addCustomAnnotationColor` 两套完全对称逻辑合并为 `useCustomColorPalette(storageKey)`（净删 ~80 行）。
3. **画布平移与缩放通用化**：交互画布缩放、流程图平移缩放（`startFlowPan` / `moveFlowPan` / `stopFlowPan` / `zoomFlowAtPoint`）、图片灯箱缩放共享一个轻量 `usePanZoom()`（~45 行，净删 ~140 行）。
4. **认证与版本更新横幅收敛**：将鉴权逻辑封装为 30 行 `useAuthGate()`，移除分散的 getter 包装函数（`configuredAuthUsername` 等 4 个单行包装函数）。

#### Step 3.2 `src/prototype/usePrototype.ts` 精简（1,914 行 → ≤ 950 行，净删 ~960 行）
> 注：此步部分计入 Phase 2（主题预设 -260 行）与 Phase 4（Gitee 同步逻辑 -600 行），在 Phase 3 中主要消除内部重复样板：
1. **统一 3 类 scope 资源（注释、页面描述、测试用例）的刷新/缓存/竞态控制器**：
   - 当前 `usePrototype.ts`（注释 + 页面描述）与 `useTestCases.ts`（测试用例）各写了 3 遍几乎完全一样的：请求代数递增 `++refreshVersion`、`mayApply()` 竞态校验、编辑态延迟覆盖、`pending` 草稿保护、`stale/error` 状态回写。
   - 抽象为单一泛型控制器 `createScopedSyncController<T>(options)`（~90 行），三处复用，净删 ~320 行重复状态机代码。
2. **精简 `usePrototypeContext()` 返回对象**：移除未使用的内部别名与冗余计算属性（先全局检索引用确认零消费者依赖）。

---

### Phase 4：切换到标准后端 API + SQLite（彻底消除 Gitee 模拟事务样板，预计净删 1,500–1,800 行）

> 本阶段配合《后端开发文档（`docs/BACKEND-API-SQLITE-SPEC.md`）》实施。当远端存储从 Gitee 文件 API 升级为带 ACID 事务的标准 REST API + SQLite 后，前端可**合法删除以下全部为绕过 Gitee 局限而写的复杂度**：

| 可彻底删除或大幅缩减的机制 | 涉及文件 | 预计净删行数 | 删除原因（为何零功能损失） |
| --- | --- | ---: | --- |
| Gitee Base64 编解码、`200 []` 判空、`304` 重试、`selectGiteeFileResponse`、commit message 构造 | `giteeContents.mjs`、`annotationClient.ts`、`bugClient.ts` | -220 行 | 标准 REST API 返回标准 JSON 与 HTTP 200/404/409 |
| `manifest.json` 读写、合并重试循环、双文件写后二次回读校验（`saveManifest` + `verified`） | `annotationClient.ts`、`usePrototype.ts`、`useTestCases.ts`、`sync-page-descriptions.mjs` | -480 行 | SQLite 单事务写入 + `GROUP BY` 实时返回聚合统计，天然原子一致 |
| `main` 分支旧无分支路径回退（`legacyPath` / `legacyBugDataPath` / `legacy: boolean`） | `annotationClient.ts`、`bugClient.ts`、`sync-page-descriptions.mjs` | -110 行 | 数据迁移至 SQLite 后统一按 `(project_id, branch_key)` 索引 |
| 客户端整数组读改写与 `BUG-xxx` 抢号 + 重复 ID 容错定位器（`BugLocator`） | `bugClient.ts`、`bugPolicy.ts`、`BugReportPage.vue` | -240 行 | SQLite 服务端事务内原子分配 `BUG-xxx` 并以 `UNIQUE(project_id, branch_key, version_id, bug_code)` 约束 |
| 浏览器端 OSS HMAC-SHA1 签名（`ossClient.ts` 暴露 Secret） | `ossClient.ts` | -65 行 | 改为调用后端 `POST /api/v1/uploads/presign` 或 `POST /api/v1/uploads` |
| 复杂的双层 localStorage v2→v3 迁移、独立 `pending/stale` 双文件补偿状态机 | `collaborationStore.ts`、`usePrototype.ts`、`useTestCases.ts`、`useProductBugs.ts` | -450 行 | API 单请求即原子提交成功或 `409 Conflict`；本地缓存退化为纯草稿暂存 + 轻量读取缓存 |
| 统一 API 客户端替代 3 个分散客户端 | 新建 `src/prototype/apiClient.ts`（~110 行） | +110 行 | 统一注入鉴权头、处理 `If-Match`/`revision` 乐观锁与错误归一化 |

**Phase 4 净计**：删除 ~1,565 行，新增 ~110 行 → **净删 ~1,455 行**（且同时消除 OSS Secret 前端暴露、Gitee 限流、双文件部分成功等历史顽疾）。

---

## 4. 目标架构与行数验收表

完成 Phase 1–4 后，`src/` 目录目标分布：

| 分组 | 改造前行数 | 目标行数 | 净变化 | 削减比例 |
| --- | ---: | ---: | ---: | ---: |
| 样式（`src/style.css` + `src/workbench/workbench.css`） | 5,070 | ≤ 1,500 | -3,570 | -70.4% |
| 入口与核心视图（`App.vue` + 拆分精简子组件） | 2,924 | ≤ 1,350 | -1,574 | -53.8% |
| 运行时状态与主题（`usePrototype.ts` + `themePresets.ts`） | 1,914 | ≤ 950 | -964 | -50.4% |
| Bug 工作台（`BugReportPage.vue` + 复用表单/灯箱） | 1,588 | ≤ 900 | -688 | -43.3% |
| 流程编辑器（`FlowEditor.vue`） | 816 | ≤ 450 | -366 | -44.9% |
| 帮助文档页（合并为 `MarkdownDocPage.vue`） | 418 | ≤ 150 | -268 | -64.1% |
| 协作与存储层（切换标准 REST API 客户端） | 1,316 | ≤ 650 | -666 | -50.6% |
| 模型、导出、类型、测试工作台、手机外壳等 | 2,084 | ≤ 1,850 | -234 | -11.2% |
| **总计 (`src/`)** | **16,130** | **≤ 7,800** | **≥ -8,330** | **≥ -51.6%** |

---

## 5. 执行纪律与自动化度量脚本

在每个子任务提交前运行以下一行命令核对当前进度，严禁“表面删行、把逻辑压缩成不可读单行”的伪瘦身（需配合格式化规范检查最大行宽）：

```bash
node -e "
const fs = require('fs'), path = require('path');
let total = 0;
function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else total += fs.readFileSync(p, 'utf8').split(/\r?\n/).length;
  }
}
walk('src');
console.log({ srcLines: total, targetMax: 8065, reducedPct: ((1 - total / 16130) * 100).toFixed(1) + '%' });
"
```

### 最终交付验收标准（DoD）
1. `src/` 总行数 **≤ 8,065 行**（较 16,130 行削减 ≥ 50%），且无超长单行压缩作弊（平均行宽不高于改造前基线 15%）。
2. `pnpm check:architecture`、`pnpm check:design`、`pnpm typecheck`、`pnpm test`、`pnpm build`、`pnpm pack:check` 全部通过。
3. 6 个核心视图视觉回归截图对比无布局错位、无样式丢失、主题切换与移动端 393×852 等比缩放正常。
4. 在独立消费者项目中通过 `.tgz` 安装测试，确认 `mountPrototypeApp`、注释、页面描述、流程编排、测试用例导出、Bug 提报与多版本导出全部正常工作。
