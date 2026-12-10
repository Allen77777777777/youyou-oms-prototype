import { describe, expect, it } from 'vitest'
import 发布输入 from './Temu沙盒订单.json'
import { 生成Temu沙盒订单, type Temu沙盒快照 } from './Temu沙盒订单适配'
import { 格式化金额, 获取OMS状态说明, 获取平台状态筛选值, 获取平台状态说明 } from './订单工具'

type 订单回复 = Temu沙盒快照['shops'][number]['orders'][number]

function 合成快照(): Temu沙盒快照 {
  const 卖家行 = { orderSn: 'O-DEMO-1', orderStatus: 2, fulfillmentType: 'fulfillBySeller', skuId: 'SKU-DEMO-1', originalOrderQuantity: 2, canceledQuantityBeforeShipment: 1, quantity: 1 }
  const 平台行 = { orderSn: 'O-DEMO-2', orderStatus: 3, fulfillmentType: 'fulfillByCooperativeWarehouse', skuId: 'SKU-DEMO-2', originalOrderQuantity: 1, quantity: 1 }
  function 创建订单(标识: string, 状态: number, 子单: 订单回复['orderList']): 订单回复 {
    return {
      parentOrderMap: {
        parentOrderSn: `PO-DEMO-${标识}`, parentOrderStatus: 状态, parentOrderTime: 1796601600,
        orderPaymentType: 'PPD', regionName1: 'Germany',
      },
      orderList: 子单.map(行 => ({ ...行 })),
    }
  }
  return {
    syncedAt: '2026-12-09T00:00:00Z', shops: [{ siteCode: 'DE', mallId: 'DEMO-MALL-DE', mallType: 100, orders: [
      创建订单('MIXED', 2, [卖家行, 平台行]),
      创建订单('PLATFORM', 4, [平台行]),
      创建订单('SELLER-SHIPPED', 4, [卖家行]),
      创建订单('PARTIAL', 51, [卖家行]),
    ] }],
  }
}

describe('Temu 沙盒订单投影', () => {
  it('发布原型不包含外部沙盒订单', () => {
    expect(发布输入.shops).toEqual([])
    expect(生成Temu沙盒订单(发布输入)).toEqual([])
  })

  it('保留混合履约父单全部子单，按已识别的卖家履约范围准入', () => {
    const [混合, 平台, 已发货] = 生成Temu沙盒订单(合成快照())
    expect(混合).toMatchObject({ fulfillmentMode: '混合履约', platformOrderStatus: '2', processingStatus: '待审核', fulfillmentOrders: [] })
    expect(混合!.items).toMatchObject([{ fulfillmentMode: '自配送', fulfillableQuantity: 1 }, { fulfillmentMode: '平台履约', platformLineStatusRaw: '3' }])
    expect(平台!.processingStatus).toBeUndefined()
    expect(获取OMS状态说明(平台!).text).toBe('不适用')
    expect(已发货).toMatchObject({ processingStatus: '不发货' })
    expect(获取平台状态说明(已发货!).text).toBe('已发货')
    expect(获取平台状态筛选值(已发货!)).toBe('Temu:4')
  })

  it('展示本土销售 SKU，保留缺失资料和部分履约中未核实的应发量', () => {
    const [混合,,, 部分履约] = 生成Temu沙盒订单(合成快照())
    expect(混合!.items[0]).toMatchObject({ externalLineId: 'O-DEMO-1', platformSku: 'SKU-DEMO-1', orderedQuantity: 2, fulfillableQuantity: 1, skuResolutionStatus: '待解析' })
    expect(混合!.items[0]!.systemSku).toBeUndefined()
    expect(混合!.address).toEqual({ countryCode: 'DE', fullName: '', addressLine1: '' })
    expect(格式化金额(混合!.amount.orderAmount)).toBe('—')
    expect(部分履约!.processingStatus).toBe('待审核')
    expect(部分履约!.items[0]!.fulfillableQuantity).toBeUndefined()
  })

  it('仅将值为 1 的买家待决标签转为异常，待确认父单留在全渠道', () => {
    const 快照 = 合成快照()
    const 父单 = 快照.shops[0]!.orders[0]!.parentOrderMap
    父单.parentOrderLabel = [{ name: 'pending_buyer_cancellation', value: 0 }, { name: 'pending_buyer_address_change', value: 1 }]
    expect(生成Temu沙盒订单(快照)[0]).toMatchObject({ processingStatus: '异常', blockReason: '买家改址申请处理中', platformOrderStatus: '2' })
    父单.parentOrderStatus = 1
    expect(生成Temu沙盒订单(快照)[0]!.processingStatus).toBeUndefined()
  })
})
