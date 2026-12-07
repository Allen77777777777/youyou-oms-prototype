import { describe, expect, it } from 'vitest'
import type { 全渠道订单 } from '../全渠道订单/类型'
import { 创建作业样例, 共享订单 } from '../订单处理/演示会话'
import { 共享订单备注, 追加订单备注 } from '../订单处理/订单备注模型'
import { 执行待审核规则轮次 } from '../订单处理/审单规则执行'
import { 共享规则 } from './演示会话'
import { 中台比价汇率快照 } from './比价汇率资料'
import { 试算规则, type 订单规则, type 规则条件 } from './规则逻辑'
import { 审单运费输入快照 } from './审单条件判定'

const 汇率 = { source: '中台测试', effectiveAt: '2026-12-07T00:00:00Z', snapshotId: 'FX-TEST',
  rates: [{ currencyCode: 'USD', cnyRate: '7.000001' }, { currencyCode: 'EUR', cnyRate: '7.1' }] }
const 金额条件 = (operator: 规则条件['operator'], value: string, currency: string): 规则条件 => ({ field: 'estimatedShippingCost', operator, value, currency })
const 数量条件 = (quantity: string): 规则条件 => ({ field: 'systemSkuQuantity', operator: '介于', value: quantity, upperValue: quantity })
const 备注条件 = (booleanValue: boolean): 规则条件 => ({ field: 'hasSystemNote', operator: '等于', value: '', booleanValue })
const 标志条件 = (values: string[]): 规则条件 => ({ field: 'orderFlags', operator: '包含', values, value: '' })
function 新规则(conditions: 规则条件[]): 订单规则 {
  return { id: 'test-review', type: '审单规则', enabled: true, priority: 1, name: '审单条件测试', action: '人工审核', mode: '全部满足', conditions, version: 1, note: '', updatedAt: '' }
}
function 放入运费结果(order: 全渠道订单, amount: string) {
  order.reviewFreightQuote = { orderNo: order.systemOrderNo, quoteId: 'TEST-QUOTE', status: '成功', inputSnapshot: 审单运费输入快照(order), totalAmount: amount, currencyCode: 'USD' }
}
function 判定(order: 全渠道订单, condition: 规则条件, rates?: typeof 汇率) {
  return 试算规则([新规则([condition])], order, '审单规则', [], [], [], rates).trace[0]!
}

