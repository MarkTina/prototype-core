<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { BookOpen, Cloud, Database, Ellipsis, FileJson, Keyboard, MessageSquare, PanelLeft, Pencil } from '@lucide/vue'
import ScreenRenderer from './screens/ScreenRenderer.vue'
import TabBar from './components/phone/TabBar.vue'
import PrototypeStateSwitcher from './components/phone/PrototypeStateSwitcher.vue'
import FlowEditor from './components/flow-editor/FlowEditor.vue'
import BugReportPage from './tools/bugs/BugReportPage.vue'
import TestCaseWorkbench from './tools/test-cases/TestCaseWorkbench.vue'
import MarkdownDocPage from './help/MarkdownDocPage.vue'
import EnvironmentCheckModal from './components/EnvironmentCheckModal.vue'
import PrototypeHealthModal from './components/PrototypeHealthModal.vue'
import UpdateHistoryModal from './components/UpdateHistoryModal.vue'
import MobilePagePickerModal from './components/MobilePagePickerModal.vue'
import PageDescriptionEditModal from './components/PageDescriptionEditModal.vue'
import AnnotationEditModal from './components/AnnotationEditModal.vue'
import guideMarkdown from '../AI-PROTOTYPE-GUIDE.md?raw'
import themeGuideMarkdown from '../DESIGN-TOKENS.md?raw'
import { usePrototypeContext, useFlowEditorContext } from './prototype/usePrototype'
import { usePanZoom } from './prototype/usePanZoom'
import { useProductBugs } from './tools/bugs/useProductBugs'
import { useTestCases } from './tools/test-cases/useTestCases'
import type { DataSource, DisplayScreen, PrototypeAnnotation } from './types/prototype'
import { getPrototypeProduct, getPrototypeRuntime } from './core/productAdapter'
import { useVersionUpdateCheck } from './core/useVersionUpdateCheck'
import { copyTextToClipboard, readJsonStorage, writeJsonStorage } from './utils/dom.mjs'
import { createPageDescriptionEditorValue, PAGE_DESC_FIELDS } from './prototype/pageDescriptionSchema'
import { annotationPositionFromClientPoint, clampAnnotationPosition } from './prototype/annotationPosition'

const {
  themeColorFields,
  themeDesignColorFields,
  themeTypographyFields,
  themeRadiusFields,
  lang,
  mode,
  currentScreen,
  selectedFlowId,
  selectedThemeId,
  showThemePanel,
  themeImportInput,
  flowZoom,
  isFlowPanning,
  selectedTab,
  activeCollaborationTab,
  annotationRemoteReady,
  annotationSyncStatus,
  annotationSyncLabel,
  annotationAuthorName,
  annotationPollingIntervalSeconds,
  annotationPollingIntervalInput,
  annotationPollingNotice,
  collaborationInitialized,
  collaborationContext,
  remoteSource,
  remoteSourceLabel,
  collaborationSources,
  collaborationSourceLabel,
  collaborationSourceTone,
  collaborationSourceDetail,
  collaborationLastSyncedAt,
  collaborationBootstrapStatus,
  collaborationBootstrapProgress,
  canInitializeRemote,
  annotationPanelCollapsed,
  annotationPointsVisible,
  isPlacingAnnotation,
  hoveredAnnotationId,
  annotationDraft,
  activeAnnotation,
  annotationDialogMode,
  annotationEditor,
  pageDescriptions,
  pageDescriptionManifest,
  pageDescriptionSelectedSource,
  pageDescriptionSourceValues,
  pageDescriptionEditor,
  activeThemeColors,
  activeDesignColors,
  themeOptions,
  themeStyle,
  themeLabel,
  themeDescription,
  screens,
  mainFlows,
  showFlowEditor,
  canPushFlowsToRemote,
  currentMeta,
  currentDisplayScreen,
  currentScreenPlatform,
  flowRows,
  visibleScreens,
  prototypeStateOptions,
  activePrototypeStateId,
  getPrototypeStateOptions,
  getPrototypeStateLabel,
  normalizePrototypeStateId,
  flowGridStyle,
  flowZoomPercent,
  currentScreenAnnotations,
  currentPageDescription,
  isScreenHighlighted,
  highlightColorForScreen,
  activeScreenHighlightedStateColors,
  hoveredAnnotation,
  initializePrototype,
  coreText,
  productText,
  selectTheme,
  updateCustomThemeColor,
  updateCustomThemeDesignColor,
  updateCustomThemeTypography,
  updateCustomThemeRadius,
  resetCustomTheme,
  exportCustomTheme,
  importCustomTheme,
  setPrototypeState,
  go,
  goToAnnotatedScreen,
  goTab,
  startAnnotationPlacement,
  cancelAnnotationDraft,
  handleAnnotationCanvasClick,
  saveAnnotationDraft,
  openAnnotationDialog,
  closeAnnotationDialog,
  saveAnnotationEdit,
  updateAnnotationPosition,
  keepAnnotationPopover,
  scheduleHideAnnotationPopover,
  showAnnotationPopover,
  removeAnnotation,
  annotationCountByScreen,
  annotationCountByState,
  refreshPrototypeAnnotations,
  refreshPageDescriptions,
  refreshAllCollaborationData,
  setCollaborationEditing,
  initializeRemoteCollaborationData,
  saveAnnotationPollingInterval,
  exportAnnotations,
  saveCurrentPageDescription,
  saveCurrentPageDescriptionToCache,
  pushPageDescriptionSourceToGitee,
  selectPageDescriptionSource,
  exportPageDescriptions,
  annotationPointStyle,
  selectFlow,
  stepFlowZoom,
  resetFlowView,
  flowNodeStyle,
  flowRowLabelStyle,
  startFlowPan,
  moveFlowPan,
  stopFlowPan,
  zoomFlowAtPoint,
  overviewZoom,
  overviewColumns,
} = usePrototypeContext()

const { saveFlowsToSession, pushFlowsToGitee, exportFlows } = useFlowEditorContext()
const { unresolvedBugCount, initializeBugs } = useProductBugs()
const { initializeTestCases, refreshTestCases, sourceState: testCaseSourceState } = useTestCases()

const tabBarItems = computed(() =>
  screens
    .filter((page) => page.platform === 'mobile' && page.hasTabBar)
    .map((page) => ({ id: page.id, label: page.title, icon: page.icon })),
)

const collaborationSourceNames: Record<DataSource, string> = {
  gitee: 'Gitee',
  rest: '云端接口',
  'local-cache': '缓存',
  'local-seed': '种子',
}
const collaborationBranchLabel = computed(() => collaborationContext.codeBranch || '未知分支')
const collaborationTimeLabel = computed(() => {
  if (!collaborationLastSyncedAt.value) return ''
  const elapsed = Date.now() - new Date(collaborationLastSyncedAt.value).getTime()
  if (elapsed < 60_000) return '刚刚同步'
  return new Date(collaborationLastSyncedAt.value).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
})
const collaborationKindSummary = computed(() => {
  if (collaborationBootstrapStatus.value === 'running') return `${collaborationSourceDetail.value} · ${collaborationBootstrapProgress.value.label}`
  if (collaborationBootstrapStatus.value === 'success' || collaborationBootstrapStatus.value === 'partial') return collaborationSourceDetail.value
  if (!collaborationContext.remoteWritable || collaborationSourceTone.value === 'conflict') return collaborationSourceDetail.value
  return [
    `注释 ${collaborationSourceNames[collaborationSources.value.annotations.source]}`,
    `页面描述 ${collaborationSourceNames[collaborationSources.value.pageDescriptions.source]}`,
    `测试用例 ${collaborationSourceNames[collaborationSources.value.testCases.source]}`,
    `流程 ${collaborationSourceNames[collaborationSources.value.flows.source]}`,
  ].join(' · ')
})
const collaborationAllRemote = computed(() => Object.values(collaborationSources.value).every((state) => state.source === remoteSource))
const collaborationCardTitle = computed(() => collaborationBootstrapStatus.value === 'running' ? `正在初始化${remoteSourceLabel}` : collaborationSourceLabel.value)

watch(testCaseSourceState, (state) => {
  collaborationSources.value = { ...collaborationSources.value, testCases: { ...state } }
}, { deep: true, immediate: true })

const AUTH_STORAGE_KEY = 'prototype-core-authenticated'
const PAGE_DESCRIPTION_SECTION_STORAGE_KEY = 'prototype-core-page-description-summary-sections'
const PANEL_STATE_STORAGE_KEY = 'prototype-core-panel-state-v1'
const defaultPageDescriptionSectionIds = ['structure', 'features'] as const
const authUsername = ref('')
const authPassword = ref('')
const authError = ref('')
const isAuthenticated = ref(false)
const prototypeInitialized = ref(false)
const showPrototypeHealthPanel = ref(false)
const showEnvironmentCheckPanel = ref(false)
const activeAnnotationModal = computed(() =>
  annotationDraft.value
    ? { mode: 'create' as const, title: coreText('annotationFormTitle'), model: annotationDraft.value, readonly: false }
    : activeAnnotation.value
      ? { mode: annotationDialogMode.value, title: annotationDialogMode.value === 'edit' ? coreText('annotationEditTitle') : coreText('annotationDetailTitle'), model: annotationEditor.value, readonly: annotationDialogMode.value === 'view' }
      : null,
)
function closeActiveAnnotationModal() {
  if (annotationDraft.value) cancelAnnotationDraft()
  else closeAnnotationDialog()
}
function submitActiveAnnotationModal() {
  if (annotationDraft.value) void saveAnnotationDraft()
  else void saveAnnotationEdit()
}
const pageDescriptionReaderOpen = ref(false)
const pageDescriptionWide = ref(false)
const pageDescriptionFilter = ref(false)
const pageDescriptionReaderDialog = ref<HTMLDialogElement | null>(null)
const pageDescriptionReaderBody = ref<HTMLElement | null>(null)
const pageDescriptionReaderToggle = ref<HTMLButtonElement | null>(null)
const pageDescriptionCopyNotice = ref('')
const selectedPageDescriptionSectionIds = ref<string[]>([...defaultPageDescriptionSectionIds])
const pageDescriptionEditing = ref(false)
const pageDescriptionActionNotice = ref('')
const mobilePagePickerVisible = ref(false)
const mobileGestureStartY = ref<number | null>(null)
const mobileGestureTriggered = ref(false)
const annotationHoldId = ref('')
const annotationDragPreview = ref<{ id: string; x: number; y: number } | null>(null)
const annotationPositionSyncingIds = ref<Set<string>>(new Set())
const popoverAnchorRect = ref<DOMRect | null>(null)
let annotationHoldTimer: ReturnType<typeof setTimeout> | null = null
const annotationPositionSaveTimers = new Map<string, ReturnType<typeof window.setTimeout>>()
let annotationPress:
  | {
      annotation: PrototypeAnnotation
      pointerId: number
      startClientX: number
      startClientY: number
      content: HTMLElement
      activated: boolean
    }
  | null = null
