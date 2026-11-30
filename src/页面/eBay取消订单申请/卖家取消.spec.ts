import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRelatedOrders } from '../eBay站内信/数据'
import { cancellationSession, createSellerCancellation, probeSellerCancellation } from './会话'
import { cancellationDetailLocation } from './关联导航'
import { createCancellations } from './模型'

function commandFor(buyer = 'buyer_demo_44') {
  const order = createRelatedOrders().find(item => item.buyerId === buyer)!
  return {
    order, source: { conversationId: 'conv-44', messageId: 'message-44' },
    operator: '客服02', marketplaceId: 'EBAY_US', site: '美国', payment: 'paid' as const,
  }
}

beforeEach(() => { cancellationSession.records = createCancellations() })
afterEach(() => { cancellationSession.records = createCancellations() })

describe('卖家取消共享会话', () => {
  it('同单已存在买家待响应申请时只返回原取消记录', () => {
    const command = commandFor('buyer_demo_43')
    const count = cancellationSession.records.length
    const result = createSellerCancellation(command)
    expect(result).toMatchObject({ kind: 'existing', record: { cancelId: 'DEMO-CXL-MAIL-001', requestor: 'BUYER' } })
    expect(cancellationSession.records).toHaveLength(count)
  })

  it('一单仅新建一条卖家记录，保留来源身份和实际操作人', () => {
    const command = commandFor()
    const count = cancellationSession.records.length
    const result = createSellerCancellation(command)
    expect(result.kind).toBe('created')
    if (result.kind !== 'created') throw new Error(result.kind)
    expect(result.record).toMatchObject({
      requestor: 'SELLER', reasonCode: 'BUYER_ASKED_CANCEL', sellerCancellationSource: command.source,
      cancelState: 'REFUND_PENDING', cancelStatus: 'CANCEL_PENDING',
      logs: [{ operator: '客服02', action: '卖家取消订单', result: '已建立取消记录' }],
    })
    expect(result.record.actualRefundAmount).toBeUndefined()
    expect(cancellationDetailLocation(result.record)).toEqual({
      path: '/oms/ebay-service/cancellations', query: { shopId: command.order.shopId, cancelId: result.record.cancelId },
    })
    expect(createSellerCancellation(command)).toMatchObject({ kind: 'existing', record: { cancelId: result.record.cancelId } })
    expect(cancellationSession.records).toHaveLength(count + 1)
  })

  it('同订单编号的他店记录不拦截，同店买家冲突阻断', () => {
    const command = commandFor()
    const { shopId, orderNo: orderId, buyerId: buyer } = command.order
    const sample = cancellationSession.records[0]!
    cancellationSession.records.push({ ...sample, shopId: 'another-shop', cancelId: 'other-cancel', orderId, buyer })
    expect(probeSellerCancellation({ shopId, orderId, buyer }).kind).toBe('available')
    cancellationSession.records.push({ ...sample, shopId, cancelId: 'wrong-buyer-cancel', orderId, buyer: 'wrong-buyer' })
    expect(createSellerCancellation(command)).toMatchObject({ kind: 'blocked' })
  })

  it('确认时复验仓库证据，已核实未付款则记录关闭且没有退款金额', () => {
    const command = commandFor()
    const evidence = command.order.sellerCancellation!
    evidence.activeWarehouseExecution = true
    expect(createSellerCancellation(command)).toMatchObject({ kind: 'blocked', message: expect.stringContaining('未结束的仓库执行') })

    evidence.activeWarehouseExecution = false
    evidence.payment = 'unpaid'
    expect(createSellerCancellation(command)).toMatchObject({ kind: 'blocked', message: expect.stringContaining('付款状态已变化') })
    const result = createSellerCancellation({ ...command, payment: 'unpaid' })
    expect(result).toMatchObject({ kind: 'created', record: { cancelState: 'CLOSED', cancelStatus: 'CANCEL_CLOSED_FOR_COMMITMENT' } })
    if (result.kind !== 'created') throw new Error(result.kind)
    expect(result.record.actualRefundAmount).toBeUndefined()
  })
})
