import type { 人工发货分配, 全渠道订单, 订单商品行, 订单路由, 金额 } from '../全渠道订单/类型'
import type { 渠道配置 } from '../仓配管理/物流渠道配置'
import { 核查发货仓库SKU } from '../订单处理/拆合发货库存'
import { 格式化精确金额, 解析精确十进制 } from './比价汇率'
import { 读取条件多行值, 读取条件多选值, 校验条件配置, 条件字段名, type 规则条件 } from './规则条件定义'
import { 读取收件路由身份 } from './规则渠道条件'
import type { 订单规则 } from './规则逻辑'

/** items 中的 quantity 是来源销售行分给本包的销售单位数量。组合子件件数不能代入整套售价。 */
export interface 投保包裹 {
  sourceOrderNos?: readonly string[]
  items?: readonly (人工发货分配 & { quantityBasis?: '销售数量' | '组合子件数量' })[]
  route?: 订单路由
  plannedQuantity: number
}

export interface 投保判断快照 {
  required: boolean | null
  evaluatedAt: string
  amount?: 金额
  reason: string
  ruleId?: string
  ruleName?: string
  ruleVersion?: number
  threshold?: 金额
}

interface 本包金额依据 {
  amount?: 金额
  currency?: string
  atoms?: bigint
  issue?: string
}

const 币种有效 = (value: unknown): value is string => typeof value === 'string' && /^[A-Z]{3}$/.test(value)
const 正整数 = (n: number) => Number.isSafeInteger(n) && n > 0

// 统一扩展到标准销售金额的八位小数精度，以原币精确求和及比较。
function 读取金额原子(value: unknown): bigint | undefined {
  if (typeof value !== 'string' || !/^\d{1,16}(?:\.\d{1,8})?$/.test(value.trim())) return undefined
  const number = 解析精确十进制(value)!
  return number.coefficient * 10n ** BigInt(8 - number.scale)
}

function 读取本包来源(包裹: 投保包裹, orders: readonly 全渠道订单[]) {
  const ids = new Set(包裹.items?.map(item => item.orderNo))
  const expected = 包裹.sourceOrderNos
  if (expected) {
    if (!expected.length || new Set(expected).size !== expected.length) return undefined
    if (ids.size && (expected.length !== ids.size || !expected.every(id => ids.has(id)))) return undefined
  }
  const sources = new Map<string, 全渠道订单>()
  let complete = true
  for (const id of expected ?? ids) {
    if (typeof id !== 'string' || !id || id.trim() !== id) return undefined
    const matching = orders.filter(order => order.systemOrderNo === id)
    if (matching.length === 1) sources.set(id, matching[0]!)
    else complete = false
  }
  return { sources, complete }
}

interface 包内行 {
  row: NonNullable<投保包裹['items']>[number]
  item: 订单商品行
  source: 全渠道订单
}
interface 本包商品 { lines: 包内行[]; issue?: string }

function 读取本包商品(包裹: 投保包裹, sources?: Map<string, 全渠道订单>): 本包商品 {
  if (!包裹.items?.length) return { lines: [], issue: '缺少本包逐行商品分配' }
  if (!sources) return { lines: [], issue: '本包来源订单缺失、重复或与分配不一致' }
  const lines: 包内行[] = []
  const seen = new Set<string>()
  let quantity = 0
  let issue: string | undefined
  for (const row of 包裹.items) {
    const key = JSON.stringify([row.orderNo, row.externalLineId])
    if (typeof row.externalLineId !== 'string' || !row.externalLineId.trim() || seen.has(key)) return { lines: [], issue: '本包商品的来源销售行缺失或重复' }
    seen.add(key)
    if (!正整数(row.quantity)) return { lines: [], issue: '本包分配数量无效' }
    quantity += row.quantity
    const source = sources.get(row.orderNo)
    const items = source?.items.filter(item => item.externalLineId === row.externalLineId)
    if (source && items?.length === 1) lines.push({ row, item: items[0]!, source })
    else issue ??= `${row.orderNo} 商品行 ${row.externalLineId} 的来源缺失或不唯一`
  }
  if (!正整数(包裹.plannedQuantity) || quantity !== 包裹.plannedQuantity) return { lines: [], issue: '本包逐行数量与计划总量不一致' }
  return { lines, issue }
}

