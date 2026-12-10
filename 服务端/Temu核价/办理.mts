import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createGateway, GatewayError, type ReviewAction, type ReviewOrder, type Shop } from './网关.mts'

export interface Attempt {
  id: string
  shopId: string
  orderId: string
  action: ReviewAction
  status: 'sent' | 'pending' | 'confirmed' | 'rejected' | 'not_sent'
  message: string
  submittedAt: string
  checkedAt?: string
  requestId?: string
  submittedQuote?: Pick<ReviewOrder, 'originalAmountMinor' | 'originalCurrency' | 'suggestedAmountMinor' | 'suggestedCurrency'> & { skuCount: number }
  order?: ReviewOrder
}

type Gateway = Pick<ReturnType<typeof createGateway>, 'list' | 'find' | 'write'>
type OrderIdentity = { shopId: string; orderId: string }
type VersionedOrder = OrderIdentity & { version: string }
type Submission = VersionedOrder & { action: ReviewAction }
type OrderReader = (shop: Shop, orderId: string) => Promise<ReviewOrder | null>
type Preflight = {
  input: Submission
  shop?: Shop
  order?: ReviewOrder
  error?: string
}
type StoredAttempt = { attempt: Attempt; accepted: boolean; revision: number }
type AttemptRow = { payload: string; source_order: string; platform_accepted: number; revision: number }

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('请提供核价单对象。')
  return value as Record<string, unknown>
}

function requiredText(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`缺少${label}。`)
  return value.trim()
}

function identity(value: Record<string, unknown>): OrderIdentity {
  const shopId = requiredText(value.shopId, '店铺 ID')
  const orderId = requiredText(value.orderId, '核价单号')
  if (!/^[1-9]\d*$/.test(orderId)) throw new TypeError('核价单号格式错误。')
  return { shopId, orderId }
}

function validAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function parseAction(value: unknown): ReviewAction {
  const action = object(value)
  if (action.type === 'confirm') return { type: 'confirm' }
  if (action.type !== 'requote') throw new TypeError('核价动作无效。')
  const reason = requiredText(action.reason, '重新报价原因')
  if (!Array.isArray(action.prices) || !action.prices.length) throw new TypeError('缺少逐 SKU 新申报价。')
  const seen = new Set<string>()
  const prices = action.prices.map(item => {
    const price = object(item)
    const goodsSkuId = requiredText(price.goodsSkuId, '货品 SKU ID')
    if (!/^[1-9]\d*$/.test(goodsSkuId) || seen.has(goodsSkuId) || !validAmount(price.amountMinor)) {
      throw new TypeError(`货品 SKU ${goodsSkuId} 的新申报价或标识无效。`)
    }
    seen.add(goodsSkuId)
    return { goodsSkuId, amountMinor: price.amountMinor }
  })
  return { type: 'requote', prices, reason }
}

function parseSubmissions(value: unknown): Submission[] {
  if (!Array.isArray(value) || !value.length) throw new TypeError('请选择至少一张核价单。')
  const seen = new Set<string>()
  return value.map(item => {
    const input = object(item)
    const key = identity(input)
    const composite = JSON.stringify([key.shopId, key.orderId])
    if (seen.has(composite)) throw new TypeError(`核价单 ${key.orderId} 重复。`)
    seen.add(composite)
    return { ...key, version: requiredText(input.version, '核价单版本'), action: parseAction(input.action) }
  })
}

function capabilities(shop: Shop, order: ReviewOrder) {
  const canWrite = shop.allowWrites === true && order.status === 1 && order.skuLines.length > 0
  const reasonType = shop.requoteReasonType
  const configuredRequote = (shop.requotePriceUnit === 'major' || shop.requotePriceUnit === 'minor') &&
    typeof reasonType === 'number' && Number.isInteger(reasonType) && reasonType >= 0 && reasonType <= 8
  return {
    allowConfirm: Boolean(canWrite && order.canConfirm !== false && validAmount(order.suggestedAmountMinor) && order.suggestedCurrency),
    allowRequote: Boolean(canWrite && order.canRequote !== false && order.canBargain && order.originalCurrency && configuredRequote),
  }
}

