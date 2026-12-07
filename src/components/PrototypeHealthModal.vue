<script setup lang="ts">
import { computed, ref } from 'vue'
import type { AnnotationManifest, MainFlow, PrototypePageDescription, PrototypeStateOption, ScreenMeta } from '../types/prototype'

const props = defineProps<{
  screens: ScreenMeta[]
  mainFlows: MainFlow[]
  pageDescriptions: PrototypePageDescription[]
  pageDescriptionManifest: AnnotationManifest | null
  annotationRemoteReady: boolean
  getPrototypeStateOptions: (screenId: string) => PrototypeStateOption[]
  annotationCountByScreen: (screenId: string) => number
}>()

const emit = defineEmits<{ close: [] }>()
const tab = ref<'overview' | 'matrix'>('overview')
const scopeId = (screenId: string, stateId?: string) => (stateId ? `${screenId}__${stateId}` : screenId)

const flowNodes = computed(() =>
  props.mainFlows.flatMap((flow) =>
    flow.rows.flatMap((row, rowIndex) =>
      row.filter((n) => n.screenId).map((n, nodeIndex) => ({ flowTitle: flow.title, rowIndex, nodeIndex, screenId: n.screenId, stateId: n.stateId })),
    ),
  ),
)

const pageDescriptionScopeIds = computed(() => {
  const ids = new Set(props.pageDescriptions.map((item) => scopeId(item.screenId, item.stateId)))
  if (props.annotationRemoteReady && props.pageDescriptionManifest?.scopes) {
    Object.entries(props.pageDescriptionManifest.scopes).forEach(([id, meta]) => {
      if ((meta?.count ?? 0) > 0) ids.add(id)
    })
  }
  return ids
})

const matrixRows = computed(() =>
  props.screens.map((screen) => {
    const stateOptions = props.getPrototypeStateOptions(screen.id)
    const scopes = stateOptions.length
      ? stateOptions.map((s) => ({ id: scopeId(screen.id, s.id), label: s.label }))
      : [{ id: scopeId(screen.id), label: '默认' }]
    const describedCount = scopes.filter((s) => pageDescriptionScopeIds.value.has(s.id)).length
    const flowCount = flowNodes.value.filter((n) => n.screenId === screen.id).length
    return {
      ...screen,
      stateCount: scopes.length,
      flowCount,
      inFlow: flowCount > 0,
      describedCount,
      descriptionRatio: `${describedCount}/${scopes.length}`,
      annotationCount: props.annotationCountByScreen(screen.id),
      missingDescriptions: scopes.filter((s) => !pageDescriptionScopeIds.value.has(s.id)).map((s) => s.label),
    }
  }),
)

const invalidFlowNodes = computed(() =>
  flowNodes.value.filter((node) => {
    const screen = props.screens.find((item) => item.id === node.screenId)
    if (!screen) return true
    return Boolean(node.stateId && !props.getPrototypeStateOptions(screen.id).some((state) => state.id === node.stateId))
  }),
)

const stats = computed(() => {
  const totalStates = matrixRows.value.reduce((sum, row) => sum + row.stateCount, 0)
  const describedScopes = matrixRows.value.reduce((sum, row) => sum + row.describedCount, 0)
  const annotationTotal = matrixRows.value.reduce((sum, row) => sum + row.annotationCount, 0)
  const sourceDetail = !props.annotationRemoteReady ? '本地兜底数据' : props.pageDescriptionManifest?.scopes ? '云端 manifest' : '云端 manifest 未加载'
  return [
    { label: '页面', value: props.screens.length, detail: '已注册屏幕' },
    { label: '状态', value: totalStates, detail: '页面/状态 scope' },
    { label: '流程', value: props.mainFlows.length, detail: `${flowNodes.value.length} 个节点` },
    { label: '页面描述', value: `${describedScopes}/${totalStates}`, detail: sourceDetail },
    { label: '注释', value: annotationTotal, detail: props.annotationRemoteReady ? '当前已加载云端数据' : '当前本地数据' },
  ]
})

