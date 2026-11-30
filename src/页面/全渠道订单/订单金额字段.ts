import type { 金额, 订单金额 } from './类型'

// 释义来源：PRD/订单单据字段标准.md，第 6.4 节 oms_order_amount。
const 订单金额字段 = [
  { key: 'orderAmount', label: '订单总金额', description: '买家结账的含税总金额，包含优惠后的商品金额、客付运费及已计入结账总额的税费等项目。' },
  { key: 'taxExclusiveOrderAmount', label: '不含税总金额', description: '订单总金额减去已计入的税额。税额无法核实时按 0 计算，结果与订单总金额相同。' },
  { key: 'buyerPaidShipping', label: '客付运费', description: '买家为本订单支付的运费，与店铺后台显示的客付运费一致。' },
  { key: 'buyerPaidTax', label: '客付税费', description: '买家结账时为本订单支付的税费，如销售税、增值税（VAT）或商品及服务税（GST）。暂无税费资料时显示「—」。' },
  { key: 'transactionFee', label: '交易费', description: '本订单因平台交易产生的费用，如佣金或支付处理费。具体包含哪些费用，以订单所属平台提供的交易费用信息为准。' },
  { key: 'platformSubsidy', label: '平台补贴', description: '由平台为本订单承担的补贴金额。' },
  { key: 'otherFee', label: '其他费用', description: '平台为本订单列明的其他费用合计，不包含已单独列示的客付运费、客付税费、交易费和平台补贴。' },
] as const

const 金额精度 = 100_000_000n

function 读取定点金额(value: string | undefined): bigint | undefined {
  const match = /^([+-]?)(\d+)(?:\.(\d{1,8}))?$/.exec(value?.trim() ?? '')
  if (!match) return undefined
  const [, sign, whole, fraction = ''] = match
  const absolute = BigInt(whole! + fraction.padEnd(8, '0'))
  return sign === '-' ? -absolute : absolute
}

function 计算不含税总金额({ orderAmount, buyerPaidTax }: 订单金额): 金额 | undefined {
  const currency = orderAmount?.currency.trim()
  const total = 读取定点金额(orderAmount?.value)
  if (!currency || total === undefined) return undefined

  // 标准订单金额的同币种客付税费为原型中已计入总额的税额。
  const tax = buyerPaidTax?.currency.trim() === currency ? 读取定点金额(buyerPaidTax.value) : undefined
  if (!tax) return orderAmount

  const net = total - tax
  const absolute = net < 0n ? -net : net
  const fraction = (absolute % 金额精度).toString().padStart(8, '0')
  return { value: `${net < 0n ? '-' : ''}${absolute / 金额精度}.${fraction}`, currency }
}

export function 订单金额展示项(amount: 订单金额) {
  return 订单金额字段.map(项 => ({
    ...项,
    value: 项.key === 'taxExclusiveOrderAmount' ? 计算不含税总金额(amount) : amount[项.key],
  }))
}