function blocker(status: Attempt['status']): boolean {
  return status === 'sent' || status === 'pending'
}

function sameOrder(order: ReviewOrder, { shopId, orderId }: OrderIdentity): boolean {
  return order.shopId === shopId && order.orderId === orderId
}

function readBatch(gateway: Gateway, items: OrderIdentity[]): OrderReader {
  const counts = new Map<string, number>()
  for (const { shopId } of items) counts.set(shopId, (counts.get(shopId) ?? 0) + 1)
  const listings = new Map<string, ReturnType<Gateway['list']>>()
  return async (shop, orderId) => {
    if (counts.get(shop.id) === 1) return gateway.find(shop, orderId)
    const listing = listings.get(shop.id) ?? gateway.list(shop)
    listings.set(shop.id, listing)
    const { orders, complete } = await listing
    const order = orders.find(candidate => sameOrder(candidate, { shopId: shop.id, orderId }))
    if (!order && !complete) throw new Error('Temu 核价单回查范围不完整。')
    return order ?? null
  }
}

function showsProgress(action: ReviewAction, status: ReviewOrder['status']): boolean {
  if (action.type === 'confirm') return status === 5 || status === 2
  return status === 0 || status === 5 || status === 2 || status === 3
}

function redact(message: string, shop: Shop): string {
  for (const credential of [shop.appSecret, shop.accessToken, shop.appKey]) {
    if (credential) message = message.replaceAll(credential, '[已隐藏]')
  }
  return message.trim().slice(0, 500)
}

function submittedQuote(order?: ReviewOrder | null): Attempt['submittedQuote'] {
  if (!order) return undefined
  const { originalAmountMinor, originalCurrency, suggestedAmountMinor, suggestedCurrency, skuLines } = order
  return { originalAmountMinor, originalCurrency, suggestedAmountMinor, suggestedCurrency, skuCount: skuLines.length }
}