let suppressedAnnotationClickId = ''
const runtimeConfig = getPrototypeRuntime()
const activeThemeRecord = computed(() => themeOptions.value.find((theme) => theme.id === selectedThemeId.value))
const themeEditorSections = computed(() => [
  { title: '设计系统颜色', kind: 'color' as const, fields: themeDesignColorFields.map((f) => ({ ...f, value: activeDesignColors.value[f.key], update: (v: string) => updateCustomThemeDesignColor(f.key, v) })) },
  { title: '字体', kind: 'text' as const, fields: themeTypographyFields.map((f) => ({ ...f, value: activeThemeRecord.value?.typography[f.key] ?? '', update: (v: string) => updateCustomThemeTypography(f.key, v) })) },
  { title: '形状', kind: 'text' as const, fields: themeRadiusFields.map((f) => ({ ...f, value: activeThemeRecord.value?.radius[f.key] ?? '', update: (v: string) => updateCustomThemeRadius(f.key, v) })) },
  { title: '内核兼容颜色', kind: 'color' as const, fields: themeColorFields.map((f) => ({ ...f, value: activeThemeColors.value[f.key], update: (v: string) => updateCustomThemeColor(f.key, v) })) },
])
const currentCoreVersion = __CORE_PACKAGE_VERSION__
const latestCoreVersion = ref('')
const latestCoreVersionStatus = ref<'idle' | 'loading' | 'success' | 'error'>('idle')
const hasNewerCoreVersion = computed(() => latestCoreVersionStatus.value === 'success' && latestCoreVersion.value !== currentCoreVersion)

const latestCoreVersionLabel = computed(() => {
  if (latestCoreVersionStatus.value === 'success') return `v${latestCoreVersion.value}`
  if (latestCoreVersionStatus.value === 'error') return '版本暂不可用'
  return '版本检测中'
})

async function checkLatestCoreVersion() {
  if (latestCoreVersionStatus.value !== 'idle') return
  latestCoreVersionStatus.value = 'loading'
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 10_000)

  try {
    const response = await fetch('https://registry.npmjs.org/@marktowin%2Fprototype-core/latest', {
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)

    const manifest = (await response.json()) as { version?: unknown }
    if (typeof manifest.version !== 'string' || !manifest.version.trim()) throw new Error('npm latest 响应缺少有效版本号')

    latestCoreVersion.value = manifest.version.trim()
    latestCoreVersionStatus.value = 'success'
  } catch (error) {
    latestCoreVersionStatus.value = 'error'
    console.warn('⚠️ [内核版本] 无法获取 npm 最新版本', { currentVersion: currentCoreVersion, error })
  } finally {
    window.clearTimeout(timeout)
  }
}

const authCredentials = () => ({
  username: runtimeConfig.auth?.username?.trim() ?? '',
  password: runtimeConfig.auth?.password?.trim() ?? '',
})
const hasConfiguredCredentials = () => {
  const { username, password } = authCredentials()
  return runtimeConfig.auth?.enabled === true && Boolean(username && password)
}

function startAuthenticatedApp() {
  if (!prototypeInitialized.value) {
    void initializePrototype().then(startCollaborationPolling)
    void initializeBugs()
    void initializeTestCases(annotationAuthorName.value.trim() || '初始化工具')
    prototypeInitialized.value = true
  }
  void checkLatestCoreVersion()
  startUpdateChecks()
}

function handleAuthSubmit() {
  authError.value = ''
  const { username, password } = authCredentials()
  if (!hasConfiguredCredentials()) {
    console.error('🔐 [前端认证] 已启用认证但未提供用户名或密码，无法完成认证')
    authError.value = '账号或密码错误'
    return
  }
  if (authUsername.value.trim() !== username || authPassword.value.trim() !== password) {
    authError.value = '账号或密码错误'
    return
  }
  window.localStorage.setItem(AUTH_STORAGE_KEY, 'true')
  isAuthenticated.value = true
  authUsername.value = ''
  authPassword.value = ''
  startAuthenticatedApp()
}

const product = getPrototypeProduct()
const updateHistoryConfigured = product.updateHistory !== undefined
const updateHistory = product.updateHistory ?? []
const showUpdateHistory = ref(false)
const appRoute = ref<'prototype' | 'bugs' | 'testCases' | 'help' | 'themeGuide'>('prototype')
const interactiveSideNavRef = ref<HTMLElement | null>(null)
const interactiveSideNavCanScrollUp = ref(false)
const interactiveSideNavCanScrollDown = ref(false)
const interactiveFlowNavCollapsed = ref(false)
const dataSourcePanelCollapsed = ref(true)
const shortcutPanelCollapsed = ref(true)
const interactionModeToastVisible = ref(false)
const productDocumentToastVisible = ref(false)
const isMobileViewport = ref(false)
const isMobilePureInteractive = computed(() =>
  isMobileViewport.value && currentScreenPlatform.value === 'mobile',
)
const presentationMode = ref(false)
let interactionModeToastTimer: ReturnType<typeof window.setTimeout> | undefined
let productDocumentToastTimer: ReturnType<typeof window.setTimeout> | undefined

const productDocument = product.document
const productDocumentTitle = computed(() => productDocument?.title.trim() || productText('prototypeTitle', '产品原型'))
const productDocumentDescription = computed(() => productDocument?.description.trim() || productText('prototypeSubtitle', '产品原型说明'))

function openProductDocument() {
  const url = productDocument?.url?.trim()
  if (url) {
    window.open(url, '_blank', 'noopener,noreferrer')
    return
  }

  productDocumentToastVisible.value = true
  if (productDocumentToastTimer) window.clearTimeout(productDocumentToastTimer)
  productDocumentToastTimer = window.setTimeout(() => {
    productDocumentToastVisible.value = false
    productDocumentToastTimer = undefined
  }, 3000)
}

function showInteractionModeToast() {
  interactionModeToastVisible.value = true
  if (interactionModeToastTimer) window.clearTimeout(interactionModeToastTimer)
  interactionModeToastTimer = window.setTimeout(() => {
    interactionModeToastVisible.value = false
    interactionModeToastTimer = undefined
  }, 3000)
}

function togglePresentationMode() {
  if (mode.value !== 'interactive') return
  presentationMode.value = !presentationMode.value
  if (presentationMode.value) {
    showThemePanel.value = false
    showUpdateHistory.value = false
    showPrototypeHealthPanel.value = false
    showFlowEditor.value = false
  }
}
function exitPresentationMode() {
  presentationMode.value = false
}
const overviewStageRef = ref<HTMLElement | null>(null)
const overviewGridRef = ref<HTMLElement | null>(null)
const overviewStageWidth = ref(0)
const viewportWidth = ref(1440)
const viewportHeight = ref(900)
const themeRailRef = ref<HTMLElement | null>(null)
const themePopoverRoom = ref<number>()
const interactiveStageTop = ref(108)
const fitInteractivePhone = ref(true)
const overviewPan = usePanZoom({
  zoom: overviewZoom,
  initialZoom: 1,
  initialX: 0,
  initialY: 24,
  minZoom: 0.25,
  maxZoom: 1.2,
  step: 0.04,
  button: 0,
  ignoreSelector: 'button, input, select, textarea, a, .phone-shell, .desktop-shell',
})
const effectiveMode = computed(() => (isMobilePureInteractive.value ? 'interactive' : mode.value))
const pageDescriptionReaderRoom = computed(() =>
  viewportWidth.value - (interactiveFlowNavCollapsed.value ? 0 : 288) - (currentScreenPlatform.value === 'pc' ? 720 : 420),
)
const pageDescriptionReaderModal = computed(() => viewportWidth.value <= 900 || pageDescriptionReaderRoom.value < 480)
const pageDescriptionCanWiden = computed(() => pageDescriptionReaderRoom.value >= 640)
const pageDescriptionReaderWide = computed(() => pageDescriptionWide.value && pageDescriptionCanWiden.value)
const pageDescriptionReaderDocked = computed(() => pageDescriptionReaderOpen.value && !pageDescriptionReaderModal.value)
const pageDescriptionReaderVisible = computed(() => pageDescriptionReaderOpen.value && effectiveMode.value === 'interactive' && !isMobilePureInteractive.value && !presentationMode.value)
const renderedScreens = computed<DisplayScreen[]>(() =>
  isMobilePureInteractive.value ? [currentDisplayScreen.value] : visibleScreens.value,
)
const currentPrototypeStateLabel = computed(() =>
  activePrototypeStateId.value ? getPrototypeStateLabel(currentScreen.value, activePrototypeStateId.value) : '',
)
const annotationDraftMatchesCurrentState = computed(() =>
  Boolean(
    annotationDraft.value &&
      annotationDraft.value.screenId === currentScreen.value &&
      annotationDraft.value.stateId === normalizePrototypeStateId(currentScreen.value, activePrototypeStateId.value),
  ),
)

watch([currentScreen, activePrototypeStateId, activeCollaborationTab], () => {
  pageDescriptionEditing.value = false
})

watch(pageDescriptionEditing, (editing) => setCollaborationEditing('pageDescriptions', editing), { immediate: true })
watch(showFlowEditor, (editing) => setCollaborationEditing('flows', editing), { immediate: true })
watch([annotationDialogMode, annotationDraft], ([dialogMode, draft]) => {
  setCollaborationEditing('annotations', dialogMode !== 'view' || Boolean(draft))
}, { immediate: true })

watch(mode, (nextMode, previousMode) => {
  if (nextMode !== 'interactive' && presentationMode.value) {
    exitPresentationMode()
  }
  if (nextMode === 'interactive' && previousMode !== 'interactive') {
    showInteractionModeToast()
  }
})

function resetPageDescriptionEditorFromCurrent() {
  pageDescriptionEditor.value = createPageDescriptionEditorValue(currentPageDescription.value)
}

function startPageDescriptionEdit() {
  resetPageDescriptionEditorFromCurrent()
  pageDescriptionActionNotice.value = ''
  pageDescriptionEditing.value = true
}

function cancelPageDescriptionEdit() {
  resetPageDescriptionEditorFromCurrent()
  pageDescriptionEditing.value = false
}

async function handlePageDescriptionSave() {
  const saved = await saveCurrentPageDescription()
  if (saved) pageDescriptionEditing.value = false
}

function handlePageDescriptionCacheSave() {
  const saved = saveCurrentPageDescriptionToCache()
  if (saved) pageDescriptionEditing.value = false
}

async function handlePageDescriptionSourcePush() {
  if (pageDescriptionSelectedSource.value === remoteSource) return
  const scopeId = prototypeScopeId(currentScreen.value, activePrototypeStateId.value)
  const branchKey = collaborationContext.branchKey || '未知分支'
  const path = collaborationContext.provider === 'rest'
    ? `${collaborationContext.apiBaseUrl}/projects/${collaborationContext.projectId}/branches/${branchKey}/page-descriptions/${scopeId}`
    : `projects/${collaborationContext.projectId}/branches/${branchKey}/page-descriptions/${scopeId}.json`
  const sourceLabel = pageDescriptionSelectedSource.value === 'local-cache' ? '本地缓存' : 'JSON'
  const confirmed = window.confirm(`将${sourceLabel}中的当前页面描述覆盖推送到${remoteSourceLabel}？\n\nScope：${scopeId}\n目标：${path}`)
  if (!confirmed) return
  pageDescriptionActionNotice.value = '正在推送并回读验证...'
  const saved = await pushPageDescriptionSourceToGitee(pageDescriptionSelectedSource.value)
  pageDescriptionActionNotice.value = saved ? `已推送${remoteSourceLabel}，并完成回读验证。` : collaborationSources.value.pageDescriptions.message || '推送失败。'
}

function handleFlowSave(flows: Parameters<typeof saveFlowsToSession>[0], done: (success: boolean) => void) {
  done(saveFlowsToSession(flows))
}

async function handleFlowPush(flows: Parameters<typeof pushFlowsToGitee>[0], done: (success: boolean) => void) {
  done(await pushFlowsToGitee(flows))
}

function clearAnnotationHoldTimer() {
  if (!annotationHoldTimer) return
  window.clearTimeout(annotationHoldTimer)
  annotationHoldTimer = null
}

function clearAnnotationPress() {
  clearAnnotationHoldTimer()
  annotationHoldId.value = ''
  annotationPress = null
}

function setAnnotationPositionSyncing(id: string, syncing: boolean) {
  const next = new Set(annotationPositionSyncingIds.value)
  if (syncing) next.add(id)
  else next.delete(id)
  annotationPositionSyncingIds.value = next
}

