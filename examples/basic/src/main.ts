import { mountPrototypeApp, type PrototypeRuntimeConfig } from '@marktowin/prototype-core'
import '@marktowin/prototype-core/style.css'
import { product } from './product'

const runtimeConfig: PrototypeRuntimeConfig = {
  versionUpdate: {
    currentVersion: __BUSINESS_APP_VERSION__,
    builtAt: __BUSINESS_APP_BUILT_AT__,
  },
}

async function mountExample() {
  const params = new URLSearchParams(location.search)
  const demo = params.get('demo')
  const provider = params.get('provider')
  if (demo === 'bugs' || provider === 'local') {
    const { bugDemoProjectId, seedBugDemo } = await import('./bug-demo')
    runtimeConfig.collaboration = { projectId: bugDemoProjectId }
    seedBugDemo()
  } else if (provider === 'rest' || import.meta.env.DEV) {
    runtimeConfig.collaboration = {
      provider: 'rest',
      apiBaseUrl: params.get('apiBaseUrl') || '/api/v1',
      projectId: params.get('projectId') || 'demo-app',
      codeBranch: params.get('codeBranch') || 'main',
      token: params.get('token') || undefined,
    }
  }
  await mountPrototypeApp({ target: '#app', product, runtimeConfig })
}

void mountExample()
