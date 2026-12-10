import { createHash } from 'node:crypto'

const router = 'https://openapi-b-partner.temu.com/openapi/router'
const permissionMethod = 'bg.open.accesstoken.info.get.global'
const readMethod = 'bg.semi.price.review.page.query.order'
const confirmMethod = 'bg.semi.price.review.confirm.order'
const requoteMethod = 'bg.semi.price.review.reject.order'
const pageSize = 20
const maxPages = 50
const maxTemuId = 9_223_372_036_854_775_807n
const permissionCacheMs = 60_000
const supportedCurrencies = new Set(Intl.supportedValuesOf('currency'))

export interface Shop {
  id: string
  name: string
  appKey: string
  appSecret: string
  accessToken: string
  allowWrites?: boolean
  requotePriceUnit?: 'major' | 'minor'
  requoteReasonType?: number
}

export interface ReviewOrder {
  orderId: string
  shopId: string
  shopName: string
  siteIds: number[]
  siteNameList: string[]
  status: 0 | 1 | 2 | 3 | 4 | 5
  canBargain: boolean
  canConfirm?: boolean
  canRequote?: boolean
  originalAmountMinor: number | null
  originalCurrency: string | null
  suggestedAmountMinor: number | null
  suggestedCurrency: string | null
  skuLines: { goodsSkuId: string }[]
  version: string
  updatedAt: string
}

export type ReviewAction = { type: 'confirm' } | {
  type: 'requote'
  prices: { goodsSkuId: string; amountMinor: number }[]
  reason: string
}

export class GatewayError extends Error {
  readonly requestId?: string

  constructor(message: string, requestId?: string) {
    super(message)
    this.name = 'GatewayError'
    this.requestId = requestId
  }
}

interface ReviewPage {
  total: number
  rows: unknown[]
}

interface ProviderResponse {
  success: boolean
  requestId?: string
  errorCode?: number
  result: unknown
}

interface CachedPermissions {
  fingerprint: string
  validUntil: number
  scopes: Promise<Set<string>>
}

const rawJson = (JSON as typeof JSON & { rawJSON?: (source: string) => object }).rawJSON
const parseJson = JSON.parse as (
  input: string,
  reviver: (key: string, value: unknown, context?: { source: string }) => unknown,
) => unknown

function objectValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function parseProviderJson(input: string): unknown {
  return parseJson(input, (_key, value, context) => {
    if (typeof value !== 'number' || !Number.isInteger(value) || Number.isSafeInteger(value)) return value
    if (context && /^-?\d+$/.test(context.source)) return context.source
    throw new GatewayError('Temu 回执有无法精确读取的整数。')
  })
}

function temuId(value: unknown): string | undefined {
  const id = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value
  if (typeof id === 'string' && /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= maxTemuId) return id
}

function numericWireValue(decimal: string): number | object {
  if (rawJson) return rawJson(decimal)
  const numeric = Number(decimal)
  if (JSON.stringify(numeric) === decimal) return numeric
  throw new GatewayError('当前 Node.js 无法无损发送此 Temu 标识或金额。')
}

function wireId(id: string): number | object {
  if (!temuId(id)) throw new GatewayError('Temu 核价单或货品 SKU 标识无效。')
  return numericWireValue(id)
}

function minorAmount(value: unknown): number | null {
  const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  return typeof parsed === 'number' && Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
}

function currency(value: unknown): string | null {
  return typeof value === 'string' && supportedCurrencies.has(value) ? value : null
}

function goodsSkuIds(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const ids = value.map(temuId)
  if (!ids.every((id): id is string => id !== undefined)) return []
  return new Set(ids).size === ids.length ? ids : []
}

