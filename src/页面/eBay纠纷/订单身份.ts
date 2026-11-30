import type { 全渠道订单 } from '../全渠道订单/类型'
import type { DisputeRecord } from './类型'

/** 按店铺和 eBay 订单标识唯一定位，交叉校验买家及系统订单身份。 */
export function resolveDisputeOrderIdentity(
  row: Pick<DisputeRecord, 'shopId' | 'orderId' | 'buyer'>, orders: readonly 全渠道订单[], sourceSystemId?: string,
): 全渠道订单 | undefined {
  if (![row.shopId, row.orderId, row.buyer].every(id => id.trim())) return
  const candidates = orders.filter(order => order.platformCode === 'eBay' && order.storeId === row.shopId &&
    (order.platformOrderId === row.orderId || (!order.platformOrderId && order.platformOrderNo === row.orderId)))
  if (candidates.length !== 1) return
  const order = candidates[0]!
  if (!order.systemOrderNo.trim() || order.buyerExternalId !== row.buyer || (sourceSystemId && sourceSystemId !== order.systemOrderNo)) return
  if (orders.filter(item => item.systemOrderNo === order.systemOrderNo).length === 1) return order
}
