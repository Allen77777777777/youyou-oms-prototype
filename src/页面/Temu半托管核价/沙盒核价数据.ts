import { authorizedStores } from '../Temu店铺授权/授权模型'
import { getSalesSite, type SalesSiteCode } from '../Temu店铺授权/销售站点'
import { getProductKey, productRows, type ProductRow } from '../Temu在线商品/在线商品模型'

export type 核价币种 = string
export type 核价状态 = 0 | 1 | 2 | 3 | 4 | 5
export const 核价状态标签: Record<核价状态, string> = {
  0: '待核价',
  1: '待供应商确认',
  2: '核价通过',
  3: '核价驳回',
  4: '废弃',
  5: '价格同步中',
}

export interface 核价SKU {
  goodsSkuId: string
  platformSku?: string
  systemSku?: string
  skcId?: string
  skcCode?: string
  specification?: string
  catalogProduct?: ProductRow
}

export interface 核价单 {
  orderId: string
  shopId: string
  shopName: string
  siteCode: string
  siteName: string
  siteIds?: readonly number[]
  siteNameList?: readonly string[]
  productId?: string
  productName: string
  catalogProduct?: ProductRow
  status: 核价状态
  canBargain: boolean
  originalAmountMinor: number | null
  originalCurrency: 核价币种 | null
  suggestedAmountMinor: number | null
  suggestedCurrency: 核价币种 | null
  skuLines: 核价SKU[]
  updatedAt: string
  version?: string
  allowConfirm?: boolean
  allowRequote?: boolean
}

export type 核价动作 =
  | { type: 'confirm' }
  | { type: 'requote'; prices: { goodsSkuId: string; amountMinor: number }[]; reason: string }

type 核价提交结果 = { ok: true; order: 核价单 } | { ok: false; message: string }

interface 沙盒核价记录 {
  shopId: string
  siteCode: SalesSiteCode
  siteIds?: readonly number[]
  siteNameList?: readonly string[]
  readAt: string
  orderId: string
  productSkuIdList: string[]
  orderStatus: 核价状态
  canBargain: boolean
  supplyPrice: number
  priceCurrency: 核价币种
  suggestSupplyPrice: number | null
  suggestPriceCurrency: 核价币种 | null
}

const 家居店 = 'DEMO-800001'
const 汽配店 = 'DEMO-800007'
const 欧区家居店 = 'DEMO-800009'

// 站点 ID 沿用同一在线商品样例。店铺、销售站点代码和读取时间来自原型本地记录。
const 美国 = { siteCode: 'US', siteIds: [100], siteNameList: ['美国'] } as const
const 加拿大 = { siteCode: 'CA', siteIds: [702], siteNameList: ['加拿大'] } as const
const 德国 = { siteCode: 'DE', siteIds: [105], siteNameList: ['德国'] } as const
const 法国 = { siteCode: 'FR', siteIds: [157], siteNameList: ['法国'] } as const

