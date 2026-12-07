#!/usr/bin/env node

import { readFile } from 'node:fs/promises'
import process from 'node:process'

const DEFAULT_API_BASE_URL = 'https://prototype-core.altimodo.com/api/v1'

function collaborationBranchKey(branch) {
  if (branch === 'main') return 'main'
  let hash = 2166136261
  for (const character of branch) {
    hash ^= character.codePointAt(0) ?? 0
    hash = Math.imul(hash, 16777619)
  }
  const slug = branch.normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'branch'
  return `${slug}-${(hash >>> 0).toString(16).padStart(8, '0')}`
}

function parseArgs(argv) {
  const values = {
    file: 'public/page-descriptions.json',
    apiBaseUrl: process.env.PROTOTYPE_API_BASE_URL?.trim() || DEFAULT_API_BASE_URL,
    projectId: process.env.PROTOTYPE_PROJECT_ID?.trim() || '',
    codeBranch: process.env.PROTOTYPE_CODE_BRANCH?.trim() || 'main',
    token: process.env.AGENT_PROTOTYPE_TOKEN?.trim() || process.env.PROTOTYPE_TOKEN?.trim() || '',
    author: 'sync-cli',
    scopes: [],
  }
  const names = {
    '--file': 'file',
    '--api-base-url': 'apiBaseUrl',
    '--project-id': 'projectId',
    '--code-branch': 'codeBranch',
    '--token': 'token',
    '--author': 'author',
  }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--scope') {
      values.scopes.push(argv[++index] ?? '')
      continue
    }
    const name = names[argument]
    if (!name) throw new Error(`未知参数：${argument}`)
    values[name] = argv[++index] ?? ''
  }
  return values
}

function scopeId(description) {
  return description.stateId ? `${description.screenId}__${description.stateId}` : description.screenId
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const missing = ['projectId', 'codeBranch'].filter((name) => !options[name]?.trim())
  if (missing.length) throw new Error(`缺少必要配置：${missing.join(', ')}`)

  const descriptions = JSON.parse(await readFile(options.file, 'utf8'))
  if (!Array.isArray(descriptions)) throw new Error(`${options.file} 必须是页面描述数组`)
  const byScope = new Map(descriptions.filter((item) => item && typeof item.screenId === 'string').map((item) => [scopeId(item), item]))
  const requested = [...new Set(options.scopes.filter(Boolean))]
  const missingScopes = requested.filter((scope) => !byScope.has(scope))
  if (missingScopes.length) throw new Error(`JSON 未找到 Scope：${missingScopes.join(', ')}`)
  const targets = requested.length ? requested.map((scope) => byScope.get(scope)) : [...byScope.values()]

  const apiBaseUrl = options.apiBaseUrl.replace(/\/+$/, '')
  const branchKey = collaborationBranchKey(options.codeBranch)
  const url = `${apiBaseUrl}/projects/${encodeURIComponent(options.projectId)}/branches/${encodeURIComponent(branchKey)}/page-descriptions/sync`
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Operator-Name': encodeURIComponent(options.author || 'sync-cli'),
  }
  if (options.token?.trim()) {
    headers.Authorization = `Bearer ${options.token.trim()}`
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      codeBranch: options.codeBranch,
      authorName: options.author || 'sync-cli',
      scopeIds: targets.map((item) => scopeId(item)),
      items: targets,
    }),
  })

  let payload = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }

  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error?.message || `页面描述同步失败（HTTP ${response.status}）`)
  }

  const result = payload.data
  console.log(JSON.stringify(result, null, 2))
  if (result.failedScopes?.length) process.exitCode = 1
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