function clearAnnotationPositionSaveTimers() {
  annotationPositionSaveTimers.forEach((timer) => window.clearTimeout(timer))
  annotationPositionSaveTimers.clear()
  annotationPositionSyncingIds.value = new Set()
}

function annotationDisplayPointStyle(annotation: PrototypeAnnotation) {
  const preview = annotationDragPreview.value
  return annotationPointStyle(preview?.id === annotation.id ? { ...annotation, x: preview.x, y: preview.y } : annotation)
}

const hoveredAnnotationPopoverStyle = computed(() => {
  if (!hoveredAnnotation.value || !popoverAnchorRect.value) return { left: '-9999px', top: '-9999px' }
  const rect = popoverAnchorRect.value
  return {
    left: `${rect.left + rect.width / 2}px`,
    top: `${rect.bottom + 8}px`,
  }
})

function handleAnnotationPointClick(annotation: PrototypeAnnotation) {
  if (suppressedAnnotationClickId === annotation.id) {
    suppressedAnnotationClickId = ''
    return
  }
  openAnnotationDialog(annotation.id)
}

function getScrollWrapper(content: HTMLElement) {
  return content.querySelector<HTMLElement>('.screen-scroll-wrapper')
}

function getAnnotationLayer(content: HTMLElement) {
  return content.querySelector<HTMLElement>('.annotation-layer')
}

function computeAnnotationPositionFromClientPoint(clientX: number, clientY: number, content: HTMLElement) {
  const contentRect = content.getBoundingClientRect()
  const layer = getAnnotationLayer(content)
  const layerRect = layer?.getBoundingClientRect()
  const rect = layerRect && layerRect.width > 0 && layerRect.height > 0 ? layerRect : contentRect
  return clampAnnotationPosition(annotationPositionFromClientPoint(clientX, clientY, rect))
}

function handleAnnotationPointPointerDown(annotation: PrototypeAnnotation, event: PointerEvent) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  if (annotationPositionSyncingIds.value.has(annotation.id)) return
  const content = (event.currentTarget as HTMLElement).closest<HTMLElement>('.screen-content')
  if (!content) return

  clearAnnotationPress()
  hoveredAnnotationId.value = ''
  annotationHoldId.value = annotation.id
  annotationPress = {
    annotation,
    pointerId: event.pointerId,
    startClientX: event.clientX,
    startClientY: event.clientY,
    content,
    activated: false,
  }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  annotationHoldTimer = window.setTimeout(() => {
    if (!annotationPress || annotationPress.pointerId !== event.pointerId) return
    annotationPress.activated = true
    annotationHoldId.value = ''
    const { x, y } = computeAnnotationPositionFromClientPoint(
      annotationPress.startClientX,
      annotationPress.startClientY,
      annotationPress.content,
    )
    annotationDragPreview.value = { id: annotationPress.annotation.id, x, y }
  }, 800)
}

function handleAnnotationPointPointerMove(event: PointerEvent) {
  if (!annotationPress || annotationPress.pointerId !== event.pointerId) return
  if (!annotationPress.activated) {
    const movedDistance = Math.hypot(event.clientX - annotationPress.startClientX, event.clientY - annotationPress.startClientY)
    if (movedDistance > 8) clearAnnotationPress()
    return
  }

  event.preventDefault()
  event.stopPropagation()
  const { x, y } = computeAnnotationPositionFromClientPoint(event.clientX, event.clientY, annotationPress.content)
  annotationDragPreview.value = { id: annotationPress.annotation.id, x, y }
}

function handleAnnotationPointPointerUp(event: PointerEvent) {
  if (!annotationPress || annotationPress.pointerId !== event.pointerId) return
  const activePress = annotationPress
  const preview = annotationDragPreview.value
  clearAnnotationPress()
  if (!activePress.activated || !preview || preview.id !== activePress.annotation.id) return

  event.preventDefault()
  event.stopPropagation()
  suppressedAnnotationClickId = activePress.annotation.id

  const positionDelta = Math.max(
    Math.abs(preview.x - activePress.annotation.x),
    Math.abs(preview.y - activePress.annotation.y),
  )
  if (positionDelta < 1) {
    annotationDragPreview.value = null
    return
  }

  const existingTimer = annotationPositionSaveTimers.get(activePress.annotation.id)
  if (existingTimer) window.clearTimeout(existingTimer)
  setAnnotationPositionSyncing(activePress.annotation.id, true)
  const timer = window.setTimeout(async () => {
    try {
      await updateAnnotationPosition(activePress.annotation.id, preview.x, preview.y)
    } finally {
      annotationPositionSaveTimers.delete(activePress.annotation.id)
      setAnnotationPositionSyncing(activePress.annotation.id, false)
      if (annotationDragPreview.value?.id === activePress.annotation.id) annotationDragPreview.value = null
    }
  }, 300)
  annotationPositionSaveTimers.set(activePress.annotation.id, timer)
}

function handleAnnotationPointPointerCancel(event: PointerEvent) {
  if (!annotationPress || annotationPress.pointerId !== event.pointerId) return
  clearAnnotationPress()
  annotationDragPreview.value = null
}

function handleAnnotationPointMouseEnter(annotation: PrototypeAnnotation, event: MouseEvent) {
  if (annotationHoldId.value || annotationDragPreview.value) return
  popoverAnchorRect.value = (event.currentTarget as HTMLElement).getBoundingClientRect()
  showAnnotationPopover(annotation.id)
}

function handleAnnotationListMouseEnter(annotation: PrototypeAnnotation) {
  if (annotationHoldId.value || annotationDragPreview.value) return
  const pointEl = document.querySelector(`[data-annotation-id="${annotation.id}"]`)
  popoverAnchorRect.value = pointEl instanceof HTMLElement ? pointEl.getBoundingClientRect() : null
  showAnnotationPopover(annotation.id)
}
const currentPageDescriptionUpdatedLabel = computed(() => {
  if (!currentPageDescription.value?.authorName && !currentPageDescription.value?.updatedAt) return ''
  const updatedAt = formatAnnotationTime(currentPageDescription.value.updatedAt)
  return `${currentPageDescription.value.authorName || '未署名'}${updatedAt ? ` · ${updatedAt}` : ''}`
})
const currentPageDescriptionScopeId = computed(() => prototypeScopeId(currentScreen.value, activePrototypeStateId.value))
const pageDescriptionSourceOptions: Array<{ source: DataSource; label: string; icon: typeof Cloud }> = [
  { source: remoteSource, label: remoteSourceLabel, icon: Cloud },
  { source: 'local-cache', label: '本地缓存', icon: Database },
  { source: 'local-seed', label: 'JSON', icon: FileJson },
]
const selectedPageDescriptionSourceAvailable = computed(() => Boolean(
  pageDescriptionSourceValues.value[pageDescriptionSelectedSource.value][currentPageDescriptionScopeId.value],
))
const selectedPageDescriptionSourceStatus = computed(() => {
  if (selectedPageDescriptionSourceAvailable.value) return '当前 Scope 已加载'
  if (pageDescriptionSelectedSource.value === remoteSource && !annotationRemoteReady.value) return collaborationContext.unavailableReason || `${remoteSourceLabel} 未启用`
  return '当前 Scope 无数据'
})
const pageDescriptionSummarySections = computed(() =>
  PAGE_DESC_FIELDS.map((field) => ({
    id: field.key,
    label: field.label,
    value: currentPageDescription.value?.[field.key]?.trim() || field.emptyText,
  })),
)
const selectedPageDescriptionSections = computed(() =>
  pageDescriptionSummarySections.value.filter((section) => selectedPageDescriptionSectionIds.value.includes(section.id)),
)
const pageDescriptionReaderSections = computed(() =>
  pageDescriptionFilter.value ? selectedPageDescriptionSections.value : pageDescriptionSummarySections.value,
)
const pageDescriptionReaderStatus = computed(() => {
  const source = pageDescriptionSourceOptions.find((option) => option.source === pageDescriptionSelectedSource.value)?.label
  const sync = collaborationSources.value.pageDescriptions
  const status = sync.status === 'error' || sync.status === 'conflict' ? sync.message || '远端同步失败'
    : sync.status === 'syncing' ? '正在刷新远端'
      : pageDescriptionSelectedSource.value === remoteSource && sync.source === remoteSource && sync.status === 'success' && selectedPageDescriptionSourceAvailable.value
        ? '已同步' : selectedPageDescriptionSourceStatus.value
  return `${source} · ${status}`
})
const pageDescriptionSummaryText = computed(() =>
  selectedPageDescriptionSections.value.map((section) => `${section.label}：${section.value}`).join('\n\n'),
)
function prototypeScopeId(screenId: DisplayScreen['id'], stateId?: DisplayScreen['stateId']) {
  return stateId ? `${screenId}__${stateId}` : screenId
}
let mobilePureMediaQuery: MediaQueryList | undefined
let overviewResizeObserver: ResizeObserver | undefined
const overviewPhoneWidth = 393
const overviewPhoneHeight = 852
const overviewGridGap = 24
const desktopBaseWidth = 1920
const desktopBaseHeight = 1080
const desktopFlowWidth = 640

