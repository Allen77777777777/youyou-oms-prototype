import { describe, expect, it } from 'vitest'
import { 全渠道订单模拟数据 } from '../全渠道订单/模拟数据'
import type { 全渠道订单 } from '../全渠道订单/类型'
import { 创建规则渠道样例 } from './规则路由'
import { 物流渠道条件键 } from './规则渠道条件'
import type { 订单规则, 规则条件 } from './规则逻辑'
import { 判定包裹投保, type 投保包裹 } from './投保规则判定'

const 判断时间 = '2026-11-24T08:00:00+08:00'
const 渠道 = 创建规则渠道样例()
function 来源(orderNo: string, value: string, currency = 'USD') {
  const order: 全渠道订单 = structuredClone(全渠道订单模拟数据[0]!)
  order.systemOrderNo = orderNo
  order.amount.orderAmount = { value: '99999', currency }
  order.amount.buyerPaidShipping = { value: '999', currency }
  order.items = [{ ...order.items[0]!, externalLineId: 'L1', orderedQuantity: 4, fulfillableQuantity: 4,
    currencyCode: currency, unitPrice: { value, currency }, actualReceived: { value: '12345', currency } }]
  return order
}
function 规则(value = '100', currency = 'USD', scopes: 规则条件[] = []): 订单规则 {
  return {
    id: 'INS-A', name: '包裹投保', type: '投保规则', enabled: true, priority: 10, mode: '全部满足',
    conditions: [{ field: 'packageGoodsAmount', operator: '大于', currency, value }, ...scopes],
    action: '本包裹需要投保', version: 1, updatedAt: 判断时间, note: '',
  }
}
function 单包(orderNo: string, quantity: number): 投保包裹 {
  return { plannedQuantity: quantity, items: [{ orderNo, externalLineId: 'L1', quantity }] }
}
function 判断(pkg: 投保包裹, orders: 全渠道订单[], rules = [规则()]) {
  return 判定包裹投保(pkg, orders, rules, 渠道, 判断时间)
}
function 按条件(...conditions: 规则条件[]): 订单规则 {
  return { ...规则(), conditions }
}

