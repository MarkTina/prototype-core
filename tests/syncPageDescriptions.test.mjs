import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, copyFile, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'

const run = promisify(execFile)
const description = { screenId: 'home', purpose: '首页说明 🫡' }

async function runCli(t, scenario = {}, descriptions = [description], extraArgs = []) {
  const directory = await mkdtemp(join(tmpdir(), 'prototype-core-sync-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await mkdir(join(directory, 'scripts'))
  await writeFile(join(directory, 'package.json'), '{"type":"module"}', 'utf8')
  await copyFile(new URL('../scripts/sync-page-descriptions.mjs', import.meta.url), join(directory, 'scripts/sync-page-descriptions.mjs'))
  const seedPath = join(directory, 'seed.json')
  const scenarioPath = join(directory, 'scenario.json')
  const resultPath = join(directory, 'result.json')
  await writeFile(seedPath, JSON.stringify(descriptions), 'utf8')
  await writeFile(scenarioPath, JSON.stringify(scenario), 'utf8')
  const args = [
    '--import',
    new URL('./fixtures/restSyncMock.mjs', import.meta.url).href,
    join(directory, 'scripts/sync-page-descriptions.mjs'),
    '--file',
    seedPath,
    '--project-id',
    'example',
    ...extraArgs,
  ]
  const env = { ...process.env, AGENT_PROTOTYPE_TOKEN: 'test-token', PROTOTYPE_TEST_SCENARIO: scenarioPath, PROTOTYPE_TEST_RESULT: resultPath }
  let processResult
  try {
    processResult = { ...(await run(process.execPath, args, { env, encoding: 'utf8' })), code: 0 }
  } catch (error) {
    processResult = { stdout: error.stdout, stderr: error.stderr, code: error.code }
  }
  const remote = JSON.parse(await readFile(resultPath, 'utf8'))
  return { ...processResult, remote, result: processResult.stdout ? JSON.parse(processResult.stdout) : null }
}

test('默认调用自建后端 sync 接口并携带 Bearer Token 与分支参数', async (t) => {
  const res = await runCli(t, { skipScopes: [] }, [description, { ...description, stateId: 'empty', highlighted: true }])
  assert.equal(res.code, 0)
  assert.deepEqual(res.result.syncedScopes, ['home', 'home__empty'])
  assert.equal(res.remote.calls.length, 1)
  const call = res.remote.calls[0]
  assert.equal(call.origin, 'https://prototype-core.altimodo.com')
  assert.equal(call.pathname, '/api/v1/projects/example/branches/main/page-descriptions/sync')
  assert.equal(call.method, 'POST')
  assert.equal(call.headers.Authorization, 'Bearer test-token')
  assert.deepEqual(call.body.scopeIds, ['home', 'home__empty'])
})

test('支持自定义后端地址、代码分支与 --scope 过滤', async (t) => {
  const res = await runCli(
    t,
    {},
    [description, { screenId: 'other', purpose: '其他页' }],
    ['--api-base-url', 'http://127.0.0.1:8080/api/v1', '--code-branch', 'feature/demo', '--scope', 'other', '--author', 'ci-bot'],
  )
  assert.equal(res.code, 0)
  const call = res.remote.calls[0]
  assert.equal(call.origin, 'http://127.0.0.1:8080')
  assert.match(call.pathname, /^\/api\/v1\/projects\/example\/branches\/feature-demo-[0-9a-f]{8}\/page-descriptions\/sync$/)
  assert.deepEqual(call.body.scopeIds, ['other'])
  assert.equal(call.body.authorName, 'ci-bot')
})

test('存在 failedScopes 或后端错误时以非零状态码退出', async (t) => {
  const partial = await runCli(t, { failScopes: ['home'] }, [description, { screenId: 'other', purpose: '其他页' }])
  assert.equal(partial.code, 1)
  assert.deepEqual(partial.result.syncedScopes, ['other'])
  assert.equal(partial.result.failedScopes[0].scopeId, 'home')

  const failed = await runCli(t, { responseStatus: 403 }, [description])
  assert.equal(failed.code, 1)
  assert.match(failed.stderr, /后端拒绝同步/)
})
