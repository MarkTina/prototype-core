<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { MainFlow, ScreenMeta, FlowNode, ScreenId, DisplayScreen, PrototypeStateId, PrototypeStateOption, ScreenPlatform } from '../../types/prototype'
import { X, Plus, Trash2, ChevronDown, ChevronRight, Download, Save, CloudUpload } from '@lucide/vue'
import FlowThumb from './FlowThumb.vue'

const props = defineProps<{
  flows: MainFlow[]
  screens: ScreenMeta[]
  stateOptionsByScreen: (screenId: ScreenId) => PrototypeStateOption[]
  canPushRemote: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save', flows: MainFlow[], done: (success: boolean) => void): void
  (e: 'push', flows: MainFlow[], done: (success: boolean) => void): void
  (e: 'export', flows: MainFlow[]): void
}>()

const cloneFlows = (value: MainFlow[]): MainFlow[] => JSON.parse(JSON.stringify(value))
const editableFlows = ref<MainFlow[]>(cloneFlows(props.flows))
watch(() => props.flows, (next) => { editableFlows.value = cloneFlows(next) }, { deep: true })

const selectedFlowIndex = ref(0)
const selectedRowIndex = ref(0)
const selectedFlow = computed(() => editableFlows.value[selectedFlowIndex.value])
const selectedRow = computed(() => selectedFlow.value?.rows[selectedRowIndex.value] ?? [])

const thumbZoom = ref(0.28)
const minThumbZoom = 0.18
const maxThumbZoom = 0.38
const thumbCardWidth = (platform: ScreenPlatform) => Math.ceil((platform === 'pc' ? 640 : 393) * thumbZoom.value) + 16
const pcPaletteDisplayZoom = computed(() => thumbZoom.value * 0.55)

const expandedFlows = ref<Set<number>>(new Set([0]))
function toggleFlow(index: number) {
  if (expandedFlows.value.has(index)) expandedFlows.value.delete(index)
  else expandedFlows.value.add(index)
}
function selectRow(flowIndex: number, rowIndex: number) {
  selectedFlowIndex.value = flowIndex
  selectedRowIndex.value = rowIndex
}
const getScreen = (screenId: string) => props.screens.find((s) => s.id === screenId)

function addFlow() {
  editableFlows.value.push({ id: `flow-${Date.now()}`, title: '新流程', subtitle: '', rows: [[]] })
  const newIndex = editableFlows.value.length - 1
  expandedFlows.value.add(newIndex)
  selectRow(newIndex, 0)
}

function deleteFlow(index: number) {
  if (editableFlows.value.length <= 1) return
  editableFlows.value.splice(index, 1)
  if (selectedFlowIndex.value >= editableFlows.value.length) selectedFlowIndex.value = editableFlows.value.length - 1
  if (selectedRowIndex.value >= (selectedFlow.value?.rows.length ?? 0)) selectedRowIndex.value = Math.max(0, (selectedFlow.value?.rows.length ?? 1) - 1)
}

function addRow(flowIndex: number) {
  editableFlows.value[flowIndex].rows.push([])
  selectRow(flowIndex, editableFlows.value[flowIndex].rows.length - 1)
}

function deleteRow(flowIndex: number, rowIndex: number) {
  const flow = editableFlows.value[flowIndex]
  if (flow.rows.length <= 1) return
  flow.rows.splice(rowIndex, 1)
  if (selectedRowIndex.value >= flow.rows.length) selectedRowIndex.value = Math.max(0, flow.rows.length - 1)
}

const getRowLabel = (flow: MainFlow | undefined, rowIndex: number) => flow ? (flow.rows[rowIndex]?.[0]?.rowLabel ?? `子流程 ${rowIndex + 1}`) : '尚未选择流程'

function updateRowLabel(rowIndex: number, label: string) {
  const row = selectedFlow.value?.rows[rowIndex]
  if (!row) return
  if (row.length > 0) row[0].rowLabel = label
  else row.push({ screenId: '', rowLabel: label })
}

interface ScreenPaletteItem {
  key: string
  screen: ScreenMeta
  stateId?: PrototypeStateId
  stateLabel?: string
}

const screenPaletteItems = computed<ScreenPaletteItem[]>(() =>
  props.screens.flatMap((screen) => {
    const options = props.stateOptionsByScreen(screen.id)
    return options.length
      ? options.map((option) => ({ key: `${screen.id}__${option.id}`, screen, stateId: option.id, stateLabel: option.label }))
      : [{ key: screen.id, screen }]
  }),
)

