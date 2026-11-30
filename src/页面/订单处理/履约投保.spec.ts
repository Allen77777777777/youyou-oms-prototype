import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { 运行自动推单轮次 } from '../业务配置/自动推单执行'
import { 共享规则 } from '../订单规则/演示会话'
import type { 订单规则 } from '../订单规则/规则逻辑'
import { 共享订单, 仓库执行记录, 创建作业样例, 当前版本, 执行演示审核, 执行演示推单, 推单阻断原因, 重新判定包裹投保, 演示路由, 订单版本 } from './演示会话'
import { 创建投保演示 } from './投保演示'
import { 默认订单处理筛选, 命中订单处理筛选 } from './筛选模型'

const initialOrders = 共享订单.value, initialRules = 共享规则.value, initialExec = 仓库执行记录.value, initialVersions = 订单版本.value
const threshold: 订单规则 = { id: 'TEST-INS', name: '美元投保门槛', type: '投保规则', enabled: true, priority: 10,
  mode: '全部满足', conditions: [{ field: 'packageGoodsAmount', operator: '大于', value: '100', currency: 'USD' }],
  action: '本包裹需要投保', updatedAt: '', version: 1, note: '' }
beforeEach(() => {
  共享规则.value = [structuredClone(threshold)]
  共享订单.value = 创建投保演示(创建作业样例, 演示路由[0]!)
  仓库执行记录.value = []
  订单版本.value = {}
})
afterEach(() => {
  共享订单.value = initialOrders; 共享规则.value = initialRules; 仓库执行记录.value = initialExec; 订单版本.value = initialVersions
})
const order = (id: string) => 共享订单.value.find(o => o.systemOrderNo === 'OMS-INS-' + id)!

