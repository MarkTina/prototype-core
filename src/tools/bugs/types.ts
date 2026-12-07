export type BugType = '功能异常' | 'UI/文案' | '流程阻塞' | '数据/报告' | '设备/蓝牙' | '性能/稳定性' | '兼容性' | '其他'
export type BugSeverity = 'P0' | 'P1' | 'P2' | 'P3' | 'P4'
export type BugSourceSide = '安卓侧' | 'iOS 侧' | '安卓+iOS' | '后端' | '硬件设计' | '嵌入式' | 'web 端' | '桌面端' | '小程序端'
export type BugOwnerRole = '后端开发' | 'iOS 开发' | '安卓开发' | '产品经理' | '算法开发' | '硬件嵌入式开发' | 'UI设计' | '前端开发' | 'python/桌面开发'
export type BugStatus = '待处理' | '已确认' | '修复中' | '待部署' | '已修复' | '已验证' | '暂不处理' | '无需处理'

export interface ProductBugHistoryEntry {
  id: string
  fromStatus: BugStatus
  toStatus: BugStatus
  operatorName: string
  fixerName?: string
  note?: string
  attachments?: ProductBugAttachment[]
  createdAt: string
}

export interface ProductBugAttachment {
  id: string
  name: string
  objectKey: string
  url: string
  mimeType: string
  size: number
  originalSize: number
  uploaderName: string
  createdAt: string
}

export interface ProductBug {
  uid?: string
  id: string
  revision?: number
  title: string
  type: BugType
  severity: BugSeverity
  sourceSide: BugSourceSide
  sourceSideVersion?: string
  ownerRole: BugOwnerRole
  ownerRoles: BugOwnerRole[]
  status: BugStatus
  description: string
  reporterName: string
  fixerName?: string
  createdAt: string
  updatedAt: string
  attachments?: ProductBugAttachment[]
  history: ProductBugHistoryEntry[]
}
