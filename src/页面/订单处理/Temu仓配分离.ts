import type { 全渠道订单, 履约单摘要 } from '../全渠道订单/类型'
import type { 面单渠道 } from '../仓配管理/面单渠道目录'

export type Temu物流动作 = '申请面单' | '查询购单' | '取面单' | '重新下单' | '作废'
export type Temu购单回放 = '平台先显示已发货' | '正常购单' | '购单超时' | '超时后确认未生效' | '首次取件失败'
export const Temu物流作废原因上限 = 2000

export interface Temu履约绑定 {
  shopId: string
  siteCode: string
  serviceId: string
  serviceName: string
  warehouseId: string
  channelType?: 面单渠道['type']
}

export interface Temu演示包裹 {
  siteCode: string
  weightKg: number
  lengthCm: number
  widthCm: number
  heightCm: number
  /** 本地回执样例的来源条件，作业页面仅读取业务进度。 */
  result?: Temu购单回放
}

export interface 本地面单 { ref: string; uri: string; format: 'SVG' | 'PDF' | 'PNG' | 'JPG' }
export interface 人工面单资料 { trackingNumber: string; label: 本地面单 }

export function 校验人工面单资料(资料?: 人工面单资料): string {
  if (!资料?.trackingNumber.trim() || 资料.trackingNumber.trim().length > 128) return '请输入正确的跟踪号（最多 128 个字符）'
  const 面单 = 资料.label
  const MIME = { PDF: 'application/pdf', PNG: 'image/png', JPG: 'image/jpeg' } as const
  if (!面单 || 面单.format === 'SVG' || !面单.uri.startsWith(`data:${MIME[面单.format]};base64,`) || 面单.uri.length > 7_000_000) return '请上传 5 MB 以内的 PDF、PNG 或 JPG 面单'
  return ''
}

export interface Temu物流单 {
  no: string
  status: '待下单' | '下单中' | '下单成功' | '下单失败' | '已作废'
  phase: '待下单' | '待查询' | '待取面单' | '可推仓' | '待核查' | '已确认未生效' | '已作废'
  createdAt: string
  updatedAt: string
  binding: Temu履约绑定
  serviceOptions?: Temu履约绑定[]
  requestRef?: string
  packageSn?: string
  platformShippedForPackage?: string
  trackingNumber?: string
  label?: 本地面单
  reason?: string
  replay?: Temu购单回放
  automaticPending?: boolean
  request?: { source: string; channelId: string }
  events: Array<{ time: string; action: string; result: string; reason: string; requestRef?: string }>
}

export function Temu物流动作名称(动作: string): string {
  switch (动作) {
    case '申请面单':
    case '重新下单': return '物流下单'
    case '查询购单': return '同步下单结果'
    case '取面单': return '获取面单'
    default: return 动作
  }
}

export interface Temu推仓面单 {
  logisticsOrderNo: string
  packageSn: string
  trackingNumber: string
  label: 本地面单
}

export function Temu请求来源(订单: 全渠道订单, 履约: 履约单摘要) {
  const 包裹 = 订单.temuShippingDemo
  const 箱规 = 包裹 && [包裹.siteCode, 包裹.weightKg, 包裹.lengthCm, 包裹.widthCm, 包裹.heightCm]
  return JSON.stringify([订单.storeId, 订单.platformOrderNo, 箱规, 订单.address, 履约.route,
    履约.items, 履约.plannedQuantity, 订单.items.map(行 => [行.externalLineId, 行.fulfillableQuantity, 行.systemSku])])
}

export function 当前Temu推仓面单(订单: 全渠道订单, 履约: 履约单摘要): Temu推仓面单 | undefined {
  const 单 = 履约.temuLogistics
  if (订单.platformCode !== 'Temu' || 订单.storeId !== 单?.binding.shopId || !履约.isActive || 单.phase !== '可推仓' || 单.status !== '下单成功' ||
    单.request?.source !== Temu请求来源(订单, 履约) || !单.packageSn || !单.trackingNumber || !单.label) return undefined
  return { logisticsOrderNo: 单.no, packageSn: 单.packageSn, trackingNumber: 单.trackingNumber, label: { ...单.label } }
}

/** 唯一已认领的同包记录才允许为该履约解释平台已发货。 */
export function Temu本包平台已发货(订单: 全渠道订单, 履约: 履约单摘要): boolean {
  const 单 = 履约.temuLogistics
  return Boolean(订单.platformCode === 'Temu' && 订单.platformOrderStatus === '4' && 履约.isActive && 单?.packageSn &&
    单.platformShippedForPackage === 单.packageSn && 单.request?.source === Temu请求来源(订单, 履约))
}

export function Temu原购单尚有效(订单: 全渠道订单): boolean {
  return 订单.fulfillmentOrders.some(项 => 项.temuLogistics?.requestRef && 项.temuLogistics.status !== '已作废')
}

export function 关闭未提交Temu物流单(履约: 履约单摘要, 时间: string) {
  const 单 = 履约.temuLogistics
  if (单?.status !== '待下单' || 单.requestRef) return
  单.status = '已作废'; 单.phase = '已作废'; 单.updatedAt = 时间
  单.events.push({ time: 时间, action: '终止履约', result: '已作废', reason: '本单尚未向 Temu 提交申请' })
}

export function 生成Temu模拟面单(包号: string, 跟踪号: string, 渠道类型: 面单渠道['type'] = '平台物流'): 本地面单 {
  const 转义 = (值: string) => 值.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 440 245" width="440" height="245">
  <rect width="440" height="245" rx="8" fill="#f8fafc"/><rect x="12" y="12" width="416" height="221" rx="5" fill="white" stroke="#263449"/>
  <text x="32" y="56" font-family="sans-serif" font-size="20" font-weight="bold" fill="#263449">${渠道类型 === 'API 对接物流' ? 'API 物流' : 'Temu'} 模拟面单</text>
  <path d="M32 72h376" stroke="#cbd5e1"/>
  <text x="32" y="105" font-family="sans-serif" font-size="13" fill="#475569">包裹号</text>
  <text x="32" y="127" font-family="monospace" font-size="14">${转义(包号)}</text>
  <text x="32" y="157" font-family="sans-serif" font-size="13" fill="#475569">跟踪号</text>
  <text x="32" y="179" font-family="monospace" font-size="14">${转义(跟踪号)}</text>
  <text x="32" y="214" font-family="sans-serif" font-size="13" font-weight="bold" fill="#ae4b19">仅供原型评审 · 无法交运</text></svg>`
  return { ref: `${包号}.svg`, uri: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, format: 'SVG' }
}
