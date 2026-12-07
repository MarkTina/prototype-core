import { execFileSync } from 'node:child_process'
import { readFile, readdir, stat } from 'node:fs/promises'
import { extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const CORE_ENTRIES = [
  'src/App.vue',
  'src/core',
  'src/components',
  'src/help',
  'src/i18n',
  'src/prototype',
  'src/screens',
  'src/tools',
  'src/types',
]
const SOURCE_EXTENSIONS = new Set(['.ts', '.mjs', '.vue'])
const FORBIDDEN_PRODUCT_IMPORT = /(?:from\s*|import\s*)['"][^'"]*(?:\/product\/|\/pages\/)[^'"]*['"]/g
const FORBIDDEN_HELP_IMPORT = /(?:from\s*|import\s*)['"][^'"]*(?:productAdapter|usePrototype|collaborationStore|annotationClient|restApiClient|bugClient|ossClient)[^'"]*['"]/g
const ALLOWED_PACKAGE_FILES = new Set([
  'dist',
  'scripts/sync-page-descriptions.mjs',
  'README.md',
  'LICENSE',
])
const FORBIDDEN_TRACKED_PATHS = [
  /(?:^|\/)\.env(?:\..+)?$/i,
  /(?:^|\/)(?:dist|\.packages|node_modules)\//,
  /\.log$/i,
  /\.tsbuildinfo$/i,
]
const TEXT_SCAN_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.mjs', '.cjs', '.mts', '.vue', '.json', '.md', '.yml', '.yaml', '.css', '.html', '.example',
])
// 拆分字面量避免扫描本脚本自身时误报。
export const SECRET_PATTERNS = [
  /npm_[A-Za-z0-9]{30,}/,
  /github_pat_[A-Za-z0-9_]{30,}/,
  /gh[pousr]_[A-Za-z0-9]{30,}/,
  new RegExp(`-----BEGIN [A-Z ]*${'PRIVATE KEY'}-----`),
]

async function collectFiles(rootDir, relPath) {
  const fullPath = join(rootDir, relPath)
  const info = await stat(fullPath).catch(() => null)
  if (!info) return []
  if (info.isFile()) return SOURCE_EXTENSIONS.has(extname(fullPath)) ? [fullPath] : []
  const entries = await readdir(fullPath, { withFileTypes: true }).catch(() => [])
  const nested = await Promise.all(entries.map((entry) => {
    const childRel = join(relPath, entry.name)
    return entry.isDirectory() ? collectFiles(rootDir, childRel) : [join(rootDir, childRel)]
  }))
  return nested.flat().filter((file) => SOURCE_EXTENSIONS.has(extname(file)))
}

export function scanTextForSecrets(text) {
  return SECRET_PATTERNS.some((pattern) => pattern.test(text))
}

export function checkTrackedPathAllowed(relPath) {
  const normalized = relPath.replace(/\\/g, '/')
  if (/(?:^|\/)\.env\.example$/i.test(normalized)) return true
  return !FORBIDDEN_TRACKED_PATHS.some((pattern) => pattern.test(normalized))
}

export async function runArchitectureChecks(rootDir = process.cwd(), options = {}) {
  const violations = []
  const coreFiles = (await Promise.all(CORE_ENTRIES.map((entry) => collectFiles(rootDir, entry)))).flat()

  // 1. 内核禁止反向导入产品目录；公开帮助/主题页禁止依赖运行态或消费者数据。
  for (const file of coreFiles) {
    const rel = relative(rootDir, file).replace(/\\/g, '/')
    const source = await readFile(file, 'utf8')
    for (const match of source.match(FORBIDDEN_PRODUCT_IMPORT) ?? []) {
      violations.push(`[产品反向依赖] ${rel}: ${match}`)
    }
    if (rel.startsWith('src/help/')) {
      for (const match of source.match(FORBIDDEN_HELP_IMPORT) ?? []) {
        violations.push(`[帮助页隔离] ${rel} 不得依赖消费者/运行态模块: ${match}`)
      }
      if (/\bruntimeConfig\b/.test(source)) {
        violations.push(`[帮助页隔离] ${rel} 不得读取 runtimeConfig`)
      }
    }
  }

  // 2. package.json 依赖边界与发布包白名单。
  const pkg = JSON.parse(await readFile(join(rootDir, 'package.json'), 'utf8'))
  const deps = pkg.dependencies ?? {}
  const peers = pkg.peerDependencies ?? {}
  for (const peerName of ['vue', '@lucide/vue']) {
    if (!peers[peerName]) violations.push(`[依赖边界] package.json peerDependencies 缺少 ${peerName}`)
    if (deps[peerName]) violations.push(`[依赖边界] ${peerName} 必须为 peerDependency，禁止写入 dependencies`)
  }
  if (!deps.exceljs) violations.push('[依赖边界] package.json dependencies 缺少 exceljs')
  if (peers.exceljs) violations.push('[依赖边界] exceljs 必须为 runtime dependency，禁止写入 peerDependencies')

  const filesField = Array.isArray(pkg.files) ? pkg.files : []
  if (!filesField.length) {
    violations.push('[发布白名单] package.json 必须声明 files 白名单')
  }
  for (const entry of filesField) {
    if (!ALLOWED_PACKAGE_FILES.has(entry)) {
      violations.push(`[发布白名单] package.json files 包含未允许条目：${entry}`)
    }
  }

  // 3. vite.config.ts external 边界：vue、@lucide/vue、exceljs 必须保持 external。
  const viteConfig = await readFile(join(rootDir, 'vite.config.ts'), 'utf8')
  for (const externalPkg of ['vue', '@lucide/vue', 'exceljs']) {
    const escaped = externalPkg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const pattern = new RegExp(`external:\\s*\\[[^\\]]*['"]${escaped}['"][^\\]]*\\]`, 's')
    if (!pattern.test(viteConfig)) {
      violations.push(`[打包边界] vite.config.ts 必须将 ${externalPkg} 保持在 rollupOptions.external 中`)
    }
  }

  // 4. 示例开发/预览服务必须监听 0.0.0.0。
  const exampleVitePath = join(rootDir, 'examples/basic/vite.config.ts')
  const exampleVite = await readFile(exampleVitePath, 'utf8').catch(() => null)
  if (exampleVite !== null) {
    if (!/server:\s*\{[^}]*host:\s*['"]0\.0\.0\.0['"]/s.test(exampleVite)) {
      violations.push('[服务监听] examples/basic/vite.config.ts 必须配置 server.host = "0.0.0.0"')
    }
    if (!/preview:\s*\{[^}]*host:\s*['"]0\.0\.0\.0['"]/s.test(exampleVite)) {
      violations.push('[服务监听] examples/basic/vite.config.ts 必须配置 preview.host = "0.0.0.0"')
    }
  }

  // 5. 唯一发布管线关键守卫校验。
  const publishWorkflowPath = join(rootDir, '.github/workflows/publish.yml')
  const publishWorkflow = await readFile(publishWorkflowPath, 'utf8').catch(() => null)
  if (publishWorkflow !== null) {
    if (!publishWorkflow.includes('NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}')) {
      violations.push('[发布管线] publish.yml 必须通过 secrets.NPM_TOKEN 注入 NODE_AUTH_TOKEN')
    }
    if (!publishWorkflow.includes('git push --atomic')) {
      violations.push('[发布管线] publish.yml 必须使用 git push --atomic 原子推送版本提交与标签')
    }
  }

  // 6. Git 已跟踪文件的目录禁区与密钥扫描。
  const trackedFiles = options.trackedFiles ?? (() => {
    try {
      const output = execFileSync('git', ['ls-files', '-z'], { cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      return output.split('\0').filter(Boolean)
    } catch {
      return []
    }
  })()

  for (const rel of trackedFiles) {
    if (!checkTrackedPathAllowed(rel)) {
      violations.push(`[公开仓库卫生] 禁止提交受限文件或产物：${rel}`)
      continue
    }
    if (!TEXT_SCAN_EXTENSIONS.has(extname(rel).toLowerCase())) continue
    const content = await readFile(join(rootDir, rel), 'utf8').catch(() => '')
    if (scanTextForSecrets(content)) {
      violations.push(`[密钥防泄漏] 已跟踪文件疑似包含敏感密钥：${rel}`)
    }
  }

  return { violations, checkedCoreFiles: coreFiles.length, checkedTrackedFiles: trackedFiles.length }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (isMain) {
  const { violations, checkedCoreFiles, checkedTrackedFiles } = await runArchitectureChecks()
  if (violations.length) {
    console.error('🚧 [架构与仓库守卫] 发现以下违规项：')
    for (const violation of violations) console.error(`- ${violation}`)
    process.exit(1)
  }
  console.log(`✅ [架构与仓库守卫] 已检查 ${checkedCoreFiles} 个内核文件、${checkedTrackedFiles} 个已跟踪文件及依赖/打包/发布守卫，全部通过`)
}