const issues = computed(() => {
  const list: Array<{ tone: 'danger' | 'warning' | 'success'; title: string; detail: string }> = []
  if (invalidFlowNodes.value.length) {
    list.push({ tone: 'danger', title: '存在无效流程节点', detail: invalidFlowNodes.value.map((n) => `${n.flowTitle} / ${n.screenId}${n.stateId ? ` / ${n.stateId}` : ''}`).join('；') })
  }
  const missingDesc = matrixRows.value.filter((r) => r.describedCount < r.stateCount)
  if (missingDesc.length) {
    list.push({ tone: 'warning', title: '存在缺失页面描述的状态', detail: missingDesc.map((r) => `${r.code} ${r.title}：${r.descriptionRatio}`).join('；') })
  }
  const missingFlow = matrixRows.value.filter((r) => !r.inFlow)
  if (missingFlow.length) {
    list.push({ tone: 'warning', title: '存在未进入流程图的页面', detail: missingFlow.map((r) => `${r.code} ${r.title}`).join('；') })
  }
  list.push({
    tone: 'success',
    title: props.annotationRemoteReady ? '健康面板使用云端 manifest 统计页面描述' : '健康面板当前使用本地兜底结果',
    detail: props.annotationRemoteReady
      ? '页面描述覆盖率来自 page-descriptions/manifest.json；注释数量来自注释 manifest；全量云端文件校验请运行 pnpm validate:remote。'
      : '当前未启用云端协作配置；pnpm validate 只检查本地兜底资料，pnpm validate:remote 才会主动读取 Gitee。',
  })
  return list
})
</script>

<template>
  <div class="prototype-health-backdrop" @click.self="emit('close')">
    <section class="prototype-health-panel" role="dialog" aria-modal="true" aria-label="原型健康检查">
      <div class="prototype-health-head">
        <div>
          <p>原型健康检查</p>
          <span>页面描述覆盖率优先读取云端 manifest；云端文件全量检查请运行 pnpm validate:remote</span>
        </div>
        <button type="button" aria-label="关闭健康检查" @click="emit('close')">×</button>
      </div>
      <div class="prototype-health-tabs">
        <button type="button" :class="{ active: tab === 'overview' }" @click="tab = 'overview'">总览</button>
        <button type="button" :class="{ active: tab === 'matrix' }" @click="tab = 'matrix'">页面/状态矩阵</button>
      </div>
      <template v-if="tab === 'overview'">
        <div class="prototype-health-stat-grid">
          <section v-for="stat in stats" :key="stat.label">
            <span>{{ stat.label }}</span><strong>{{ stat.value }}</strong><small>{{ stat.detail }}</small>
          </section>
        </div>
        <div class="prototype-health-section">
          <div class="prototype-health-section-head">
            <p>问题清单</p>
            <span>{{ issues.filter((issue) => issue.tone !== 'success').length }} 个待关注项</span>
          </div>
          <div class="prototype-health-issues">
            <section v-for="issue in issues" :key="issue.title" :class="`is-${issue.tone}`">
              <b>{{ issue.title }}</b><p>{{ issue.detail }}</p>
            </section>
          </div>
        </div>
      </template>
      <div v-else class="prototype-health-section prototype-health-matrix-section">
        <div class="prototype-health-section-head"><p>页面/状态矩阵</p><span>按页面聚合状态、流程覆盖、描述覆盖和注释数量</span></div>
        <div class="prototype-health-table-wrap">
          <table class="prototype-health-table">
            <thead><tr><th>编号</th><th>页面</th><th>状态</th><th>流程</th><th>描述</th><th>注释</th><th>缺失描述</th></tr></thead>
            <tbody>
              <tr v-for="row in matrixRows" :key="row.id" :class="{ 'has-gap': row.describedCount < row.stateCount || !row.inFlow }">
                <td>{{ row.code }}</td>
                <td><b>{{ row.title }}</b><small>{{ row.id }}</small></td>
                <td>{{ row.stateCount }}</td>
                <td>{{ row.inFlow ? `${row.flowCount} 个节点` : '未覆盖' }}</td>
                <td>{{ row.descriptionRatio }}</td>
                <td>{{ row.annotationCount }}</td>
                <td>{{ row.missingDescriptions.length ? row.missingDescriptions.join('、') : '完整' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  </div>
</template>
