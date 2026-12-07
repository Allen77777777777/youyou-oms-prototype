import { beforeEach, describe, expect, it } from 'vitest'
import { afterSaleActors, activeAfterSaleActor, afterSaleRecords, approveReship, createAfterSale, getReshipReviewDraft } from '../售后单管理/会话'
import { initializeAfterSaleDemo } from '../售后单管理/演示数据'
import { refreshAfterSaleResult } from '../售后单管理/来源与核查'
import { 共享订单, 仓库执行记录 } from '../订单处理/演示会话'
import { resetReturnSession } from '../eBay退换货申请/数据'
import { 路由仓库键 } from '../订单处理/仓库物流选择模型'
import { 手工订单路由 } from '../手工订单/模型'
import { mailSession, resetMailSession } from './会话'
import { getMailReshipContext, getMailReshipOrderOptions, getPriorMailReships, submitMailReship, type MailReshipTarget } from './重发办理'
import { resolveMailAfterSaleMessage } from './重发来源'

const target = { shopId: 'shop-us', conversationId: 'conv-mail-reship', messageId: 'msg-mail-reship', orderId: 'order-mail-reship' }
const history: MailReshipTarget = { ...target, orderId: 'order-mail-reship-history', orderSelection: 'history' }
const orders = JSON.stringify(共享订单.value), executions = JSON.stringify(仓库执行记录.value)
const currentMail = () => mailSession.conversations.find(c => c.id === target.conversationId)!
function form(selection: MailReshipTarget = target) {
  const context = getMailReshipContext(selection)
  expect(context.issue).toBe('')
  return { requestId: 'reship-1', scope: context.scope, quantities: { [context.lines[0]!.lineId]: 1 }, reason: '破损', note: '内部记录' }
}
beforeEach(() => {
  resetMailSession()
  resetReturnSession()
  共享订单.value = JSON.parse(orders)
  仓库执行记录.value = JSON.parse(executions)
  activeAfterSaleActor.value = afterSaleActors[1]!
  afterSaleRecords.value = []
  initializeAfterSaleDemo()
})

