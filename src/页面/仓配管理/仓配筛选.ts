import { 命中多选, 命中字段搜索, 校验字段搜索, 命中时间范围, 校验时间范围, 排序列表, 读取排序时刻 } from '@/组件/筛选/筛选工具'
import type { 仓配单据 } from './仓配模型'

export const 仓配搜索字段 = [
  { value: 'no', label: '业务单号' }, { value: 'fulfillment', label: '履约单号' },
  { value: 'order', label: '系统订单号' }, { value: 'externalNo', label: '外部单号' },
  { value: 'tracking', label: '跟踪号' }, { value: 'sku', label: '系统 SKU' },
  { value: 'platformOrderNo', label: '平台订单号' }, { value: 'packageSn', label: 'Temu 包裹号' },
] as const
export interface 仓配筛选条件 {
  keyword: string; searchType: string; searchMatch: 'contains' | 'exact'
  provider: string[]; review: string[]; dates: null | string[]
}
export function 默认仓配筛选(): 仓配筛选条件 { return { keyword: '', searchType: 'no', searchMatch: 'contains', provider: [], review: [], dates: null } }
export function 校验仓配筛选(筛选: 仓配筛选条件) { return 校验字段搜索(筛选.keyword, 筛选.searchMatch, 'identifier') || 校验时间范围(筛选.dates) }
function 命中处理进度(单: 仓配单据, 进度: string) {
  switch (进度) {
    case '待核查': return 单.awaitingCheck
    case '已确认未生效': return 单.platformLogistics?.progress === '已确认未生效'
    case '待取面单': return 单.platformLogistics?.progress === '待取面单'
    case '待推仓': return 单.platformLogistics?.progress === '可推仓' && !单.platformLogistics.outbound
    case '明确失败': return ['下单失败', '出库异常'].includes(单.status) && !单.awaitingCheck
    case '执行中': return ['下单中', '取消中', '待出库'].includes(单.status)
    default: return false
  }
}
export function 命中仓配筛选(单: 仓配单据, 筛选: 仓配筛选条件): boolean {
  const 字段 = 仓配搜索字段.find(项 => 项.value === 筛选.searchType)?.value ?? 'no'
  const value = 字段 === 'packageSn' || 字段 === 'platformOrderNo' ? 单.platformLogistics?.[字段] ?? '' : 单[字段]
  return 命中字段搜索(value, 筛选.keyword, 筛选.searchMatch)
    && 命中多选(筛选.provider, 单.provider)
    && (!筛选.review.length || 筛选.review.some(项 => 命中处理进度(单, 项)))
    && 命中时间范围(单.createdAt, 筛选.dates, true)
}
export function 排序仓配单据<T extends 仓配单据>(单据: T[], 排序: { field: string; direction: 'asc' | 'desc' }) {
  if (!排序.field) return 单据
  return 排序列表(单据, 单 => 读取排序时刻(排序.field === 'updatedAt' ? 单.updatedAt : 单.createdAt, true), 排序.direction, 单 => 单.id)
}
