import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDisputeData } from '../eBay纠纷/数据'
import { disputeRecords } from '../eBay纠纷/记录会话'
import { initializeDisputeFixture } from '../eBay纠纷/客服关联样例'
import { 共享订单 } from '../订单处理/演示会话'
import { 路由仓库键 } from '../订单处理/仓库物流选择模型'
import { 手工订单路由 } from '../手工订单/模型'
import {
  activeAfterSaleActor, afterSaleActors, afterSaleRecords, approveReship, createAfterSale, createInquiryRefundAfterSale, getReshipReviewDraft,
  hasInquiryRefundConflict, inquiryReshipBlockReason, markInquiryAfterSaleRefundAttempt, priorInquiryReshipRecords, recordsForSource,
  resolveInquiryAfterSaleContext, updateAfterSaleResult, updateInquiryAfterSaleRefund, type AfterSaleInput,
} from './会话'

let originalOrders: typeof 共享订单.value

beforeEach(() => {
  originalOrders = [...共享订单.value]
  activeAfterSaleActor.value = afterSaleActors[0]!
  afterSaleRecords.value = []
  disputeRecords.value = createDisputeData()
  initializeDisputeFixture(disputeRecords.value.find(row => row.id === 'DEMO-INR-101')!, 'order')
})

afterEach(() => {
  共享订单.value = originalOrders
})

function inquiryInput(kind: '重发' | '全额退款', requestId: string): AfterSaleInput {
  const row = disputeRecords.value.find(record => record.id === 'DEMO-INR-101')!
  const context = resolveInquiryAfterSaleContext(row)!
  return {
    sourceKind: 'INR_REQUEST', sourceId: row.id, returnId: '', shopId: row.shopId, shopName: row.shopName,
    orderNo: row.orderId, systemOrderNo: context.order.systemOrderNo, kind, requestId,
    amount: kind === '全额退款' ? { ...row.inquiry!.refundEstimate! } : undefined,
    items: context.lines.map(line => ({ lineId: line.lineId, title: line.title, sku: line.sku, quantity: line.maxQuantity, reason: '未收到' })),
  }
}

