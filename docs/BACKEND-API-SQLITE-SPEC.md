# Prototype Core 协作服务后端开发文档（REST API + SQLite）

> 适用范围：将 `@marktowin/prototype-core` 的远端协作存储从「浏览器直连 Gitee 文件 API + 客户端直传 OSS」平滑升级为「标准 RESTful API + SQLite 关系型存储」。本文档可直接作为后端工程设计、数据库建表、接口联调与历史数据迁移的唯一事实来源。

---

## 1. 架构目标与核心变化

### 1.1 解决的历史痛点

| 维度 | 旧方案（Gitee 文件读写） | 新方案（标准 REST API + SQLite） |
| --- | --- | --- |
| 原子性与索引一致性 | 正文 `scope.json` 与 `manifest.json` 是两个独立文件，无法跨文件事务，需客户端 `pending` + 回读补偿 | 单次 SQLite 事务内写入记录，`manifest` 由 SQL `GROUP BY` 实时聚合，**彻底消除双文件部分成功** |
| 并发写入控制 | 整数组文件 SHA 冲突，多人同时提报 Bug 或编辑同页不同注释互相碰撞 | **记录级/作用域级乐观锁（`revision` 整数版本号）** + SQLite WAL 事务串行提交 |
| Bug 编号分配 | 客户端拉取全量 `bugs.json` 后计算 `BUG-xxx` 再写回，极易抢号冲突 | 服务端在事务内通过 `bug_versions.next_seq` 原子自增分配，并由 `UNIQUE` 索引兜底 |
| 密钥与安全边界 | 浏览器持有 Gitee Personal Token 和 OSS `AccessKeySecret` | 后端保管存储密钥与 OSS 凭据；前端仅传服务访问 Token 或通过预签名 URL 上传图片 |
| 批量导出性能 | 测试用例导出需按 `manifest` 循环 N+1 次串行拉取 Gitee 文件 | 单接口 `GET .../test-cases?includeAll=true` 毫秒级返回全量有序数据 |

### 1.2 系统拓扑

```mermaid
flowchart LR
  FE["Prototype Core 前端 / Sync CLI"] -->|"HTTPS JSON + Bearer Token"| API["Collaboration REST API"]
  API -->|"WAL 事务 / 乐观锁"| DB[("SQLite 数据库")]
  API -->|"签发上传策略 / 代理上传"| OBJ["对象存储 (OSS / 本地磁盘)"]
  FE -->|"预签名直传图片"| OBJ
```

---

## 2. 通用 API 契约

### 2.1 基础规则

- **Base Path**：`/api/v1`
- **编码与格式**：统一 `Content-Type: application/json; charset=utf-8`，时间字段统一使用 **UTC ISO-8601 字符串**（如 `2026-12-07T01:30:00.000Z`）。
- **鉴权 Header**：
  - `Authorization: Bearer <token>`（服务端校验访问权限及可操作项目白名单）
  - `X-Operator-Name: <URL-encoded 协作者昵称>`（可选，用于审计日志，若 Body 中显式提供 `authorName`/`operatorName` 则优先 Body）
  - `X-Bug-Delete-Code: <删除口令>`（仅删除 Bug 接口按需校验）
- **上下文路径参数**：
  - `:projectId`：消费者项目标识（如 `demo-app`，正则 `^[a-zA-Z0-9._-]{1,64}$`）
  - `:branchKey`：分支隔离键。规则与前端 `collaborationBranchKey(codeBranch)` 保持一致：`main` 固定为 `main`，其他分支为 `<slug>-<fnv1a_8hex>`（最大 64 字符）；也可在创建/初始化时透传原始 `codeBranch` 供展示。
  - `:scopeId`：页面作用域键。无状态页面为 `<screenId>`，有状态页面为 `<screenId>__<stateId>`。

### 2.2 统一响应信封与错误码

**成功响应（HTTP `200` / `201`）**：
```json
{
  "ok": true,
  "data": { "...": "..." },
  "meta": {
    "serverTime": "2026-12-07T01:30:00.000Z"
  }
}
```

**错误响应（HTTP `4xx` / `5xx`）**：
```json
{
  "ok": false,
  "error": {
    "code": "REVISION_CONFLICT",
    "message": "远端已有更新，请刷新后重试或放弃本地草稿",
    "details": {
      "expectedRevision": 4,
      "currentRevision": 5
    }
  }
}
```

