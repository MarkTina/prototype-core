import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { scanTextForSecrets } from './check-architecture.mjs'

const ALLOWED_TARBALL_PATTERNS = [
  /^package\/dist\/.+$/,
  /^package\/package\.json$/,
  /^package\/README\.md$/,
  /^package\/LICENSE$/,
  /^package\/scripts\/sync-page-descriptions\.mjs$/,
]

export function isAllowedTarballEntry(entry) {
  const normalized = entry.replace(/\\/g, '/')
  return ALLOWED_TARBALL_PATTERNS.some((pattern) => pattern.test(normalized))
}

async function collectAllFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  const nested = await Promise.all(entries.map((entry) => {
    const full = join(dir, entry.name)
    return entry.isDirectory() ? collectAllFiles(full) : [full]
  }))
  return nested.flat()
}

export async function verifyTarball(tarballPath) {
  const violations = []
  const listOutput = execFileSync('tar', ['-tzf', tarballPath], { encoding: 'utf8' })
  const entries = listOutput.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  if (!entries.length) violations.push('发布包为空')

  for (const entry of entries) {
    if (!isAllowedTarballEntry(entry)) {
      violations.push(`发布包包含未允许文件：${entry}`)
    }
  }

  const unpackDir = await mkdtemp(join(tmpdir(), 'prototype-core-pack-'))
  try {
    execFileSync('tar', ['-xzf', tarballPath, '-C', unpackDir], { stdio: 'ignore' })
    const unpackedFiles = await collectAllFiles(unpackDir)
    for (const file of unpackedFiles) {
      const content = await readFile(file, 'utf8').catch(() => '')
      if (scanTextForSecrets(content)) {
        violations.push(`发布包疑似包含敏感密钥：${file.slice(unpackDir.length + 1)}`)
      }
    }
  } finally {
    await rm(unpackDir, { recursive: true, force: true })
  }

  return { entriesCount: entries.length, violations }
}

async function resolveTarballTarget(targetArg) {
  const target = resolve(targetArg || '.packages')
  if (target.endsWith('.tgz')) return target
  const files = (await readdir(target)).filter((name) => name.endsWith('.tgz'))
  if (!files.length) throw new Error(`在目录 ${target} 中未找到 .tgz 发布包`)
  const pkg = JSON.parse(await readFile(resolve('package.json'), 'utf8').catch(() => '{}'))
  if (pkg.version) {
    const matched = files.find((name) => name.endsWith(`-${pkg.version}.tgz`))
    if (matched) return join(target, matched)
  }
  const withStats = await Promise.all(files.map(async (name) => ({ name, mtimeMs: (await stat(join(target, name))).mtimeMs })))
  withStats.sort((left, right) => right.mtimeMs - left.mtimeMs)
  return join(target, withStats[0].name)
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (isMain) {
  const tarballPath = await resolveTarballTarget(process.argv[2])
  const { entriesCount, violations } = await verifyTarball(tarballPath)
  if (violations.length) {
    console.error(`🚧 [发布包校验] ${tarballPath} 未通过校验：`)
    for (const violation of violations) console.error(`- ${violation}`)
    process.exit(1)
  }
  console.log(`✅ [发布包校验] 已核验 ${tarballPath}（共 ${entriesCount} 个文件），白名单与密钥扫描均通过`)
}