describe('审单条件取数和正式执行', () => {
  it('同币严格比较含零值；跨币使用同一快照，精确区分等于与相差百万分之一', () => {
    const order = 创建作业样例(1)
    放入运费结果(order, '1.00')
    expect(判定(order, 金额条件('等于', '1', 'USD')).matched).toBe(true)
    expect(判定(order, 金额条件('大于', '7.000000', 'CNY'), 汇率).matched).toBe(true)
    expect(判定(order, 金额条件('等于', '7.000001', 'CNY'), 汇率).matched).toBe(true)
    expect(判定(order, 金额条件('小于', '7.000001', 'CNY'), 汇率).matched).toBe(false)
    expect(判定(order, 金额条件('小于', '1', 'EUR'), 汇率).matched).toBe(true)
    expect(判定(order, 金额条件('等于', '7', 'CNY')).pending).toBe(true)
    expect(判定(order, 金额条件('小于', '1', 'EUR'), { ...汇率, rates: 汇率.rates.slice(0, 1) }).pending).toBe(true)
    放入运费结果(order, '0')
    expect(判定(order, 金额条件('等于', '0.00', 'USD')).matched).toBe(true)
  })
  it('失败、缺失、跨单及改址前的报价均待核实，即使订单已有客付运费', () => {
    const order = 创建作业样例(1)
    const condition = 金额条件('小于', '80', 'USD')
    expect(order.amount.buyerPaidShipping).toBeDefined()
    expect(判定(order, condition).pending).toBe(true)
    放入运费结果(order, '2')
    order.reviewFreightQuote!.status = '失败'
    expect(判定(order, condition).pending).toBe(true)
    order.reviewFreightQuote!.status = '成功'
    order.reviewFreightQuote!.orderNo = 'another-order'
    expect(判定(order, condition).pending).toBe(true)
    放入运费结果(order, '2')
    order.address.postalCode = '01234'
    expect(判定(order, condition).pending).toBe(true)
  })
  it('一般订单缺报价时继续下一条，规则拆单后的订单在同一位置暂停试算', () => {
    const order = 创建作业样例(1)
    const hold = 新规则([金额条件('大于', '10', 'USD')])
    const fallback = { ...新规则([{ field: 'platformCode', operator: '等于', value: order.platformCode }]), id: 'fallback', name: '自动规则', priority: 2, action: '自动审核' }
    expect(试算规则([hold, fallback], order, '审单规则').hit?.id).toBe(fallback.id)
    order.manualShippingPlan = {
      id: 'split-plan', kind: '拆分发货', orderNos: [order.systemOrderNo], reason: '按件拆分', updatedAt: 汇率.effectiveAt,
      packages: ['P1', 'P2'].map(key => ({ key, route: order.defaultRoute!, items: [] })),
      createdByRule: { executionId: 'split-attempt', rules: [], appliedAt: 汇率.effectiveAt, sourceVersion: 1 },
    }
    const preview = 试算规则([hold, fallback], order, '审单规则')
    expect(preview.hit).toBeUndefined()
    expect(preview.blockedRule?.rule.id).toBe(hold.id)
    expect(preview.blockedRule?.configError).toContain('试算运费结果')
  })
  it('整单按映射后的系统 SKU 去重计种类数，重复商品行和订购件数不改变结果', () => {
    const order = 创建作业样例(1)
    const item = order.items[0]!
    order.items = [
      { ...item, externalLineId: 'A', platformSku: 'PA', systemSku: 'SYS1', orderedQuantity: 2 },
      { ...item, externalLineId: 'B', platformSku: 'PB', systemSku: 'SYS1', orderedQuantity: 3 },
      { ...item, externalLineId: 'C', platformSku: 'PA', systemSku: 'SYS2', orderedQuantity: 4 },
    ]
    expect(判定(order, 数量条件('2')).matched).toBe(true)
    expect(判定(order, 数量条件('3')).matched).toBe(false)
    expect(判定(order, 数量条件('5')).matched).toBe(false)
    expect(判定(order, 数量条件('9')).matched).toBe(false)
    expect(判定(order, { ...数量条件('1'), lowerInclusive: false, upperValue: '3', upperInclusive: false }).matched).toBe(true)
    expect(判定(order, { ...数量条件('2'), lowerInclusive: false, upperValue: '3' }).matched).toBe(false)
    expect(判定(order, { ...数量条件('1'), upperValue: '2', upperInclusive: false }).matched).toBe(false)
    order.items[2]!.orderedQuantity = Number.NaN
    expect(判定(order, 数量条件('2')).matched).toBe(true)
  })
  it('即使已知行达到阈值，商品行的系统 SKU 为空、映射冲突或全单没有商品行均为资料未知', () => {
    const order = 创建作业样例(1)
    const item = order.items[0]!
    order.items = [{ ...item, systemSku: 'SYS1' }, { ...item, externalLineId: 'B', systemSku: ' ' }]
    expect(判定(order, 数量条件('1')).pending).toBe(true)
    order.items[1]!.systemSku = 'SYS1'
    order.items[1]!.skuResolutionStatus = '冲突'
    expect(判定(order, 数量条件('1')).pending).toBe(true)
    order.items = []
    expect(判定(order, 数量条件('0')).pending).toBe(true)
  })
  it('按本单备注及业务标志与前两项联合判断，试算及正式审核使用相同资料', () => {
    const orders = 共享订单.value, rules = 共享规则.value, notes = 共享订单备注.value, rates = 中台比价汇率快照.value
    try {
      const source = orders.find(row => row.systemOrderNo === 'OMS260910-FLAG-02')!
      const order: 全渠道订单 = JSON.parse(JSON.stringify(source))
      order.tags = ['退']
      order.address.buyerMessage = '订单留言'
      共享订单.value = [order]
      共享订单备注.value = []
      中台比价汇率快照.value = 汇率
      expect(判定(order, 备注条件(false)).matched).toBe(true)
      expect(判定(order, 标志条件(['EBAY_MESSAGE', 'CANCEL'])).matched).toBe(true)
      expect(判定(order, 标志条件(['REFUND'])).matched).toBe(false)
      追加订单备注('其他订单', '只属于其他订单')
      expect(判定(order, 备注条件(true)).matched).toBe(false)
      追加订单备注(order.systemOrderNo, '前轮需核对包装', 'previous-rule')
      放入运费结果(order, '1.00')
      const rule = 新规则([金额条件('等于', '7.000001', 'CNY'), 数量条件(String(new Set(order.items.map(item => item.systemSku)).size)), 备注条件(true), 标志条件(['EBAY_MESSAGE'])])
      共享规则.value = [rule]
      expect(试算规则([rule], order, '审单规则').hit?.id).toBe(rule.id)
      expect(执行待审核规则轮次('立即执行')).toMatchObject({ 人工截留: 1, 未匹配转异常: 0 })
      expect(order.reviews[order.reviews.length - 1]?.decisionNote).toContain(rule.name)
    } finally {
      共享订单.value = orders
      共享规则.value = rules
      共享订单备注.value = notes
      中台比价汇率快照.value = rates
    }
  })
})