function openAttemptStore(storagePath: string) {
  if (storagePath !== ':memory:') mkdirSync(dirname(storagePath), { recursive: true })
  const db = new DatabaseSync(storagePath)
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS review_attempt (
      id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      order_id TEXT NOT NULL,
      source_version TEXT NOT NULL,
      status TEXT NOT NULL,
      platform_accepted INTEGER NOT NULL DEFAULT 0,
      revision INTEGER NOT NULL DEFAULT 0,
      source_order TEXT NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS review_attempt_by_order ON review_attempt (shop_id, order_id);
    CREATE UNIQUE INDEX IF NOT EXISTS review_attempt_active ON review_attempt (shop_id, order_id)
      WHERE status IN ('sent', 'pending');
  `)
  const storedFields = 'payload, source_order, platform_accepted, revision'
  const latest = db.prepare(`SELECT ${storedFields} FROM review_attempt WHERE shop_id = ? AND order_id = ? ORDER BY rowid DESC LIMIT 1`)
  const read = db.prepare(`SELECT ${storedFields} FROM review_attempt WHERE id = ?`)
  const matchedVersion = db.prepare("SELECT 1 FROM review_attempt WHERE shop_id = ? AND order_id = ? AND source_version = ? AND status = 'confirmed' LIMIT 1")
  const insert = db.prepare(`INSERT INTO review_attempt (id, shop_id, order_id, source_version, status, source_order, payload)
    VALUES (?, ?, ?, ?, 'sent', ?, ?)`)
  const update = db.prepare(`UPDATE review_attempt SET status = ?, platform_accepted = ?, revision = revision + 1, payload = ?
    WHERE id = ? AND revision = ?`)
  const byShop = db.prepare(`SELECT ${storedFields} FROM review_attempt WHERE shop_id = ? ORDER BY rowid DESC`)

  function decode(row: AttemptRow): StoredAttempt {
    const attempt = JSON.parse(row.payload) as Attempt
    attempt.submittedQuote ??= submittedQuote(JSON.parse(row.source_order) as ReviewOrder)
    return { attempt, accepted: row.platform_accepted === 1, revision: row.revision }
  }

  function latestFor(key: OrderIdentity) {
    const row = latest.get(key.shopId, key.orderId) as AttemptRow | undefined
    return row && decode(row)
  }

  function locked(input: VersionedOrder) {
    const last = latestFor(input)?.attempt
    if (last && blocker(last.status)) return '已有提交在途或待核查，请先回查。'
    if (matchedVersion.get(input.shopId, input.orderId, input.version)) return '该版本的核价单已提交并回查，请刷新列表。'
    return ''
  }

  function reserve(inputs: Submission[], attempts: Attempt[]) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const failures = inputs.map(locked)
      if (!failures.some(Boolean)) {
        for (const [index, attempt] of attempts.entries()) {
          insert.run(attempt.id, attempt.shopId, attempt.orderId, inputs[index]!.version,
            JSON.stringify(attempt.order), JSON.stringify(attempt))
        }
      }
      db.exec('COMMIT')
      return failures
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  return {
    close() { db.close() },
    latestFor,
    locked,
    reserve,
    get(id: string) {
      const row = read.get(id) as AttemptRow | undefined
      return row && decode(row)
    },
    update(previous: StoredAttempt, attempt: Attempt, accepted = previous.accepted) {
      update.run(attempt.status, Number(accepted), JSON.stringify(attempt), attempt.id, previous.revision)
      const row = read.get(attempt.id) as AttemptRow | undefined
      if (!row) throw new Error('核价提交记录丢失。')
      return decode(row)
    },
    list(shopIds: string[]): Attempt[] {
      return shopIds.flatMap(shopId => byShop.all(shopId).map(row => decode(row as AttemptRow).attempt))
        .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
    },
  }
}

export function createReviewService(shops: Shop[], storagePath: string, gateway: Gateway = createGateway()) {
  const byShopId = new Map(shops.map(shop => [shop.id, shop]))
  if (byShopId.size !== shops.length) throw new Error('核价店铺配置重复。')
  const store = openAttemptStore(storagePath)

  async function preflight(input: Submission, readOrder: OrderReader): Promise<Preflight> {
    const shop = byShopId.get(input.shopId)
    if (!shop?.allowWrites) return { input, error: '店铺未配置或未开通核价提交。' }
    const alreadyLocked = store.locked(input)
    if (alreadyLocked) return { input, error: alreadyLocked }
    let order: ReviewOrder | null
    try {
      order = await readOrder(shop, input.orderId)
    } catch {
      return { input, error: '无法核实 Temu 核价单，请稍后重新查询。' }
    }
    if (!order || !sameOrder(order, input)) return { input, error: '未能从原店铺核实该核价单。' }
    if (order.version !== input.version) return { input, order, error: '核价单已更新，请重新核对。' }

    const available = capabilities(shop, order)
    if (input.action.type === 'confirm' && !available.allowConfirm) return { input, order, error: '当前核价单不可接受建议价。' }
    if (input.action.type === 'requote') {
      if (!available.allowRequote) return { input, order, error: '当前核价单不可重新报价，请核对店铺配置及单据资格。' }
      const skuIds = new Set(order.skuLines.map(line => line.goodsSkuId))
      if (skuIds.size !== input.action.prices.length || input.action.prices.some(price => !skuIds.has(price.goodsSkuId))) {
        return { input, order, error: '请为当前核价单的每个货品 SKU 提交一条新报价。' }
      }
    }
    return { input, shop, order }
  }

  async function refresh(shop: Shop, stored: StoredAttempt, readOrder: OrderReader): Promise<Attempt> {
    let latestOrder: ReviewOrder | null = null
    let failure = ''
    try {
      latestOrder = await readOrder(shop, stored.attempt.orderId)
      if (latestOrder && !sameOrder(latestOrder, stored.attempt)) latestOrder = null
      if (!latestOrder) failure = '原店铺尚未查到核价单。'
    } catch {
      failure = '原店铺回查未完成。'
    }

    const attempt = { ...stored.attempt, checkedAt: new Date().toISOString() }
    if (latestOrder) attempt.order = latestOrder
    // sent may belong to another live worker. Its write receipt must be recorded by that worker.
    if (attempt.status === 'sent') return { ...attempt, status: 'pending', message: `原提交尚无明确回执。${failure}` }
    if (attempt.status === 'pending') {
      if (stored.accepted && latestOrder && showsProgress(attempt.action, latestOrder.status)) {
        attempt.status = 'confirmed'
        attempt.message = 'Temu 已受理，已回查核价单最新状态。'
      } else if (stored.accepted) {
        attempt.message = `Temu 已受理，等待回查确认。${failure}`
      } else {
        attempt.message = `Temu 提交结果待核查。${failure || '已读取平台状态，仍无法确认本次提交结果。'}`
      }
    }
    return store.update(stored, attempt).attempt
  }

  return {
    [Symbol.dispose]() { store.close() },
    async list() {
      const warnings: string[] = []
      const orders: (ReviewOrder & { allowConfirm: boolean; allowRequote: boolean })[] = []
      for (const shop of byShopId.values()) {
        try {
          const listing = await gateway.list(shop)
          if (!listing.complete) warnings.push(`${shop.name}的核价单未完整读取。`)
          for (const order of listing.orders) {
            if (order.shopId !== shop.id) continue
            const available = store.locked(order)
              ? { allowConfirm: false, allowRequote: false }
              : capabilities(shop, order)
            orders.push({ ...order, ...available })
          }
        } catch {
          warnings.push(`${shop.name}的 Temu 核价单读取失败。`)
        }
      }
      return { orders, attempts: store.list([...byShopId.keys()]), warnings }
    },

    async submit(value: unknown): Promise<{ attempts: Attempt[] }> {
      const inputs = parseSubmissions(value)
      const readBeforeWrite = readBatch(gateway, inputs)
      const preflightChecks: Preflight[] = []
      for (const input of inputs) preflightChecks.push(await preflight(input, readBeforeWrite))
      const now = new Date().toISOString()
      const drafts = preflightChecks.map(({ input, order }): Attempt => ({
        id: randomUUID(), shopId: input.shopId, orderId: input.orderId, action: input.action,
        status: 'sent', message: '正在等待 Temu 提交回执。', submittedAt: now, order,
      }))
      const preflightErrors = preflightChecks.map(check => check.error ?? '')
      const errors = preflightErrors.some(Boolean) ? preflightErrors : store.reserve(inputs, drafts)
      if (errors.some(Boolean)) {
        return { attempts: drafts.map((draft, index) => ({
          ...draft, status: 'not_sent', message: errors[index] || '同批存在未通过校验的单据，本单未发送。',
        })) }
      }

      const written: { shop: Shop; receipt: StoredAttempt }[] = []
      for (const [index, draft] of drafts.entries()) {
        const shop = preflightChecks[index]!.shop!
        const stored = store.get(draft.id)!
        let response: Awaited<ReturnType<Gateway['write']>> | undefined
        let failure: GatewayError | undefined
        try {
          response = await gateway.write(shop, draft.order!, draft.action)
        } catch (error) {
          // Once dispatch starts, only a definite platform receipt can make a write retryable.
          if (error instanceof GatewayError) failure = error
        }
        const accepted = response?.accepted === true
        const rejected = response?.accepted === false
        const receipt = store.update(stored, {
          ...draft,
          status: rejected ? 'rejected' : 'pending',
          message: rejected
            ? redact(response?.message ?? '', shop) || 'Temu 明确拒绝了本次核价提交。'
            : accepted ? 'Temu 已受理，等待回查确认。' : 'Temu 提交结果待核查。',
          requestId: redact(response?.requestId ?? failure?.requestId ?? '', shop) || undefined,
        }, accepted)
        written.push({ shop, receipt })
      }
      const attempts: Attempt[] = []
      const readAfterWrite = readBatch(gateway, inputs)
      for (const { shop, receipt } of written) attempts.push(await refresh(shop, receipt, readAfterWrite))
      return { attempts }
    },

    async recheck(value: unknown): Promise<{ attempts: Attempt[] }> {
      const key = identity(object(value))
      const shop = byShopId.get(key.shopId)
      const stored = shop && store.latestFor(key)
      if (!shop || !stored) return { attempts: [] }
      return { attempts: [await refresh(shop, stored, gateway.find)] }
    },
  }
}
