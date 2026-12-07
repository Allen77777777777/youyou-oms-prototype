import { resolveDisputeOrderIdentity } from '../eBay纠纷/订单身份'
import { disputeRecords } from '../eBay纠纷/记录会话'
import type { DisputeRecord } from '../eBay纠纷/类型'
import { 共享订单 } from '../订单处理/演示会话'
import type { 全渠道订单 } from '../全渠道订单/类型'

export type AfterSaleSourceKind = 'RETURN' | 'INR_REQUEST' | 'BUYER_MESSAGE'
export type MailOrderSelection = 'current' | 'history'
export interface AfterSaleOrigin {
  shopId: string
  orderNo: string
  returnId: string
  sourceKind?: AfterSaleSourceKind
  sourceId?: string
  conversationId?: string
  mailOrderId?: string
  mailOrderSelection?: MailOrderSelection
  mailBuyerKey?: string
  buyerId?: string
}
export type InquiryAfterSaleOrigin = Pick<AfterSaleOrigin, 'shopId' | 'orderNo'> & { sourceId: string }
export type MailSourceBuyer = Pick<AfterSaleOrigin, 'conversationId' | 'buyerId' | 'mailBuyerKey'>

export function sameMailSourceBuyer(left: MailSourceBuyer, right: MailSourceBuyer): boolean {
  return Boolean(left.conversationId && left.buyerId && left.conversationId === right.conversationId && left.buyerId === right.buyerId &&
    (!left.mailBuyerKey || !right.mailBuyerKey || left.mailBuyerKey === right.mailBuyerKey))
}

export function afterSaleSourceKind(record: Pick<AfterSaleOrigin, 'sourceKind'>): AfterSaleSourceKind {
  return record.sourceKind ?? 'RETURN'
}

export function afterSaleSourceId(record: Pick<AfterSaleOrigin, 'sourceKind' | 'sourceId' | 'returnId'>): string {
  return afterSaleSourceKind(record) === 'RETURN' ? record.returnId : record.sourceId ?? ''
}

export function resolveInquiryAfterSaleSource(
  origin: Pick<AfterSaleOrigin, 'shopId' | 'orderNo' | 'sourceId'> & Partial<Pick<AfterSaleOrigin, 'sourceKind' | 'returnId'>>,
): { row?: DisputeRecord; issue: string } {
  if ((origin.sourceKind && origin.sourceKind !== 'INR_REQUEST') || origin.returnId) return { issue: '售后单的来源类型或编号冲突，请先核实' }
  if (![origin.shopId, origin.sourceId, origin.orderNo].every(value => value?.trim())) return { issue: '来源店铺、未收到货请求编号或原订单缺失' }
  const matches = disputeRecords.value.filter(row => row.kind === 'INR_REQUEST' && row.shopId === origin.shopId && row.id === origin.sourceId)
  if (!matches.length) return { issue: '未找到关联的未收到货请求' }
  if (matches.length !== 1) return { issue: '来源未收到货请求存在重复记录，请先核实' }
  const row = matches[0]!
  if (row.orderId !== origin.orderNo || !row.inquiry) return { issue: '来源请求与售后单的原订单或对象类型不一致，请先核实' }
  return { row, issue: '' }
}

export interface AfterSaleSourceLine { lineId: string; sku: string; title: string; maxQuantity: number }

export function resolveInquiryAfterSaleContext(row: DisputeRecord, orders: readonly 全渠道订单[] = 共享订单.value) {
  if (row.kind !== 'INR_REQUEST' || row.inquiry?.inquiryContentOnHold) return
  const sourceLines = row.inquiry?.lineItems
  if (!sourceLines?.length || new Set(sourceLines.map(line => line.orderLineId)).size !== sourceLines.length ||
      new Set(sourceLines.map(line => line.id)).size !== sourceLines.length) return
  const order = resolveDisputeOrderIdentity(row, orders)
  if (!order) return
  const lines: AfterSaleSourceLine[] = []
  for (const sourceLine of sourceLines) {
    const quantity = sourceLine.quantity
    if (!sourceLine.id.trim() || !sourceLine.orderLineId.trim() || quantity == null || !Number.isSafeInteger(quantity) || quantity < 1) return
    const matches = order.items.filter(item => item.externalLineId === sourceLine.orderLineId)
    const item = matches.length === 1 ? matches[0] : undefined
    if (!item?.systemSku?.trim() || item.skuResolutionStatus !== '成功' || !Number.isSafeInteger(item.orderedQuantity) || quantity > item.orderedQuantity) return
    const title = item.systemItemName?.trim() || item.platformItemTitle?.trim()
    if (!title) return
    lines.push({ lineId: item.externalLineId, sku: item.systemSku, title, maxQuantity: quantity })
  }
  return { order, lines }
}
