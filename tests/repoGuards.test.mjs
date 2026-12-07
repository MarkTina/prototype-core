import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { checkTrackedPathAllowed, runArchitectureChecks, scanTextForSecrets } from '../scripts/check-architecture.mjs'
import { isAllowedTarballEntry } from '../scripts/check-pack.mjs'

test('当前仓库通过全部架构、依赖、隔离与公开安全守卫', async () => {
  const { violations, checkedCoreFiles } = await runArchitectureChecks(process.cwd())
  assert.ok(checkedCoreFiles > 0)
  assert.deepEqual(violations, [])
})

test('拦截帮助页导入运行态模块、缺失 external 与非法 package.json files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'prototype-core-guard-'))
  try {
    await mkdir(join(dir, 'src/help'), { recursive: true })
    await mkdir(join(dir, 'examples/basic'), { recursive: true })
    await writeFile(join(dir, 'src/help/LeakPage.vue'), "import { getPrototypeRuntime } from '../core/productAdapter'\n", 'utf8')
    await writeFile(join(dir, 'package.json'), JSON.stringify({
      files: ['dist', '.env'],
      dependencies: { vue: '^3.5.13' },
      peerDependencies: { exceljs: '4.4.0' },
    }), 'utf8')
    await writeFile(join(dir, 'vite.config.ts'), 'export default { build: { rollupOptions: { external: ["vue"] } } }\n', 'utf8')
    await writeFile(join(dir, 'examples/basic/vite.config.ts'), 'export default { server: { host: "127.0.0.1" } }\n', 'utf8')

    const { violations } = await runArchitectureChecks(dir, { trackedFiles: ['.env', 'dist/index.js'] })
    assert.ok(violations.some((item) => item.includes('[帮助页隔离]')))
    assert.ok(violations.some((item) => item.includes('[依赖边界]') && item.includes('vue')))
    assert.ok(violations.some((item) => item.includes('[依赖边界]') && item.includes('exceljs')))
    assert.ok(violations.some((item) => item.includes('[发布白名单]')))
    assert.ok(violations.some((item) => item.includes('[打包边界]') && item.includes('@lucide/vue')))
    assert.ok(violations.some((item) => item.includes('[服务监听]')))
    assert.ok(violations.some((item) => item.includes('[公开仓库卫生]') && item.includes('.env')))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('公开路径与 tarball 白名单及密钥扫描规则准确判定', () => {
  assert.equal(checkTrackedPathAllowed('.env.example'), true)
  assert.equal(checkTrackedPathAllowed('examples/basic/.env.example'), true)
  assert.equal(checkTrackedPathAllowed('.env'), false)
  assert.equal(checkTrackedPathAllowed('.env.local'), false)
  assert.equal(checkTrackedPathAllowed('dist/index.js'), false)
  assert.equal(checkTrackedPathAllowed('.packages/pkg.tgz'), false)
  assert.equal(checkTrackedPathAllowed('debug.log'), false)

  assert.equal(isAllowedTarballEntry('package/dist/index.js'), true)
  assert.equal(isAllowedTarballEntry('package/scripts/sync-page-descriptions.mjs'), true)
  assert.equal(isAllowedTarballEntry('package/README.md'), true)
  assert.equal(isAllowedTarballEntry('package/LICENSE'), true)
  assert.equal(isAllowedTarballEntry('package/package.json'), true)
  assert.equal(isAllowedTarballEntry('package/.env'), false)
  assert.equal(isAllowedTarballEntry('package/src/App.vue'), false)
  assert.equal(isAllowedTarballEntry('package/scripts/check-pack.mjs'), false)

  assert.equal(scanTextForSecrets('normal code without credentials'), false)
  assert.equal(scanTextForSecrets('npm_' + 'A'.repeat(32)), true)
  assert.equal(scanTextForSecrets('ghp_' + 'b'.repeat(32)), true)
  assert.equal(scanTextForSecrets('-----BEGIN RSA ' + 'PRIVATE KEY-----'), true)
})
