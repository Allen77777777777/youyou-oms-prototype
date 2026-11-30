import type { RelatedOrder } from './类型'

const cancellationWindowMs = 30 * 24 * 60 * 60 * 1000
const activeOutboundStates = new Set(['下单中', '待出库', '出库异常', '取消中'])

export function getSellerCancellationShipping(order: RelatedOrder) {
  const facts = order.sellerCancellation
  const outbounds = facts?.outbounds ?? null
  const quantity = facts?.shippedQuantity
  const quantityKnown = typeof quantity === 'number' && Number.isSafeInteger(quantity) && quantity >= 0
  const shipped = order.omsStatus === '已发货' || (quantityKnown && quantity > 0)
    || Boolean(outbounds?.some(parcel => parcel.status === '已出库'))
  const verifiedQuantity = quantityKnown && (!shipped || quantity > 0) ? quantity : null
  const executing = outbounds?.some(parcel => parcel.status !== null && activeOutboundStates.has(parcel.status))
    ? true : facts?.activeWarehouseExecution ?? null
  return { shipped, quantity: verifiedQuantity, executing, outbounds }
}

export function sellerCancellationBlockedReason(order: RelatedOrder, now = new Date()): string {
  const facts = order.sellerCancellation
  const shipping = getSellerCancellationShipping(order)
  if (shipping.shipped) return '订单已有实际发货记录，无法发起整单取消。'
  if (!facts?.marketplaceId || !facts.site) return '取消资格待核实，请先核对订单的站点及履约资料。'
  const purchasedAt = Date.parse(facts.purchasedAt)
  const elapsed = now.getTime() - purchasedAt
  if (!/(?:Z|[+-]\d{2}:\d{2})$/.test(facts.purchasedAt) || !Number.isFinite(elapsed) || elapsed < 0) return '成交时间待核实，请先核对订单。'
  if (elapsed > cancellationWindowMs) return '订单已超过 30 天取消期限。'
  if (shipping.quantity === null) return '实际发货数量待核实，请先核对仓库记录。'
  if (shipping.executing === true) return '订单仍有未结束的仓库执行，请先核实仓库处理结果。'
  if (shipping.executing !== false) return '仓库执行状态待核实，请先核对仓库记录。'
  if (!shipping.outbounds || shipping.outbounds.some(parcel => !parcel.status)) return '包裹出库状态待核实，请先核对仓库记录。'
  if (facts.payment !== 'paid' && facts.payment !== 'unpaid') return '付款状态待核实，请先核对订单。'
  if (facts.platformEligible === false) return facts.platformReason || '订单当前不符合 eBay 取消条件，请核对平台订单状态。'
  if (facts.platformEligible !== true) return 'eBay 取消资格待核实，请稍后重新查询。'
  return ''
}