// 核价回包样例以核价单表示价格。
const 样例核价单: 沙盒核价记录[] = [
  {
    ...美国, shopId: 家居店, readAt: '2026-12-09T14:20:00+08:00',
    orderId: '900000001208', productSkuIdList: ['91010001001', '91010001008', '91010001002'],
    orderStatus: 1, canBargain: true,
    supplyPrice: 1299, priceCurrency: 'USD', suggestSupplyPrice: 1149, suggestPriceCurrency: 'USD',
  },
  {
    ...美国, shopId: 汽配店, readAt: '2026-12-09T13:05:00+08:00',
    orderId: '900000001207', productSkuIdList: ['91070001001'],
    orderStatus: 1, canBargain: true,
    supplyPrice: 3890, priceCurrency: 'USD', suggestSupplyPrice: 3650, suggestPriceCurrency: 'USD',
  },
  {
    ...加拿大, shopId: 家居店, readAt: '2026-12-09T11:40:00+08:00',
    orderId: '900000001206', productSkuIdList: ['91010001001'],
    orderStatus: 1, canBargain: false,
    supplyPrice: 1190, priceCurrency: 'CAD', suggestSupplyPrice: 1050, suggestPriceCurrency: 'CAD',
  },
  {
    shopId: 家居店, siteCode: 'CA', readAt: '2026-12-09T10:20:00+08:00',
    orderId: '900000001205', productSkuIdList: ['92000000301'],
    orderStatus: 1, canBargain: true,
    supplyPrice: 849, priceCurrency: 'CAD', suggestSupplyPrice: 749, suggestPriceCurrency: 'CAD',
  },
  {
    ...德国, shopId: 欧区家居店, readAt: '2026-12-09T09:45:00+08:00',
    orderId: '900000001204', productSkuIdList: ['91990009001'],
    orderStatus: 0, canBargain: false,
    supplyPrice: 1595, priceCurrency: 'EUR', suggestSupplyPrice: null, suggestPriceCurrency: null,
  },
  {
    ...美国, shopId: 家居店, readAt: '2026-12-08T16:30:00+08:00',
    orderId: '900000001203', productSkuIdList: ['91010001003'],
    orderStatus: 5, canBargain: false,
    supplyPrice: 749, priceCurrency: 'USD', suggestSupplyPrice: 679, suggestPriceCurrency: 'USD',
  },
  {
    ...加拿大, shopId: 家居店, readAt: '2026-12-08T14:12:00+08:00',
    orderId: '900000001202', productSkuIdList: ['91010001005'],
    orderStatus: 2, canBargain: false,
    supplyPrice: 1820, priceCurrency: 'CAD', suggestSupplyPrice: 1780, suggestPriceCurrency: 'CAD',
  },
  {
    ...美国, shopId: 汽配店, readAt: '2026-12-08T11:25:00+08:00',
    orderId: '900000001201', productSkuIdList: ['91070001002'],
    orderStatus: 3, canBargain: false,
    supplyPrice: 890, priceCurrency: 'USD', suggestSupplyPrice: null, suggestPriceCurrency: null,
  },
  {
    ...法国, shopId: 欧区家居店, readAt: '2026-12-08T09:15:00+08:00',
    orderId: '900000001200', productSkuIdList: ['91990009002'],
    orderStatus: 4, canBargain: false,
    supplyPrice: 995, priceCurrency: 'EUR', suggestSupplyPrice: 849, suggestPriceCurrency: 'EUR',
  },
]

export function 关联核价商品资料(
  orders: readonly 核价单[],
  products: readonly ProductRow[] = productRows.value,
): 核价单[] {
  const productByKey = new Map(products.filter(row => row.source === 'SEMI')
    .map(row => [getProductKey(row.shopId, row.skuId), row]))

  return orders.map(order => {
    const skuLines = order.skuLines.map(({ goodsSkuId }) => {
      const catalogProduct = productByKey.get(getProductKey(order.shopId, goodsSkuId))
      if (!catalogProduct) return { goodsSkuId }
      return {
        goodsSkuId,
        platformSku: catalogProduct.merchantSku,
        systemSku: catalogProduct.systemSku,
        skcId: catalogProduct.skcId,
        skcCode: catalogProduct.skcCode,
        specification: catalogProduct.specification,
        catalogProduct,
      }
    })
    const firstProduct = skuLines[0]?.catalogProduct
    const catalogProduct = firstProduct && skuLines.every(line => line.catalogProduct?.goodsId === firstProduct.goodsId)
      ? firstProduct
      : undefined
    return {
      ...order,
      productId: catalogProduct?.goodsId,
      productName: catalogProduct?.title ?? '',
      catalogProduct,
      skuLines,
    }
  })
}