function normalizeOrder(value: unknown, shop: Shop, updatedAt: string, scopes: Set<string>): ReviewOrder | undefined {
  const item = objectValue(value)
  if (!item) return
  const orderId = temuId(item.orderId)
  const status = item.orderStatus
  if (!orderId || (status !== 0 && status !== 1 && status !== 2 && status !== 3 && status !== 4 && status !== 5)) return

  const skuIds = goodsSkuIds(item.productSkuIdList)
  const siteIds = Array.isArray(item.siteIds)
    ? item.siteIds.filter((id): id is number => Number.isSafeInteger(id) && id > 0)
    : []
  const siteNameList = Array.isArray(item.siteNameList)
    ? item.siteNameList.filter((name): name is string => typeof name === 'string' && name.trim().length > 0)
    : []
  const originalCurrency = currency(item.priceCurrency)
  const suggestedCurrency = currency(item.suggestPriceCurrency)
  const facts = {
    orderId,
    shopId: shop.id,
    status: status as ReviewOrder['status'],
    canBargain: item.canBargain === true,
    originalAmountMinor: originalCurrency ? minorAmount(item.supplyPrice) : null,
    originalCurrency,
    suggestedAmountMinor: suggestedCurrency ? minorAmount(item.suggestSupplyPrice) : null,
    suggestedCurrency,
  }
  const version = createHash('sha256').update(JSON.stringify({
    ...facts,
    siteIds: [...siteIds].sort((left, right) => left - right),
    siteNameList: [...siteNameList].sort(),
    skuIds: [...skuIds].sort(),
  })).digest('hex')

  return {
    ...facts,
    shopName: shop.name,
    canConfirm: scopes.has(confirmMethod),
    canRequote: scopes.has(requoteMethod),
    siteIds,
    siteNameList,
    skuLines: skuIds.map(goodsSkuId => ({ goodsSkuId })),
    version,
    updatedAt,
  }
}

function safeRequestId(value: unknown, shop: Shop): string | undefined {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._:-]{1,120}$/.test(value)) return
  if ([shop.appKey, shop.appSecret, shop.accessToken].some(secret => secret && value.includes(secret))) return
  return value
}

function signBody(shop: Shop, method: string, parameters: Record<string, unknown>): string {
  const publicParameters = {
    ...parameters,
    access_token: shop.accessToken,
    app_key: shop.appKey,
    data_type: 'JSON',
    timestamp: Math.floor(Date.now() / 1000),
    type: method,
    version: 'V1',
  } satisfies Record<string, unknown>
  const signingPayload = Object.entries(publicParameters).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([key, value]) => key + (typeof value === 'string' ? value : JSON.stringify(value)))
    .join('')
  const sign = createHash('md5').update(shop.appSecret + signingPayload + shop.appSecret).digest('hex').toUpperCase()
  return JSON.stringify({ ...publicParameters, sign })
}

function providerError(code?: number): string {
  if (code === 3000032) return 'Temu 店铺应用缺少本次操作权限（3000032）。'
  if (code === 3000034) return 'Temu 店铺授权已过期或更新（3000034）。'
  return code === undefined ? 'Temu 未返回可核实的成功结果。' : `Temu 未返回可核实的成功结果（${code}）。`
}

function wirePrice(amountMinor: number, unit: 'major' | 'minor', currency: string): number | object {
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits
  if (unit === 'minor' || !digits) return numericWireValue(String(amountMinor))
  const padded = String(amountMinor).padStart(digits + 1, '0')
  const fraction = padded.slice(-digits).replace(/0+$/, '')
  const amount = fraction ? `${padded.slice(0, -digits)}.${fraction}` : padded.slice(0, -digits)
  return numericWireValue(amount)
}

function requoteParameters(shop: Shop, order: ReviewOrder, action: Extract<ReviewAction, { type: 'requote' }>) {
  const { requotePriceUnit, requoteReasonType } = shop
  if ((requotePriceUnit !== 'minor' && requotePriceUnit !== 'major') || typeof requoteReasonType !== 'number'
    || !Number.isInteger(requoteReasonType) || requoteReasonType < 0 || requoteReasonType > 8) {
    throw new GatewayError('该店铺尚未核验 Temu 重报金额单位或原因类型。')
  }
  const originalCurrency = currency(order.originalCurrency)
  if (!order.canBargain || !originalCurrency || !action.reason.trim()) {
    throw new GatewayError('该核价单不具备重报资格、币种缺失或未填写原因。')
  }
  const requiredSkuIds = new Set(order.skuLines.map(line => line.goodsSkuId))
  const priceItemList = action.prices.map(({ goodsSkuId, amountMinor }) => {
    if (!requiredSkuIds.delete(goodsSkuId) || !Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      throw new GatewayError('重报价必须对应本单货品 SKU，且金额有效。')
    }
    return { productSkuId: wireId(goodsSkuId), price: wirePrice(amountMinor, requotePriceUnit, originalCurrency) }
  })
  if (requiredSkuIds.size) throw new GatewayError('请完整填写本单所有货品 SKU 的重报价。')
  return {
    orderId: wireId(order.orderId),
    bargainReasonList: [{ type: requoteReasonType, reason: action.reason.trim() }],
    externalLinkList: [],
    priceItemList,
  }
}