describe('按履约包裹判定投保', () => {
  it('只选平台可在缺少金额、币种、商品分配时命中，空条件不直接投保', () => {
    const order = 来源('A', '', '')
    const pkg = { sourceOrderNos: ['A'], plannedQuantity: 1 }
    const result = 判断(pkg, [order], [按条件({ field: 'platformCode', operator: '等于', value: order.platformCode })])
    expect(result).toMatchObject({ required: true, reason: expect.stringContaining('订单平台') })
    expect(result.threshold).toBeUndefined()
    expect(result.amount).toBeUndefined()
    expect(判断(pkg, [order], [按条件()]).required).toBeNull()
  })
  it('平台 SKU 只看分给本包的商品，支持多行精确或关键词并区分大小写', () => {
    const order = 来源('A', '', '')
    order.items[0]!.platformSku = 'Glass-Blue'
    order.items.push({ ...order.items[0]!, externalLineId: 'L2', platformSku: 'Toy-Green' })
    const sibling = { plannedQuantity: 1, items: [{ orderNo: 'A', externalLineId: 'L2', quantity: 1 }] }
    const conditions = (operator: 规则条件['operator'], value: string) => [按条件({ field: 'platformSku', operator, value })]
    const exact = conditions('等于', 'Other\nGlass-Blue')
    expect(判断(单包('A', 1), [order], exact).required).toBe(true)
    expect(判断(sibling, [order], exact).required).toBe(false)
    expect(判断(单包('A', 1), [order], conditions('包含', 'Blue\nRed')).required).toBe(true)
    expect(判断(单包('A', 1), [order], conditions('不等于', 'Glass')).required).toBe(true)
    expect(判断(单包('A', 1), [order], conditions('不包含', 'Blue')).required).toBe(false)
    expect(判断(单包('A', 1), [order], conditions('等于', 'glass-blue')).required).toBe(false)
  })
  it('合单有已知 SKU 命中可定论，未知行不能通过排除条件', () => {
    const a = 来源('A', ''), b = 来源('B', '')
    a.items[0]!.platformSku = ''
    b.items[0]!.platformSku = 'Glass-Blue'
    const pkg = { plannedQuantity: 2, items: [...单包('A', 1).items!, ...单包('B', 1).items!] }
    const test = (operator: 规则条件['operator'], value: string) => 判断(pkg, [a, b], [按条件({ field: 'platformSku', operator, value })])
    expect(test('等于', 'Glass-Blue').required).toBe(true)
    expect(test('不包含', 'Blue').required).toBe(false)
    expect(test('不等于', 'Other')).toMatchObject({ required: null, reason: expect.stringContaining('平台 SKU') })
    expect(test('包含', 'Other').required).toBeNull()
    const missesScope = 按条件({ field: 'platformSku', operator: '不等于', value: 'Other' }, { field: 'countryCode', operator: '等于', value: 'DE' })
    expect(判断(pkg, [a, b], [missesScope]).required).toBe(false)
    const independent = { ...按条件({ field: 'platformSku', operator: '等于', value: 'Glass-Blue' }), id: 'SKU' }
    expect(判断(pkg, [a, b], [规则(), independent])).toMatchObject({ required: true, ruleId: 'SKU' })
    expect(判断(pkg, [b], [independent]).required).toBe(true)
    expect(判断(pkg, [a], [independent]).required).toBeNull()
    expect(判断(pkg, [b], [按条件({ field: 'platformCode', operator: '等于', value: b.platformCode })]).required).toBeNull()
  })
  it('仓库 SKU 按本包实际路由映射，同一商品跨仓独立计算；未知映射不通过否定条件', () => {
    const order = 来源('A', '', '')
    const item = order.items[0]!
    item.systemSku = 'YY-CA-1048-US'
    item.skuResolutionStatus = '成功'
    const west = { warehouse: '万邑通美西仓', warehouseProvider: '万邑通', warehouseAccount: '万邑通 · 北美主体', shippingChannel: '演示渠道', shippingChannelCode: 'DEMO', labelMode: '仓配一体' as const }
    const east = { ...west, warehouse: '谷仓美东仓', warehouseProvider: '谷仓', warehouseAccount: '谷仓 · 北美主体' }
    order.defaultRoute = west
    const rule = 按条件({ field: 'warehouseSku', operator: '等于', value: 'LINK-DEMO-CA-W1' })
    const exclusion = 按条件({ ...rule.conditions[0]!, operator: '不等于' })
    expect(判断({ ...单包('A', 1), route: west }, [order], [rule]).required).toBe(true)
    expect(判断({ ...单包('A', 1), route: east }, [order], [rule]).required).toBe(false)
    expect(判断(单包('A', 1), [order], [exclusion]).required).toBeNull()
    item.systemSku = '没有映射的商品'
    expect(判断({ ...单包('A', 1), route: west }, [order], [exclusion])).toMatchObject({ required: null, reason: expect.stringContaining('仓库 SKU 映射') })
  })
  it('拆单按包内销售数量独立比较，忽略整单金额、实收与运费', () => {
    const orders = [来源('A', '40')]
    expect(判断(单包('A', 3), orders)).toMatchObject({ required: true, amount: { currency: 'USD', value: '120' }, ruleVersion: 1, evaluatedAt: 判断时间 })
    expect(判断(单包('A', 1), orders)).toMatchObject({ required: false, amount: { value: '40' } })
  })
  it('合单逐来源行取价，同SKU、相同行号归入同一包可正确求和', () => {
    const orders = [来源('A', '65'), 来源('B', '50')]
    const pkg: 投保包裹 = { plannedQuantity: 2, sourceOrderNos: ['B', 'A'], items: [单包('A', 1).items![0]!, 单包('B', 1).items![0]!] }
    const result = 判断(pkg, orders)
    expect(result).toMatchObject({ required: true, amount: { currency: 'USD', value: '115' }, threshold: { value: '100', currency: 'USD' } })
    expect(判断(pkg, orders.reverse())).toEqual(result)
    expect(判断({ ...pkg, sourceOrderNos: ['A'] }, orders).required).toBeNull()
    expect(判断(pkg, [orders[0]!]).required).toBeNull()
  })
  it('严格大于、明确零价与八位精度比较，支持前后空格', () => {
    expect(判断(单包('A', 3), [来源('A', ' 0.10000000 ')], [规则('0.3')])).toMatchObject({ required: false, amount: { value: '0.3' } })
    expect(判断(单包('A', 3), [来源('A', '0.10000001')], [规则('0.3')])).toMatchObject({ required: true, amount: { value: '0.30000003' } })
    expect(判断(单包('A', 1), [来源('A', '0')])).toMatchObject({ required: false, amount: { value: '0' } })
    expect(判断(单包('A', 1), [来源('A', '')]).required).toBeNull()
  })
  it('各币种只应用自身门槛，缺失或混币待核，合法不同币种可明确排除', () => {
    expect(判断(单包('A', 1), [来源('A', '101', 'EUR')]).required).toBe(false)
    expect(判断(单包('A', 1), [来源('A', '101', 'EUR')], [规则(), { ...规则('80', 'EUR'), id: 'EUR' }])).toMatchObject({ required: true, ruleId: 'EUR' })
    expect(判断(单包('A', 1), [来源('A', '', 'EUR')]).required).toBe(false)
    const mismatch = 来源('A', '101')
    mismatch.amount.orderAmount.currency = 'EUR'
    expect(判断(单包('A', 1), [mismatch]).required).toBeNull()
    mismatch.amount.orderAmount.currency = 'USD'
    mismatch.items[0]!.unitPrice.currency = ''
    expect(判断(单包('A', 1), [mismatch]).required).toBeNull()
    const pkg = { plannedQuantity: 2, items: [...单包('A', 1).items!, ...单包('B', 1).items!] }
    expect(判断(pkg, [来源('A', '60'), 来源('B', '60', 'EUR')])).toMatchObject({ required: null, reason: expect.stringContaining('多种币种') })
  })
  it('缺失商品、重复来源行、数量冲突、组合子件数量不能估价', () => {
    const order = 来源('A', '120')
    expect(判断({ plannedQuantity: 1, sourceOrderNos: ['A'] }, [order]).required).toBeNull()
    expect(判断({ ...单包('A', 1), plannedQuantity: 2 }, [order]).required).toBeNull()
    expect(判断(单包('A', 5), [order]).required).toBeNull()
    const row = 单包('A', 1).items![0]!
    expect(判断({ plannedQuantity: 2, items: [row, row] }, [order]).required).toBeNull()
    expect(判断({ plannedQuantity: 1, items: [{ ...row, quantityBasis: '组合子件数量' }] }, [order]).required).toBeNull()
  })
  it('只暂停可能适用规则的包裹，明确不符的范围和没有启用规则都可排除', () => {
    const order = 来源('A', '')
    const excluded = 规则('100', 'USD', [{ field: 'countryCode', operator: '等于', value: 'DE' }])
    expect(判断(单包('A', 1), [order], [excluded]).required).toBe(false)
    expect(判断(单包('A', 1), [order], [{ ...规则(), enabled: false }]).required).toBe(false)
    expect(判断(单包('A', 1), [order]).required).toBeNull()
    expect(判断(单包('B', 1), [order, 来源('B', '80')]).required).toBe(false)
  })
  it('仓渠道取本包实际路由，未知的否定条件不能误判，另有明确命中则投保', () => {
    const order = 来源('A', '101')
    const c = 渠道[0]!
    const other = 渠道.find(candidate => candidate.id !== c.id)!
    const route = { ...order.defaultRoute!, shippingChannelId: c.id }
    order.defaultRoute = { ...route, shippingChannelId: other.id }
    const scoped = 规则('100', 'USD', [{ field: 'shippingChannel', operator: '不等于', value: 物流渠道条件键(other) }])
    expect(判断({ ...单包('A', 1), route }, [order], [scoped]).required).toBe(true)
    expect(判断(单包('A', 1), [order], [scoped]).required).toBeNull()
    const definite = { ...规则(), id: 'INS-B', priority: 20 }
    expect(判断(单包('A', 1), [order], [scoped, definite])).toMatchObject({ required: true, ruleId: 'INS-B' })
    expect(判断({ ...单包('A', 1), route }, [order], [definite, scoped])).toMatchObject({ required: true, ruleId: 'INS-A' })
  })
})
