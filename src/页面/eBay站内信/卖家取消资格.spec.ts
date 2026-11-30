import { describe, expect, it } from 'vitest'
import { createRelatedOrders } from './数据'
import { getSellerCancellationShipping, sellerCancellationBlockedReason } from './卖家取消资格'

function eligibleOrder() {
  const order = createRelatedOrders().find(item => item.orderNo === 'DEMO-MAIL-CXL-002')!
  const facts = order.sellerCancellation!
  facts.purchasedAt = '2026-11-20T10:00:00+08:00'
  return { order, facts }
}

const now = new Date('2026-11-24T10:00:00+08:00')

describe('站内信卖家发起取消资格', () => {
  it('整单无实发、无在途仓库执行且平台准入后允许提交确认', () => {
    expect(sellerCancellationBlockedReason(eligibleOrder().order, now)).toBe('')
  })

  it('分别拦截已实发、仓库仍执行及仓库结论未知', () => {
    const { order, facts } = eligibleOrder()
    facts.shippedQuantity = 1
    expect(sellerCancellationBlockedReason(order, now)).toContain('实际发货记录')
    facts.shippedQuantity = 0
    facts.activeWarehouseExecution = true
    expect(sellerCancellationBlockedReason(order, now)).toContain('未结束的仓库执行')
    facts.activeWarehouseExecution = null
    expect(sellerCancellationBlockedReason(order, now)).toContain('仓库执行状态待核实')
  })

  it('核对成交期限和平台取消资格', () => {
    const { order, facts } = eligibleOrder()
    facts.purchasedAt = '2026-10-25T09:59:59+08:00'
    expect(sellerCancellationBlockedReason(order, now)).toContain('超过 30 天')
    facts.purchasedAt = '2026-11-20T10:00:00+08:00'
    facts.platformEligible = null
    expect(sellerCancellationBlockedReason(order, now)).toContain('eBay 取消资格待核实')
    facts.platformEligible = false
    facts.platformReason = '已有退货申请，请查看原申请。'
    expect(sellerCancellationBlockedReason(order, now)).toBe(facts.platformReason)
  })

  it('包裹已出库时拦截取消，汇总零件数待核实', () => {
    const { order, facts } = eligibleOrder()
    facts.outbounds = [{ packageId: '包裹 1', status: '已出库' }]
    expect(getSellerCancellationShipping(order).quantity).toBeNull()
    expect(sellerCancellationBlockedReason(order, now)).toContain('实际发货记录')
  })

  it('区分出库资料缺失与已终止包裹，取得跟踪号不会作为已发货依据', () => {
    const { order, facts } = eligibleOrder()
    facts.outbounds = null
    expect(sellerCancellationBlockedReason(order, now)).toContain('包裹出库状态待核实')
    facts.outbounds = [{ packageId: '包裹 1', status: '已取消', trackingNumber: 'DEMO-TRACK-VOID' }]
    expect(sellerCancellationBlockedReason(order, now)).toBe('')
    order.omsStatus = '已发货'
    expect(sellerCancellationBlockedReason(order, now)).toContain('实际发货记录')
  })
})