const paletteSections = computed(() => [
  { title: '移动端', platform: 'mobile' as const, zoom: thumbZoom.value, items: screenPaletteItems.value.filter((i) => i.screen.platform === 'mobile') },
  { title: 'PC 端', platform: 'pc' as const, zoom: pcPaletteDisplayZoom.value, items: screenPaletteItems.value.filter((i) => i.screen.platform === 'pc') },
].filter((section) => section.items.length > 0))

const nodePlatform = (node: FlowNode): ScreenPlatform => getScreen(node.screenId)?.platform ?? 'mobile'
const asPaletteDisplayScreen = (item: ScreenPaletteItem): DisplayScreen => ({ ...item.screen, stateId: item.stateId, stateLabel: item.stateLabel })
function asNodeDisplayScreen(node: FlowNode): DisplayScreen {
  const screen = getScreen(node.screenId) ?? props.screens[0]
  const stateLabel = node.stateId ? props.stateOptionsByScreen(screen.id).find((item) => item.id === node.stateId)?.label : undefined
  return { ...screen, stateId: node.stateId, stateLabel }
}

const dragFrom = ref<{ type: 'palette' | 'sort'; screenId?: string; stateId?: PrototypeStateId; fromIndex?: number } | null>(null)
const dragOverIndex = ref(-1)
const dragOverPosition = ref<'before' | 'after'>('before')
const draggingCardIndex = ref(-1)
const draggingPaletteId = ref<string | null>(null)
const insertLineIndex = computed(() => (!dragFrom.value || dragOverIndex.value < 0 ? -1 : dragOverPosition.value === 'before' ? dragOverIndex.value : dragOverIndex.value + 1))

function resetDragState() {
  dragOverIndex.value = -1
  dragFrom.value = null
  draggingCardIndex.value = -1
  draggingPaletteId.value = null
}

function startDrag(e: DragEvent, payload: { type: 'palette' | 'sort'; screenId?: string; stateId?: PrototypeStateId; fromIndex?: number }, paletteKey?: string) {
  if (!e.dataTransfer) return
  dragFrom.value = payload
  if (paletteKey) draggingPaletteId.value = paletteKey
  else if (typeof payload.fromIndex === 'number') draggingCardIndex.value = payload.fromIndex
  e.dataTransfer.effectAllowed = payload.type === 'palette' ? 'copy' : 'move'
  e.dataTransfer.setData('text/plain', JSON.stringify(payload))
}

function parseDragPayload(e: DragEvent): { type: string; screenId?: string; stateId?: PrototypeStateId; fromIndex?: number } | null {
  const raw = e.dataTransfer?.getData('text/plain')
  if (!raw) return null
  try { return JSON.parse(raw) } catch { return null }
}

function onDragOver(e: DragEvent, index: number) {
  e.preventDefault()
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  dragOverPosition.value = e.clientX < rect.left + rect.width / 2 ? 'before' : 'after'
  dragOverIndex.value = index
}

function onDrop(e: DragEvent, dropIndex: number) {
  e.preventDefault()
  e.stopPropagation()
  const position = dragOverPosition.value
  resetDragState()
  const data = parseDragPayload(e)
  const row = selectedFlow.value?.rows[selectedRowIndex.value]
  if (!data || !row) return
  const insertIndex = position === 'before' ? dropIndex : dropIndex + 1
  if (data.type === 'palette' && data.screenId) {
    row.splice(insertIndex, 0, { screenId: data.screenId as ScreenId, stateId: data.stateId })
  } else if (data.type === 'sort' && typeof data.fromIndex === 'number' && data.fromIndex !== insertIndex) {
    const [removed] = row.splice(data.fromIndex, 1)
    row.splice(data.fromIndex < insertIndex ? insertIndex - 1 : insertIndex, 0, removed)
  }
}

function onCanvasDrop(e: DragEvent) {
  e.preventDefault()
  resetDragState()
  const data = parseDragPayload(e)
  const row = selectedFlow.value?.rows[selectedRowIndex.value]
  if (data?.type === 'palette' && data.screenId && row) {
    row.push({ screenId: data.screenId as ScreenId, stateId: data.stateId })
  }
}