export function 创建沙盒核价单(): 核价单[] {
  const storeNames = new Map(authorizedStores.value.map(store => [store.id, store.name]))
  return 关联核价商品资料(样例核价单.map(record => ({
    orderId: record.orderId,
    shopId: record.shopId,
    shopName: storeNames.get(record.shopId) ?? record.shopId,
    siteCode: record.siteCode,
    siteName: record.siteNameList?.join('、') || getSalesSite(record.siteCode)?.label || record.siteCode,
    siteIds: record.siteIds,
    siteNameList: record.siteNameList,
    productName: '',
    status: record.orderStatus,
    canBargain: record.canBargain,
    originalAmountMinor: record.supplyPrice,
    originalCurrency: record.priceCurrency,
    suggestedAmountMinor: record.suggestSupplyPrice,
    suggestedCurrency: record.suggestPriceCurrency,
    skuLines: record.productSkuIdList.map(goodsSkuId => ({ goodsSkuId })),
    updatedAt: record.readAt,
  })))
}

function 是有效核价金额(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

export function 格式化核价金额(amountMinor: number | null, currency: 核价币种 | null): string {
  if (amountMinor === null || currency === null || !Number.isSafeInteger(amountMinor)) return '—'
  const precision = 核价币种小数位(currency)
  if (precision === null) return '—'
  const digits = String(Math.abs(amountMinor)).padStart(precision + 1, '0')
  const sign = amountMinor < 0 ? '-' : ''
  const amount = precision ? `${digits.slice(0, -precision)}.${digits.slice(-precision)}` : digits
  return `${currency} ${sign}${amount}`
}

export function 核价币种小数位(currency: 核价币种 | null): number | null {
  if (!currency || !/^[A-Z]{3}$/.test(currency)) return null
  return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? null
}

// 从文本直接得到整数金额，避免浮点乘法。
export function 解析核价金额(input: string, currency: 核价币种 | null): number | null {
  const precision = 核价币种小数位(currency)
  const match = /^(\d+)(?:\.(\d+))?$/.exec(input.trim())
  if (precision === null || !match || (match[2]?.length ?? 0) > precision) return null
  const amountMinor = Number(`${match[1]}${(match[2] ?? '').padEnd(precision, '0')}`)
  return 是有效核价金额(amountMinor) ? amountMinor : null
}

export function 核价操作限制(order: 核价单, type: 核价动作['type']): string | null {
  if (order.status !== 1) return '仅待供应商确认的核价单可提交。'
  if (!order.skuLines.length) return '核价单缺少货品 SKU 明细。'
  if (type === 'confirm' && order.allowConfirm === false) return '店铺尚未启用接受建议价。'
  if (type === 'confirm' && (!是有效核价金额(order.suggestedAmountMinor) || !order.suggestedCurrency)) {
    return '核价单缺少有效的建议价。'
  }
  if (type === 'requote' && !order.canBargain) return '该核价单当前不可重新报价。'
  if (type === 'requote' && order.allowRequote === false) return '店铺尚未启用重新报价。'
  if (type === 'requote' && 核价币种小数位(order.originalCurrency) === null) return '核价单缺少有效的原申报价币种。'
  return null
}

export function 模拟提交核价(order: 核价单, action: 核价动作, updatedAt: string): 核价提交结果 {
  const 操作限制 = 核价操作限制(order, action.type)
  if (操作限制) return { ok: false, message: 操作限制 }

  if (action.type === 'confirm') {
    return { ok: true, order: { ...order, status: 5, canBargain: false, updatedAt } }
  }

  if (!action.reason.trim()) return { ok: false, message: '请填写重新报价原因。' }
  const skuIds = new Set(order.skuLines.map(line => line.goodsSkuId))
  const prices = new Map(action.prices.map(price => [price.goodsSkuId, price.amountMinor]))
  if (prices.size !== action.prices.length || prices.size !== skuIds.size ||
    [...prices.keys()].some(goodsSkuId => !skuIds.has(goodsSkuId))) {
    return { ok: false, message: '请为每个货品 SKU 填写一条新申报价。' }
  }
  if ([...prices.values()].some(amountMinor => !是有效核价金额(amountMinor))) {
    return { ok: false, message: '请检查新申报价，金额须大于 0，最多填写两位小数。' }
  }
  // 逐 SKU 的提交价格由操作日志留存。待 Temu 回传后才有新的单头报价。
  return {
    ok: true,
    order: { ...order, status: 0, canBargain: false, suggestedAmountMinor: null, suggestedCurrency: null, updatedAt },
  }
}
