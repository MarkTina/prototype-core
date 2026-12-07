import { ref } from 'vue'
import type { PrototypeRuntimeConfig } from './productAdapter'
import { createVersionManifestUrl, normalizeVersionManifest, shouldNotifyVersion, type PrototypeVersionManifest } from './versionUpdate'

export function useVersionUpdateCheck(runtimeConfig: PrototypeRuntimeConfig) {
  const config = runtimeConfig.versionUpdate
  const currentAppVersion = typeof config?.currentVersion === 'string' ? config.currentVersion.trim() : ''
  const currentAppBuiltAt = typeof config?.builtAt === 'string' ? config.builtAt.trim() : ''
  const updateCheckInterval = Math.max(10_000, config?.intervalMs ?? 60_000)
  const versionUpdateEnabled = Boolean(currentAppVersion)

  const showUpdatePrompt = ref(false)
  const pendingUpdateVersion = ref('')
  const dismissedUpdateVersion = ref('')

  let timer: ReturnType<typeof window.setInterval> | undefined
  let activePromise: Promise<void> | undefined
  let controller: AbortController | undefined
  let channel: BroadcastChannel | undefined

  function handleRemoteVersion(manifest: PrototypeVersionManifest, broadcast: boolean) {
    if (!shouldNotifyVersion(currentAppVersion, manifest.version, dismissedUpdateVersion.value)) return
    if (pendingUpdateVersion.value === manifest.version && showUpdatePrompt.value) return
    pendingUpdateVersion.value = manifest.version
    showUpdatePrompt.value = true
    if (broadcast) channel?.postMessage(manifest)
    console.info('🔔 [版本检测] 检测到新版本，准备展示刷新提示', { currentVersion: currentAppVersion, remoteVersion: manifest.version, remoteBuiltAt: manifest.builtAt })
  }

  async function runCheck() {
    const requestUrl = createVersionManifestUrl(runtimeConfig.baseUrl ?? '/', config?.manifestUrl, window.location.origin, Date.now())
    const nextController = new AbortController()
    controller = nextController
    const timeout = window.setTimeout(() => nextController.abort(), 10_000)
    try {
      const response = await fetch(requestUrl, { cache: 'no-store', signal: nextController.signal })
      if (!response.ok) return
      const manifest = normalizeVersionManifest(await response.json())
      if (!manifest) return
      if (!shouldNotifyVersion(currentAppVersion, manifest.version, dismissedUpdateVersion.value)) return
      handleRemoteVersion(manifest, true)
    } catch (error) {
      console.error('❌ [版本检测] 请求或解析版本清单失败', { currentVersion: currentAppVersion, currentBuiltAt: currentAppBuiltAt, error })
    } finally {
      window.clearTimeout(timeout)
    }
  }

  function checkForAppUpdate() {
    if (!versionUpdateEnabled) return Promise.resolve()
    if (activePromise) return activePromise
    activePromise = runCheck().finally(() => { activePromise = undefined; controller = undefined })
    return activePromise
  }

  const onVisibilityChange = () => { if (document.visibilityState === 'visible') void checkForAppUpdate() }
  const onBroadcast = (event: MessageEvent<unknown>) => {
    const manifest = normalizeVersionManifest(event.data)
    if (manifest) handleRemoteVersion(manifest, false)
  }

  function startUpdateChecks() {
    if (!versionUpdateEnabled || timer) return
    const channelPath = createVersionManifestUrl(runtimeConfig.baseUrl ?? '/', config?.manifestUrl, window.location.origin, 0).pathname
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(`prototype-core-version:${channelPath}`)
      channel.addEventListener('message', onBroadcast)
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    void checkForAppUpdate()
    timer = window.setInterval(() => void checkForAppUpdate(), updateCheckInterval)
  }

  function stopUpdateChecks() {
    if (timer) window.clearInterval(timer)
    timer = undefined
    controller?.abort()
    controller = undefined
    activePromise = undefined
    document.removeEventListener('visibilitychange', onVisibilityChange)
    channel?.removeEventListener('message', onBroadcast)
    channel?.close()
    channel = undefined
  }

  const reloadForUpdate = () => window.location.reload()
  function dismissUpdatePrompt() {
    dismissedUpdateVersion.value = pendingUpdateVersion.value
    showUpdatePrompt.value = false
  }

  return { showUpdatePrompt, startUpdateChecks, stopUpdateChecks, reloadForUpdate, dismissUpdatePrompt }
}
