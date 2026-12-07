import type { PrototypePageDescription } from '../types/prototype'

export type PageDescriptionTextKey =
  | 'purpose'
  | 'structure'
  | 'features'
  | 'flowPosition'
  | 'interactionRules'
  | 'stateCriteria'
  | 'edgeCases'
  | 'acceptanceCriteria'
  | 'developmentNotes'

export interface PageDescriptionFieldMeta {
  key: PageDescriptionTextKey
  label: string
  placeholder: string
  emptyText: string
}

export const PAGE_DESC_FIELDS: readonly PageDescriptionFieldMeta[] = [
  { key: 'purpose', label: '页面目的', placeholder: '说明这个页面解决什么问题，供谁在什么场景下使用。', emptyText: '当前页面暂无页面目的描述。' },
  { key: 'structure', label: '页面结构', placeholder: '按区域列出页面包含哪些模块、组件和信息层级。', emptyText: '当前页面暂无页面结构描述。' },
  { key: 'features', label: '核心功能', placeholder: '列出页面内的主要操作、展示逻辑、数据来源和状态切换。', emptyText: '当前页面暂无核心功能描述。' },
  { key: 'flowPosition', label: '流程位置', placeholder: '说明页面在业务流程中的位置及前后关系。', emptyText: '当前页面暂无流程位置描述。' },
  { key: 'interactionRules', label: '交互规则', placeholder: '说明用户操作后的页面跳转、状态变化、按钮行为和不可直接跳过的流程。', emptyText: '当前页面暂无交互规则。' },
  { key: 'stateCriteria', label: '状态判断依据', placeholder: '用中文业务语义说明页面展示依赖哪些状态，不写接口字段名。', emptyText: '当前页面暂无状态判断依据。' },
  { key: 'edgeCases', label: '异常与边界', placeholder: '说明空态、失败态、权限、断连、重复点击、数据不足等边界。', emptyText: '当前页面暂无异常与边界。' },
  { key: 'acceptanceCriteria', label: '开发验收', placeholder: '说明开发完成后如何判断页面、状态、流程和指标语义实现正确。', emptyText: '当前页面暂无开发验收。' },
  { key: 'developmentNotes', label: '补充说明', placeholder: '补充给开发、测试或产品评审看的上下文、埋点要求或异常边界。', emptyText: '当前页面暂无补充说明。' },
]

export type PageDescriptionEditorValue = Record<PageDescriptionTextKey, string> & {
  highlighted: boolean
  highlightColor: string
}

export function pickPageDescriptionTexts(source?: Partial<Record<PageDescriptionTextKey, unknown>> | null): Record<PageDescriptionTextKey, string> {
  const result = {} as Record<PageDescriptionTextKey, string>
  for (const field of PAGE_DESC_FIELDS) {
    result[field.key] = String(source?.[field.key] ?? '')
  }
  return result
}

export function createPageDescriptionEditorValue(current?: PrototypePageDescription | null): PageDescriptionEditorValue {
  return {
    highlighted: current?.highlighted ?? false,
    highlightColor: current?.highlightColor ?? '#ef4444',
    ...pickPageDescriptionTexts(current),
  }
}
