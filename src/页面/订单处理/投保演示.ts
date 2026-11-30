import type { 全渠道订单, 订单路由, 人工发货分配, 履约单摘要 } from '../全渠道订单/类型'
import { 保存包裹投保 } from './履约投保'

/** 可在待推单队列按店铺、投保结果定位。价格为空的一行仅影响自己的包裹。 */
export function 创建投保演示(创建: (序号: number, 覆盖?: Partial<全渠道订单>) => 全渠道订单, 路由: 订单路由) {
  const 时间 = '2026-11-24 09:05:00 UTC+8'
  function 订单(序号: number, 名称: string, 单价: string, 数量: number) {
    const 单 = 创建(810 + 序号, { systemOrderNo: 'OMS-INS-' + 名称, storeId: 'demo-insurance', storeName: '投保规则演示店',
      defaultRoute: { ...路由 }, processingStatus: '待推单', orderedAt: 时间, shipByAt: '2026-11-26 18:00:00 UTC+8' })
    const 行 = 单.items[0]!
    行.externalLineId = 名称 + '-1'
    行.orderedQuantity = 数量
    行.fulfillableQuantity = 数量
    行.currencyCode = 'USD'
    行.unitPrice = { value: 单价, currency: 'USD' }
    行.itemTotal = { value: String(Number(单价) * 数量), currency: 'USD' }
    行.actualReceived = { ...行.itemTotal }
    单.amount = { orderAmount: { ...行.itemTotal } }
    单.reviews.push({ round: 1, type: '人工审核', triggerSource: '演示审核', status: '已通过', completedAt: 时间 })
    return 单
  }
  function 分配(单: 全渠道订单, 数量: number, 行号 = 0): 人工发货分配 {
    return { orderNo: 单.systemOrderNo, externalLineId: 单.items[行号]!.externalLineId, quantity: 数量 }
  }
  function 包裹(名称: string, 来源: 全渠道订单[], 行: 人工发货分配[], 方案?: string) {
    const 包: 履约单摘要 = { fulfillmentOrderNo: 'FL-INS-' + 名称, status: '待执行', isActive: true,
      route: { ...路由 }, plannedQuantity: 行.reduce((总, 明细) => 总 + 明细.quantity, 0), shippedQuantity: 0, items: 行, manualPlanId: 方案 }
    for (const 单 of 来源) 单.fulfillmentOrders.push(structuredClone(包))
    保存包裹投保(包, 来源, 时间)
  }
  const 普通 = 订单(1, 'STANDARD', '100', 1)
  const 拆单 = 订单(2, 'SPLIT', '40', 4)
  const 合单甲 = 订单(3, 'MERGE-A', '65', 1)
  const 合单乙 = 订单(4, 'MERGE-B', '50', 1)
  const 缺价 = 订单(5, 'CHECK', '125', 1)
  缺价.items.push({ ...缺价.items[0]!, externalLineId: 'CHECK-2', unitPrice: { currency: 'USD', value: '' } })
  包裹('STANDARD', [普通], [分配(普通, 1)])
  包裹('SPLIT-1', [拆单], [分配(拆单, 3)], 'INS-SPLIT')
  包裹('SPLIT-2', [拆单], [分配(拆单, 1)], 'INS-SPLIT')
  包裹('MERGE', [合单甲, 合单乙], [分配(合单甲, 1), 分配(合单乙, 1)], 'INS-MERGE')
  包裹('CHECK-1', [缺价], [分配(缺价, 1)], 'INS-CHECK')
  包裹('CHECK-2', [缺价], [分配(缺价, 1, 1)], 'INS-CHECK')
  return [普通, 拆单, 合单甲, 合单乙, 缺价]
}
