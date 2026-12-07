import { activeAfterSaleActor, afterSaleRecords, canViewAfterSale, createAfterSale, mailReshipAllowance, type AfterSaleResult } from '../售后单管理/会话'
import { 原订单关联阻断原因 } from '../手工订单/模型'
import type { 全渠道订单 } from '../全渠道订单/类型'
import type { AfterSaleSourceLine } from '../售后单管理/来源身份'
import { recordMailOperation } from './操作日志'
import { mailOperationReason } from './权限与协作'
import { mailReshipOrderChoices, resolveMailReshipGoods, resolveMailReshipMessage, resolveMailReshipTarget, type MailReshipTarget } from './重发来源'
export type { MailReshipTarget } from './重发来源'

interface MailReshipContext { issue: string; scope: string; order?: 全渠道订单; lines: Array<AfterSaleSourceLine & { remainingQuantity: number }> }
export function getMailReshipOrderOptions(target: Pick<MailReshipTarget, 'shopId' | 'conversationId' | 'messageId'>) {
  const { conversation, message } = resolveMailReshipMessage(target)
  if (!conversation || !message || mailOperationReason(conversation, 'process') || !canViewAfterSale(target)) return { current: [], history: [] }
  return mailReshipOrderChoices(conversation, message)
}

export function getMailReshipContext(target: MailReshipTarget): MailReshipContext {
  const source = resolveMailReshipTarget(target)
  const issue = source.issue || mailOperationReason(source.conversation, 'process') || (!canViewAfterSale(target) ? '当前人员没有该店铺的售后办理权限' : '')
  const empty = { lines: [], scope: '' }
  if (issue) return { ...empty, issue }
  const goods = resolveMailReshipGoods(source)
  if (!goods) return { ...empty, issue: '原订单、商品行、系统 SKU 或订购数量尚未核实，请先核对订单资料。' }
  const block = 原订单关联阻断原因(goods.order.systemOrderNo)
  if (block.length) return { ...empty, issue: block.join('；') }
  const scope = JSON.stringify([target.shopId, target.conversationId, target.messageId, target.orderId, target.orderSelection ?? 'current', source.conversation!.buyerId,
    source.conversation!.buyerDataScope?.buyerKey || source.relatedOrder!.buyerKey,
    source.relatedOrder!.orderNo, goods.order.systemOrderNo, activeAfterSaleActor.value.id,
    goods.lines.map(line => [line.lineId, line.sku, line.maxQuantity, line.title])])
  const allowance = mailReshipAllowance(goods.order, goods.lines)
  return allowance.issue ? { ...empty, issue: allowance.issue } : { order: goods.order, lines: allowance.lines, scope, issue: '' }
}

/** 跨来源重发只供核对；同一系统订单及原商品行，不以 SKU 或买家显示名关联。 */
export function getPriorMailReships(target: MailReshipTarget) {
  const { order, lines } = getMailReshipContext(target)
  if (!order) return []
  const ids = new Set(lines.map(line => line.lineId))
  return afterSaleRecords.value.filter(record => record.kind === '重发' && record.shopId === target.shopId &&
    record.orderNo === (order.platformOrderId || order.platformOrderNo) && record.systemOrderNo === order.systemOrderNo &&
    record.items.some(item => ids.has(item.lineId)))
}

interface MailReshipDraft { requestId: string; scope: string; reason: string; note?: string; quantities: Record<string, number | undefined> }
export function submitMailReship(target: MailReshipTarget, draft: MailReshipDraft): AfterSaleResult {
  const context = getMailReshipContext(target)
  if (context.issue || !context.order || context.scope !== draft.scope) return { ok: false, message: context.issue || '办理人员或原订单商品资料已变化，请重新核对后提交。' }
  const { conversation, relatedOrder } = resolveMailReshipTarget(target)
  if (!conversation || !relatedOrder) return { ok: false, message: '来源买家来信或订单待核实。' }
  if (Object.keys(draft.quantities).some(id => !context.lines.some(line => line.lineId === id))) return { ok: false, message: '本次包含原订单以外的商品行。' }
  const items = context.lines.flatMap(line => {
    const quantity = draft.quantities[line.lineId] ?? 0
    return quantity === 0 ? [] : [{ lineId: line.lineId, sku: line.sku, title: line.title, quantity, reason: draft.reason }]
  })
  const result = createAfterSale({ sourceKind: 'BUYER_MESSAGE', sourceId: target.messageId, conversationId: conversation.id,
    shopId: conversation.shopId, shopName: conversation.shopName, returnId: '', buyerId: conversation.buyerId,
    mailOrderId: relatedOrder.id, mailOrderSelection: target.orderSelection ?? 'current', mailBuyerKey: conversation.buyerDataScope?.buyerKey || relatedOrder.buyerKey,
    orderNo: relatedOrder.orderNo, systemOrderNo: context.order.systemOrderNo,
    requestId: draft.requestId, kind: '重发', actionLabel: '重发订单', items, note: draft.note?.trim() || undefined })
  if (result.ok && result.record && !result.reused) {
    recordMailOperation(conversation, result.record.createdBy, '创建重发售后单',
      `来源消息 ${target.messageId}；${target.orderSelection === 'history' ? '同店买家历史订单' : '来信关联订单'} ${relatedOrder.orderNo}；售后单 ${result.record.no}；重发 ${items.reduce((sum, item) => sum + item.quantity, 0)} 件`, '已提交审核', result.record.createdAt)
  }
  return result
}