function 计算本包金额(goods: 本包商品): 本包金额依据 {
  if (goods.issue) return { issue: goods.issue }
  const currencies = new Set<string>()
  let total = 0n
  let priceIssue = ''
  for (const { row, item, source } of goods.lines) {
    if (row.quantityBasis === '组合子件数量') return { issue: '组合子件缺少本包对应的销售套数或经核实的分摊依据' }
    if (!正整数(item.orderedQuantity) || row.quantity > item.orderedQuantity) return { issue: '本包分配数量或来源销售数量无效' }
    const currency = item.currencyCode
    const priceCurrency = item.unitPrice?.currency
    if (!币种有效(currency) || (item.unitPrice && (!币种有效(priceCurrency) || priceCurrency !== currency))) return { issue: '来源销售单价的币种缺失或与商品行不一致' }
    const orderCurrency = source.amount?.orderAmount?.currency
    if (orderCurrency && orderCurrency !== currency) return { issue: '来源商品行与订单币种不一致' }
    currencies.add(currency)
    const price = 读取金额原子(item.unitPrice?.value)
    if (price === undefined) priceIssue ||= `${row.orderNo} 商品行 ${row.externalLineId} 缺少有效销售单价`
    else total += price * BigInt(row.quantity)
  }
  if (currencies.size !== 1) return { issue: '本包商品包含多种币种，无法合计' }
  const currency = [...currencies][0]!
  if (priceIssue) return { currency, issue: priceIssue }
  return { currency, atoms: total, amount: { currency, value: 格式化精确金额({ coefficient: total, scale: 8 }) } }
}

type 条件结论 = { match: boolean | null; reason: string }
function 本包仓库SKU({ row, item }: 包内行, route?: 订单路由): { reason: string; warehouseSku?: string } {
  const systemSku = item.systemSku?.trim()
  if (!route || !systemSku || item.skuResolutionStatus !== '成功' || row.quantityBasis === '组合子件数量') return { reason: '缺少本包实际仓库或可核实的发货 SKU 映射' }
  return 核查发货仓库SKU(route, systemSku)
}
function 匹配本包SKU(condition: 规则条件, goods: 本包商品, route?: 订单路由): 条件结论 {
  const 平台 = condition.field === 'platformSku'
  const 字段 = 条件字段名[condition.field]
  const 词组 = 读取条件多行值(condition)
  const 精确 = condition.operator === '等于' || condition.operator === '不等于'
  const 正向 = condition.operator === '等于' || condition.operator === '包含'
  let 未知原因 = goods.issue ?? ''
  for (const line of goods.lines) {
    const mapped = 平台 ? undefined : 本包仓库SKU(line, route)
    const sku = (平台 ? line.item.platformSku : mapped?.warehouseSku)?.trim()
    if (!sku) {
      未知原因 ||= `${line.row.orderNo} 商品行 ${line.row.externalLineId}：${mapped?.reason || '来源订单行缺少平台 SKU'}`
    } else if (词组.some(词 => 精确 ? sku === 词 : sku.includes(词))) {
      return { match: 正向, reason: `本包${字段} ${sku} 匹配已配置的编码${正向 ? '' : '，不满足排除条件'}` }
    }
  }
  if (未知原因) return { match: null, reason: 未知原因 }
  return { match: !正向, reason: `本包${字段}均未匹配已配置的编码` }
}