export function createGateway(fetcher: typeof fetch = fetch) {
  const permissions = new WeakMap<Shop, CachedPermissions>()

  async function request(shop: Shop, method: string, parameters: Record<string, unknown>, deadline?: AbortSignal): Promise<ProviderResponse> {
    const body = signBody(shop, method, parameters)
    const timeout = AbortSignal.timeout(10_000)
    const signal = deadline ? AbortSignal.any([deadline, timeout]) : timeout
    let response: Response
    try {
      response = await fetcher(router, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body,
        redirect: 'error',
        signal,
      })
    } catch {
      throw new GatewayError('Temu 请求响应超时或连接中断。')
    }
    if (!response.ok) throw new GatewayError(`Temu 网关返回 HTTP ${response.status}。`)

    let payload: Record<string, unknown> | undefined
    try {
      payload = objectValue(parseProviderJson(await response.text()))
    } catch {
      throw new GatewayError('Temu 回执无法安全解析。')
    }
    const requestId = safeRequestId(payload?.requestId, shop)
    if (!payload || typeof payload.success !== 'boolean') throw new GatewayError('Temu 回执缺少有效的操作结果。', requestId)
    const errorCode = typeof payload.errorCode === 'number' && Number.isSafeInteger(payload.errorCode)
      ? payload.errorCode
      : undefined
    return { success: payload.success, errorCode, requestId, result: payload.result }
  }

  async function readPermissions(shop: Shop, deadline?: AbortSignal): Promise<Set<string>> {
    if (!temuId(shop.id)) throw new GatewayError('店铺配置 ID 必须为 Temu 商品授权的 mallId。')
    const fingerprint = createHash('sha256').update(JSON.stringify([shop.id, shop.appKey, shop.appSecret, shop.accessToken])).digest('hex')
    const now = Date.now()
    const cached = permissions.get(shop)
    if (cached?.fingerprint === fingerprint && cached.validUntil > now) return cached.scopes

    const scopes: Promise<Set<string>> = request(shop, permissionMethod, {}, deadline).then(reply => {
      if (!reply.success) throw new GatewayError(providerError(reply.errorCode), reply.requestId)
      const result = objectValue(reply.result)
      if (!result || temuId(result.mallId) !== shop.id) {
        throw new GatewayError('Temu 商品授权所属店铺与配置不一致。', reply.requestId)
      }
      const expiry = minorAmount(result.expiredTime)
      if (expiry === null || expiry <= Math.floor(Date.now() / 1000)) {
        throw new GatewayError('Temu 店铺授权已过期或缺少有效期限。', reply.requestId)
      }
      if (!Array.isArray(result.apiScopeList) || !result.apiScopeList.every(scope => typeof scope === 'string')) {
        throw new GatewayError('Temu 商品授权未返回可核验的接口权限。', reply.requestId)
      }
      entry.validUntil = Math.min(Date.now() + permissionCacheMs, expiry * 1000)
      return new Set<string>(result.apiScopeList)
    }).catch(error => {
      if (permissions.get(shop) === entry) permissions.delete(shop)
      throw error
    })
    const entry: CachedPermissions = { fingerprint, validUntil: now + permissionCacheMs, scopes }
    permissions.set(shop, entry)
    return scopes
  }

  async function readPage(shop: Shop, pageNo: number, deadline: AbortSignal): Promise<ReviewPage> {
    const reply = await request(shop, readMethod, { pageNo, pageSize, orderStatusList: [0, 1, 2, 3, 4, 5] }, deadline)
    if (!reply.success) throw new GatewayError(providerError(reply.errorCode), reply.requestId)
    const result = objectValue(reply.result)
    const total = minorAmount(result?.total)
    const rows = result?.reviewSamplePriceList
    if (total === 0 && rows === null) return { total, rows: [] }
    if (total === null || !Array.isArray(rows)) {
      throw new GatewayError('Temu 核价列表回执缺少可核对的总数或单据列表。', reply.requestId)
    }
    return { total, rows }
  }

  async function list(shop: Shop): Promise<{ orders: ReviewOrder[]; complete: boolean }> {
    const orders = new Map<string, ReviewOrder>()
    const duplicates = new Set<string>()
    const updatedAt = new Date().toISOString()
    const deadline = AbortSignal.timeout(30_000)
    const scopes = await readPermissions(shop, deadline)
    if (!scopes.has(readMethod)) throw new GatewayError(`该店铺缺少 Temu ${readMethod} 权限。`)
    let total: number | undefined
    let seenRows = 0
    let consistent = true
    for (let pageNo = 1; pageNo <= maxPages; pageNo++) {
      let page: ReviewPage
      try {
        page = await readPage(shop, pageNo, deadline)
      } catch (error) {
        if (pageNo === 1) throw error
        break
      }
      total ??= page.total
      if (total !== page.total) consistent = false
      seenRows += page.rows.length
      for (const row of page.rows) {
        const order = normalizeOrder(row, shop, updatedAt, scopes)
        if (!order) {
          consistent = false
          continue
        }
        if (duplicates.has(order.orderId)) continue
        const previous = orders.get(order.orderId)
        if (!previous) orders.set(order.orderId, order)
        else if (previous.version !== order.version) {
          duplicates.add(order.orderId)
          orders.delete(order.orderId)
        }
      }
      if (seenRows >= total || page.rows.length === 0) {
        return {
          orders: [...orders.values()],
          complete: consistent && seenRows === total && orders.size === total,
        }
      }
    }
    return { orders: [...orders.values()], complete: false }
  }

  async function find(shop: Shop, orderId: string): Promise<ReviewOrder | null> {
    if (!temuId(orderId)) throw new GatewayError('Temu 核价单号无效。')
    const { orders, complete } = await list(shop)
    const order = orders.find(row => row.orderId === orderId)
    if (order) return order
    if (!complete) throw new GatewayError('Temu 核价单回查范围不完整。')
    return null
  }

  async function write(shop: Shop, order: ReviewOrder, action: ReviewAction): Promise<{ accepted: boolean; requestId?: string; message?: string }> {
    if (shop.allowWrites !== true || order.shopId !== shop.id || order.status !== 1 || !order.skuLines.length) {
      return { accepted: false, message: '该店铺或核价单当前不可提交。' }
    }
    if (action.type === 'confirm' && (!order.suggestedAmountMinor || !order.suggestedCurrency)) {
      return { accepted: false, message: '该核价单缺少有效的 Temu 建议价。' }
    }
    const method = action.type === 'confirm' ? confirmMethod : requoteMethod
    let parameters: Record<string, unknown>
    try {
      parameters = action.type === 'confirm' ? { orderId: wireId(order.orderId) } : requoteParameters(shop, order, action)
      const scopes = await readPermissions(shop)
      if (!scopes.has(readMethod)) return { accepted: false, message: `该店铺缺少 Temu ${readMethod} 回查权限。` }
      if (!scopes.has(method)) return { accepted: false, message: `该店铺缺少 Temu ${method} 权限。` }
    } catch (error) {
      if (error instanceof GatewayError) return { accepted: false, message: error.message }
      throw error
    }
    const reply = await request(shop, method, parameters)
    if (reply.success) return { accepted: true, requestId: reply.requestId }
    const message = providerError(reply.errorCode)
    if (reply.errorCode === 3000032 || reply.errorCode === 3000034) {
      return { accepted: false, requestId: reply.requestId, message }
    }
    throw new GatewayError(message, reply.requestId)
  }

  return { list, find, write }
}
