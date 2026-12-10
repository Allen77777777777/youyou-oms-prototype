import { readFile, realpath, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { TLSSocket } from 'node:tls'

type ReviewService = ReturnType<typeof import('./办理.mjs').createReviewService>
type ReviewItems = Parameters<ReviewService['submit']>[0]
type ReviewTarget = Parameters<ReviewService['recheck']>[0]

interface ShopConfig {
  id: string
  name: string
  appKey: string
  appSecret: string
  accessToken: string
  allowWrites?: boolean
  requotePriceUnit?: 'major' | 'minor'
  requoteReasonType?: number
}

interface ReviewConfig {
  storagePath: string
  shops: ShopConfig[]
}

class RequestError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const rootPath = '/api/temu-price-review'
const maxJsonBytes = 256 * 1024
const loopbackAddresses = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const loopbackHosts = /^(localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/i
const sensitiveKey = /^(app_?key|app_?secret|access_?token|sign|authorization)$/i

function localSameOrigin(request: IncomingMessage) {
  if (!loopbackAddresses.has(request.socket.remoteAddress ?? '') || !loopbackHosts.test(request.headers.host ?? '')) return false
  const site = request.headers['sec-fetch-site']
  if (site && site !== 'same-origin' && site !== 'none') return false
  const protocol = request.socket instanceof TLSSocket ? 'https:' : 'http:'
  const ownUrl = `${protocol}//${request.headers.host}`
  if (!URL.canParse(ownUrl)) return false
  const origin = request.headers.origin
  if (!origin) return request.method === 'GET'
  return origin === new URL(ownUrl).origin
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasOnlyKeys(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).every(key => keys.includes(key))
}

function nonempty(value: unknown, limit = 256): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= limit && value.trim() === value && !/[\x00-\x1f\x7f]/.test(value)
}

function platformId(value: unknown): value is string {
  return nonempty(value) && /^[1-9]\d*$/.test(value)
}

function validShop(value: unknown): value is ShopConfig {
  if (!record(value) || !hasOnlyKeys(value, ['id', 'name', 'appKey', 'appSecret', 'accessToken', 'allowWrites', 'requotePriceUnit', 'requoteReasonType'])) return false
  const { id, name, appKey, appSecret, accessToken, allowWrites, requotePriceUnit, requoteReasonType } = value
  return nonempty(id) && nonempty(name) && nonempty(appKey, 1024) && nonempty(appSecret, 4096) && nonempty(accessToken, 8192)
    && (allowWrites === undefined || typeof allowWrites === 'boolean')
    && (requotePriceUnit === undefined || requotePriceUnit === 'major' || requotePriceUnit === 'minor')
    && (requoteReasonType === undefined || (typeof requoteReasonType === 'number' && Number.isInteger(requoteReasonType) && requoteReasonType >= 0 && requoteReasonType <= 8))
}

function inWorkspace(workspace: string, target: string) {
  const candidate = relative(workspace, target)
  return !isAbsolute(candidate) && candidate !== '..' && !candidate.startsWith(`..${sep}`)
}

async function resolveFuturePath(path: string): Promise<string> {
  try {
    return await realpath(path)
  } catch (error) {
    const parent = dirname(path)
    if (parent === path || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return join(await resolveFuturePath(parent), basename(path))
  }
}

function requireExternalPath(path: string, workspace: string) {
  if (!isAbsolute(path) || inWorkspace(workspace, resolve(path))) {
    throw new RequestError(503, '核价配置文件和状态文件都需要使用工作区外的绝对路径。')
  }
}

async function loadConfig(path: string, workspaceRoot: string): Promise<ReviewConfig> {
  const workspace = await realpath(workspaceRoot)
  requireExternalPath(path, workspaceRoot)
  const configPath = await realpath(path)
  requireExternalPath(configPath, workspace)
  const file = await stat(configPath)
  if (!file.isFile() || file.size > maxJsonBytes) throw new RequestError(503, 'Temu 核价配置需要有效的 JSON 文件。')
  const value: unknown = JSON.parse((await readFile(configPath, 'utf8')).replace(/^\uFEFF/, ''))
  if (!record(value) || !hasOnlyKeys(value, ['storagePath', 'shops']) || !nonempty(value.storagePath, 4096)
    || !Array.isArray(value.shops) || !value.shops.length || !value.shops.every(validShop)) {
    throw new RequestError(503, 'Temu 核价配置缺少有效的状态路径或店铺配置。')
  }
  if (new Set(value.shops.map(shop => shop.id)).size !== value.shops.length) {
    throw new RequestError(503, 'Temu 核价配置中存在重复店铺。')
  }
  requireExternalPath(value.storagePath, workspaceRoot)
  const storagePath = await resolveFuturePath(resolve(value.storagePath))
  requireExternalPath(storagePath, workspace)
  if (relative(configPath, storagePath) === '') throw new RequestError(503, '核价配置文件和状态文件需要使用不同路径。')
  return { storagePath, shops: value.shops }
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  if (!/^application\/json\s*(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw new RequestError(415, '请使用 JSON 提交。')
  }
  if (Number(request.headers['content-length']) > maxJsonBytes) throw new RequestError(413, '提交内容超过大小限制。')
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > maxJsonBytes) throw new RequestError(413, '提交内容超过大小限制。')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new RequestError(400, '提交内容不是有效的 JSON。')
  }
}

function validTarget(value: unknown): value is ReviewTarget {
  return record(value) && hasOnlyKeys(value, ['shopId', 'orderId']) && nonempty(value.shopId) && platformId(value.orderId)
}

function validPrice(value: unknown) {
  return record(value) && hasOnlyKeys(value, ['goodsSkuId', 'amountMinor']) && platformId(value.goodsSkuId)
    && typeof value.amountMinor === 'number' && Number.isSafeInteger(value.amountMinor) && value.amountMinor > 0
}

function validAction(value: unknown) {
  if (!record(value)) return false
  if (value.type === 'confirm') return hasOnlyKeys(value, ['type'])
  return value.type === 'requote' && hasOnlyKeys(value, ['type', 'prices', 'reason'])
    && typeof value.reason === 'string' && value.reason.trim().length > 0 && value.reason.length <= 4000
    && Array.isArray(value.prices) && value.prices.length > 0 && value.prices.every(validPrice)
    && new Set(value.prices.map(price => price.goodsSkuId)).size === value.prices.length
}

function validSubmission(value: unknown): value is { items: ReviewItems } {
  return record(value) && hasOnlyKeys(value, ['items']) && Array.isArray(value.items)
    && value.items.length > 0 && value.items.length <= 100
    && value.items.every(item => record(item) && hasOnlyKeys(item, ['shopId', 'orderId', 'version', 'action'])
      && nonempty(item.shopId) && platformId(item.orderId) && nonempty(item.version) && validAction(item.action))
    && new Set(value.items.map(item => JSON.stringify([item.shopId, item.orderId]))).size === value.items.length
}

function sendJson(response: ServerResponse, status: number, payload: unknown, secrets: string[] = []) {
  const body = JSON.stringify(payload, (key, value: unknown) => {
    if (sensitiveKey.test(key)) return undefined
    if (typeof value !== 'string') return value
    return secrets.reduce((text, secret) => text.replaceAll(secret, '••••'), value)
  })
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(body)
}

const endpoints = {
  '/config': { method: 'GET', error: '读取 Temu 核价配置失败。' },
  '/orders': { method: 'GET', error: '读取 Temu 核价单失败，请稍后查询。' },
  '/submit': { method: 'POST', error: '提交结果暂时无法确认，请回查原核价单。' },
  '/recheck': { method: 'POST', error: '暂时无法回查 Temu 核价单，请稍后查询。' },
} as const
type Endpoint = keyof typeof endpoints

export function createReviewMiddleware(workspaceRoot: string) {
  const configuredPath = process.env.TEMU_PRICE_REVIEW_CONFIG
  let loaded: Promise<{ service: ReviewService; secrets: string[] }> | undefined

  async function loadService(path: string) {
    try {
      const config = await loadConfig(path, workspaceRoot)
      const { createReviewService } = await import(new URL('./办理.mts', import.meta.url).href) as typeof import('./办理.mjs')
      return {
        service: createReviewService(config.shops, config.storagePath),
        secrets: [...new Set(config.shops.flatMap(shop => [shop.appKey, shop.appSecret, shop.accessToken]))].sort((left, right) => right.length - left.length),
      }
    } catch (error) {
      if (error instanceof RequestError) throw error
      throw new RequestError(503, 'Temu 核价配置无法加载，请检查外置配置、状态路径和本地 Node 运行环境。')
    }
  }

  async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    let route: (typeof endpoints)[Endpoint] | undefined
    try {
      if (!localSameOrigin(request)) throw new RequestError(403, 'Temu 核价接口仅允许本机同源访问。')
      if (!Object.hasOwn(endpoints, path)) throw new RequestError(404, '找不到该 Temu 核价接口。')
      route = endpoints[path as Endpoint]
      if (request.method !== route.method) throw new RequestError(405, '该 Temu 核价接口不支持此请求方法。')
      if (configuredPath === undefined) {
        if (path === '/config') return sendJson(response, 200, { mode: 'demo' })
        throw new RequestError(503, '尚未配置真实 Temu 核价服务。')
      }
      const { service, secrets } = await (loaded ??= loadService(configuredPath))
      if (path === '/config') return sendJson(response, 200, { mode: 'live' })
      if (path === '/orders') return sendJson(response, 200, await service.list(), secrets)

      const body = await readJson(request)
      if (path === '/submit') {
        if (!validSubmission(body)) throw new RequestError(400, '请提交有效的核价单及办理内容。')
        return sendJson(response, 200, await service.submit(body.items), secrets)
      }
      if (!validTarget(body)) throw new RequestError(400, '请提供要回查的店铺和核价单号。')
      return sendJson(response, 200, await service.recheck(body), secrets)
    } catch (error) {
      request.resume()
      if (error instanceof RequestError) return sendJson(response, error.status, { error: error.message })
      return sendJson(response, 502, { error: route?.error ?? 'Temu 核价服务暂时不可用。' })
    }
  }

  return (request: IncomingMessage, response: ServerResponse, next: () => void) => {
    const path = request.url?.split('?', 1)[0]
    if (path !== rootPath && !path?.startsWith(`${rootPath}/`)) return next()
    void handle(request, response, path.slice(rootPath.length))
  }
}