describe('站内信重发', () => {
  it('保留来信关联，只按客服选定的同店历史订单保存和审核补寄', () => {
    const message = currentMail().messages[0]!
    expect(getMailReshipOrderOptions(target).current.map(order => order.id)).toEqual([target.orderId])
    expect(getMailReshipOrderOptions(target).history.map(order => order.id)).toEqual([history.orderId])
    const context = getMailReshipContext(history), input = form(history)
    expect(submitMailReship(target, input).ok).toBe(false)
    const sale = submitMailReship(history, input).record!
    expect(sale).toMatchObject({ sourceId: target.messageId, conversationId: target.conversationId, mailOrderSelection: 'history',
      orderNo: 'DEMO-MAIL-HISTORY-1003', systemOrderNo: context.order!.systemOrderNo, items: [{ sku: 'LAMP-TRAVEL-BL', quantity: 1 }] })
    expect(refreshAfterSaleResult({ ...sale, mailOrderId: target.orderId }).ok).toBe(false)
    expect(message.orderAssociation?.orderIds).toEqual([target.orderId])
    expect(currentMail().relatedOrderIds).toEqual([target.orderId])
    expect(getMailReshipContext(target).lines[0]!.remainingQuantity).toBe(2)
    expect(getMailReshipContext(history).lines[0]!.remainingQuantity).toBe(1)
    activeAfterSaleActor.value = afterSaleActors[0]!
    expect(approveReship(sale.no).ok).toBe(true)
    const manual = 共享订单.value.find(order => order.systemOrderNo === sale.manualOrderNo)!
    expect(manual).toMatchObject({ processingStatus: '待审核', manualOrder: { originalOrderNo: context.order!.systemOrderNo },
      items: [{ systemSku: 'LAMP-TRAVEL-BL', orderedQuantity: 1 }], address: { addressLine1: '18 Demo Avenue' } })
  })

  it('来信关联为空或待核实时可以主动选历史单，未保存选择方式的旧单不可改按历史身份放行', () => {
    const message = currentMail().messages[0]!
    const old = submitMailReship(target, form()).record!
    delete old.mailOrderSelection
    delete old.mailBuyerKey
    for (const state of ['none', 'pending'] as const) {
      message.orderAssociation = { state, orderIds: [] }
      const choices = getMailReshipOrderOptions(target)
      expect(choices.current).toEqual([])
      expect(choices.history.map(order => order.id)).toContain(history.orderId)
      expect(getMailReshipContext(target).issue).toBeTruthy()
      expect(getMailReshipContext(history).issue).toBe('')
    }
    const sale = submitMailReship(history, { ...form(history), requestId: 'new-history-reship' }).record!
    expect(sale.approval).toBe('待审核')
    activeAfterSaleActor.value = afterSaleActors[0]!
    expect(approveReship(old.no).message).toContain('来信已确认')
    expect(approveReship(sale.no).ok).toBe(true)
  })

  it('同一历史原单从另一封已关联来信办理时共用行额度，多个来信原单按实际选择保存', () => {
    const first = submitMailReship(history, form(history)).record!
    const next = { ...target, messageId: 'another-purchase-message', orderId: history.orderId }
    currentMail().messages.push({ ...currentMail().messages[0]!, id: next.messageId,
      orderAssociation: { state: 'confirmed', orderIds: [target.orderId, history.orderId] } })
    expect(getMailReshipOrderOptions(next).current.map(order => order.id)).toEqual([target.orderId, history.orderId])
    expect(getMailReshipOrderOptions(next).history).toEqual([])
    const line = getMailReshipContext(next).lines[0]!
    expect(line.remainingQuantity).toBe(1)
    expect(submitMailReship(next, { ...form(next), quantities: { [line.lineId]: 2 } }).message).toContain('超出')
    expect(submitMailReship(next, form(next)).record).toMatchObject({ mailOrderSelection: 'current', systemOrderNo: first.systemOrderNo })
    expect(getMailReshipContext(history).lines[0]!.remainingQuantity).toBe(0)
  })

  it('历史原单拦截同名跨店、买家键冲突及重复订单，审核重新核实已选买家身份', () => {
    const order = mailSession.orders.find(row => row.id === history.orderId)!
    const draft = form(history)
    mailSession.orders.push({ ...order, id: 'other-store-copy', shopId: 'shop-uk' }, { ...order, id: 'another-buyer', buyerId: 'another', orderNo: 'another-no' })
    expect(getMailReshipOrderOptions(target).history.map(row => row.id)).toEqual([order.id])
    expect(submitMailReship({ ...history, orderId: 'other-store-copy' }, draft).ok).toBe(false)
    const key = order.buyerKey
    order.buyerKey = 'conflicting-buyer'
    expect(getMailReshipOrderOptions(target).history).toEqual([])
    expect(submitMailReship(history, draft).ok).toBe(false)
    order.buyerKey = key
    mailSession.orders.push({ ...order, id: 'duplicate-number' })
    expect(submitMailReship(history, draft).ok).toBe(false)
    mailSession.orders.pop()
    const oms = 共享订单.value.find(row => row.systemOrderNo === 'OMS-DEMO-MAIL-HISTORY-1003')!
    oms.buyerExternalId = 'another'
    expect(submitMailReship(history, draft).ok).toBe(false)
    oms.buyerExternalId = order.buyerId
    const sale = submitMailReship(history, draft).record!
    expect(resolveMailAfterSaleMessage({ ...sale, returnId: 'unexpected-return-id' }).message).toBeUndefined()
    expect(resolveMailAfterSaleMessage({ ...sale, mailOrderId: undefined, orderNo: '' }).message?.id).toBe(target.messageId)
    activeAfterSaleActor.value = afterSaleActors[0]!
    order.buyerKey = 'replacement-account'
    currentMail().buyerDataScope!.buyerKey = 'replacement-account'
    expect(resolveMailAfterSaleMessage(sale).conversation).toBeUndefined()
    expect(approveReship(sale.no).message).toContain('买家身份已变化')
    expect(sale.manualOrderNo).toBeUndefined()
  })
  it('创建、回查与幂等重试仅登记本笔来信，既有退货重发单独提示', () => {
    const input = form()
    expect(getPriorMailReships(target)).toMatchObject([{ returnId: 'DEMO-RT-003' }])
    const result = submitMailReship(target, input)
    expect(result).toMatchObject({ ok: true, record: { sourceKind: 'BUYER_MESSAGE', sourceId: target.messageId, conversationId: target.conversationId,
      buyerId: 'buyer_demo_r03', kind: '重发', approval: '待审核', createdBy: '客服01', items: [{ quantity: 1 }] } })
    expect(result.record?.manualOrderNo).toBeUndefined()
    expect(submitMailReship(target, input)).toMatchObject({ ok: true, reused: true, record: { no: result.record!.no } })
    expect(submitMailReship(target, { ...input, note: '改动' }).ok).toBe(false)
    expect(currentMail().operationLogs).toHaveLength(1)
    expect(currentMail().messages).toHaveLength(1)
    expect(getMailReshipContext(target).lines[0]).toMatchObject({ maxQuantity: 2, remainingQuantity: 1 })
    expect(refreshAfterSaleResult(result.record!)).toMatchObject({ status: 'success', message: expect.stringContaining('等待重发审核') })
    expect(getPriorMailReships(target)).toHaveLength(2)
  })

  it('从另一封来信重复申请时按同原单及商品行核对待审核数量', () => {
    const input = form()
    submitMailReship(target, input)
    const conversation = currentMail()
    conversation.messages.push({ ...conversation.messages[0]!, id: 'another-mail' })
    const next = { ...target, messageId: 'another-mail' }
    const context = getMailReshipContext(next)
    expect(context.lines.map(line => line.remainingQuantity)).toEqual([1, 1])
    const lineId = context.lines[0]!.lineId
    expect(submitMailReship(next, { ...input, scope: context.scope, quantities: { [lineId]: 2 } }).message).toContain('超出')
    expect(submitMailReship(next, { ...input, scope: context.scope, quantities: { [lineId]: 1 } }).ok).toBe(true)
    expect(getMailReshipContext(target).lines[0]!.remainingQuantity).toBe(0)
  })

  it('一封来信关联两笔订单时分别记账，OMS 原单出现重复身份时停止建单', () => {
    const source = getMailReshipContext(target).order!
    const related = mailSession.orders.find(order => order.id === target.orderId)!
    const second = { ...target, orderId: 'second-related-order' }
    mailSession.orders.push({ ...related, id: second.orderId, orderNo: 'SECOND-EBAY-ORDER' })
    共享订单.value.push({ ...source, platformOrderId: 'SECOND-EBAY-ORDER', platformOrderNo: 'SECOND-EBAY-ORDER',
      systemOrderNo: 'SECOND-OMS-ORDER', fulfillmentOrders: [] })
    currentMail().messages[0]!.orderAssociation = { state: 'confirmed', orderIds: [target.orderId, second.orderId] }
    const input = form()
    const context = getMailReshipContext(second)
    expect(submitMailReship(second, input).ok).toBe(false)
    expect(submitMailReship(second, { ...input, scope: context.scope })).toMatchObject({ ok: true,
      record: { sourceId: target.messageId, mailOrderId: second.orderId, systemOrderNo: 'SECOND-OMS-ORDER' } })
    expect(getMailReshipContext(target).lines[0]!.remainingQuantity).toBe(2)
    expect(getMailReshipContext(second).lines[0]!.remainingQuantity).toBe(1)
    const otherConversation = { ...second, conversationId: 'second-conversation' }
    mailSession.conversations.push({ ...currentMail(), id: otherConversation.conversationId, operationLogs: [] })
    expect(submitMailReship(otherConversation, { ...input, scope: getMailReshipContext(otherConversation).scope })).toMatchObject({
      ok: true, record: { conversationId: 'second-conversation', sourceId: target.messageId },
    })
    共享订单.value.push({ ...source, systemOrderNo: 'AMBIGUOUS-OMS-ORDER' })
    expect(submitMailReship(target, input).message).toContain('尚未核实')
  })

  it('拒绝不可靠的消息、串单、未经核实的商品、失权及陈旧的办理快照', () => {
    const input = form()
    const context = getMailReshipContext(target)
    expect(submitMailReship(target, { ...input, quantities: { 'not-an-order-line': 1 } }).ok).toBe(false)
    expect(submitMailReship({ ...target, orderId: 'order-01' }, input).ok).toBe(false)
    expect(submitMailReship({ ...target, shopId: 'shop-uk' }, input).ok).toBe(false)
    const message = currentMail().messages[0]!
    message.kind = 'note'
    expect(submitMailReship(target, input).ok).toBe(false)
    message.kind = 'incoming'
    message.notice = { heading: '平台通知', paragraphs: [], sections: [], footer: '' }
    expect(submitMailReship(target, input).ok).toBe(false)
    delete message.notice
    message.orderAssociation = { state: 'pending', orderIds: [target.orderId] }
    expect(submitMailReship(target, input).ok).toBe(false)
    message.orderAssociation = { state: 'confirmed', orderIds: [target.orderId] }
    activeAfterSaleActor.value = afterSaleActors.find(actor => actor.id === 'support-03')!
    expect(submitMailReship(target, input).ok).toBe(false)
    activeAfterSaleActor.value = afterSaleActors[1]!
    context.order!.items[0]!.orderedQuantity++
    expect(submitMailReship(target, input).message).toContain('重新核对')
    context.order!.items[0]!.skuResolutionStatus = '缺失'
    expect(getMailReshipContext(target).order).toBeUndefined()
    expect(afterSaleRecords.value.some(record => record.sourceKind === 'BUYER_MESSAGE')).toBe(false)
  })

  it('审核以原始来源和当前商品为准，有审核权限的运营补全收件资料后仅生成一个 OMS 待审核手工单', () => {
    const sale = submitMailReship(target, form()).record!
    expect(approveReship(sale.no).ok).toBe(false)
    activeAfterSaleActor.value = afterSaleActors[0]!
    const review = getReshipReviewDraft(sale)
    const route = 手工订单路由.value[0]!
    Object.assign(review, { warehouse: 路由仓库键(route), channel: route.shippingChannelCode,
      address: { fullName: 'Demo Recipient', city: 'Example City', countryCode: 'US', addressLine1: '42 Demo Grove', postalCode: '90000', telephone: '555-0103' } })
    const message = currentMail().messages[0]!
    message.orderAssociation = { state: 'none', orderIds: [] }
    expect(approveReship(sale.no, afterSaleActors[0], review).ok).toBe(false)
    message.orderAssociation = { state: 'confirmed', orderIds: [target.orderId] }
    expect(approveReship(sale.no, afterSaleActors[0], review)).toMatchObject({ ok: true, record: { approval: '已审核', reviewedBy: '运营01' } })
    expect(approveReship(sale.no).ok).toBe(true)
    const manual = 共享订单.value.filter(order => order.manualOrder?.afterSaleNo === sale.no)
    expect(manual).toMatchObject([{ processingStatus: '待审核', manualOrder: { scenario: '售后补寄', originalOrderNo: sale.systemOrderNo } }])
    expect(refreshAfterSaleResult(sale).message).toContain('补寄订单待 OMS 审核')
    expect(createAfterSale({ ...sale, requestId: 'unauthorized-as-ops' }).ok).toBe(false)
  })
})