| HTTP 状态码 | `error.code` | 含义与前端处理 |
| --- | --- | --- |
| `400` | `INVALID_ARGUMENT` | 参数格式错误、非法枚举值、缺少必填字段 |
| `401` | `UNAUTHORIZED` | 缺少或无效的 Bearer Token |
| `403` | `FORBIDDEN` | 无权访问该项目/分支，或删除 Bug 口令错误 |
| `404` | `NOT_FOUND` | 目标资源/版本/记录不存在 |
| `409` | `REVISION_CONFLICT` | 乐观锁版本冲突（`details` 必须返回 `currentRevision` 及最新服务端快照，前端进入冲突处理态并保留草稿） |
| `409` | `DUPLICATE_KEY` | 重复版本名（NFKC 大小写无关）或重复 `bugCode` |
| `422` | `VALIDATION_FAILED` | 业务校验失败（如附件超 10 张、归属角色为空） |
| `500` | `INTERNAL_ERROR` | 未预期服务端异常 |

### 2.3 乐观锁并发规范

- 所有支持并发编辑的资源均维护整数 `revision`（从 `1` 开始，每次更新严格 `+1`）。
- 写入接口同时支持请求头 `If-Match: "<revision>"` 或 Body 字段 `expectedRevision: number | null`（新建时传 `null` 或 `0`）。
- SQLite 写入必须使用原子条件更新：
  ```sql
  UPDATE page_descriptions
  SET ..., revision = revision + 1, updated_at = :now
  WHERE project_id = :projectId AND branch_key = :branchKey
    AND scope_id = :scopeId AND revision = :expectedRevision;
  ```
- 若 `changes === 0`：查询当前行，存在则返回 `409 REVISION_CONFLICT`（附最新 `revision` 与内容），不存在则按新建逻辑处理或返回 `404`。

---

## 3. SQLite 数据库设计

### 3.1 运行时 PRAGMA 配置（连接初始化必执行）

```sql
PRAGMA journal_mode = WAL;          -- 允许读写并发，防止读阻塞写
PRAGMA foreign_keys = ON;           -- 强制外键级联与引用完整性
PRAGMA busy_timeout = 5000;         -- 并发写锁等待 5 秒，避免瞬时 SQLITE_BUSY
PRAGMA synchronous = NORMAL;        -- WAL 模式下兼顾性能与崩溃安全
PRAGMA temp_store = MEMORY;
```

### 3.2 实体关系图（ER）

```mermaid
erDiagram
  project_branches ||--o{ page_descriptions : "has"
  project_branches ||--o{ annotations : "has"
  project_branches ||--o{ test_cases : "has"
  project_branches ||--o| flows : "has"
  project_branches ||--o{ bug_versions : "has"
  bug_versions ||--o{ bugs : "contains"
  bugs ||--o{ bug_history : "logs"
  bugs ||--o{ bug_attachments : "attaches"
  bug_history ||--o{ bug_attachments : "note_attaches"
```

### 3.3 完整建表 DDL（Schema v1）

