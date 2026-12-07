import type { 全渠道订单 } from '../全渠道订单/类型'
import { ebayOrderSession } from '../eBay订单/会话'
import { 订单标志演示证据 } from '../订单处理/订单标志演示'
import { 计算订单标志 } from '../订单处理/订单标志模型'
import { 获取订单备注 } from '../订单处理/订单备注模型'
import { 是否支持比价币种 } from './比价币种'
import { 解析精确十进制, 比较精确金额, 精确金额相乘, 校验比价汇率快照, type 比价汇率快照 } from './比价汇率'
import { 读取范围边界, 读取条件多选值, type 规则条件 } from './规则条件定义'

/** 地址、商品或发货安排变更后，旧报价不能作为当前订单的审单依据。 */
export function 审单运费输入快照(order: 全渠道订单): string {
  const { buyerMessage: _buyerMessage, ...address } = order.address
  return JSON.stringify({
    orderNo: order.systemOrderNo, store: order.storeId, address, route: order.defaultRoute,
    items: order.items, packages: order.manualShippingPlan?.packages, splitDraft: order.ruleSplitDraft?.packages,
    activeFulfillments: order.fulfillmentOrders.filter(row => row.isActive).map(row => [row.fulfillmentOrderNo, row.route, row.items]),
  })
}

export function 读取审单标志(order: 全渠道订单) {
  return 计算订单标志(order, 订单标志演示证据, ebayOrderSession.value).map(flag => flag.code)
}

export function 订单有系统备注(order: 全渠道订单) {
  return 获取订单备注(order.systemOrderNo).some(note => !!note.note_content.trim())
}

function 比较审单运费(condition: 规则条件, order: 全渠道订单, snapshot?: 比价汇率快照): boolean | undefined {
  const quote = order.reviewFreightQuote
  if (!quote || quote.orderNo !== order.systemOrderNo || !quote.quoteId?.trim() || quote.status !== '成功' ||
    quote.inputSnapshot !== 审单运费输入快照(order) || !是否支持比价币种(quote.currencyCode) || !是否支持比价币种(condition.currency)) return undefined
  let amount = 解析精确十进制(quote.totalAmount)
  let threshold = 解析精确十进制(condition.value)
  if (!amount || !threshold) return undefined
  if (quote.currencyCode !== condition.currency) {
    const { rates, reason } = 校验比价汇率快照(snapshot, [quote.currencyCode, condition.currency])
    if (reason) return undefined
    amount = 精确金额相乘(amount, 解析精确十进制(rates.get(quote.currencyCode))!)
    threshold = 精确金额相乘(threshold, 解析精确十进制(rates.get(condition.currency))!)
  }
  const result = 比较精确金额(amount, threshold)
  return condition.operator === '大于' ? result > 0 : condition.operator === '小于' ? result < 0 : result === 0
}

function 判断系统SKU种类数(condition: 规则条件, order: 全渠道订单): boolean | undefined {
  if (!order.items.length) return undefined
  const skus = new Set<string>()
  for (const item of order.items) {
    const sku = item.systemSku?.trim()
    if (!sku || item.skuResolutionStatus !== '成功') return undefined
    skus.add(sku)
  }
  const count = BigInt(skus.size)
  const bounds = 读取范围边界(condition)
  const lower = bounds.lowerEnabled ? BigInt(condition.value) : undefined
  const upper = bounds.upperEnabled ? BigInt(condition.upperValue!) : undefined
  return (lower === undefined || (bounds.lowerInclusive ? count >= lower : count > lower)) &&
    (upper === undefined || (bounds.upperInclusive ? count <= upper : count < upper))
}

/** 调用前校验配置。undefined 代表执行所需的订单资料尚未取得。 */
export function 判断审单专属条件(condition: 规则条件, order: 全渠道订单, snapshot?: 比价汇率快照): boolean | undefined {
  switch (condition.field) {
    case 'estimatedShippingCost': return 比较审单运费(condition, order, snapshot)
    case 'systemSkuQuantity': return 判断系统SKU种类数(condition, order)
    case 'hasSystemNote': return 订单有系统备注(order) === condition.booleanValue
    case 'orderFlags': {
      const selected = 读取条件多选值(condition)
      return 读取审单标志(order).some(code => selected.includes(code))
    }
  }
}
