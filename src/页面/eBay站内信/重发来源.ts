import { resolveDisputeOrderIdentity } from '../eBay纠纷/订单身份'
import { 共享订单 } from '../订单处理/演示会话'
import type { AfterSaleOrigin, AfterSaleSourceLine, MailOrderSelection } from '../售后单管理/来源身份'
import { mailSession } from './会话'
import { getMessageOrderContext } from './消息订单'
import type { Conversation, MailMessage, RelatedOrder } from './类型'

export interface MailReshipTarget { shopId: string; conversationId: string; messageId: string; orderId: string; orderSelection?: MailOrderSelection }
interface MailSource { issue: string; conversation?: Conversation; message?: MailMessage; relatedOrder?: RelatedOrder }

export function resolveMailReshipMessage(target: Pick<MailReshipTarget, 'shopId' | 'conversationId' | 'messageId'>): MailSource {
  if (![target.shopId, target.conversationId, target.messageId].every(id => id?.trim())) return { issue: '来源店铺、会话或消息编号缺失' }
  const matches = mailSession.conversations.filter(c => c.shopId === target.shopId && c.id === target.conversationId)
  const conversation = matches.length === 1 ? matches[0] : undefined
  if (!conversation || conversation.source !== 'buyer' || !conversation.buyerId.trim()) return { issue: '请核实来源店铺及买家会话' }
  const messages = conversation.messages.filter(m => m.id === target.messageId)
  const message = messages.length === 1 ? messages[0] : undefined
  if (!message || message.kind !== 'incoming' || message.notice || message.sender !== conversation.buyerId) return { issue: '请选择当前买家的原始来信' }
  return { conversation, message, issue: '' }
}

export function resolveMailAfterSaleMessage(origin: AfterSaleOrigin): MailSource {
  if (origin.sourceKind !== 'BUYER_MESSAGE' || origin.returnId || !origin.conversationId || !origin.sourceId || !origin.buyerId?.trim()) {
    return { issue: '售后单的来源来信身份不完整' }
  }
  const source = resolveMailReshipMessage({ shopId: origin.shopId, conversationId: origin.conversationId, messageId: origin.sourceId })
  if (source.issue) return source
  const buyer = source.conversation!
  if (buyer.buyerId !== origin.buyerId || (origin.mailBuyerKey && buyer.buyerDataScope?.buyerKey && origin.mailBuyerKey !== buyer.buyerDataScope.buyerKey)) {
    return { issue: '来源来信的买家身份已变化，请重新核实' }
  }
  return source
}

function sameBuyerOrder(conversation: Conversation, order: RelatedOrder) {
  const scope = conversation.buyerDataScope
  return order.shopId === conversation.shopId && order.buyerId === conversation.buyerId && !!order.id.trim() && !!order.orderNo.trim() &&
    (!scope || scope.shopIds.includes(order.shopId)) && !(scope?.buyerKey && order.buyerKey && scope.buyerKey !== order.buyerKey)
}

function sameShopOrders(conversation: Conversation) {
  const shopOrders = mailSession.orders.filter(order => order.shopId === conversation.shopId)
  const ids = new Map<string, number>(), numbers = new Map<string, number>()
  for (const order of shopOrders) {
    ids.set(order.id, (ids.get(order.id) ?? 0) + 1)
    numbers.set(order.orderNo, (numbers.get(order.orderNo) ?? 0) + 1)
  }
  return shopOrders.filter(order => sameBuyerOrder(conversation, order) && ids.get(order.id) === 1 && numbers.get(order.orderNo) === 1)
}

export function mailReshipOrderChoices(conversation: Conversation, message: MailMessage) {
  const confirmed = new Set(getMessageOrderContext(conversation, message, mailSession.orders).orders.map(order => order.id))
  const orders = sameShopOrders(conversation)
  return { current: orders.filter(order => confirmed.has(order.id)), history: orders.filter(order => !confirmed.has(order.id)) }
}

function resolveOrderSelection(source: MailSource, target: MailReshipTarget, savedSelection: boolean): MailSource {
  const { conversation, message } = source
  if (!conversation || !message) return source
  const selection = target.orderSelection ?? 'current'
  if (selection !== 'current' && selection !== 'history') return { issue: '原订单选择方式待核实' }
  const orders = sameShopOrders(conversation)
  const relatedOrder = orders.find(order => order.id === target.orderId)
  if (!relatedOrder) return { issue: '请核实所选原订单与来信买家、店铺的对应关系' }
  const linked = getMessageOrderContext(conversation, message, mailSession.orders).orders.some(order => order.id === target.orderId)
  if (selection === 'current' && !linked) {
    return { issue: '请从当前来信已确认关联的订单中选择原订单' }
  }
  if (selection === 'history' && linked && !savedSelection) return { issue: '该订单已关联当前来信，请按来信关联订单重新选择' }
  return { conversation, message, relatedOrder, issue: '' }
}

export function resolveMailReshipTarget(target: MailReshipTarget): MailSource {
  return resolveOrderSelection(resolveMailReshipMessage(target), target, false)
}

export function resolveMailAfterSaleSource(origin: AfterSaleOrigin, savedSelection = true): MailSource {
  const mail = resolveMailAfterSaleMessage(origin)
  if (!mail.conversation || !mail.message) return mail
  if (!origin.mailOrderId || !origin.orderNo) return { issue: '所选原订单身份不完整' }
  const source = resolveOrderSelection(mail, { shopId: origin.shopId, conversationId: mail.conversation.id, messageId: mail.message.id,
    orderId: origin.mailOrderId, orderSelection: origin.mailOrderSelection }, savedSelection)
  if (source.issue) return source
  if (source.relatedOrder?.orderNo !== origin.orderNo) return { issue: '所选原订单已变化，请重新核实' }
  if (origin.mailBuyerKey && origin.mailBuyerKey !== (mail.conversation.buyerDataScope?.buyerKey || source.relatedOrder.buyerKey)) {
    return { issue: '所选原订单的买家身份已变化，请重新核实' }
  }
  return source
}

export function resolveMailReshipGoods(source: MailSource) {
  const { conversation, relatedOrder } = source
  if (!conversation || !relatedOrder) return
  const order = resolveDisputeOrderIdentity({ shopId: conversation.shopId, orderId: relatedOrder.orderNo, buyer: conversation.buyerId }, 共享订单.value)
  if (!order?.items.length || new Set(order.items.map(item => item.externalLineId)).size !== order.items.length) return
  const lines: AfterSaleSourceLine[] = []
  for (const item of order.items) {
    const title = item.systemItemName?.trim() || item.platformItemTitle?.trim()
    if (!item.externalLineId?.trim() || !item.systemSku?.trim() || item.skuResolutionStatus !== '成功' ||
        !Number.isSafeInteger(item.orderedQuantity) || item.orderedQuantity < 1 || !title) return
    lines.push({ lineId: item.externalLineId, sku: item.systemSku, title, maxQuantity: item.orderedQuantity })
  }
  return { order, lines }
}
