import {
  afterSaleReasons, canViewAfterSale, createInquiryRefundAfterSale, hasInquiryRefundConflict, markInquiryAfterSaleRefundAttempt, recordsForSource,
  resolveInquiryAfterSaleContext, updateInquiryAfterSaleRefund, type AfterSaleInput, type AfterSaleRecord,
} from '../售后单管理/会话'
import type { DisputeRecord, RefundAfterSaleLink } from './类型'

export function inquirySaleIdentity(row: DisputeRecord) {
  return { shopId: row.shopId, sourceId: row.id, orderNo: row.orderId }
}

export function inquiryAfterSaleScope(row: DisputeRecord) {
  const context = resolveInquiryAfterSaleContext(row)
  if (!context) return ''
  const lines = context.lines.map(line => JSON.stringify([line.lineId, line.sku, line.maxQuantity])).sort()
  return JSON.stringify([row.shopId, row.id, row.orderId, row.buyer, context.order.systemOrderNo, lines])
}

export function inquiryAfterSaleInput(row: DisputeRecord, requestId: string, kind: '全额退款' | '重发',
  reason: string, quantities?: Record<string, number | undefined>, note?: string): AfterSaleInput | undefined {
  const context = resolveInquiryAfterSaleContext(row)
  if (!context) return
  return {
    ...inquirySaleIdentity(row), sourceKind: 'INR_REQUEST', returnId: '', shopName: row.shopName, requestId,
    systemOrderNo: context.order.systemOrderNo, kind, actionLabel: kind, platformReason: row.reason, note,
    amount: kind === '全额退款' ? row.inquiry?.refundEstimate : undefined,
    items: context.lines.flatMap(line => {
      const quantity = kind === '全额退款' ? line.maxQuantity : quantities?.[line.lineId] ?? 0
      return quantity === 0 ? [] : [{ lineId: line.lineId, sku: line.sku, title: line.title, quantity, reason }]
    }),
  }
}

export function linkedInquiryRefundSale(row: DisputeRecord) {
  const binding = row.inquiry?.refundAfterSale
  return binding && recordsForSource(row.shopId, 'INR_REQUEST', row.id).find(sale =>
    sale.no === binding.no && sale.requestId === binding.requestId && sale.orderNo === row.orderId && sale.kind === '全额退款')
}

export function inquiryRefundHasConflict(row: DisputeRecord) {
  const sale = linkedInquiryRefundSale(row)
  return Boolean(sale && hasInquiryRefundConflict(sale))
}

export function inquiryRefundSaleError(row: DisputeRecord, reason?: string, note?: string) {
  if (!canViewAfterSale(row)) return '当前人员没有该店铺的办理权限。'
  if (inquiryRefundHasConflict(row)) return '退款回执存在冲突，请先核查原办理。'
  const input = inquiryAfterSaleInput(row, '', '全额退款', reason || '')
  if (!input) return '请先核实原订单及本次请求涉及的商品和数量。'
  if (row.inquiry?.refundAfterSale) {
    const prior = linkedInquiryRefundSale(row)
    if (!prior || prior.systemOrderNo !== input.systemOrderNo || prior.items.length !== input.items.length ||
        !prior.items.every(old => input.items.some(item => item.lineId === old.lineId && item.sku === old.sku && item.quantity === old.quantity))) {
      return '原售后单或商品范围已变化，请核查原办理。'
    }
    return ''
  }
  if (!afterSaleReasons.includes(reason || '')) return '请选择系统售后原因。'
  return (note?.trim().length ?? 0) > 500 ? '内部备注最多 500 字。' : ''
}

export function registerInquiryRefundSale(row: DisputeRecord, attemptId: string, reason?: string, note?: string):
  { link: RefundAfterSaleLink; error?: never } | { error: string; link?: never } {
  const error = inquiryRefundSaleError(row, reason, note)
  if (error) return { error }
  const input = inquiryAfterSaleInput(row, attemptId, '全额退款', reason || '', undefined, note?.trim() || undefined)!
  const prior = linkedInquiryRefundSale(row)
  if (prior) {
    const link = { no: prior.no, requestId: prior.requestId }
    return markInquiryAfterSaleRefundAttempt(inquirySaleIdentity(row), { ...link, attemptId, amount: input.amount })
      ? { link } : { error: '本笔退款与售后单未能关联，请核查原办理。' }
  }
  const result = createInquiryRefundAfterSale(input, attemptId)
  return result.ok && result.record ? { link: { no: result.record.no, requestId: result.record.requestId } } : { error: result.message }
}

export function reconcileInquiryRefundSale(row: DisputeRecord, result: Parameters<typeof updateInquiryAfterSaleRefund>[2]) {
  const pending = row.pending
  // 存量请求没有绑定时，仅保留平台原结果，避免补造历史售后单。
  if (pending?.action !== 'REFUND' || !pending.refundAfterSale) return !row.inquiry?.refundAfterSale
  const known = row.inquiry?.refundAfterSale
  if (!known || known.no !== pending.refundAfterSale.no || known.requestId !== pending.refundAfterSale.requestId || !pending.operationId) return false
  return reconcileInquiryRefundEvidence(row, pending.operationId, result)
}

/** 只接收具有本笔原始执行标识的回执。原尝试已结束时仍可核对已有售后单。 */
export function reconcileInquiryRefundEvidence(row: DisputeRecord, attemptId: string, result: Parameters<typeof updateInquiryAfterSaleRefund>[2]) {
  const binding = row.inquiry?.refundAfterSale
  return Boolean(row.kind === 'INR_REQUEST' && binding && updateInquiryAfterSaleRefund(inquirySaleIdentity(row), { ...binding, attemptId }, result))
}

/** 重新读取已知的成功凭证，只有同一退款编号与原执行尝试可补金额。 */
export function reconcileRecordedInquiryRefund(row: DisputeRecord, sale: AfterSaleRecord | undefined = linkedInquiryRefundSale(row)) {
  const link = row.inquiry?.refundAfterSale
  if (!link || !sale || sale.no !== link.no || sale.requestId !== link.requestId || sale.kind !== '全额退款') return
  const attempt = sale.inquiryRefundAttempts?.find(item => item.outcome === 'COMPLETED' && item.refundId)
  if (!attempt) return
  const matches = row.inquiry?.refunds?.filter(refund => refund.id === attempt.refundId) ?? []
  const receipt = matches.length === 1 ? matches[0] : undefined
  if (receipt?.statusCode === 'COMPLETED') reconcileInquiryRefundEvidence(row, attempt.id, { outcome: 'COMPLETED', receipt })
}
