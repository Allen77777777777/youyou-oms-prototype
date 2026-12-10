// @vitest-environment node
import { createServer, request, type Server } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createReviewMiddleware } from './接口.mts'

let server: Server | undefined
let port: number

async function start(configPath?: string) {
  vi.stubEnv('TEMU_PRICE_REVIEW_CONFIG', configPath)
  const middleware = createReviewMiddleware(process.cwd())
  server = createServer((incoming, outgoing) => middleware(incoming, outgoing, () => outgoing.writeHead(418).end()))
  await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve))
  port = (server.address() as { port: number }).port
}

function send(path: string, options: { method?: string; host?: string; origin?: string; site?: string } = {}) {
  return new Promise<{ status?: number; body: unknown; cors?: string; cache?: string }>((resolve, reject) => {
    const headers = {
      ...(options.host && { Host: options.host }),
      ...(options.origin && { Origin: options.origin }),
      ...(options.site && { 'Sec-Fetch-Site': options.site }),
    }
    const req = request({ host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers }, response => {
      response.setEncoding('utf8')
      let body = ''
      response.on('data', data => { body += data })
      response.on('end', () => resolve({
        status: response.statusCode,
        body: body.length ? JSON.parse(body) : null,
        cors: response.headers['access-control-allow-origin'],
        cache: response.headers['cache-control'],
      }))
    })
    req.on('error', reject)
    req.end()
  })
}

afterEach(async () => {
  vi.unstubAllEnvs()
  if (server) await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()))
  server = undefined
})

describe('本机 Temu 核价 API', () => {
  it('仅未配置时返回演示模式，业务接口明确不可用', async () => {
    await start()
    expect(await send('/api/temu-price-review/config')).toMatchObject({ status: 200, body: { mode: 'demo' }, cache: 'no-store' })
    expect(await send('/api/temu-price-review/orders')).toMatchObject({ status: 503 })
    expect(await send('/api/temu-price-review/submit', { method: 'POST', origin: `http://127.0.0.1:${port}` })).toMatchObject({ status: 503 })
    expect(await send('/api/temu-price-review/recheck', { method: 'POST', origin: `http://127.0.0.1:${port}` })).toMatchObject({ status: 503 })
    expect(await send('/unknown-page')).toMatchObject({ status: 418 })
  })

  it('显式配置无效时报告错误，不切换到演示', async () => {
    await start('不公开的相对配置路径.json')
    const result = await send('/api/temu-price-review/config')
    expect(result).toMatchObject({ status: 503, body: { error: expect.stringContaining('外的绝对路径') } })
    expect(JSON.stringify(result.body)).not.toContain('不公开的相对配置路径.json')
  })

  it('拦截跨站访问、非本机 Host 和无 Origin 写入', async () => {
    await start()
    expect(await send('/api/temu-price-review/config', { host: `blocked.example:${port}` })).toMatchObject({ status: 403, cors: undefined })
    expect(await send('/api/temu-price-review/config', { site: 'cross-site' })).toMatchObject({ status: 403 })
    expect(await send('/api/temu-price-review/submit', { method: 'POST' })).toMatchObject({ status: 403 })
    expect(await send('/api/temu-price-review/submit', { method: 'POST', origin: `http://localhost:${port}` })).toMatchObject({ status: 403 })
    expect(await send('/api/temu-price-review/config', { method: 'POST', origin: `http://127.0.0.1:${port}` })).toMatchObject({ status: 405 })
  })
})
