import { readFileSync, writeFileSync } from 'node:fs'

const scenario = JSON.parse(readFileSync(process.env.PROTOTYPE_TEST_SCENARIO, 'utf8'))
const calls = []

globalThis.fetch = async (input, options = {}) => {
  const url = new URL(input)
  const method = options.method ?? 'GET'
  const body = options.body ? JSON.parse(String(options.body)) : null
  const headers = options.headers ?? {}
  calls.push({ url: url.toString(), origin: url.origin, pathname: url.pathname, method, headers, body })

  if (scenario.responseStatus && scenario.responseStatus >= 400) {
    return Response.json(
      scenario.responseBody ?? { ok: false, error: { code: 'SYNC_ERROR', message: '后端拒绝同步' } },
      { status: scenario.responseStatus },
    )
  }

  const syncedScopes = []
  const skippedScopes = []
  const failedScopes = []
  for (const scope of body?.scopeIds ?? []) {
    if ((scenario.failScopes ?? []).includes(scope)) failedScopes.push({ scopeId: scope, error: '版本冲突' })
    else if ((scenario.skipScopes ?? []).includes(scope)) skippedScopes.push(scope)
    else syncedScopes.push(scope)
  }
  return Response.json({
    ok: true,
    data: {
      syncedScopes,
      skippedScopes,
      failedScopes,
      total: (body?.scopeIds ?? []).length,
    },
  })
}

process.on('exit', () => {
  writeFileSync(process.env.PROTOTYPE_TEST_RESULT, JSON.stringify({ calls }), 'utf8')
})