```sql
-- 1. 项目分支与初始化元信息（替代 initialization.json）
CREATE TABLE IF NOT EXISTS project_branches (
  project_id       TEXT NOT NULL,
  branch_key       TEXT NOT NULL,
  code_branch      TEXT NOT NULL,
  initialized_at   TEXT,
  initialized_by   TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  PRIMARY KEY (project_id, branch_key)
);

-- 2. 页面描述（按 scope_id 唯一，替代 page-descriptions/<scopeId>.json 与 manifest.json）
CREATE TABLE IF NOT EXISTS page_descriptions (
  project_id          TEXT NOT NULL,
  branch_key          TEXT NOT NULL,
  scope_id            TEXT NOT NULL,
  screen_id           TEXT NOT NULL,
  state_id            TEXT,                     -- 无状态页为 NULL
  highlighted         INTEGER NOT NULL DEFAULT 0 CHECK (highlighted IN (0, 1)),
  highlight_color     TEXT,                     -- 例：#ef4444
  purpose             TEXT NOT NULL DEFAULT '',
  structure           TEXT NOT NULL DEFAULT '',
  features            TEXT NOT NULL DEFAULT '',
  flow_position       TEXT NOT NULL DEFAULT '',
  interaction_rules   TEXT NOT NULL DEFAULT '',
  state_criteria      TEXT NOT NULL DEFAULT '',
  edge_cases          TEXT NOT NULL DEFAULT '',
  acceptance_criteria TEXT NOT NULL DEFAULT '',
  development_notes   TEXT NOT NULL DEFAULT '',
  author_name         TEXT,
  revision            INTEGER NOT NULL DEFAULT 1,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  PRIMARY KEY (project_id, branch_key, scope_id),
  FOREIGN KEY (project_id, branch_key) REFERENCES project_branches(project_id, branch_key) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_page_desc_screen
  ON page_descriptions (project_id, branch_key, screen_id);

-- 3. 注释点（记录级并发，替代 annotations/<scopeId>.json 与 manifest.json）
CREATE TABLE IF NOT EXISTS annotations (
  id                  TEXT NOT NULL,            -- 客户端 UUID 或服务端生成
  project_id          TEXT NOT NULL,
  branch_key          TEXT NOT NULL,
  scope_id            TEXT NOT NULL,
  screen_id           TEXT NOT NULL,
  state_id            TEXT,
  x                   REAL NOT NULL CHECK (x >= 0 AND x <= 100),
  y                   REAL NOT NULL CHECK (y >= 0 AND y <= 100),
  feature_name        TEXT NOT NULL DEFAULT '',
  feature_description TEXT NOT NULL DEFAULT '',
  special_note        TEXT NOT NULL DEFAULT '',
  color               TEXT,                     -- 可选标注点颜色
  author_name         TEXT,
  revision            INTEGER NOT NULL DEFAULT 1,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  PRIMARY KEY (project_id, branch_key, id),
  FOREIGN KEY (project_id, branch_key) REFERENCES project_branches(project_id, branch_key) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_annotations_scope
  ON annotations (project_id, branch_key, scope_id);
CREATE INDEX IF NOT EXISTS idx_annotations_screen
  ON annotations (project_id, branch_key, screen_id);

-- 4. 测试用例（固定 7 个业务字段，替代 test-cases/<scopeId>.json 与 manifest.json）
CREATE TABLE IF NOT EXISTS test_cases (
  id                  TEXT NOT NULL,
  project_id          TEXT NOT NULL,
  branch_key          TEXT NOT NULL,
  scope_id            TEXT NOT NULL,
  screen_id           TEXT NOT NULL,
  state_id            TEXT,
  module              TEXT NOT NULL,
  test_item           TEXT NOT NULL,
  test_point          TEXT NOT NULL,
  preconditions       TEXT NOT NULL DEFAULT '无',
  steps_json          TEXT NOT NULL,            -- JSON string[]，至少 1 条非空步骤
  expected_result     TEXT NOT NULL,
  actual_result       TEXT NOT NULL DEFAULT '未执行',
  author_name         TEXT,
  revision            INTEGER NOT NULL DEFAULT 1,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  PRIMARY KEY (project_id, branch_key, id),
  FOREIGN KEY (project_id, branch_key) REFERENCES project_branches(project_id, branch_key) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_test_cases_scope
  ON test_cases (project_id, branch_key, scope_id);
CREATE INDEX IF NOT EXISTS idx_test_cases_screen
  ON test_cases (project_id, branch_key, screen_id);

-- 5. 流程编排（整分支版本化 JSON，替代 flows.json）
CREATE TABLE IF NOT EXISTS flows (
  project_id          TEXT NOT NULL,
  branch_key          TEXT NOT NULL,
  schema_version      TEXT NOT NULL DEFAULT '1.0.0',
  flows_json          TEXT NOT NULL,            -- JSON MainFlow[]
  author_name         TEXT,
  revision            INTEGER NOT NULL DEFAULT 1,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  PRIMARY KEY (project_id, branch_key),
  FOREIGN KEY (project_id, branch_key) REFERENCES project_branches(project_id, branch_key) ON DELETE CASCADE
);

-- 6. Bug 提报版本（替代 bugs/versions.json；默认自动确保存在 id='v1', name='V1'）
CREATE TABLE IF NOT EXISTS bug_versions (
  project_id          TEXT NOT NULL,
  branch_key          TEXT NOT NULL,
  id                  TEXT NOT NULL,            -- 'v1' 或 32 位小写 hex
  name                TEXT NOT NULL,            -- 1~60 字符
  name_key            TEXT NOT NULL,            -- name.trim().normalize('NFKC').toLowerCase()
  next_seq            INTEGER NOT NULL DEFAULT 1, -- 原子自增序列，分配 BUG-001, BUG-002...
  created_by          TEXT,
  created_at          TEXT NOT NULL,
  PRIMARY KEY (project_id, branch_key, id),
  UNIQUE (project_id, branch_key, name_key),
  FOREIGN KEY (project_id, branch_key) REFERENCES project_branches(project_id, branch_key) ON DELETE CASCADE
);

-- 7. Bug 工单主表（替代 bugs/bugs.json 与 bugs/versions/<versionId>.json）
CREATE TABLE IF NOT EXISTS bugs (
  uid                 TEXT NOT NULL PRIMARY KEY, -- 不可变内部主键（UUID），解决修改 bug_code 时引用不断裂
  project_id          TEXT NOT NULL,
  branch_key          TEXT NOT NULL,
  version_id          TEXT NOT NULL,
  bug_code            TEXT NOT NULL,             -- 展示编号（统一大写，如 BUG-001）
  title               TEXT NOT NULL,
  type                TEXT NOT NULL CHECK (type IN ('功能异常','UI/文案','流程阻塞','数据/报告','设备/蓝牙','性能/稳定性','兼容性','其他')),
  severity            TEXT NOT NULL DEFAULT 'P2' CHECK (severity IN ('P0','P1','P2','P3','P4')),
  source_side         TEXT NOT NULL DEFAULT '后端' CHECK (source_side IN ('安卓侧','iOS 侧','安卓+iOS','后端','硬件设计','嵌入式','web 端','桌面端','小程序端')),
  source_side_version TEXT,
  owner_roles_json    TEXT NOT NULL,             -- JSON BugOwnerRole[]，至少 1 项，去重
  status              TEXT NOT NULL DEFAULT '待处理' CHECK (status IN ('待处理','已确认','修复中','待部署','已修复','已验证','暂不处理','无需处理')),
  description         TEXT NOT NULL,
  reporter_name       TEXT NOT NULL,
  fixer_name          TEXT,
  revision            INTEGER NOT NULL DEFAULT 1,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  UNIQUE (project_id, branch_key, version_id, bug_code),
  FOREIGN KEY (project_id, branch_key, version_id)
    REFERENCES bug_versions(project_id, branch_key, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_bugs_lookup
  ON bugs (project_id, branch_key, version_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_bugs_status
  ON bugs (project_id, branch_key, version_id, status);

-- 8. Bug 状态流转历史
CREATE TABLE IF NOT EXISTS bug_history (
  id                  TEXT NOT NULL PRIMARY KEY,
  bug_uid             TEXT NOT NULL,
  from_status         TEXT NOT NULL,
  to_status           TEXT NOT NULL,
  operator_name       TEXT NOT NULL,
  fixer_name          TEXT,
  note                TEXT,
  created_at          TEXT NOT NULL,
  FOREIGN KEY (bug_uid) REFERENCES bugs(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_bug_history_bug
  ON bug_history (bug_uid, created_at ASC);

-- 9. Bug 及状态历史附件表（统一管理主表截图与状态变更备注图片）
CREATE TABLE IF NOT EXISTS bug_attachments (
  id                  TEXT NOT NULL PRIMARY KEY,
  bug_uid             TEXT NOT NULL,
  history_id          TEXT,                     -- NULL 表示 Bug 主体截图；非 NULL 表示对应状态变更记录的备注图片
  name                TEXT NOT NULL,
  object_key          TEXT NOT NULL,
  url                 TEXT NOT NULL,
  mime_type           TEXT NOT NULL CHECK (mime_type LIKE 'image/%'),
  size                INTEGER NOT NULL DEFAULT 0,
  original_size       INTEGER NOT NULL DEFAULT 0,
  uploader_name       TEXT NOT NULL,
  created_at          TEXT NOT NULL,
  FOREIGN KEY (bug_uid) REFERENCES bugs(uid) ON DELETE CASCADE,
  FOREIGN KEY (history_id) REFERENCES bug_history(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_bug_attachments_bug
  ON bug_attachments (bug_uid, history_id, created_at ASC);
```

