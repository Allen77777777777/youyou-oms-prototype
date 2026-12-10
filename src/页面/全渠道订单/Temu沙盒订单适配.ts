import { 格式化北京时间 } from '../订单处理/时间展示工具'
import type { 全渠道订单, 履约模式, 订单商品行 } from './类型'

type 来源标识 = string | number

interface 沙盒子单 {
  orderSn: string
  orderStatus?: 来源标识
  fulfillmentType?: string
  orderPaymentType?: string
  skuId?: 来源标识
  productList?: { productSkuId?: 来源标识 }[]
  goodsId?: 来源标识
  goodsName?: string
  spec?: string
  thumbUrl?: string
  originalOrderQuantity?: number
  canceledQuantityBeforeShipment?: number
  quantity?: number
}

interface 沙盒父单 {
  parentOrderSn: string
  parentOrderStatus?: 来源标识
  parentOrderTime?: number
  expectShipLatestTime?: number
  updateTime?: number
  orderPaymentType?: string
  parentOrderLabel?: { name: string; value: number }[]
  regionName1?: string
}

interface 沙盒订单回复 {
  parentOrderMap: 沙盒父单
  orderList: 沙盒子单[]
}

interface 沙盒店铺 {
  siteCode: string
  mallId: 来源标识
  mallType: number
  orders: 沙盒订单回复[]
}

export interface Temu沙盒快照 {
  syncedAt: string
  shops: 沙盒店铺[]
}

const 空金额 = { value: '', currency: '' }
const 沙盒目的国代码: Record<string, string> = { 'United States': 'US', Germany: 'DE', France: 'FR', Japan: 'JP' }
const 本土半托管 = 100
const 跨境半托管 = 1

function 标识(值?: 来源标识): string | undefined {
  if (typeof 值 === 'number') return Number.isSafeInteger(值) ? String(值) : undefined
  return 值?.trim() || undefined
}

function 北京时间(来源?: string) {
  return 来源 ? `${格式化北京时间(来源)} UTC+8` : undefined
}

function 来源时间(秒?: number) {
  return typeof 秒 === 'number' && Number.isSafeInteger(秒) && 秒 > 0 && 秒 <= 8_640_000_000_000
    ? 北京时间(new Date(秒 * 1000).toISOString()) : undefined
}

function 合法数量(值?: number): 值 is number {
  return typeof 值 === 'number' && Number.isSafeInteger(值) && 值 >= 0
}

function 来源履约模式(履约类型?: string): 履约模式 | undefined {
  if (履约类型 === 'fulfillBySeller') return '自配送'
  if (履约类型 === 'fulfillByCooperativeWarehouse') return '平台履约'
  return undefined
}

function 订单准入(父单: 沙盒父单, 卖家子单: 沙盒子单[], 店型: number): Pick<全渠道订单, 'processingStatus' | 'admissionReason' | 'blockReason' | 'noShipmentReason'> {
  if (!卖家子单.length) return { admissionReason: '尚无已确认的卖家自发货商品行' }
  const 状态 = 标识(父单.parentOrderStatus)
  if (状态 === '1') return { admissionReason: '平台待确认，等待订单状态更新' }
  if (状态 === '3') return { processingStatus: '不发货', noShipmentReason: '首次同步时平台已取消' }
  if (状态 === '4' || 状态 === '5') return { processingStatus: '不发货', noShipmentReason: '首次同步时订单已在系统外履约' }
  if (状态 === '2') {
    const 待决 = new Set((父单.parentOrderLabel ?? []).filter(标签 => 标签.value === 1).map(标签 => 标签.name))
    const 原因 = [待决.has('pending_buyer_cancellation') && '买家取消申请处理中', 待决.has('pending_buyer_address_change') && '买家改址申请处理中'].filter(Boolean)
    if (原因.length) return { processingStatus: '异常', blockReason: 原因.join('、') }
  }
  if (状态 !== '2' && !(店型 === 本土半托管 && (状态 === '41' || 状态 === '51'))) return { admissionReason: '平台状态待核实' }
  if (父单.orderPaymentType !== 'PPD' || 卖家子单.some(行 => 行.orderPaymentType && 行.orderPaymentType !== 'PPD')) {
    return { admissionReason: '订单付款方式待核实' }
  }
  return { processingStatus: '待审核', admissionReason: 状态 === '2' ? '卖家自发货订单待审核' : '平台部分履约，审核时须核对剩余应发范围' }
}