const notice = ref<{ message: string; type: 'success' | 'error' } | null>(null)
let noticeTimer: ReturnType<typeof setTimeout> | null = null
function showNotice(message: string, type: 'success' | 'error') {
  notice.value = { message, type }
  if (noticeTimer) clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => { notice.value = null }, 2500)
}

const savingToSession = ref(false)
const pushingToRemote = ref(false)
function runFlowAction(
  flag: typeof savingToSession,
  dispatch: (flows: MainFlow[], done: (success: boolean) => void) => void,
  okMsg: string,
  errMsg: string,
) {
  if (flag.value) return
  flag.value = true
  dispatch(cloneFlows(editableFlows.value), (success) => {
    flag.value = false
    showNotice(success ? okMsg : errMsg, success ? 'success' : 'error')
  })
}
const handleSave = () => runFlowAction(savingToSession, (f, d) => emit('save', f, d), '保存成功，流程模式已更新', '保存失败，已保留当前编辑')
const handlePush = () => props.canPushRemote && runFlowAction(pushingToRemote, (f, d) => emit('push', f, d), '已推送到 Gitee，流程模式已更新', '推送失败，本地编辑已保留')
function handleExport() {
  try {
    emit('export', cloneFlows(editableFlows.value))
    showNotice('导出成功，JSON 文件已下载', 'success')
  } catch {
    showNotice('导出失败，请重试', 'error')
  }
}
</script>