### 3.4 实时 Manifest 聚合查询规范（零维护成本）

以页面描述为例，直接通过 SQL 聚合生成与原前端 `CollaborationManifest` 完全一致的结构，**彻底废除 `manifest.json` 写放大与并发冲突**：

```sql
SELECT
  scope_id,
  screen_id,
  1 AS count,
  highlighted,
  highlight_color,
  updated_at
FROM page_descriptions
WHERE project_id = :projectId AND branch_key = :branchKey;
```

注释与测试用例的 Manifest 聚合：

```sql
SELECT
  scope_id,
  screen_id,
  COUNT(*) AS count,
  MAX(updated_at) AS updated_at
FROM annotations -- 或 test_cases
WHERE project_id = :projectId AND branch_key = :branchKey
GROUP BY scope_id, screen_id;
```

服务端在内存中汇总 `screens[screenId].count = SUM(同 screenId 下所有 scope count)` 后返回。

---

## 4. 完整 RESTful API 接口定义

> 以下路由前缀均省略公共前缀 `/api/v1/projects/:projectId/branches/:branchKey`（除全局 `/api/v1/health` 与 `/api/v1/uploads*` 外）。
> 所有写接口在对应 `(projectId, branchKey)` 尚未入库时，服务端应在事务内自动 `INSERT OR IGNORE INTO project_branches` 并确保默认 `bug_versions(id='v1', name='V1')` 存在。