function 转换子单(子单: 沙盒子单, 父单: 沙盒父单, 店铺: 沙盒店铺): 订单商品行 | undefined {
  if (!子单.orderSn || !合法数量(子单.originalOrderQuantity)) return undefined
  const 履约模式 = 来源履约模式(子单.fulfillmentType)
  const 子单状态 = 标识(子单.orderStatus)
  // 本土平台 SKU 始终显示销售 SKU 原值；独立核实店铺和销售站点后才能查系统 SKU。
  const 平台SKU = 店铺.mallType === 本土半托管 ? 标识(子单.skuId)
    : 店铺.mallType === 跨境半托管 && 子单.productList?.length === 1 ? 标识(子单.productList[0]?.productSkuId) : undefined
  const 待发数量 = 子单.quantity
  const 发货前取消数量 = 子单.canceledQuantityBeforeShipment
  const 有效待发量 = 履约模式 === '自配送' && 标识(父单.parentOrderStatus) === '2' && 子单状态 === '2' && 合法数量(待发数量)
    && 待发数量 <= 子单.originalOrderQuantity
    && (发货前取消数量 === undefined || 合法数量(发货前取消数量) && 子单.originalOrderQuantity - 发货前取消数量 === 待发数量)
  return {
    externalLineId: 子单.orderSn,
    platformItemId: 标识(子单.goodsId),
    platformSku: 平台SKU,
    platformVariant: 子单.spec,
    platformItemTitle: 子单.goodsName,
    itemImageUrl: 子单.thumbUrl || undefined,
    platformLineStatusRaw: 子单状态,
    fulfillmentMode: 履约模式,
    orderedQuantity: 子单.originalOrderQuantity,
    fulfillableQuantity: 有效待发量 ? 待发数量 : undefined,
    skuResolutionStatus: '待解析',
    currencyCode: '',
    unitPrice: { ...空金额 },
    itemTotal: { ...空金额 },
  }
}

export function 生成Temu沙盒订单(快照: Temu沙盒快照): 全渠道订单[] {
  const 同步时间 = 北京时间(快照.syncedAt)!
  const 订单列表 = new Map<string, 全渠道订单>()
  for (const 店铺 of 快照.shops) {
    const 店铺ID = 标识(店铺.mallId)
    if (!店铺ID) continue
    for (const { parentOrderMap: 父单, orderList: 子单 } of 店铺.orders) {
      const 下单时间 = 来源时间(父单.parentOrderTime)
      const 商品行 = 子单.map(行 => 转换子单(行, 父单, 店铺))
      if (!父单.parentOrderSn || !下单时间 || !商品行.length || 商品行.some(行 => !行) || new Set(子单.map(行 => 行.orderSn)).size !== 子单.length) continue
      const 商品 = 商品行.filter((行): 行 is 订单商品行 => Boolean(行))
      const 卖家子单 = 子单.filter(行 => 来源履约模式(行.fulfillmentType) === '自配送')
      const 有平台子单 = 商品.some(行 => 行.fulfillmentMode === '平台履约')
      const 履约模式 = 卖家子单.length ? (有平台子单 ? '混合履约' : '自配送') : 有平台子单 ? '平台履约' : undefined
      const 系统单号 = `OMS-TM-SB-${店铺ID}-${父单.parentOrderSn.replace(/^PO-/, '')}`
      if (订单列表.has(系统单号)) continue
      const 最晚发货 = 来源时间(父单.expectShipLatestTime)
      订单列表.set(系统单号, {
        systemOrderNo: 系统单号,
        prototypeSource: 'temuSandbox',
        platformCode: 'Temu',
        storeId: `temu-sandbox-${店铺ID}`,
        storeName: `Temu ${店铺.siteCode} 沙盒店`,
        platformOrderNo: 父单.parentOrderSn,
        platformOrderStatus: 标识(父单.parentOrderStatus) === '0' ? undefined : 标识(父单.parentOrderStatus),
        orderType: '线上订单',
        fulfillmentMode: 履约模式,
        ...(履约模式 === '平台履约' ? {} : 订单准入(父单, 卖家子单, 店铺.mallType)),
        orderedAt: 下单时间,
        shipByAt: 最晚发货,
        shipByLabel: 最晚发货?.slice(5, 16) ?? '—',
        urgency: 最晚发货 ? '正常' : '无时限',
        platformUpdatedAt: 来源时间(父单.updateTime),
        createdAt: 同步时间,
        lastSyncedAt: 同步时间,
        tags: [],
        address: { fullName: '', addressLine1: '', countryCode: 沙盒目的国代码[父单.regionName1 ?? ''] ?? '' },
        amount: { orderAmount: { ...空金额 } },
        items: 商品,
        fulfillmentOrders: [],
        reviews: [],
        sync: { status: '已同步', normalizationStatus: '已标准化', latestAttempt: 同步时间, lastSuccess: 同步时间, message: '订单快照已读取' },
        operationLogs: [],
      })
    }
  }
  return [...订单列表.values()]
}