<template>
  <div class="pc-flow-editor fixed inset-0 z-[200] bg-canvas flex flex-col">
    <header class="pc-flow-editor-bar flex items-center justify-between px-6 py-3 border-b border-line bg-panel relative">
      <div class="flex items-center gap-3">
        <h2 class="text-lg font-semibold text-ink">流程编排</h2>
        <span class="text-xs text-muted">{{ selectedFlow?.title }} · 子流程 {{ selectedRowIndex + 1 }} / {{ selectedFlow?.rows.length }}</span>
      </div>
      <Transition name="toast">
        <div v-if="notice" class="absolute left-1/2 top-full mt-2 -translate-x-1/2 rounded-full px-4 py-1.5 text-xs font-medium shadow-lg z-50" :class="notice.type === 'success' ? 'bg-success text-white' : 'bg-danger text-white'">
          {{ notice.message }}
        </div>
      </Transition>
      <div class="flex items-center gap-2">
        <button class="pc-tool-button pc-primary" :disabled="savingToSession" @click="handleSave"><Save class="h-4 w-4" />{{ savingToSession ? '保存中…' : '保存到当前会话' }}</button>
        <button class="pc-tool-button" :disabled="pushingToRemote || !canPushRemote" :title="canPushRemote ? '推送到当前代码分支的 Gitee 流程文件' : 'Gitee 未配置或当前代码分支不可识别'" @click="handlePush"><CloudUpload class="h-4 w-4" />{{ pushingToRemote ? '推送中…' : '推送到 Gitee' }}</button>
        <button class="pc-tool-button" @click="handleExport"><Download class="h-4 w-4" />导出 JSON</button>
        <button class="pc-tool-button" aria-label="关闭流程编排" @click="emit('close')"><X class="h-4 w-4" /></button>
      </div>
    </header>

    <div class="pc-flow-editor-layout grid flex-1 overflow-hidden">
      <aside class="min-w-[200px] border-r border-line bg-panel flex flex-col overflow-hidden">
        <div class="p-4 border-b border-line">
          <button class="flex w-full items-center justify-center gap-2 rounded-xl bg-ocean py-2.5 text-sm font-medium text-white hover:opacity-90 transition" @click="addFlow"><Plus class="h-4 w-4" />新建主流程</button>
        </div>
        <div class="flex-1 overflow-y-auto p-3 space-y-2">
          <div v-for="(flow, flowIdx) in editableFlows" :key="flow.id" class="rounded-xl border border-line bg-soft overflow-hidden" :class="{ 'ring-1 ring-ocean': selectedFlowIndex === flowIdx }">
            <div class="flex items-center gap-2 px-3 py-2.5 cursor-pointer hover:bg-canvas transition" @click="toggleFlow(flowIdx)">
              <component :is="expandedFlows.has(flowIdx) ? ChevronDown : ChevronRight" class="h-4 w-4 text-muted" />
              <input :value="flow.title" class="flex-1 min-w-0 bg-transparent text-sm font-semibold text-ink outline-none" @click.stop @input="flow.title = ($event.target as HTMLInputElement).value" />
              <button class="text-muted hover:text-danger transition" title="删除主流程" @click.stop="deleteFlow(flowIdx)"><Trash2 class="h-3.5 w-3.5" /></button>
            </div>
            <div v-if="expandedFlows.has(flowIdx)" class="border-t border-line">
              <div
                v-for="(row, rowIdx) in flow.rows"
                :key="rowIdx"
                class="group/row flex items-center gap-2 py-2 text-xs cursor-pointer hover:bg-canvas transition"
                :class="selectedFlowIndex === flowIdx && selectedRowIndex === rowIdx ? 'pl-[9px] pr-3 bg-ocean/5 border-l-[3px] border-ocean' : 'px-3'"
                @click="selectRow(flowIdx, rowIdx)"
              >
                <span class="h-1.5 w-1.5 rounded-full" :class="selectedFlowIndex === flowIdx && selectedRowIndex === rowIdx ? 'bg-ocean' : 'bg-muted'" />
                <span class="flex-1 min-w-0 truncate" :class="selectedFlowIndex === flowIdx && selectedRowIndex === rowIdx ? 'text-ink font-medium' : 'text-muted'">{{ getRowLabel(flow, rowIdx) }}</span>
                <span :class="selectedFlowIndex === flowIdx && selectedRowIndex === rowIdx ? 'text-ocean' : 'text-muted/60'">{{ row.length }} 页</span>
                <button class="text-muted hover:text-danger transition opacity-0 group-hover/row:opacity-100" title="删除子流程" @click.stop="deleteRow(flowIdx, rowIdx)"><Trash2 class="h-3 w-3" /></button>
              </div>
              <button class="flex w-full items-center gap-1.5 px-3 py-2 text-xs text-ocean hover:bg-canvas transition" @click="addRow(flowIdx)"><Plus class="h-3 w-3" />添加子流程</button>
            </div>
          </div>
        </div>
      </aside>

      <section class="flex-1 flex flex-col bg-canvas min-w-0">
        <div class="flex items-center justify-between px-6 py-3 border-b border-line bg-panel">
          <div class="flex items-center gap-3">
            <span class="text-sm text-muted">当前子流程名称</span>
            <input :value="getRowLabel(selectedFlow, selectedRowIndex)" class="rounded-lg border border-line bg-canvas px-3 py-1.5 text-sm text-ink outline-none focus:border-ocean" placeholder="输入子流程名称..." @input="updateRowLabel(selectedRowIndex, ($event.target as HTMLInputElement).value)" />
          </div>
          <div class="flex items-center gap-4">
            <div class="flex items-center gap-2">
              <span class="text-xs text-muted">缩略图</span>
              <input v-model.number="thumbZoom" type="range" :min="minThumbZoom" :max="maxThumbZoom" step="0.01" class="w-20 h-1 accent-ocean cursor-pointer" aria-label="缩略图缩放" />
              <span class="text-xs text-muted w-8 text-right">{{ Math.round(thumbZoom * 100) }}%</span>
            </div>
            <button v-if="selectedFlow" class="flex items-center gap-1.5 rounded-lg bg-soft px-3 py-1.5 text-xs font-medium text-ink hover:bg-canvas transition" @click="addRow(selectedFlowIndex)"><Plus class="h-3.5 w-3.5" />新增空行</button>
          </div>
        </div>
        <div class="flex-1 overflow-y-auto p-6" @dragover.prevent @drop="onCanvasDrop">
          <div class="flex flex-wrap gap-4 content-start min-h-full">
            <template v-if="selectedRow.length > 0">
              <div
                v-for="(node, cardIdx) in selectedRow"
                :key="`${node.screenId}-${cardIdx}`"
                class="group relative flex flex-col items-center gap-2 transition-all duration-150"
                :style="{ width: `${thumbCardWidth(nodePlatform(node))}px` }"
                :class="{ 'opacity-40 scale-[0.96]': draggingCardIndex === cardIdx }"
                draggable="true"
                @dragstart="startDrag($event, { type: 'sort', fromIndex: cardIdx })"
                @dragend="resetDragState"
                @dragover.prevent="onDragOver($event, cardIdx)"
                @drop="onDrop($event, cardIdx)"
              >
                <div v-if="insertLineIndex === cardIdx" class="flow-insert-line -left-2" />
                <div v-if="cardIdx === selectedRow.length - 1 && insertLineIndex === selectedRow.length" class="flow-insert-line -right-2" />
                <div class="relative cursor-grab active:cursor-grabbing">
                  <FlowThumb :screen="asNodeDisplayScreen(node)" :zoom="thumbZoom" />
                  <button class="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-danger text-white shadow-sm transition hover:scale-110" @click="selectedRow.splice(cardIdx, 1)"><X class="h-3 w-3" /></button>
                </div>
                <div class="flex items-center justify-center gap-1 max-w-full">
                  <span class="platform-badge is-small" :class="nodePlatform(node) === 'pc' ? 'is-pc' : 'is-mobile'">{{ nodePlatform(node) === 'pc' ? 'P' : 'M' }}</span>
                  <span class="text-center text-[11px] text-ink leading-tight truncate">{{ getScreen(node.screenId)?.title ?? node.screenId }}</span>
                </div>
                <span class="text-center text-[10px] text-muted">{{ getScreen(node.screenId)?.code ?? '' }}<template v-if="node.stateId"> · {{ asNodeDisplayScreen(node).stateLabel }}</template></span>
              </div>
            </template>
            <div v-else class="flex flex-col items-center justify-center w-full h-48 text-muted relative">
              <div v-if="dragFrom" class="absolute inset-x-6 top-0 h-[3px] rounded-full bg-ocean pointer-events-none z-20 flow-insert-glow" />
              <div class="h-16 w-16 rounded-full border-2 border-dashed border-line flex items-center justify-center mb-3"><Plus class="h-6 w-6" /></div>
              <p class="text-sm">从右侧拖拽页面到此处</p>
            </div>
          </div>
        </div>
      </section>

      <aside class="min-w-[200px] border-l border-line bg-panel flex flex-col overflow-hidden">
        <div class="p-4 border-b border-line">
          <h3 class="text-sm font-semibold text-ink">状态库</h3>
          <p class="text-xs text-muted mt-1">拖拽页面状态到中间画布</p>
        </div>
        <div class="flex-1 overflow-y-auto p-3 space-y-4">
          <div v-for="section in paletteSections" :key="section.platform">
            <p class="mb-2 text-xs font-semibold text-muted">{{ section.title }}</p>
            <div class="grid grid-cols-2 gap-3">
              <div
                v-for="item in section.items"
                :key="item.key"
                class="group flex flex-col gap-1 p-2 rounded-xl border border-line bg-soft hover:border-ocean hover:shadow-sm transition cursor-grab active:cursor-grabbing"
                :class="{ 'opacity-40 ring-2 ring-ocean/40': draggingPaletteId === item.key }"
                draggable="true"
                @dragstart="startDrag($event, { type: 'palette', screenId: item.screen.id, stateId: item.stateId }, item.key)"
                @dragend="resetDragState"
              >
                <FlowThumb :screen="asPaletteDisplayScreen(item)" :zoom="section.zoom" />
                <div class="flex items-center gap-1 px-0.5">
                  <span class="platform-badge is-small" :class="section.platform === 'pc' ? 'is-pc' : 'is-mobile'">{{ section.platform === 'pc' ? 'P' : 'M' }}</span>
                  <span class="text-[10px] font-mono text-muted">{{ item.screen.code }}</span>
                  <span class="text-[10px] text-ink leading-tight truncate">{{ item.screen.title }}</span>
                </div>
                <span v-if="item.stateLabel" class="px-0.5 text-[10px] leading-tight text-ocean truncate">{{ item.stateLabel }}</span>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.flow-insert-line { position: absolute; top: 50%; transform: translateY(-50%); height: 72%; width: 3px; border-radius: 9999px; background: rgb(var(--color-ocean)); pointer-events: none; z-index: 20; box-shadow: 0 0 10px rgb(var(--color-ocean)), 0 0 4px rgb(var(--color-ocean)); }
.flow-insert-glow { box-shadow: 0 0 10px rgb(var(--color-ocean)), 0 0 4px rgb(var(--color-ocean)); }
.toast-enter-active, .toast-leave-active { transition: all 0.25s ease; }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translateX(-50%) translateY(-6px); }
</style>