### 4.1 健康检查与种子初始化

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/v1/health` | 检查服务存活与 SQLite 连接读写状态 |
| `POST .../initialize` | 显式种子初始化：仅补齐远端缺失的数据，**绝不覆盖已有不同内容** |

**`POST .../initialize` Request Body**：
```json
{
  "codeBranch": "main",
  "authorName": "初始化工具",
  "pageDescriptions": [ { "screenId": "home", "purpose": "..." } ],
  "annotations": [ { "id": "ann-1", "screenId": "home", "x": 50, "y": 50, "featureName": "..." } ],
  "testCases": [ { "id": "tc-1", "screenId": "home", "module": "...", "testItem": "...", "testPoint": "...", "steps": ["..."], "expectedResult": "..." } ],
  "flows": { "version": "1.0.0", "flows": [] }
}
```

**`POST .../initialize` Response Data**：
```json
{
  "initializedAt": "2026-12-07T01:30:00.000Z",
  "summary": {
    "pageDescriptions": { "created": 3, "unchanged": 2, "protected": 1 },
    "annotations": { "created": 5, "unchanged": 0, "protected": 1 },
    "testCases": { "created": 10, "unchanged": 0, "protected": 0 },
    "flows": "protected"
  }
}
```
> **保护语义**：与现有契约完全一致——对每个已存在目标：内容与种子完全相同计为 `unchanged`；内容不同则保留远端真值并计为 `protected`，不做覆盖。

---

### 4.2 页面描述（Page Descriptions）

| 方法与路径 | 说明 |
| --- | --- |
| `GET .../page-descriptions/manifest` | 获取当前分支全部页面/状态的描述索引与重点标注（`highlighted`/`highlightColor`） |
| `GET .../page-descriptions/:scopeId` | 读取单个 scope 的页面描述；不存在返回 `data: null`（HTTP `200`）或 `404`（推荐统一 `200 { exists: false, value: null, revision: null }` 避免控制台红字） |
| `PUT .../page-descriptions/:scopeId` | 创建或更新单个 scope 的页面描述（带乐观锁 `expectedRevision`） |
| `POST .../page-descriptions/sync` | 批量差异同步（供 AI/CLI `prototype-core-sync-page-descriptions` 与浏览器命令调用） |

**`GET .../page-descriptions/:scopeId` Response Data**：
```json
{
  "exists": true,
  "revision": 3,
  "value": {
    "screenId": "home",
    "stateId": "filled",
    "highlighted": true,
    "highlightColor": "#ef4444",
    "purpose": "...",
    "structure": "...",
    "features": "...",
    "flowPosition": "...",
    "interactionRules": "...",
    "stateCriteria": "...",
    "edgeCases": "...",
    "acceptanceCriteria": "...",
    "developmentNotes": "...",
    "authorName": "张三",
    "createdAt": "2026-12-07T01:00:00.000Z",
    "updatedAt": "2026-12-07T01:20:00.000Z"
  }
}
```

**`PUT .../page-descriptions/:scopeId` Request Body**：
```json
{
  "expectedRevision": 3,
  "authorName": "张三",
  "value": {
    "screenId": "home",
    "stateId": "filled",
    "highlighted": true,
    "highlightColor": "#2563eb",
    "purpose": "更新后的页面定位",
    "structure": "...",
    "features": "...",
    "flowPosition": "...",
    "interactionRules": "...",
    "stateCriteria": "...",
    "edgeCases": "...",
    "acceptanceCriteria": "...",
    "developmentNotes": "..."
  }
}
```
- **响应**：返回更新后的 `{ revision: 4, value, manifestEntry }`。
- **幂等优化**：若远端已存在且业务字段与提交值完全一致，可直接返回当前 `revision` 而不递增，避免无意义冲突。

**`POST .../page-descriptions/sync` Request Body**：
```json
{
  "codeBranch": "main",
  "authorName": "sync-cli",
  "scopeIds": ["home", "home__empty"],
  "items": [ { "screenId": "home", "purpose": "..." } ]
}
```
- **行为**：逐条比对内容，仅写入缺失或内容变化的 scope，绝不删除未列出的远端 scope；单条校验失败不中断其余 scope。
- **响应**：与现有 `PageDescriptionJsonSyncResult` 100% 同构：
  ```json
  {
    "syncedScopes": ["home"],
    "skippedScopes": ["home__empty"],
    "failedScopes": [],
    "total": 2
  }
  ```

---

### 4.3 注释（Annotations）

| 方法与路径 | 说明 |
| --- | --- |
| `GET .../annotations/manifest` | 返回按 scope 和 screen 聚合的注释计数 |
| `GET .../annotations/:scopeId` | 读取指定 scope 的全部注释列表及每条记录 `revision` |
| `POST .../annotations/:scopeId` | 新增单条注释 |
| `PATCH .../annotations/:scopeId/:annotationId` | 编辑注释内容或更新拖动坐标 `(x, y)`（带记录级 `expectedRevision`） |
| `DELETE .../annotations/:scopeId/:annotationId` | 删除单条注释（可选 `expectedRevision`） |

**`POST .../annotations/:scopeId` Request Body**：
```json
{
  "id": "ann-1733500000-abc",
  "screenId": "home",
  "stateId": "filled",
  "x": 42.5,
  "y": 68.2,
  "featureName": "主操作按钮",
  "featureDescription": "点击提交表单",
  "specialNote": "禁用态需置灰",
  "color": "#ef4444",
  "authorName": "李四"
}
```
> **并发优势**：相比 Gitee 整数组覆盖，记录级 `PATCH`/`DELETE` 允许协作者 A 拖动注释 #1、协作者 B 编辑注释 #2 同时成功，**仅当两人同时改同一条注释时才返回 `409 REVISION_CONFLICT`**。

---

### 4.4 测试用例（Test Cases）

| 方法与路径 | 说明 |
| --- | --- |
| `GET .../test-cases/manifest` | 返回按 scope 和 screen 聚合的用例计数 |
| `GET .../test-cases` | 查询用例列表。Query：`?scopeId=<id>` 返回单 scope；不传 `scopeId` 返回当前分支全量用例（用于 Excel/JSON 整体导出，1 次请求替代 N+1 次请求） |
| `POST .../test-cases` | 新增单条测试用例 |
| `PUT .../test-cases/:id` | 更新单条测试用例（带 `expectedRevision`） |
| `DELETE .../test-cases/:id` | 删除单条测试用例（可选 `expectedRevision`） |

**服务端必填校验**（与前端 `validateTestCaseDraft` 对齐）：
- `module`、`testItem`、`testPoint`、`expectedResult` 非空字符串；
- `steps` 为非空字符串数组且至少包含 1 个 `trim()` 后非空的步骤；
- `preconditions` 缺省默认 `'无'`，`actualResult` 缺省默认 `'未执行'`。

---

### 4.5 业务流程（Flows）

| 方法与路径 | 说明 |
| --- | --- |
| `GET .../flows` | 读取当前分支完整流程编排 `{ exists, revision, version, flows }` |
| `PUT .../flows` | 覆盖保存当前分支流程编排（带 `expectedRevision`） |

**`PUT .../flows` Request Body**：
```json
{
  "expectedRevision": 2,
  "authorName": "王五",
  "version": "1.0.0",
  "flows": [
    {
      "id": "main-flow",
      "title": "主流程",
      "subtitle": "核心演示链路",
      "rows": [[{ "screenId": "mobileHome", "stateId": "filled", "rowLabel": "入口" }]]
    }
  ]
}
```

---

### 4.6 Bug 追踪与提报版本（Bugs）

| 方法与路径 | 说明 |
| --- | --- |
| `GET .../bug-versions` | 获取版本列表（始终确保 `v1` 在首位返回，附各版本 `unresolvedCount` 与 `totalCount`） |
| `POST .../bug-versions` | 新建提报版本（校验 1–60 字符、不含控制字符、NFKC 小写去重） |
| `GET .../bug-versions/:versionId/bugs` | 查询指定版本 Bug 列表（支持多选筛选、关键词搜索、分页，或 `?all=true` 全量导出） |
| `POST .../bug-versions/:versionId/bugs` | 提报新 Bug（事务内原子递增 `next_seq` 生成 `BUG-xxx`，自动写入首条附件） |
| `PUT .../bug-versions/:versionId/bugs/:bugUid` | 编辑 Bug 详情（含修改 `bugCode` 唯一性校验、附件列表同步，带 `expectedRevision`） |
| `POST .../bug-versions/:versionId/bugs/:bugUid/status` | 状态变更（更新 `status` / `fixerName`、追加 `bug_history` 记录及最多 10 张备注图片，带 `expectedRevision`） |
| `DELETE .../bug-versions/:versionId/bugs/:bugUid` | 删除 Bug（校验 `X-Bug-Delete-Code` 或管理员权限，级联删除历史与附件元数据） |

**`GET .../bug-versions/:versionId/bugs` Query 参数**：
- `status`：逗号分隔多选，如 `待处理,修复中`（同项取并集、跨项取交集）
- `type`、`severity`、`ownerRole`、`sourceSide`、`sourceSideVersion`：均支持逗号分隔多选
- `q`：搜索关键词（匹配 `bug_code`、`title`、`description`、`reporter_name`、`fixer_name`）
- `page`（默认 `1`）、`pageSize`（默认 `20`，最大 `100`）；传 `all=true` 时忽略分页返回该版本完整列表及全部附件/历史（专供 Excel 导出）

**`GET .../bug-versions/:versionId/bugs` Response Data**：
```json
{
  "version": { "id": "v1", "name": "V1" },
  "stats": {
    "total": 42,
    "unresolvedCount": 12,
    "byStatus": { "待处理": 8, "修复中": 4, "待部署": 3, "已修复": 20, "已验证": 5, "暂不处理": 1, "无需处理": 1 }
  },
  "pagination": { "page": 1, "pageSize": 20, "total": 42 },
  "items": [
    {
      "uid": "01941f...",
      "id": "BUG-001",
      "revision": 2,
      "title": "...",
      "type": "功能异常",
      "severity": "P1",
      "sourceSide": "web 端",
      "sourceSideVersion": "1.2.0",
      "ownerRole": "前端开发",
      "ownerRoles": ["前端开发", "UI设计"],
      "status": "待处理",
      "description": "...",
      "reporterName": "张三",
      "fixerName": "李四",
      "createdAt": "...",
      "updatedAt": "...",
      "attachments": [],
      "history": []
    }
  ]
}
```
> **向后兼容细节**：接口响应同时返回 `ownerRoles`（数组）和 `ownerRole`（取 `ownerRoles[0]`），保持与现有 `ProductBug` 类型定义 100% 兼容；`unresolvedCount` 固定按 `status IN ('待处理', '修复中')` 统计。

**`POST .../bug-versions/:versionId/bugs` 事务内编号分配伪代码**：
```sql
BEGIN IMMEDIATE;
SELECT next_seq FROM bug_versions
  WHERE project_id = :p AND branch_key = :b AND id = :v;