function formatAnnotationTime(value?: string) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getMonth() + 1}/${date.getDate()} ${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`
}

async function copyPageDescriptionSummary() {
  if (!pageDescriptionSummaryText.value) return
  pageDescriptionCopyNotice.value = (await copyTextToClipboard(pageDescriptionSummaryText.value))
    ? '已复制页面描述'
    : '复制失败，请手动复制'
}

function closePageDescriptionReader(restoreFocus = true) {
  pageDescriptionReaderOpen.value = false
  activeCollaborationTab.value = 'annotations'
  if (restoreFocus) void nextTick(() => pageDescriptionReaderToggle.value?.focus())
}

function togglePageDescriptionReader() {
  if (effectiveMode.value !== 'interactive' || presentationMode.value) return
  if (pageDescriptionReaderOpen.value) return closePageDescriptionReader()
  pageDescriptionFilter.value = false
  pageDescriptionCopyNotice.value = ''
  activeCollaborationTab.value = 'pageDescription'
  cancelAnnotationDraft()
  pageDescriptionReaderOpen.value = true
}

function toggleAnnotationPanel() {
  if (pageDescriptionReaderOpen.value) {
    closePageDescriptionReader(false)
    annotationPanelCollapsed.value = false
  } else {
    annotationPanelCollapsed.value = !annotationPanelCollapsed.value
  }
}

async function togglePageDescriptionWidth() {
  const body = pageDescriptionReaderBody.value
  const anchor = body && [...body.querySelectorAll('section')].find((section) => section.getBoundingClientRect().bottom > body.getBoundingClientRect().top)
  const anchorTop = anchor?.getBoundingClientRect().top
  pageDescriptionWide.value = !pageDescriptionWide.value
  await nextTick()
  if (body && anchor && anchorTop !== undefined) body.scrollTop += anchor.getBoundingClientRect().top - anchorTop
}

watch([pageDescriptionReaderDialog, pageDescriptionReaderModal, pageDescriptionEditing], ([dialog, modal, editing]) => {
  if (!modal || editing) dialog?.close()
  else if (dialog?.isConnected && !dialog.open) dialog.showModal()
}, { flush: 'post' })

watch(currentPageDescriptionScopeId, () => {
  if (pageDescriptionReaderBody.value) pageDescriptionReaderBody.value.scrollTop = 0
  pageDescriptionCopyNotice.value = ''
})

function saveSelectedPageDescriptionSections(ids: string[]) {
  pageDescriptionCopyNotice.value = ''
  selectedPageDescriptionSectionIds.value = ids
  writeJsonStorage(PAGE_DESCRIPTION_SECTION_STORAGE_KEY, ids)
}

function loadPageDescriptionSectionSelection() {
  const parsed = readJsonStorage<unknown>(PAGE_DESCRIPTION_SECTION_STORAGE_KEY, null)
  if (!Array.isArray(parsed)) return
  const availableIds = new Set<string>(pageDescriptionSummarySections.value.map((section) => section.id))
  selectedPageDescriptionSectionIds.value = parsed.filter((id): id is string => typeof id === 'string' && availableIds.has(id))
}

function togglePageDescriptionSection(sectionId: string) {
  const next = selectedPageDescriptionSectionIds.value.includes(sectionId)
    ? selectedPageDescriptionSectionIds.value.filter((id) => id !== sectionId)
    : [...selectedPageDescriptionSectionIds.value, sectionId]
  saveSelectedPageDescriptionSections(pageDescriptionSummarySections.value.map((s) => s.id).filter((id) => next.includes(id)))
}

const selectAllPageDescriptionSections = () => saveSelectedPageDescriptionSections(pageDescriptionSummarySections.value.map((s) => s.id))
const invertPageDescriptionSections = () => {
  const selected = new Set(selectedPageDescriptionSectionIds.value)
  saveSelectedPageDescriptionSections(pageDescriptionSummarySections.value.map((s) => s.id).filter((id) => !selected.has(id)))
}

const overviewItemScale = computed(() => {
  const columns = Math.max(1, overviewColumns.value)
  const availableWidth = overviewStageWidth.value || window.innerWidth
  const itemWidth = (availableWidth - overviewGridGap * (columns - 1)) / columns
  return Math.min(1, Math.max(0.36, Number((itemWidth / overviewPhoneWidth).toFixed(3))))
})

const overviewItemWidth = computed(() => Math.round(overviewPhoneWidth * overviewItemScale.value * 100) / 100)
const overviewScreenHeight = computed(() => Math.round(overviewPhoneHeight * overviewItemScale.value * 100) / 100)
const interactivePhoneScale = computed(() => fitInteractivePhone.value ? Math.max(0.4, Math.min(1,
  (viewportHeight.value - interactiveStageTop.value - 96) / overviewPhoneHeight,
  (overviewStageWidth.value || viewportWidth.value) / overviewPhoneWidth,
)) : 1)

function desktopDisplayWidth() {
  if (presentationMode.value) {
    return Math.min(desktopBaseWidth, viewportWidth.value, Math.max(0, viewportHeight.value - 48) * 16 / 9)
  }
  if (effectiveMode.value === 'overview') return overviewItemWidth.value
  if (effectiveMode.value === 'flow') return desktopFlowWidth
  const availableWidth = overviewStageWidth.value || viewportWidth.value
  return Math.min(1440, availableWidth, Math.max(0, viewportHeight.value - 120) * 16 / 9)
}

function screenShellStyle(screen: DisplayScreen) {
  const baseStyle = effectiveMode.value === 'flow' ? flowNodeStyle(screen) : {}
  if (screen.platform !== 'pc') {
    if (!presentationMode.value) {
      return effectiveMode.value === 'interactive' && !isMobilePureInteractive.value
        ? { ...baseStyle, '--pc-phone-zoom': String(interactivePhoneScale.value) }
        : baseStyle
    }
    const width = Math.min(
      overviewPhoneWidth,
      viewportWidth.value,
      Math.max(0, viewportHeight.value - 48) * overviewPhoneWidth / overviewPhoneHeight,
    )
    const height = width * overviewPhoneHeight / overviewPhoneWidth
    return {
      ...baseStyle,
      '--presentation-phone-width': `${width}px`,
      '--presentation-phone-height': `${height}px`,
      '--presentation-phone-scale': String(width / overviewPhoneWidth),
    }
  }
  const width = Math.max(1, desktopDisplayWidth())
  const height = width * desktopBaseHeight / desktopBaseWidth
  return {
    ...baseStyle,
    '--desktop-display-width': `${width}px`,
    '--desktop-display-height': `${height}px`,
    '--desktop-preview-scale': String(width / desktopBaseWidth),
  }
}

const overviewGridStyle = computed(() => ({
  transform: `translate3d(${overviewPan.offset.x}px, ${overviewPan.offset.y}px, 0) scale(${overviewZoom.value})`,
  transformOrigin: 'left top',
  '--max-cols': overviewColumns.value,
  '--overview-item-scale': overviewItemScale.value,
  '--overview-item-width': `${overviewItemWidth.value}px`,
  '--overview-screen-height': `${overviewScreenHeight.value}px`,
}))

function stepOverviewCanvasZoom(delta: number) {
  const stage = overviewStageRef.value
  overviewPan.zoomAtPoint(overviewZoom.value + delta, (stage?.clientWidth ?? viewportWidth.value) / 2, (stage?.clientHeight ?? viewportHeight.value) / 2)
}

async function resetOverviewCanvasView() {
  overviewZoom.value = 1
  await nextTick()
  const worldWidth = overviewGridRef.value?.offsetWidth ?? 0
  overviewPan.offset.x = Math.max(24, ((overviewStageRef.value?.clientWidth ?? viewportWidth.value) - worldWidth) / 2)
  overviewPan.offset.y = 24
}

function updateInteractiveSideNavScroll() {
  const el = interactiveSideNavRef.value
  if (!el) {
    interactiveSideNavCanScrollUp.value = false
    interactiveSideNavCanScrollDown.value = false
    return
  }
  interactiveSideNavCanScrollUp.value = el.scrollTop > 2
  interactiveSideNavCanScrollDown.value = el.scrollTop + el.clientHeight < el.scrollHeight - 2
}

function toggleInteractiveFlowNav() {
  interactiveFlowNavCollapsed.value = !interactiveFlowNavCollapsed.value
  if (!interactiveFlowNavCollapsed.value) {
    nextTick(updateInteractiveSideNavScroll)
  } else {
    interactiveSideNavCanScrollUp.value = false
    interactiveSideNavCanScrollDown.value = false
  }
}

watch(mode, async (m) => {
  if (m === 'interactive') {
    await nextTick()
    updateInteractiveSideNavScroll()
  }
  if (m === 'overview') await resetOverviewCanvasView()
})

watch(overviewColumns, async () => {
  if (mode.value === 'overview') await resetOverviewCanvasView()
})

watch(isMobilePureInteractive, (enabled) => {
  if (!enabled) return
  showThemePanel.value = false
  showUpdateHistory.value = false
  showPrototypeHealthPanel.value = false
  showFlowEditor.value = false
  cancelAnnotationDraft()
  closeAnnotationDialog()
  hoveredAnnotationId.value = ''
})

const { showUpdatePrompt, startUpdateChecks, stopUpdateChecks, reloadForUpdate, dismissUpdatePrompt } = useVersionUpdateCheck(runtimeConfig)
let collaborationPollingTimer: ReturnType<typeof window.setInterval> | undefined

function stopCollaborationPolling() {
  if (!collaborationPollingTimer) return
  window.clearInterval(collaborationPollingTimer)
  collaborationPollingTimer = undefined
}

type ShortcutItem = {
  key: string
  label: string
  run: () => void
}

type ShortcutGroup = {
  title: string
  items: ShortcutItem[]
}

const shortcutGroups: ShortcutGroup[] = [
  {
    title: '模式切换',
    items: [
      { key: '1', label: '交互模式', run: () => { mode.value = 'interactive' } },
      { key: '2', label: '全图模式', run: () => { mode.value = 'overview' } },
      { key: '3', label: '流程模式', run: () => { mode.value = 'flow' } },
      { key: 'P', label: '进入 / 退出演示', run: togglePresentationMode },
    ],
  },
  {
    title: '面板控制',
    items: [
      { key: 'N', label: '展开 / 收起导航', run: () => { if (mode.value === 'interactive') toggleInteractiveFlowNav() } },
      { key: 'C', label: '展开 / 收起注释', run: () => { if (mode.value === 'interactive') toggleAnnotationPanel() } },
      { key: 'D', label: '展开 / 收起数据源', run: () => { dataSourcePanelCollapsed.value = !dataSourcePanelCollapsed.value } },
      { key: 'K', label: '展开 / 收起快捷键', run: () => { shortcutPanelCollapsed.value = !shortcutPanelCollapsed.value } },
    ],
  },
  {
    title: '快捷操作',
    items: [
      {
        key: 'A',
        label: '添加注释点',
        run: () => {
          mode.value = 'interactive'
          annotationPanelCollapsed.value = false
          closePageDescriptionReader(false)
          startAnnotationPlacement()
        },
      },
      {
        key: 'E',
        label: '展开 / 收起页面描述',
        run: togglePageDescriptionReader,
      },
    ],
  },
]

const shortcutByKey = new Map(
  shortcutGroups.flatMap((group) => group.items).map((item) => [item.key.toLowerCase(), item]),
)

function isEditableShortcutTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'))
}

function handleShortcutKeydown(event: KeyboardEvent) {
  if (!isAuthenticated.value || isMobilePureInteractive.value) return
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat) return
  if (event.ctrlKey || event.altKey || event.metaKey) return

  if (event.key === 'Escape' && presentationMode.value && appRoute.value === 'prototype') {
    event.preventDefault()
    event.stopPropagation()
    exitPresentationMode()
    return
  }
  if (isEditableShortcutTarget(event.target)) return

  const shortcut = shortcutByKey.get(event.key.toLowerCase())
  if (!shortcut) return

  event.preventDefault()
  shortcut.run()
}

type StoredPanelState = {
  navigationCollapsed: boolean
  collaborationCollapsed: boolean
  dataSourceCollapsed: boolean
  shortcutsCollapsed: boolean
}

function isStoredPanelState(value: unknown): value is StoredPanelState {
  if (!value || typeof value !== 'object') return false
  const state = value as Record<string, unknown>
  return ['navigationCollapsed', 'collaborationCollapsed', 'dataSourceCollapsed', 'shortcutsCollapsed']
    .every((key) => typeof state[key] === 'boolean')
}

function loadPanelState() {
  const stored = readJsonStorage<unknown>(PANEL_STATE_STORAGE_KEY, null)
  if (!isStoredPanelState(stored)) {
    if (stored !== null) window.localStorage.removeItem(PANEL_STATE_STORAGE_KEY)
    return
  }
  interactiveFlowNavCollapsed.value = stored.navigationCollapsed
  annotationPanelCollapsed.value = stored.collaborationCollapsed
  dataSourcePanelCollapsed.value = stored.dataSourceCollapsed
  shortcutPanelCollapsed.value = stored.shortcutsCollapsed
}

watch(
  [interactiveFlowNavCollapsed, annotationPanelCollapsed, dataSourcePanelCollapsed, shortcutPanelCollapsed],
  ([navigationCollapsed, collaborationCollapsed, dataSourceCollapsed, shortcutsCollapsed]) => {
    writeJsonStorage(PANEL_STATE_STORAGE_KEY, { navigationCollapsed, collaborationCollapsed, dataSourceCollapsed, shortcutsCollapsed })
  },
)

function startCollaborationPolling() {
  stopCollaborationPolling()
  if (!annotationRemoteReady.value) return
  collaborationPollingTimer = window.setInterval(() => {
    console.info('🔄 [协作同步] 开始轮询注释、页面描述、测试用例和流程')
    void refreshAllCollaborationData(true)
    void refreshTestCases(true)
  }, annotationPollingIntervalSeconds.value * 1000)
}

watch(annotationPollingIntervalSeconds, () => {
  if (collaborationInitialized.value) startCollaborationPolling()
})

function syncAppRoute() {
  if (window.location.hash === '#/bugs') appRoute.value = 'bugs'
  else if (window.location.hash === '#/test-cases') appRoute.value = 'testCases'
  else if (window.location.hash === '#/prototype-core-help') appRoute.value = 'help'
  else if (window.location.hash === '#/prototype-core-theme') appRoute.value = 'themeGuide'
  else appRoute.value = 'prototype'
}

function goHash(hash: string) {
  window.location.hash = hash
}

function openPrototypePage(nextMode?: typeof mode.value) {
  if (nextMode) mode.value = nextMode
  goHash('#/prototype')
}

function openUpdateHistory() {
  openPrototypePage('interactive')
  showUpdateHistory.value = true
}

function openPrototypeHealth() {
  openPrototypePage('interactive')
  showPrototypeHealthPanel.value = true
}

function syncMobilePureInteractive(event: MediaQueryList | MediaQueryListEvent) {
  isMobileViewport.value = event.matches
}

function touchAverageY(touches: TouchList) {
  if (touches.length !== 2) return null
  return (touches[0].clientY + touches[1].clientY) / 2
}

function handleMobileGestureStart(event: TouchEvent) {
  if (!isMobilePureInteractive.value || mobilePagePickerVisible.value) return
  mobileGestureStartY.value = touchAverageY(event.touches)
  mobileGestureTriggered.value = false
}

function handleMobileGestureMove(event: TouchEvent) {
  if (mobileGestureStartY.value === null || mobileGestureTriggered.value) return
  const averageY = touchAverageY(event.touches)
  if (averageY === null || averageY - mobileGestureStartY.value < 72) return
  event.preventDefault()
  mobileGestureTriggered.value = true
  mobilePagePickerVisible.value = true
}

function resetMobileGesture() {
  mobileGestureStartY.value = null
  mobileGestureTriggered.value = false
}

function selectMobilePageState(screenId: DisplayScreen['id'], stateId?: string) {
  go(screenId)
  if (stateId !== undefined) setPrototypeState(screenId, stateId)
  mobilePagePickerVisible.value = false
}

function updateOverviewStageWidth() {
  overviewStageWidth.value = overviewStageRef.value?.clientWidth ?? window.innerWidth
  if (effectiveMode.value === 'interactive' && overviewStageRef.value) {
    interactiveStageTop.value = overviewStageRef.value.getBoundingClientRect().top + window.scrollY
  }
  viewportWidth.value = window.innerWidth
  viewportHeight.value = window.innerHeight
}

watch([showThemePanel, themeRailRef], ([open, rail], _, onCleanup) => {
  if (!open || !rail) return
  const updateRoom = () => {
    themePopoverRoom.value = Math.max(0, window.innerHeight - rail.getBoundingClientRect().bottom)
  }
  const observer = new ResizeObserver(updateRoom)
  observer.observe(rail)
  window.addEventListener('resize', updateRoom)
  window.addEventListener('scroll', updateRoom, { passive: true })
  updateRoom()
  onCleanup(() => {
    observer.disconnect()
    window.removeEventListener('resize', updateRoom)
    window.removeEventListener('scroll', updateRoom)
  })
}, { flush: 'post' })

watch(overviewStageRef, (stage, previous) => {
  if (previous) overviewResizeObserver?.unobserve(previous)
  if (stage) overviewResizeObserver?.observe(stage)
  updateOverviewStageWidth()
}, { flush: 'post' })

function handleViewportResize() {
  updateOverviewStageWidth()
  if (mode.value === 'overview') void resetOverviewCanvasView()
}

onMounted(() => {
  syncAppRoute()
  loadPageDescriptionSectionSelection()
  loadPanelState()
  mobilePureMediaQuery = window.matchMedia('(max-width: 640px)')
  syncMobilePureInteractive(mobilePureMediaQuery)
  mobilePureMediaQuery.addEventListener('change', syncMobilePureInteractive)
  window.addEventListener('touchstart', handleMobileGestureStart, { passive: true })
  window.addEventListener('touchmove', handleMobileGestureMove, { passive: false })
  window.addEventListener('touchend', resetMobileGesture, { passive: true })
  window.addEventListener('touchcancel', resetMobileGesture, { passive: true })
  window.addEventListener('resize', handleViewportResize)
  window.addEventListener('hashchange', syncAppRoute)
  updateOverviewStageWidth()
  overviewResizeObserver = new ResizeObserver(updateOverviewStageWidth)
  if (overviewStageRef.value) {
    overviewResizeObserver.observe(overviewStageRef.value)
  }
  window.addEventListener('keydown', handleShortcutKeydown)

  isAuthenticated.value = runtimeConfig.auth?.enabled !== true || window.localStorage.getItem(AUTH_STORAGE_KEY) === 'true'
  if (isAuthenticated.value) {
    startAuthenticatedApp()
  } else if (!hasConfiguredCredentials()) {
    console.error('🔐 [前端认证] 已启用认证但未提供用户名或密码，访问页将无法登录')
  }
})

onBeforeUnmount(() => {
  stopCollaborationPolling()
  clearAnnotationPress()
  clearAnnotationPositionSaveTimers()
  mobilePureMediaQuery?.removeEventListener('change', syncMobilePureInteractive)
  mobilePureMediaQuery = undefined
  window.removeEventListener('touchstart', handleMobileGestureStart)
  window.removeEventListener('touchmove', handleMobileGestureMove)
  window.removeEventListener('touchend', resetMobileGesture)
  window.removeEventListener('touchcancel', resetMobileGesture)
  window.removeEventListener('resize', handleViewportResize)
  window.removeEventListener('hashchange', syncAppRoute)
  window.removeEventListener('keydown', handleShortcutKeydown)
  overviewResizeObserver?.disconnect()
  overviewResizeObserver = undefined
  stopUpdateChecks()
  if (interactionModeToastTimer) {
    window.clearTimeout(interactionModeToastTimer)
  }
  if (productDocumentToastTimer) {
    window.clearTimeout(productDocumentToastTimer)
  }
})
</script>

<template>
  <main
    @keydown.capture="handleShortcutKeydown"
    class="pc-workbench min-h-screen bg-canvas text-ink"
    :data-workbench-theme="selectedThemeId"
    :class="[
      isMobilePureInteractive ? 'mobile-pure-interactive' : '',
      appRoute === 'help' || appRoute === 'themeGuide' ? 'prototype-help-route' : appRoute === 'testCases' ? 'test-cases-route' : presentationMode ? 'presentation-mode' : '',
    ]"
    :style="themeStyle"
  >
    <div v-if="showUpdatePrompt && isAuthenticated" class="update-banner">
      <div class="update-banner-inner">
        <p>检测到新版本，刷新后即可使用最新页面</p>
        <div class="update-banner-actions">
          <button type="button" @click="reloadForUpdate">刷新</button>
          <button type="button" aria-label="关闭更新提示" @click="dismissUpdatePrompt">×</button>
        </div>
      </div>
    </div>
    <MarkdownDocPage
      v-if="appRoute === 'help'"
      title="消费者原型实施操作手册"
      subtitle="面向人和 AI 的触发词、标准动作与完成判定。"
      document-label="Prototype Core 操作手册 Markdown 原文"
      :markdown="guideMarkdown"
      @close="goHash('#/prototype')"
    />
    <MarkdownDocPage
      v-else-if="appRoute === 'themeGuide'"
      title="主题实现准则"
      subtitle="面向人和 AI 的设计系统 token、使用规则与兼容映射。"
      document-label="Prototype Core 主题实现准则 Markdown 原文"
      :markdown="themeGuideMarkdown"
      @close="goHash('#/prototype')"
    />
    <section v-else-if="!isAuthenticated" class="pc-access flex min-h-screen items-center justify-center px-5 py-10">
      <form
        class="w-full max-w-sm rounded-[28px] border border-line bg-panel p-6 text-center shadow-soft"
        @submit.prevent="handleAuthSubmit"
      >
        <h1 class="text-2xl font-semibold text-ink">产品原型访问</h1>
        <p class="mt-2 text-sm leading-6 text-muted">请输入访问账号和密码</p>
        <div class="mt-6 space-y-3 text-left">
          <label class="block">
            <span class="text-xs font-semibold text-muted">账号</span>
            <input
              v-model="authUsername"
              class="mt-2 w-full rounded-[16px] border border-line bg-soft px-4 py-3 text-sm text-ink outline-none transition focus:border-ocean focus:bg-panel"
              type="text"
              autocomplete="username"
            />
          </label>
          <label class="block">
            <span class="text-xs font-semibold text-muted">密码</span>
            <input
              v-model="authPassword"
              class="mt-2 w-full rounded-[16px] border border-line bg-soft px-4 py-3 text-sm text-ink outline-none transition focus:border-ocean focus:bg-panel"
              type="password"
              autocomplete="current-password"
            />
          </label>
        </div>
        <button class="primary-btn mt-5 w-full justify-center" type="submit">进入原型</button>
        <p v-if="authError" class="mt-4 text-sm font-semibold text-red-500">{{ authError }}</p>
      </form>
    </section>
    <template v-else>
    <div v-if="!isMobilePureInteractive" class="top-chrome">
    <div ref="themeRailRef" class="pc-rail">
      <div class="project-identity">
        <button class="project-title-btn" type="button" :title="productDocumentDescription" @click="openPrototypePage()">
          <span class="pc-rail-mark" aria-hidden="true">PC</span>
          <span class="pc-project-name">{{ productDocumentTitle }}</span>
        </button>
        <div class="core-version-stack" aria-label="原型内核版本">
          <p><span>内核当前</span><b>v{{ currentCoreVersion }}</b></p>
          <p><span>内核最新</span><b :class="{ 'text-warning': hasNewerCoreVersion }">{{ latestCoreVersionLabel }}</b></p>
        </div>
      </div>
      <nav class="pc-rail-modes" aria-label="工作台模式">
        <button v-for="view in (['interactive', 'overview', 'flow'] as const)" :key="view" type="button" class="mode-btn" :aria-pressed="appRoute === 'prototype' && mode === view" @click="openPrototypePage(view)">
          {{ view === 'interactive' ? '交互模式' : view === 'overview' ? '全图模式' : '流程模式' }}
        </button>
        <button class="mode-btn" type="button" :aria-pressed="appRoute === 'testCases'" @click="mobilePagePickerVisible = false; goHash('#/test-cases')">测试用例</button>
        <button class="mode-btn bug-nav-btn" type="button" :aria-pressed="appRoute === 'bugs'" @click="goHash('#/bugs')">
          Bug <span v-if="unresolvedBugCount" class="bug-nav-badge">{{ unresolvedBugCount }}</span>
        </button>
      </nav>
      <div class="pc-rail-utilities">
        <details class="pc-rail-more" @click="($event.target as HTMLElement).closest('button') && ($event.currentTarget as HTMLDetailsElement).removeAttribute('open')">
          <summary class="mode-btn" aria-label="更多工作台工具"><Ellipsis class="h-4 w-4" /> 工具</summary>
          <div class="pc-rail-menu">
        <button
          class="pc-tool-button"
          type="button"
          @click="openProductDocument"
        >
          产品需求文档
        </button>
        <button class="pc-tool-button" type="button" @click="openUpdateHistory">更新历史</button>
        <button class="pc-tool-button" type="button" @click="openPrototypeHealth">
          健康检查
        </button>
        <div class="pc-language-switch" role="group" aria-label="原型语言">
          <button class="pc-tool-button" type="button" :aria-pressed="lang === 'zh'" @click="lang = 'zh'">中文</button>
          <button class="pc-tool-button" type="button" :aria-pressed="lang === 'en'" @click="lang = 'en'">English</button>
        </div>
          </div>
        </details>
        <div class="pc-rail-theme">
          <button class="mode-btn flex items-center gap-2" type="button" :aria-expanded="showThemePanel" @click="showThemePanel = !showThemePanel">
            <span class="theme-swatch" :style="{ '--swatch-color': activeDesignColors.primary }" />
            主题切换
          </button>
          <button
            class="mode-btn help-nav-btn"
            type="button"
            aria-label="打开操作手册"
            title="操作手册"
            @click="goHash('#/prototype-core-help')"
          >
            <BookOpen class="h-4 w-4" />
          </button>
        </div>
      </div>
          <div v-if="showThemePanel" class="theme-popover" :style="themePopoverRoom === undefined ? undefined : { '--pc-theme-popover-room': `${themePopoverRoom}px` }">
            <div class="flex items-start justify-between gap-3">
              <div>
                <p class="text-sm font-semibold text-ink">主题切换</p>
                <p class="mt-1 text-xs leading-5 text-muted">按 DESIGN.md 扩展颜色、字体和形状变量；旧 --color-* 会继续兼容。</p>
              </div>
              <div class="flex shrink-0 items-center gap-2">
                <button class="theme-icon-btn" type="button" aria-label="查看主题实现准则" title="查看主题实现准则" @click="showThemePanel = false; goHash('#/prototype-core-theme')">
                  <BookOpen class="h-4 w-4" />
                </button>
                <button class="text-xs font-semibold text-ocean" @click="resetCustomTheme">重置</button>
              </div>
            </div>
            <p class="theme-section-title">预设主题</p>
            <div class="mt-3 flex flex-wrap gap-2">
              <button
                v-for="theme in themeOptions"
                :key="theme.id"
                class="theme-scheme-btn"
                :class="{ active: selectedThemeId === theme.id }"
                @click="selectTheme(theme.id)"
              >
                <span class="theme-swatch" :style="{ '--swatch-color': theme.designColors.primary }" />
                <span class="min-w-0">
                  <b>{{ themeLabel(theme) }}</b>
                  <small>{{ themeDescription(theme) }}</small>
                </span>
              </button>
            </div>
            <div class="mt-3 flex gap-2">
              <button class="theme-file-btn" @click="exportCustomTheme">导出主题</button>
              <button class="theme-file-btn" @click="themeImportInput?.click()">导入主题</button>
              <input ref="themeImportInput" class="hidden" type="file" accept="application/json,.json" @change="importCustomTheme" />
            </div>
            <template v-for="section in themeEditorSections" :key="section.title">
              <p class="theme-section-title">{{ section.title }}</p>
              <div :class="section.kind === 'color' ? 'theme-color-grid' : 'theme-token-grid'">
                <label v-for="field in section.fields" :key="field.key" :class="section.kind === 'color' ? 'theme-color-field' : 'theme-token-field'">
                  <input v-if="section.kind === 'color'" type="color" :value="field.value" @input="field.update(($event.target as HTMLInputElement).value)" />
                  <span><b>{{ field.label }}</b><small>{{ field.description }}</small></span>
                  <input type="text" :value="field.value" @input="field.update(($event.target as HTMLInputElement).value)" />
                </label>
              </div>
            </template>
          </div>
    </div>
    </div>

    <TestCaseWorkbench
      v-if="appRoute === 'testCases'"
      :lang="lang"
      :current-screen-id="currentScreen"
      :current-state-id="activePrototypeStateId"
      :author-name="annotationAuthorName"
      @update:author-name="annotationAuthorName = $event"
      @close="goHash('#/prototype')"
    />
    <BugReportPage v-else-if="appRoute === 'bugs'" @close="goHash('#/prototype')" />

    <section
      v-if="appRoute === 'prototype'"
      class="prototype-stage"
      :class="`pc-stage-${effectiveMode}`"
    >
      <section v-if="!isMobilePureInteractive && !presentationMode" class="pc-stage-heading" aria-label="当前画布">
        <div v-if="effectiveMode === 'interactive'" class="pc-stage-title">
          <button class="pc-tool-button" type="button" aria-controls="workbench-page-navigation" :aria-expanded="!interactiveFlowNavCollapsed" @click="toggleInteractiveFlowNav">
            <PanelLeft class="h-4 w-4" aria-hidden="true" />导航 <kbd>N</kbd>
          </button>
          <span class="pc-eyebrow">{{ currentScreenPlatform === 'pc' ? 'DESKTOP' : 'MOBILE' }} / {{ currentMeta.code }}</span>
          <h1>{{ currentMeta.title }}</h1>
          <span v-if="currentPrototypeStateLabel" class="pc-scope-state">{{ currentPrototypeStateLabel }}</span>
        </div>
        <div v-else class="pc-stage-title">
          <span class="pc-eyebrow">{{ effectiveMode === 'overview' ? 'ATLAS' : 'FLOW' }}</span>
          <h1>{{ effectiveMode === 'overview' ? '页面全图' : '主流程' }}</h1>
          <span class="pc-stage-subtitle">{{ productText('heroCopy', currentMeta.subtitle) }}</span>
        </div>
        <div v-if="effectiveMode === 'interactive'" class="pc-stage-actions">
          <button v-if="currentScreenPlatform === 'mobile'" type="button" class="pc-tool-button" :aria-pressed="fitInteractivePhone" @click="fitInteractivePhone = !fitInteractivePhone">{{ fitInteractivePhone ? `适应视口 · ${Math.round(interactivePhoneScale * 100)}%` : '原尺寸 · 100%' }}</button>
          <button type="button" class="pc-tool-button" aria-keyshortcuts="P" @click="togglePresentationMode">演示模式 <kbd>P</kbd></button>
          <button ref="pageDescriptionReaderToggle" class="pc-tool-button" type="button" aria-controls="workbench-page-description" :aria-expanded="pageDescriptionReaderOpen" @click="togglePageDescriptionReader">
            <BookOpen class="h-4 w-4" aria-hidden="true" />页面描述 <kbd>E</kbd>
          </button>
          <button class="pc-tool-button" type="button" aria-controls="workbench-page-collaboration" :aria-expanded="!pageDescriptionReaderOpen && !annotationPanelCollapsed" @click="toggleAnnotationPanel">
            <MessageSquare class="h-4 w-4" aria-hidden="true" />注释 <kbd>C</kbd>
          </button>
        </div>
      </section>

      <div class="pc-stage-layout" :class="{ 'pc-nav-collapsed': interactiveFlowNavCollapsed, 'pc-inspector-collapsed': pageDescriptionReaderOpen ? !pageDescriptionReaderDocked && annotationPanelCollapsed : annotationPanelCollapsed }" :style="pageDescriptionReaderDocked ? { '--pc-inspect-w': pageDescriptionReaderWide ? '640px' : '480px' } : undefined">
        <aside
          v-if="effectiveMode === 'interactive' && !isMobilePureInteractive && !presentationMode"
          v-show="!interactiveFlowNavCollapsed"
          id="workbench-page-navigation"
          class="interactive-side-nav"
          :class="{
            'can-scroll-up': interactiveSideNavCanScrollUp,
            'can-scroll-down': interactiveSideNavCanScrollDown,
          }"
        >
          <h2 class="pc-pane-title">页面目录</h2>
          <div v-if="!interactiveFlowNavCollapsed" class="interactive-side-nav-scroll-wrap">
            <div
              ref="interactiveSideNavRef"
              class="interactive-side-nav-scroll"
              @scroll="updateInteractiveSideNavScroll"
            >
              <button
                v-for="screen in screens"
                :key="screen.id"
                class="nav-row"
                :class="{ active: currentScreen === screen.id }"
                :aria-current="currentScreen === screen.id ? 'page' : undefined"
                @click="goToAnnotatedScreen(screen.id)"
              >
                <span
                  class="platform-badge"
                  :class="screen.platform === 'pc' ? 'is-pc' : 'is-mobile'"
                  aria-hidden="true"
                >{{ screen.platform === 'pc' ? 'P' : 'M' }}</span>
                <component :is="screen.icon" class="h-4 w-4" />
                <span
                  v-if="isScreenHighlighted(screen.id)"
                  class="screen-highlight-bookmark"
                  :style="{ backgroundColor: highlightColorForScreen(screen.id) }"
                  aria-hidden="true"
                />
                <span class="flex-1 text-left">{{ screen.code }} {{ screen.title }}</span>
                <div class="ml-auto flex items-center gap-2">
                  <span v-if="annotationCountByScreen(screen.id)" class="annotation-nav-badge">{{ annotationCountByScreen(screen.id) }}</span>
                </div>
              </button>
            </div>
            <svg v-if="interactiveSideNavCanScrollUp" class="side-nav-scroll-hint-top" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>
            <svg v-if="interactiveSideNavCanScrollDown" class="side-nav-scroll-hint-bottom" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg>
          </div>
          <PrototypeStateSwitcher
            v-if="!interactiveFlowNavCollapsed && !presentationMode && prototypeStateOptions.length && activePrototypeStateId"
            :title="coreText('prototypeStateSwitch')"
            :options="prototypeStateOptions"
            :active-id="activePrototypeStateId"
            :count-for-state="(stateId) => annotationCountByState(currentScreen, stateId)"
            :highlighted-colors="activeScreenHighlightedStateColors"
            @change="setPrototypeState(currentScreen, $event)"
          />
        </aside>

        <aside v-if="effectiveMode === 'overview'" class="overview-side-nav" aria-label="全图显示设置">
          <div class="px-2 pb-4">
            <label class="mb-2 block text-xs font-semibold text-muted">每行数量</label>
            <div class="flex items-center gap-3">
              <span class="text-xs text-muted">3</span>
              <input v-model.number="overviewColumns" min="3" max="6" step="1" type="range" class="overview-range" aria-label="每行数量" />
              <span class="text-xs text-muted">6</span>
              <strong class="min-w-5 text-center text-xs font-semibold text-ink">{{ overviewColumns }}</strong>
            </div>
          </div>
          <div class="px-2">
            <label class="mb-2 block text-xs font-semibold text-muted">缩放</label>
            <div class="flex items-center gap-2">
              <button type="button" class="overview-zoom-btn" @click="stepOverviewCanvasZoom(-0.06)">−</button>
              <strong class="min-w-10 text-center text-xs font-semibold text-ink">{{ Math.round(overviewZoom * 100) }}%</strong>
              <button type="button" class="overview-zoom-btn" @click="stepOverviewCanvasZoom(0.06)">+</button>
              <button type="button" class="overview-zoom-btn" aria-label="重置画布" title="重置画布" @click="resetOverviewCanvasView">↺</button>
            </div>
          </div>
        </aside>

        <aside v-if="effectiveMode === 'flow'" class="flow-side-nav" aria-label="流程选择和画布工具">
          <div class="pc-flow-picker">
            <label class="pc-eyebrow" for="workbench-flow">主流程</label>
            <select id="workbench-flow" class="pc-field" :value="selectedFlowId" @change="selectFlow(($event.target as HTMLSelectElement).value)">
              <option v-for="flow in mainFlows" :key="flow.id" :value="flow.id">{{ flow.title }}</option>
            </select>
            <button
              class="pc-tool-button pc-primary"
              type="button"
              @click="showFlowEditor = true"
            >
              <Pencil class="h-4 w-4" aria-hidden="true" />
              编辑流程
            </button>
          </div>
          <div class="flow-toolbar">
            <div class="flow-zoom-controls">
              <button type="button" @click="stepFlowZoom(0.06)">+</button>
              <input v-model.number="flowZoom" min="0.25" max="0.9" step="0.01" type="range" aria-label="流程画布缩放" />
              <strong>{{ flowZoomPercent }}</strong>
              <button type="button" @click="stepFlowZoom(-0.06)">-</button>
              <button type="button" aria-label="重置画布" title="重置画布" @click="resetFlowView">↺</button>
            </div>
          </div>
        </aside>

        <section ref="overviewStageRef" class="pc-canvas-region" aria-label="原型画布">
          <div
            :class="[
              effectiveMode === 'overview' ? 'overview-canvas' : effectiveMode === 'flow' ? 'flow-grid' : 'grid gap-6 place-items-center',
              { 'is-flow-panning': isFlowPanning, 'is-overview-panning': Boolean(overviewPan.drag.value) },
            ]"
            :style="effectiveMode === 'flow' ? flowGridStyle : undefined"
            @mousedown="effectiveMode === 'flow' ? startFlowPan($event) : effectiveMode === 'overview' ? overviewPan.startDrag($event) : undefined"
            @mousemove="effectiveMode === 'flow' ? moveFlowPan($event) : effectiveMode === 'overview' ? overviewPan.moveDrag($event) : undefined"
            @mouseup="effectiveMode === 'flow' ? stopFlowPan() : overviewPan.stopDrag()"
            @mouseleave="effectiveMode === 'flow' ? stopFlowPan() : overviewPan.stopDrag()"
            @wheel="effectiveMode === 'flow' ? zoomFlowAtPoint($event) : effectiveMode === 'overview' ? overviewPan.zoomAtWheel($event) : undefined"
          >
            <div
              ref="overviewGridRef"
              :class="effectiveMode === 'overview' ? 'overview-grid' : 'contents'"
              :style="effectiveMode === 'overview' ? overviewGridStyle : undefined"
            >
            <div
              v-for="row in effectiveMode === 'flow' ? flowRows : []"
              :key="row.key"
              class="flow-row-label"
              :style="flowRowLabelStyle(row.row)"
            >
              <span>子流程</span>
              <strong>{{ row.label }}</strong>
            </div>
            <article
              v-for="screen in renderedScreens"
              :key="effectiveMode === 'flow' ? `${screen.id}-${screen.stateId ?? 'default'}-${screen.flowRow}-${screen.flowCol}` : `${screen.id}-${screen.stateId ?? 'default'}`"
              :class="[
                screen.platform === 'pc' ? 'desktop-shell' : 'phone-shell',
                {
                  'flow-phone-shell': effectiveMode === 'flow' && screen.platform === 'mobile',
                  'flow-desktop-shell': effectiveMode === 'flow' && screen.platform === 'pc',
                  'flow-has-next': effectiveMode === 'flow' && screen.hasNext,
                },
              ]"
              :style="screenShellStyle(screen)"
            >
              <div
                class="prototype-preview-scaler"
                :class="{
                  'overview-phone-scale': effectiveMode === 'overview' && screen.platform === 'mobile',
                  'overview-desktop-scale': effectiveMode === 'overview' && screen.platform === 'pc',
                }"
              >
                <div :class="screen.platform === 'pc' ? 'desktop-frame' : 'phone-screen'">
                  <div v-if="screen.platform === 'mobile' && !isMobilePureInteractive" class="status-bar">
                    <span>9:41</span>
                    <span>86%</span>
                  </div>
                  <div
                    class="screen-content"
                    :class="{
                      'desktop-screen-content': screen.platform === 'pc',
                      'tab-screen-content': screen.platform === 'mobile' && screen.hasTabBar,
                      'is-placing-annotation': effectiveMode === 'interactive' && !isMobilePureInteractive && isPlacingAnnotation,
                    }"
                    @click.capture="!isMobilePureInteractive && handleAnnotationCanvasClick($event, screen.id)"
                  >
                    <div class="screen-scroll-wrapper">
                      <ScreenRenderer :screen="screen" />
                      <div v-if="effectiveMode === 'interactive' && !isMobilePureInteractive && !presentationMode && activeCollaborationTab === 'annotations' && annotationPointsVisible" class="annotation-layer">
                        <div
                          v-for="(annotation, index) in currentScreenAnnotations"
                          :key="annotation.id"
                          :data-annotation-id="annotation.id"
                          class="annotation-point-wrap"
                          :class="{
                            'is-holding': annotationHoldId === annotation.id,
                            'is-dragging': annotationDragPreview?.id === annotation.id,
                            'is-syncing-position': annotationPositionSyncingIds.has(annotation.id),
                          }"
                          :style="annotationDisplayPointStyle(annotation)"
                          @mouseenter="handleAnnotationPointMouseEnter(annotation, $event)"
                          @mouseleave="scheduleHideAnnotationPopover"
                        >
                          <button
                            class="annotation-point"
                            type="button"
                            title="长按抓取后拖动位置"
                            :disabled="annotationPositionSyncingIds.has(annotation.id)"
                            @click.stop="handleAnnotationPointClick(annotation)"
                            @pointerdown.stop="handleAnnotationPointPointerDown(annotation, $event)"
                            @pointermove="handleAnnotationPointPointerMove"
                            @pointerup="handleAnnotationPointPointerUp"
                            @pointercancel="handleAnnotationPointPointerCancel"
                          >
                            {{ index + 1 }}
                          </button>
                        </div>
                        <div v-if="annotationDraftMatchesCurrentState" class="annotation-point-wrap draft" :style="annotationPointStyle(annotationDraft!)">
                          <button class="annotation-point" type="button">+</button>
                        </div>
                      </div>
                    </div>
                  </div>
                  <TabBar
                    v-if="screen.platform === 'mobile' && screen.hasTabBar"
                    :active="effectiveMode === 'interactive' ? selectedTab : screen.id"
                    :items="tabBarItems"
                    @change="goTab"
                  />
                </div>
              </div>
              <div v-if="effectiveMode === 'overview' || effectiveMode === 'flow'" class="prototype-screen-caption mt-3 text-center text-sm font-semibold text-muted" :class="{ 'flow-caption': effectiveMode === 'flow' }">
                <span
                  class="platform-badge is-small"
                  :class="screen.platform === 'pc' ? 'is-pc' : 'is-mobile'"
                  aria-hidden="true"
                >{{ screen.platform === 'pc' ? 'P' : 'M' }}</span>
                <br v-if="screen.platform === 'mobile'" />
                {{ screen.code }} · {{ screen.title }}<template v-if="screen.stateLabel"> · {{ screen.stateLabel }}</template>
              </div>
            </article>
            </div>
          </div>
        </section>
    <div v-if="pageDescriptionReaderVisible" v-show="pageDescriptionReaderDocked" id="workbench-description-dock" class="pc-description-dock"></div>
    <aside
      v-if="effectiveMode === 'interactive' && !isMobilePureInteractive && !presentationMode"
      v-show="!annotationPanelCollapsed && !pageDescriptionReaderDocked"
      id="workbench-page-collaboration"
      class="annotation-side-panel"
    >
      <template v-if="!annotationPanelCollapsed">
        <div class="annotation-panel-head">
          <div>
            <p>{{ coreText('annotationPanelTitle') }}</p>
            <span>{{ coreText('annotationPanelSubtitle') }} · {{ currentMeta.code }}<template v-if="currentPrototypeStateLabel"> · {{ currentPrototypeStateLabel }}</template></span>
          </div>
          <strong>{{ currentScreenAnnotations.length }}</strong>
        </div>
        <div class="annotation-panel-actions">
          <button type="button" :class="{ active: isPlacingAnnotation }" @click="startAnnotationPlacement">
            {{ isPlacingAnnotation ? coreText('annotationCancelAdd') : coreText('annotationAdd') }}
          </button>
          <button type="button" @click="annotationPointsVisible = !annotationPointsVisible">
            {{ annotationPointsVisible ? coreText('annotationHidePoints') : coreText('annotationShowPoints') }}
          </button>
          <button type="button" :disabled="annotationSyncStatus === 'syncing'" @click="refreshPrototypeAnnotations()">
            {{ coreText('annotationRefresh') }}
          </button>
          <button type="button" @click="exportAnnotations">{{ coreText('annotationExport') }}</button>
        </div>
        <div class="annotation-sync-row" :class="`is-${annotationSyncStatus}`">
          <span>{{ annotationRemoteReady ? annotationSyncLabel : coreText('annotationRemoteDisabled') }}</span>
        </div>
        <label class="annotation-author-field">
          <span>{{ coreText('annotationAuthorName') }}</span>
          <input v-model="annotationAuthorName" type="text" :placeholder="coreText('annotationAuthorPlaceholder')" />
        </label>
        <label class="annotation-polling-field">
          <span>{{ coreText('annotationPollingInterval') }}</span>
          <div class="annotation-polling-control">
            <input v-model.number="annotationPollingIntervalInput" min="10" max="300" step="5" type="number" />
            <small>{{ coreText('annotationPollingUnit') }}</small>
            <button type="button" :disabled="Number(annotationPollingIntervalInput) === annotationPollingIntervalSeconds" @click="saveAnnotationPollingInterval">
              {{ coreText('annotationPollingSave') }}
            </button>
          </div>
        </label>
        <p v-if="annotationPollingNotice" class="annotation-polling-notice">{{ annotationPollingNotice }}</p>
        <div class="annotation-list">
          <p v-if="!currentScreenAnnotations.length" class="annotation-empty">{{ coreText('annotationEmpty') }}</p>
          <section v-for="(annotation, index) in currentScreenAnnotations" :key="annotation.id" @mouseenter="handleAnnotationListMouseEnter(annotation)" @mouseleave="scheduleHideAnnotationPopover">
            <span>{{ index + 1 }}</span>
            <div>
              <h3>{{ annotation.featureName }}</h3>
              <p>{{ annotation.featureDescription }}</p>
              <small>{{ annotation.specialNote }}</small>
              <small v-if="annotation.authorName || annotation.updatedAt">{{ annotation.authorName || '未署名' }}<template v-if="formatAnnotationTime(annotation.updatedAt)"> · {{ formatAnnotationTime(annotation.updatedAt) }}</template></small>
            </div>
            <div class="annotation-list-actions">
              <button class="annotation-list-edit" type="button" @click="openAnnotationDialog(annotation.id)">
                {{ coreText('editProfile') }}
              </button>
              <button
                class="annotation-list-delete annotation-delete-btn"
                type="button"
                :disabled="!annotationAuthorName.trim()"
                :title="!annotationAuthorName.trim() ? '请先输入昵称以删除注释' : ''"
                @click="removeAnnotation(annotation.id)"
              >
                {{ coreText('annotationDelete') }}
              </button>
            </div>
          </section>
        </div>
      </template>
    </aside>
      </div>
    </section>
    <footer v-if="appRoute === 'prototype' && !isMobilePureInteractive && !presentationMode" class="pc-stage-footer">
      <div v-if="collaborationInitialized" class="pc-footer-tool">
        <button id="workbench-source-toggle" class="pc-tool-button" type="button" aria-controls="workbench-source-panel" :aria-expanded="!dataSourcePanelCollapsed" @click="dataSourcePanelCollapsed = !dataSourcePanelCollapsed">
          <Database class="h-4 w-4" aria-hidden="true" />数据源 <kbd>D</kbd>
        </button>
        <section v-show="!dataSourcePanelCollapsed" id="workbench-source-panel" class="pc-footer-popover collaboration-source-card" :class="`is-${collaborationSourceTone}`" aria-label="当前协作数据来源">
          <h2>当前协作数据来源</h2>
          <div aria-live="polite">
            <div class="collaboration-source-title">
              <strong>{{ collaborationCardTitle }}</strong>
              <small>· {{ collaborationBranchLabel }}<template v-if="collaborationTimeLabel"> · {{ collaborationTimeLabel }}</template></small>
            </div>
            <p>{{ collaborationKindSummary }}</p>
          </div>
          <div class="pc-source-actions">
            <button
              v-if="canInitializeRemote"
              class="collaboration-initialize-btn"
              type="button"
              :disabled="collaborationBootstrapStatus === 'running'"
              @click="initializeRemoteCollaborationData"
            >
              {{ collaborationBootstrapStatus === 'running' ? `${collaborationBootstrapProgress.current}/${collaborationBootstrapProgress.total}` : collaborationAllRemote ? '检查远端资料' : `初始化到${remoteSourceLabel}` }}
            </button>
            <button class="environment-check-trigger" type="button" @click="showEnvironmentCheckPanel = true">
              检查本地环境变量
            </button>
          </div>
        </section>
      </div>
      <div class="pc-footer-tool pc-footer-shortcuts">
        <button id="workbench-shortcuts-toggle" class="pc-tool-button" type="button" aria-controls="workbench-shortcuts-panel" :aria-expanded="!shortcutPanelCollapsed" @click="shortcutPanelCollapsed = !shortcutPanelCollapsed">
          <Keyboard class="h-4 w-4" aria-hidden="true" />快捷键 <kbd>K</kbd>
        </button>
        <aside v-show="!shortcutPanelCollapsed" id="workbench-shortcuts-panel" class="pc-footer-popover shortcut-panel" aria-labelledby="workbench-shortcuts-title" tabindex="0">
          <div class="shortcut-panel-head">
            <h2 id="workbench-shortcuts-title">键盘快捷键</h2>
            <span>输入时不触发</span>
          </div>
          <section v-for="group in shortcutGroups" :key="group.title" class="shortcut-group">
            <h3>{{ group.title }}</h3>
            <dl>
              <div v-for="item in group.items" :key="item.key" class="shortcut-row">
                <dt><kbd>{{ item.key }}</kbd></dt>
                <dd>{{ item.label }}</dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </footer>
    <EnvironmentCheckModal
      v-if="showEnvironmentCheckPanel && appRoute === 'prototype' && !isMobilePureInteractive && !presentationMode"
      :runtime-config="runtimeConfig"
      @close="showEnvironmentCheckPanel = false"
    />
    <Transition name="shortcut-toast">
      <div v-if="appRoute === 'prototype' && interactionModeToastVisible && !isMobilePureInteractive && !presentationMode" class="interaction-mode-toast" role="status">
        按快捷键 P 可以进入/退出演示模式
      </div>
    </Transition>
    <Transition name="shortcut-toast">
      <div v-if="productDocumentToastVisible && !isMobilePureInteractive && !presentationMode" class="interaction-mode-toast product-document-toast" role="status">
        还未配置产品文档地址，请在 PrototypeProductDefinition.document.url 中配置
      </div>
    </Transition>
    <PageDescriptionEditModal
      v-if="appRoute === 'prototype' && pageDescriptionEditing && !isMobilePureInteractive"
      :project-id="collaborationContext.projectId"
      :screen-code="currentMeta.code"
      :screen-title="currentMeta.title"
      :state-label="currentPrototypeStateLabel"
      :has-current="Boolean(currentPageDescription)"
      :updated-label="currentPageDescriptionUpdatedLabel"
      :selected-source="pageDescriptionSelectedSource"
      :remote-source="remoteSource"
      :remote-label="remoteSourceLabel"
      :source-options="pageDescriptionSourceOptions"
      :source-status="selectedPageDescriptionSourceStatus"
      :source-available="selectedPageDescriptionSourceAvailable"
      :syncing="annotationSyncStatus === 'syncing'"
      :remote-writable="collaborationContext.remoteWritable"
      :editor="pageDescriptionEditor"
      :action-notice="pageDescriptionActionNotice"
      @close="cancelPageDescriptionEdit"
      @save="handlePageDescriptionSave"
      @save-cache="handlePageDescriptionCacheSave"
      @push-source="handlePageDescriptionSourcePush"
      @select-source="selectPageDescriptionSource($event); pageDescriptionActionNotice = ''"
    />
    <div
      v-if="appRoute === 'prototype' && hoveredAnnotation && !isMobilePureInteractive && !presentationMode"
      class="annotation-popover annotation-floating-popover"
      :style="hoveredAnnotationPopoverStyle"
      @mouseenter="keepAnnotationPopover"
      @mouseleave="scheduleHideAnnotationPopover"
    >
      <div class="annotation-popover-head">
        <b>{{ hoveredAnnotation.featureName }}</b>
        <button
          class="annotation-delete-btn"
          type="button"
          :disabled="!annotationAuthorName.trim()"
          :title="!annotationAuthorName.trim() ? '请先输入昵称以删除注释' : ''"
          @click="removeAnnotation(hoveredAnnotation.id)"
        >
          {{ coreText('annotationDelete') }}
        </button>
      </div>
      <p>{{ hoveredAnnotation.featureDescription }}</p>
      <small>{{ hoveredAnnotation.specialNote }}</small>
    </div>
    <AnnotationEditModal
      v-if="appRoute === 'prototype' && activeAnnotationModal && !isMobilePureInteractive"
      v-model:author-name="annotationAuthorName"
      :project-id="collaborationContext.projectId"
      :mode="activeAnnotationModal.mode"
      :title="activeAnnotationModal.title"
      :readonly="activeAnnotationModal.readonly"
      :model="activeAnnotationModal.model"
      @close="closeActiveAnnotationModal"
      @submit="submitActiveAnnotationModal"
    />
    <template v-if="appRoute === 'prototype' && pageDescriptionReaderVisible">
      <dialog id="workbench-description-modal" ref="pageDescriptionReaderDialog" class="pc-description-modal pc-dialog" aria-labelledby="workbench-description-title" @cancel.prevent="closePageDescriptionReader()" @click.self="closePageDescriptionReader()"></dialog>
      <Teleport defer :to="pageDescriptionReaderDocked ? '#workbench-description-dock' : '#workbench-description-modal'">
      <section id="workbench-page-description" class="pc-description-reader" aria-labelledby="workbench-description-title" @keydown.esc.stop.prevent="closePageDescriptionReader()">
        <header class="pc-description-reader-head">
          <div>
            <h2 id="workbench-description-title">页面描述</h2>
            <small>{{ currentMeta.code }} · {{ currentMeta.title }}<template v-if="currentPrototypeStateLabel"> · {{ currentPrototypeStateLabel }}</template></small>
          </div>
          <div class="pc-description-reader-buttons">
            <button v-if="pageDescriptionReaderDocked" type="button" class="pc-tool-button" :aria-pressed="pageDescriptionReaderWide" :disabled="!pageDescriptionCanWiden" :title="!pageDescriptionCanWiden ? '窗口空间不足，无法加宽' : undefined" @click="togglePageDescriptionWidth">{{ pageDescriptionReaderWide ? '恢复标准' : '加宽' }}</button>
            <button type="button" class="pc-tool-button" aria-label="关闭页面描述" @click="closePageDescriptionReader()">关闭</button>
          </div>
        </header>
        <div class="pc-description-reader-toolbar">
          <small role="status">{{ pageDescriptionReaderStatus }}</small>
          <details class="pc-description-reader-actions">
            <summary class="pc-tool-button">操作</summary>
            <div>
              <label>数据来源
                <select :value="pageDescriptionSelectedSource" @change="selectPageDescriptionSource(($event.target as HTMLSelectElement).value as DataSource)">
                  <option v-for="option in pageDescriptionSourceOptions" :key="option.source" :value="option.source">{{ option.label }}</option>
                </select>
              </label>
              <button class="pc-tool-button" type="button" :disabled="collaborationSources.pageDescriptions.status === 'syncing'" @click="refreshPageDescriptions()">刷新</button>
              <button class="pc-tool-button" type="button" @click="exportPageDescriptions">{{ coreText('pageDescriptionExport') }}</button>
              <button class="pc-tool-button" type="button" @click="startPageDescriptionEdit">{{ currentPageDescription ? '编辑' : '新增' }}</button>
              <button v-if="currentPageDescription" class="pc-tool-button" type="button" :aria-pressed="pageDescriptionFilter" @click="pageDescriptionFilter = !pageDescriptionFilter; pageDescriptionCopyNotice = ''">{{ pageDescriptionFilter ? '显示全文' : '筛选与复制' }}</button>
            </div>
          </details>
        </div>
        <div ref="pageDescriptionReaderBody" class="pc-description-reader-body" tabindex="0" aria-label="页面描述正文">
        <div v-if="pageDescriptionFilter && currentPageDescription" class="page-description-summary-options" aria-label="选择展示的页面描述部分">
          <div class="page-description-summary-options-head">
            <p>展示内容</p>
          </div>
          <div class="page-description-summary-bulk-actions">
            <button type="button" @click="selectAllPageDescriptionSections">全选</button>
            <button type="button" @click="invertPageDescriptionSections">反选</button>
          </div>
          <div>
            <label v-for="section in pageDescriptionSummarySections" :key="section.id">
              <input
                type="checkbox"
                :checked="selectedPageDescriptionSectionIds.includes(section.id)"
                @change="togglePageDescriptionSection(section.id)"
              />
              <span>{{ section.label }}</span>
            </label>
          </div>
        </div>
        <p v-if="!currentPageDescription" class="annotation-empty">{{ coreText('pageDescriptionEmpty') }}</p>
        <p v-else-if="!pageDescriptionReaderSections.length" class="page-description-summary-empty">请选择要展示的描述部分。</p>
        <template v-else>
          <section v-for="section in pageDescriptionReaderSections" :key="section.id">
            <h3>{{ section.label }}</h3>
            <p>{{ section.value }}</p>
          </section>
          <small v-if="currentPageDescriptionUpdatedLabel">{{ currentPageDescriptionUpdatedLabel }}</small>
        </template>
        </div>
        <div v-if="pageDescriptionFilter && currentPageDescription" class="page-description-summary-actions">
          <small>{{ pageDescriptionCopyNotice }}</small>
          <button type="button" :disabled="!selectedPageDescriptionSections.length" @click="copyPageDescriptionSummary">复制选中内容</button>
        </div>
      </section>
      </Teleport>
    </template>
    <PrototypeHealthModal
      v-if="appRoute === 'prototype' && showPrototypeHealthPanel && !isMobilePureInteractive"
      :screens="screens"
      :main-flows="mainFlows"
      :page-descriptions="pageDescriptions"
      :page-description-manifest="pageDescriptionManifest"
      :annotation-remote-ready="annotationRemoteReady"
      :get-prototype-state-options="getPrototypeStateOptions"
      :annotation-count-by-screen="annotationCountByScreen"
      @close="showPrototypeHealthPanel = false"
    />
    <UpdateHistoryModal
      v-if="appRoute === 'prototype' && showUpdateHistory && !isMobilePureInteractive"
      :history="updateHistory"
      :configured="updateHistoryConfigured"
      @close="showUpdateHistory = false"
    />

    <MobilePagePickerModal
      v-if="appRoute === 'prototype' && mobilePagePickerVisible && isMobilePureInteractive"
      :screens="screens"
      :current-screen="currentScreen"
      :active-state-id="activePrototypeStateId"
      :get-state-options="getPrototypeStateOptions"
      @close="mobilePagePickerVisible = false"
      @open-test-cases="mobilePagePickerVisible = false; goHash('#/test-cases')"
      @select-screen="selectMobilePageState"
      @select-state="selectMobilePageState"
    />

    <button
      v-if="appRoute === 'prototype' && presentationMode"
      type="button"
      class="presentation-exit-btn"
      @click="exitPresentationMode"
    >
      退出演示 (Esc)
    </button>

    <!-- 流程编辑器 -->
    <FlowEditor
      v-if="appRoute === 'prototype' && showFlowEditor && !isMobilePureInteractive"
      :flows="mainFlows"
      :screens="screens"
      :state-options-by-screen="getPrototypeStateOptions"
      :can-push-remote="canPushFlowsToRemote"
      @close="showFlowEditor = false"
      @save="handleFlowSave"
      @push="handleFlowPush"
      @export="exportFlows"
    />
    </template>
  </main>
</template>