function 检查条件(condition: 规则条件, money: 本包金额依据, scope: Record<string, string | undefined>, goods: 本包商品, route?: 订单路由): 条件结论 {
  const error = 校验条件配置(condition)
  if (error) return { match: null, reason: error }
  if (condition.field === 'platformSku' || condition.field === 'warehouseSku') return 匹配本包SKU(condition, goods, route)
  if (condition.field === 'packageGoodsAmount') {
    if (money.currency && money.currency !== condition.currency) return { match: false, reason: `本包币种 ${money.currency} 与门槛币种 ${condition.currency} 不同` }
    if (money.atoms === undefined || !money.amount) return { match: null, reason: money.issue || '本包商品金额待核实' }
    const threshold = 读取金额原子(condition.value)
    if (threshold === undefined || condition.operator !== '大于' || !币种有效(condition.currency)) return { match: null, reason: '投保门槛配置待核实' }
    const match = money.atoms > threshold
    return { match, reason: `本包 ${money.amount.value} ${money.currency}，${match ? '超过' : '未超过'}门槛 ${condition.value} ${condition.currency}` }
  }
  if (!Object.prototype.hasOwnProperty.call(scope, condition.field) || !['等于', '不等于'].includes(condition.operator)) return { match: null, reason: '投保适用范围配置待核实' }
  const value = scope[condition.field]
  if (!value) return { match: null, reason: `本包${条件字段名[condition.field]}待核实` }
  const contains = 读取条件多选值(condition).includes(value)
  const match = condition.operator === '等于' ? contains : !contains
  return { match, reason: `本包${条件字段名[condition.field]}${match ? '符合规则范围' : '与规则范围不符'}` }
}

/** 读取包内各来源共同的已知值，避免共享履约依赖打开详情的那一张订单。 */
function 共同来源值(sources: 全渠道订单[], read: (order: 全渠道订单) => string | undefined) {
  const values = new Set(sources.map(read))
  return values.size === 1 ? [...values][0]?.trim() : undefined
}

/** 正向投保规则取并集。明确命中可盖过其余未知；仅在未命中且仍有可能适用时返回待核实。 */
export function 判定包裹投保(包裹: 投保包裹, orders: readonly 全渠道订单[], rules: readonly 订单规则[], channels: readonly 渠道配置[], evaluatedAt: string): 投保判断快照 {
  const origin = 读取本包来源(包裹, orders)
  const goods = 读取本包商品(包裹, origin?.sources)
  const money = 计算本包金额(goods)
  const base = { evaluatedAt, ...(money.amount ? { amount: money.amount } : {}) }
  const enabled = rules.filter(rule => rule.type === '投保规则' && rule.enabled).sort((a, b) => a.priority - b.priority)
  if (!enabled.length) return { ...base, required: false, reason: '没有启用的投保规则' }
  const sourceOrders = origin?.complete ? [...origin.sources.values()] : []
  const route = 读取收件路由身份(包裹.route, channels)
  const scope = {
    platformCode: 共同来源值(sourceOrders, order => order.platformCode),
    storeId: 共同来源值(sourceOrders, order => order.storeId),
    countryCode: 共同来源值(sourceOrders, order => order.address?.countryCode),
    shippingWarehouse: route?.warehouseKey,
    shippingChannel: route?.channelKey,
  }
  let pending: 投保判断快照 | undefined
  let firstMiss = ''
  for (const rule of enabled) {
    const checks = rule.conditions.map(condition => 检查条件(condition, money, scope, goods, 包裹.route))
    const miss = checks.find(check => check.match === false)
    if (miss) { firstMiss ||= miss.reason; continue }
    const threshold = rule.conditions.find(condition => condition.field === 'packageGoodsAmount')
    const snapshot = {
      ...base, ruleId: rule.id, ruleName: rule.name, ruleVersion: rule.version,
      ...(threshold && 币种有效(threshold.currency) ? { threshold: { value: threshold.value, currency: threshold.currency } } : {}),
    }
    const invalid = !rule.conditions.length || rule.mode !== '全部满足' || rule.action !== '本包裹需要投保' ||
      new Set(rule.conditions.map(condition => condition.field)).size !== rule.conditions.length
    const issue = invalid ? '投保规则条件或动作配置待核实' : checks.find(check => check.match === null)?.reason
    if (issue) { pending ??= { ...snapshot, required: null, reason: issue }; continue }
    return { ...snapshot, required: true, reason: checks.map(check => check.reason).join('；') }
  }
  return pending ?? { ...base, required: false, reason: enabled.length === 1 ? firstMiss : '本包未命中任何启用的投保规则' }
}