describe('未收到货请求售后单', () => {
  it('来源类别和店铺参与查单及互斥，重发校验真实订单行和数量', () => {
    const input = inquiryInput('重发', 'reship-1')
    expect(createAfterSale({ ...input, items: [{ ...input.items[0]!, sku: 'OTHER' }] }).ok).toBe(false)
    const sale = createAfterSale(input)
    expect(sale).toMatchObject({ ok: true, record: { approval: '待审核' } })
    expect(sale.record?.manualOrderNo).toBeUndefined()
    expect(createAfterSale(input)).toMatchObject({ ok: true, reused: true })
    expect(createAfterSale({ ...input, requestId: 'reship-2' }).ok).toBe(false)
    expect(recordsForSource(input.shopId, 'INR_REQUEST', input.sourceId!)).toEqual([sale.record])
    expect(recordsForSource(input.shopId, 'RETURN', input.sourceId!)).toEqual([])
    expect(recordsForSource('shop-us', 'INR_REQUEST', input.sourceId!)).toEqual([])
    expect(getReshipReviewDraft(sale.record!)).toMatchObject({ scenario: '售后补寄', originalOrderNo: input.systemOrderNo,
      items: [{ systemSku: input.items[0]!.sku, quantity: 1 }], address: { fullName: '', addressLine1: '' } })
    const original = disputeRecords.value.find(row => row.id === input.sourceId)!
    expect(priorInquiryReshipRecords(original)).toEqual([sale.record])
    original.inquiry!.inquiryContentOnHold = true
    expect(createAfterSale({ ...input, requestId: 'reship-3' }).message).toContain('尚未核实')
  })

  it('失败后再次确认在原单保存新估算，迟到回执及其他来源不能改写本笔', () => {
    const input = inquiryInput('全额退款', 'refund-1')
    const origin = { shopId: input.shopId, sourceId: input.sourceId!, orderNo: input.orderNo }
    expect(createAfterSale(input).ok).toBe(false)
    expect(createInquiryRefundAfterSale(input, '').ok).toBe(false)
    expect(afterSaleRecords.value).toHaveLength(0)
    const sale = createInquiryRefundAfterSale(input, 'attempt-1').record!
    const first = { no: sale.no, requestId: input.requestId, attemptId: 'attempt-1', amount: input.amount }
    expect(createInquiryRefundAfterSale(input, first.attemptId)).toMatchObject({ ok: true, reused: true })
    expect(createInquiryRefundAfterSale({ ...input, requestId: 'wrong-new-request' }, 'wrong-new-attempt').ok).toBe(false)
    expect(updateInquiryAfterSaleRefund(origin, first, { outcome: 'UNKNOWN' })).toBe(true)
    expect(sale.actualAmount).toBeUndefined()
    const second = { ...first, attemptId: 'attempt-2', amount: { currency: 'GBP', value: '25.00' } }
    expect(markInquiryAfterSaleRefundAttempt(origin, second)).toBe(false)
    expect(updateInquiryAfterSaleRefund(origin, first, { outcome: 'FAILED', message: '演示退款失败' })).toBe(true)
    expect(sale.executionError).toBe('演示退款失败')
    disputeRecords.value.find(row => row.id === origin.sourceId)!.inquiry!.refundEstimate = second.amount
    expect(markInquiryAfterSaleRefundAttempt(origin, second)).toBe(true)
    expect(sale.executionError).toBeUndefined()
    const receipt = { id: 'DEMO-REFUND', status: '已完成', amount: { currency: 'GBP', value: '24.50' } }
    const staleReceipt = { ...receipt, id: 'DEMO-OLD-REFUND' }
    expect(updateInquiryAfterSaleRefund(origin, first, { outcome: 'COMPLETED', receipt: staleReceipt })).toBe(false)
    expect(hasInquiryRefundConflict(sale)).toBe(true)
    expect(sale.inquiryRefundAttempts?.[0]?.conflictingRefundIds).toEqual([staleReceipt.id])
    expect(sale.inquiryRefundAttempts?.[1]?.outcome).toBe('PENDING')
    expect(sale.actualAmount).toBeUndefined()
    const logged = sale.logs?.length
    expect(updateInquiryAfterSaleRefund(origin, first, { outcome: 'COMPLETED', receipt: staleReceipt })).toBe(false)
    expect(sale.logs).toHaveLength(logged ?? 0)
    expect(inquiryReshipBlockReason(disputeRecords.value.find(row => row.id === origin.sourceId)!)).toContain('先核实')
    expect(updateInquiryAfterSaleRefund({ ...origin, sourceId: 'WRONG' }, second, { outcome: 'COMPLETED', receipt })).toBe(false)
    expect(updateInquiryAfterSaleRefund(origin, second, { outcome: 'COMPLETED', receipt })).toBe(true)
    expect(sale.amount).toEqual(input.amount)
    expect(sale.actualAmount).toEqual(receipt.amount)
    expect(sale.inquiryRefundAttempts).toMatchObject([
      { id: first.attemptId, outcome: 'FAILED', amount: first.amount },
      { id: second.attemptId, outcome: 'COMPLETED', amount: second.amount, refundId: receipt.id },
    ])
    expect(updateInquiryAfterSaleRefund(origin, second, { outcome: 'UNKNOWN' })).toBe(false)
    expect(afterSaleRecords.value).toHaveLength(1)
  })

  it('退款完成与资金证据分别回填，保留同一凭证的已核实金额并隔离重复单号', () => {
    const input = inquiryInput('全额退款', 'refund-late-amount')
    const origin = { shopId: input.shopId, sourceId: input.sourceId!, orderNo: input.orderNo }
    const sale = createInquiryRefundAfterSale(input, 'attempt-1').record!
    const binding = { no: sale.no, requestId: sale.requestId, attemptId: 'attempt-1' }
    expect(updateInquiryAfterSaleRefund(origin, binding, { outcome: 'ACCEPTED' })).toBe(true)
    expect(updateInquiryAfterSaleRefund(origin, binding, { outcome: 'UNKNOWN' })).toBe(true)
    expect(sale.inquiryRefundAttempts?.[0]?.outcome).toBe('ACCEPTED')
    expect(updateInquiryAfterSaleRefund(origin, binding, { outcome: 'COMPLETED', receipt: { id: 'REFUND-1', statusCode: 'PENDING' } })).toBe(false)
    expect(updateInquiryAfterSaleRefund(origin, binding, { outcome: 'COMPLETED', receipt: { id: 'REFUND-1' } })).toBe(true)
    expect(sale.executionResult).toBe('平台已确认退款，实退金额待核实')
    expect(sale.actualAmount).toBeUndefined()
    updateAfterSaleResult(sale.no, '不应通过退货单据的通用方法更新', input.amount)
    expect(sale.actualAmount).toBeUndefined()

    afterSaleRecords.value.push({ ...sale, sourceKind: 'RETURN', sourceId: undefined, returnId: 'RETURN-COLLISION' })
    const amount = { currency: 'GBP', value: '20.10' }
    const receipt = { id: 'REFUND-1', amount }
    expect(updateInquiryAfterSaleRefund(origin, binding, { outcome: 'COMPLETED', receipt })).toBe(false)
    afterSaleRecords.value.pop()
    expect(updateInquiryAfterSaleRefund(origin, binding, { outcome: 'COMPLETED', receipt: { ...receipt, id: 'WRONG-REFUND' } })).toBe(false)
    expect(updateInquiryAfterSaleRefund(origin, binding, { outcome: 'COMPLETED', receipt })).toBe(true)
    expect(sale.actualAmount).toEqual(amount)
    const logged = sale.logs?.length
    expect(updateInquiryAfterSaleRefund(origin, binding, { outcome: 'COMPLETED', receipt: { id: receipt.id } })).toBe(true)
    const conflicting = { ...receipt, amount: { ...amount, value: '22.10' } }
    expect(updateInquiryAfterSaleRefund(origin, binding, { outcome: 'COMPLETED', receipt: conflicting })).toBe(false)
    expect(hasInquiryRefundConflict(sale)).toBe(true)
    expect(updateInquiryAfterSaleRefund(origin, binding, { outcome: 'COMPLETED', receipt: conflicting })).toBe(false)
    expect(sale.actualAmount).toEqual(amount)
    expect(sale.logs).toHaveLength((logged ?? 0) + 1)
    expect(sale.logs?.some(log => log.content.includes('与已核实的实退金额或币种冲突'))).toBe(true)
  })

  it('旧失败尝试的冲突回执保留在原尝试，并阻断再下一次退款', () => {
    const input = inquiryInput('全额退款', 'refund-conflict')
    const origin = { shopId: input.shopId, sourceId: input.sourceId!, orderNo: input.orderNo }
    const sale = createInquiryRefundAfterSale(input, 'attempt-1').record!
    const binding = { no: sale.no, requestId: sale.requestId, attemptId: 'attempt-1' }
    const retry = { ...binding, attemptId: 'attempt-2' }
    const fail = { outcome: 'FAILED', message: '平台明确失败' } as const
    expect(updateInquiryAfterSaleRefund(origin, binding, fail)).toBe(true)
    expect(updateInquiryAfterSaleRefund(origin, binding, fail)).toBe(true)
    expect(markInquiryAfterSaleRefundAttempt(origin, retry)).toBe(true)
    expect(updateInquiryAfterSaleRefund(origin, binding, { outcome: 'COMPLETED', receipt: { id: 'OLDER-REFUND-1', amount: input.amount } })).toBe(false)
    expect(updateInquiryAfterSaleRefund(origin, retry, fail)).toBe(true)
    expect(markInquiryAfterSaleRefundAttempt(origin, { ...binding, attemptId: 'attempt-3' })).toBe(false)
    expect(sale.inquiryRefundAttempts?.map(attempt => attempt.outcome)).toEqual(['FAILED', 'FAILED'])
    expect(sale.actualAmount).toBeUndefined()
  })

  it('不同原订单行保持独立，审核时同 SKU 合并到一张补寄手工单', () => {
    const source = disputeRecords.value.find(row => row.id === 'DEMO-INR-101')!
    const context = resolveInquiryAfterSaleContext(source)!
    const original = context.order.items[0]!
    context.order.items.push({ ...original, externalLineId: 'SECOND-ORDER-LINE' })
    source.inquiry!.lineItems!.push({ id: 'SECOND-INQUIRY-LINE', orderLineId: 'SECOND-ORDER-LINE', title: original.systemItemName!, quantity: 1 })
    const input = inquiryInput('重发', 'reship-multiple-lines')
    source.inquiry!.refunds = [{ id: 'REJECTED-REFUND', status: '平台明确失败', statusCode: 'REJECTED', amount: { currency: 'GBP', value: '23.90' } }]
    expect(inquiryReshipBlockReason(source)).toBe('')
    const sale = createAfterSale(input).record!
    expect(sale.items).toHaveLength(2)
    const draft = getReshipReviewDraft(sale)
    expect(draft.items).toEqual([{ systemSku: original.systemSku, quantity: 2 }])
    draft.address = { fullName: '演示收件人', countryCode: 'GB', city: 'London', addressLine1: '1 Demo Road', postalCode: 'SW1A 1AA', telephone: '+447700900001' }
    const route = 手工订单路由.value[0]!
    draft.warehouse = 路由仓库键(route)
    draft.channel = route.shippingChannelCode
    expect(approveReship(sale.no, afterSaleActors[1], draft).ok).toBe(false)
    source.inquiry!.refunds[0]!.statusCode = undefined
    expect(approveReship(sale.no, afterSaleActors[0], draft).ok).toBe(false)
    source.inquiry!.refunds[0]!.statusCode = 'FAILED'
    expect(approveReship(sale.no, afterSaleActors[0], draft)).toMatchObject({ ok: true })
    expect(approveReship(sale.no, afterSaleActors[0], draft)).toMatchObject({ ok: true })
    const orders = 共享订单.value.filter(order => order.manualOrder?.afterSaleNo === sale.no)
    expect(orders).toHaveLength(1)
    expect(orders[0]).toMatchObject({ platformCode: '手工', processingStatus: '待审核', fulfillmentOrders: [],
      manualOrder: { scenario: '售后补寄', originalOrderNo: input.systemOrderNo }, items: [{ systemSku: original.systemSku, orderedQuantity: 2 }] })
    共享订单.value.push({ ...orders[0]!, systemOrderNo: 'DUPLICATE-RESENT-ORDER' })
    expect(approveReship(sale.no, afterSaleActors[0], draft)).toMatchObject({ ok: false, message: expect.stringContaining('关联待核查') })
    expect(共享订单.value.filter(order => order.manualOrder?.afterSaleNo === sale.no)).toHaveLength(2)
  })
})