-- 若已手工存在更高 BUG-NNN（例如从历史导入），取 MAX(next_seq, maxExisting + 1)
UPDATE bug_versions SET next_seq = :allocatedSeq + 1
  WHERE project_id = :p AND branch_key = :b AND id = :v;
INSERT INTO bugs (uid, ..., bug_code, ...) VALUES (:uid, ..., printf('BUG-%03d', :allocatedSeq), ...);
INSERT INTO bug_attachments (...) VALUES (...);
COMMIT;
```

**`POST .../bug-versions/:versionId/bugs/:bugUid/status` Request Body**：
```json
{
  "expectedRevision": 2,
  "toStatus": "待部署",
  "operatorName": "李四",
  "fixerName": "李四",
  "note": "已提交 PR #42，待发布验证",
  "attachments": [
    {
      "id": "att-1",
      "name": "fix-proof.png",
      "objectKey": "prototype-bugs/demo/main/v1/20261207-att-1.png",
      "url": "https://cdn.example.com/...",
      "mimeType": "image/png",
      "size": 84210,
      "originalSize": 210400,
      "uploaderName": "李四"
    }
  ]
}
```
- 校验规则：`attachments.length <= 10`；所有 `mimeType` 必须以 `image/` 开头；`toStatus` 必须在 8 个合法枚举内。

---

### 4.7 图片附件上传（替代前端直连 OSS）

提供两种模式（推荐模式 A，无 OSS 内网环境使用模式 B）：

#### 模式 A：预签名直传 OSS（推荐）
- `POST /api/v1/uploads/presign`
  - Request：`{ projectId, branchKey, purpose: "bug" | "bug-history", fileName, mimeType, size }`
  - 校验：`mimeType` 匹配 `^image/(png|jpeg|webp|gif)$`，`size <= 10 * 1024 * 1024`（10 MB）
  - Response：
    ```json
    {
      "uploadUrl": "https://bucket.oss-cn-hangzhou.aliyuncs.com",
      "method": "POST",
      "fields": { "key": "...", "policy": "...", "OSSAccessKeyId": "...", "signature": "...", "Content-Type": "image/png", "success_action_status": "201" },
      "objectKey": "prototype-bugs/demo/main/20261207-<uuid>-screenshot.png",
      "url": "https://cdn.example.com/prototype-bugs/demo/main/20261207-<uuid>-screenshot.png",
      "previewUrl": "https://cdn.example.com/...?x-oss-process=image/resize,w_240/quality,q_75"
    }
    ```

#### 模式 B：服务端直传代理（纯内网/无 OSS）
- `POST /api/v1/uploads`（`multipart/form-data`，字段 `file`、`projectId`、`branchKey`）
- 服务端生成唯一 `objectKey` 并落盘至 `DATA_DIR/uploads/`，通过 `GET /api/v1/uploads/:objectKey`（支持 `?w=240` 缩略图）静态提供。

---

## 5. Gitee 历史数据一次性迁移方案

编写一次性幂等迁移脚本（输入：Gitee 仓库本地 clone 目录 + 目标 SQLite 文件路径）：

1. **扫描目录结构**：
   - 先导入历史 `main` 无分支路径：`projects/<projectId>/annotations/*.json`、`page-descriptions/*.json`、`bugs/bugs.json`（标记为 `branch_key = 'main'`）。
   - 再导入分支路径：`projects/<projectId>/branches/<branchKey>/**`，同键以分支路径覆盖旧无分支路径（与现有内核读取优先级完全一致）。
2. **字段清洗与防重**：
   - `page_descriptions`：解析 `scopeId` 拆分为 `screen_id` 与可选 `state_id`（按第一个 `__` 分隔）。
   - `bugs`：为每条记录生成稳定 UUID 作为 `uid`；若历史数据存在大小写重复 `bug_code`，迁移脚本输出冲突报告并自动追加 `-DUP1` 后缀或中断交人工处理；导入后把对应 `bug_versions.next_seq` 校准为 `MAX(已有编号数字) + 1`。
   - `bug_attachments`：分别提取 `bug.attachments[]`（`history_id = NULL`）和 `bug.history[].attachments[]`（`history_id = history.id`）。
3. **核对验证**：
   - 迁移完成后逐项目、逐分支核对：页面描述数、注释总数、测试用例总数、Bug 版本数、各版本 Bug 数与附件数与 Gitee 源文件 100% 匹配。

---

## 6. 后端工程落地与运维建议

### 6.1 推荐技术栈（轻量、零额外运维）
- **Node.js 22+（推荐）**：`Fastify` / `Hono` + `better-sqlite3`（或 Node 内置 `node:sqlite`）+ `zod` 参数校验；与前端同语言，可直接复用 `src/tools/bugs/bugModel.ts`、`src/tools/test-cases/model.ts` 中的校验规则与类型。
- **或 Go**：`chi` / `gin` + `modernc.org/sqlite`（纯 Go 无 CGO）单二进制部署。

### 6.2 备份与高可用
- 使用 SQLite 在线备份命令（严禁直接 `cp` 正在写入的 `.db` 文件而不带 WAL）：
  ```bash
  sqlite3 /data/prototype-core.db ".backup '/backups/prototype-core-$(date +%F-%H%M).db'"
  ```
- 每日定时执行 `PRAGMA wal_checkpoint(TRUNCATE);` 与备份轮转（保留 30 天）。
- 导出 Excel 等只读大查询可直接走 WAL 快照读，不阻塞写入。

### 6.3 后端上线前必测用例矩阵
1. **并发乐观锁**：两个请求携带相同 `expectedRevision` 并发 `PUT` 同一页面描述/流程/Bug，必须 1 个 `200`、1 个 `409 REVISION_CONFLICT`。
2. **Bug 并发抢号**：10 个并发 `POST .../bugs` 同时提交，必须生成 `BUG-001` ~ `BUG-010` 无重号、无死锁、无 `SQLITE_BUSY`。
3. **Manifest 实时一致性**：增删改注释/页面描述/测试用例后立即读 `manifest`，`scopes` 与 `screens` 汇总计数 100% 精确。
4. **版本名 NFKC 去重**：已存在 `V1` 时创建 `v1`、` Ｖ１ ` 均返回 `409 DUPLICATE_KEY`。
5. **附件上限与级联删除**：状态变更上传 11 张备注图返回 `422`；删除 Bug 后 `bug_history` 与 `bug_attachments` 自动级联清理。
6. **初始化幂等保护**：重复调用 `POST .../initialize` 不覆盖已有记录且第二次全部返回 `unchanged` / `protected`。