describe('履约投保与推单', () => {
  it('初始演示规则真实判定六个包，并可以从两张来源订单查看共享结果', () => {
    const data = new Map(initialOrders.filter(o => o.storeId === 'demo-insurance').flatMap(o => o.fulfillmentOrders.map(f => [f.fulfillmentOrderNo, f.insuranceRequired] as const)))
    expect(Object.fromEntries(data)).toEqual({ 'FL-INS-STANDARD': false, 'FL-INS-SPLIT-1': true, 'FL-INS-SPLIT-2': false, 'FL-INS-MERGE': true, 'FL-INS-CHECK-1': true, 'FL-INS-CHECK-2': null })
  })
  it('审核时按来源实发计划数固化投保，编辑门槛后首次推单读取原决定', () => {
    const o = order('STANDARD')
    o.fulfillmentOrders = []
    o.reviews = []
    o.processingStatus = '待审核'
    o.items[0]!.unitPrice.value = '110'
    expect(执行演示审核(o.systemOrderNo, 当前版本(o.systemOrderNo)).成功).toBe(true)
    const f = o.fulfillmentOrders[0]!
    expect(f.insuranceRequired).toBe(true)
    expect(f.insuranceDecision?.amount?.value).toMatch(/^110(?:\.0+)?$/)
    共享规则.value[0]!.enabled = false
    expect(执行演示推单(o.systemOrderNo, f.fulfillmentOrderNo, 当前版本(o.systemOrderNo)).成功).toBe(true)
    expect(仓库执行记录.value[0]!.insuranceRequired).toBe(true)
    expect(重新判定包裹投保(f.fulfillmentOrderNo).成功).toBe(false)
  })
  it('只按平台 SKU 投保时，缺价订单可审核并按冻结的履约结论推单', () => {
    const o = order('STANDARD')
    const item = o.items[0]!
    o.fulfillmentOrders = []
    o.reviews = []
    o.processingStatus = '待审核'
    item.unitPrice.value = ''
    const rule = 共享规则.value[0]!
    rule.name = '易碎品 SKU 投保'
    rule.conditions = [{ field: 'platformSku', operator: '等于', value: item.platformSku! }]

    expect(执行演示审核(o.systemOrderNo, 当前版本(o.systemOrderNo)).成功).toBe(true)
    const pkg = o.fulfillmentOrders[0]!
    expect(pkg.insuranceDecision).toMatchObject({ required: true, ruleName: rule.name })
    expect(pkg.insuranceDecision?.threshold).toBeUndefined()
    expect(pkg.insuranceDecision?.amount).toBeUndefined()
    rule.enabled = false
    expect(执行演示推单(o.systemOrderNo, pkg.fulfillmentOrderNo, 当前版本(o.systemOrderNo)).成功).toBe(true)
    expect(仓库执行记录.value[0]?.insuranceRequired).toBe(true)
  })
  it('缺价包暂停，自动推单只提交同订单的可推兄弟包，资料修复后按原门槛重判', () => {
    const o = order('CHECK')
    共享订单.value = [o]
    const [ready, missing] = o.fulfillmentOrders
    expect(ready!.insuranceRequired).toBe(true)
    expect(missing!.insuranceRequired).toBeNull()
    expect(执行演示推单(o.systemOrderNo, missing!.fulfillmentOrderNo, 当前版本(o.systemOrderNo)).信息).toContain('投保待核实')
    const batch = 运行自动推单轮次()!
    expect(batch.rows.map(x => [x.fulfillmentNo, x.status])).toEqual([[ready!.fulfillmentOrderNo, '已提交'], [missing!.fulfillmentOrderNo, '拦截']])
    const originalTime = ready!.insuranceDecision!.evaluatedAt
    共享规则.value = []
    o.items[1]!.unitPrice.value = '135'
    expect(重新判定包裹投保(missing!.fulfillmentOrderNo)).toMatchObject({ 成功: true, 待核查: false })
    expect(missing!.insuranceRequired).toBe(true)
    expect(ready!.insuranceDecision!.evaluatedAt).toBe(originalTime)
    expect(推单阻断原因(o, missing!.fulfillmentOrderNo)).toEqual([])
  })
  it('共享履约使用两个来源行且只推一次，可按包裹筛选是否投保', () => {
    const a = order('MERGE-A'), b = order('MERGE-B')
    expect(a.fulfillmentOrders[0]!.insuranceDecision).toEqual(b.fulfillmentOrders[0]!.insuranceDecision)
    expect(a.fulfillmentOrders[0]!.insuranceDecision!.amount?.value).toMatch(/^115(?:\.0+)?$/)
    共享订单.value = [a, b]
    expect(运行自动推单轮次()?.submitted).toBe(1)
    expect(仓库执行记录.value[0]!.订单号).toEqual([a.systemOrderNo, b.systemOrderNo])
    const criteria = 默认订单处理筛选(); criteria.insurance = ['是']
    const match = (o: typeof a) => 命中订单处理筛选({ key: o.fulfillmentOrders[0]!.fulfillmentOrderNo, stage: '待推单', order: o, fulfillment: o.fulfillmentOrders[0] }, criteria, { orders: [o], inventory: {}, flags: () => [] })
    expect(match(a)).toBe(true)
    criteria.insurance = ['否']
    expect(match(a)).toBe(false)
  })
  it('存量缺字段的历史执行保留空值，已确定投保及在途请求不能用重判覆盖', () => {
    const o = order('STANDARD'), f = o.fulfillmentOrders[0]!
    expect(f.insuranceRequired).toBe(false)
    expect(重新判定包裹投保(f.fulfillmentOrderNo).成功).toBe(false)
    delete f.insuranceDecision; delete f.insuranceRequired
    仓库执行记录.value.push({ 履约单号: f.fulfillmentOrderNo, 订单号: [o.systemOrderNo], 出库单号: 'OLD', 状态: '下单中', 待核查: true, 原因: '', 更新时间: '' })
    expect(重新判定包裹投保(f.fulfillmentOrderNo).成功).toBe(false)
    expect(f.insuranceRequired).toBeUndefined()
  })
})
