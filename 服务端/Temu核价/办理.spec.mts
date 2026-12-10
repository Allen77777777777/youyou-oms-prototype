// @vitest-environment node
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'vitest'
import { createReviewService } from './办理.mts'
import { GatewayError, type ReviewAction, type ReviewOrder, type Shop } from './网关.mts'

const shop: Shop = {
  id: 'store-a', name: '样例店', appKey: 'example-app-key', appSecret: 'example-secret', accessToken: 'example-token',
  allowWrites: true, requotePriceUnit: 'major', requoteReasonType: 2,
}
const order = (orderId: string, status: ReviewOrder['status'] = 1): ReviewOrder => ({
  orderId, shopId: shop.id, shopName: shop.name, siteIds: [100], siteNameList: ['美国'], status, canBargain: true,
  originalAmountMinor: 1200, originalCurrency: 'USD', suggestedAmountMinor: 1000, suggestedCurrency: 'USD',
  skuLines: [{ goodsSkuId: '1122' }], version: `${orderId}:${status}`, updatedAt: '2026-12-10T16:00:00Z',
})
const target = (orderId: string) => ({ shopId: shop.id, orderId })
const input = (orderId: string, action: ReviewAction = { type: 'confirm' }) => ({ ...target(orderId), version: `${orderId}:1`, action })

function fixture(orders: ReviewOrder[]) {
  const snapshot = new Map(orders.map(row => [row.orderId, row]))
  let reads = 0
  const reader = {
    get reads() { return reads },
    list: async () => { reads++; return { orders: [...snapshot.values()], complete: true } },
    find: async (_shop: Shop, orderId: string) => { reads++; return snapshot.get(orderId) ?? null },
  }
  return { snapshot, reader }
}

function tempStorage() {
  const directory = mkdtempSync(join(tmpdir(), 'youyou-temu-review-'))
  const path = join(directory, 'attempts.sqlite')
  return {
    path,
    [Symbol.dispose]() {
      for (const file of [path, `${path}-wal`, `${path}-shm`]) rmSync(file, { force: true })
      rmdirSync(directory)
    },
  }
}

test('rejects malformed input before platform reads or writes', async () => {
  const { reader } = fixture([order('101'), order('102')])
  let writes = 0
  using service = createReviewService([shop], ':memory:', { ...reader, write: async () => { writes++; return { accepted: true } } })
  await assert.rejects(service.submit([input('101'), input('102', { type: 'requote', prices: [{ goodsSkuId: '1122', amountMinor: 1 }], reason: '  ' })]), TypeError)
  assert.equal(reader.reads, 0)
  assert.equal(writes, 0)
})

test('a stale order prevents the entire batch from writing', async () => {
  const { reader } = fixture([order('101'), order('102', 5)])
  let writes = 0
  using service = createReviewService([shop], ':memory:', { ...reader, write: async () => { writes++; return { accepted: true } } })
  const result = await service.submit([input('101'), input('102')])
  assert.deepEqual(result.attempts.map(item => item.status), ['not_sent', 'not_sent'])
  assert.match(result.attempts[1]!.message, /核价单已更新/)
  assert.equal(writes, 0)
  assert.deepEqual(await service.recheck(target('101')), { attempts: [] })
})

test('the live store scope flags gate each action separately', async () => {
  const { reader } = fixture([{ ...order('101'), canConfirm: false, canRequote: true }])
  let writes = 0
  using service = createReviewService([shop], ':memory:', { ...reader, write: async () => { writes++; return { accepted: true } } })
  const { orders } = await service.list()
  assert.equal(orders[0]?.allowConfirm, false)
  assert.equal(orders[0]?.allowRequote, true)
  assert.equal((await service.submit([input('101')])).attempts[0]?.status, 'not_sent')
  assert.equal(writes, 0)
})

test('batch writes independently, and an ambiguous write keeps its lock after reopening the database', async () => {
  using storage = tempStorage()
  const { snapshot, reader } = fixture([order('101'), order('102'), order('103')])
  const writes: string[] = []
  const gateway = {
    ...reader,
    write: async (_shop: Shop, source: ReviewOrder, action: ReviewAction) => {
      writes.push(source.orderId)
      if (source.orderId === '101') return { accepted: false, message: '权限失效', requestId: 'reject-1' }
      if (source.orderId === '102') {
        snapshot.set(source.orderId, order(source.orderId, 5))
        throw new GatewayError('系统异常', 'unknown-2')
      }
      assert.equal(action.type, 'requote')
      snapshot.set(source.orderId, {
        ...order(source.orderId, 0), originalAmountMinor: 1050, suggestedAmountMinor: null, suggestedCurrency: null,
      })
      return { accepted: true, requestId: 'ack-3' }
    },
  }
  {
    using service = createReviewService([shop], storage.path, gateway)
    const result = await service.submit([input('101'), input('102'), input('103', { type: 'requote', prices: [{ goodsSkuId: '1122', amountMinor: 1050 }], reason: '报价调整' })])
    assert.equal(reader.reads, 2)
    assert.deepEqual(result.attempts.map(item => [item.status, item.order?.status]), [['rejected', 1], ['pending', 5], ['confirmed', 0]])
    assert.deepEqual(result.attempts.map(item => item.requestId), ['reject-1', 'unknown-2', 'ack-3'])
    assert.deepEqual(result.attempts[2]?.submittedQuote, {
      originalAmountMinor: 1200, originalCurrency: 'USD', suggestedAmountMinor: 1000, suggestedCurrency: 'USD', skuCount: 1,
    })
  }
  using resumed = createReviewService([shop], storage.path, gateway)
  snapshot.set('102', order('102'))
  const probe = (await resumed.recheck(target('102'))).attempts[0]!
  assert.equal(probe.status, 'pending')
  assert.equal(probe.order?.status, 1)
  assert.equal((await resumed.submit([input('102')])).attempts[0]?.status, 'not_sent')
  assert.deepEqual(writes, ['101', '102', '103'])
  const { orders: available, attempts } = await resumed.list()
  const requoted = attempts.find(item => item.orderId === '103')
  assert.equal(requoted?.order?.originalAmountMinor, 1050)
  assert.equal(requoted?.submittedQuote?.originalAmountMinor, 1200)
  assert.equal(available.find(row => row.orderId === '102')?.allowConfirm, false)
  assert.equal(available.find(row => row.orderId === '101')?.allowConfirm, true)
})

test('an incomplete shared read only confirms matching orders from that store', async () => {
  const first = order('101')
  const second = order('102')
  let lists = 0
  let finds = 0
  let writes = 0
  using service = createReviewService([shop], ':memory:', {
    list: async () => {
      lists++
      if (lists === 1) return { orders: [first, second], complete: true }
      assert.equal(writes, 2)
      return { orders: [{ ...order('101', 5), shopId: 'other-store' }, order('102', 5)], complete: false }
    },
    find: async (_shop, id) => { finds++; return order(id, 5) },
    write: async () => { writes++; return { accepted: true } },
  })
  const { attempts } = await service.submit([input('101'), input('102')])
  assert.deepEqual(attempts.map(item => [item.status, item.order?.status]), [['pending', 1], ['confirmed', 5]])
  assert.match(attempts[0]!.message, /回查未完成/)
  assert.equal(lists, 2)
  assert.equal(finds, 0)
  assert.equal((await service.recheck(target('101'))).attempts[0]?.status, 'confirmed')
  assert.equal(finds, 1)
})

test('an accepted submission stays pending until sufficient platform progress is visible', async () => {
  const { snapshot, reader } = fixture([order('101')])
  using service = createReviewService([shop], ':memory:', { ...reader, write: async () => ({ accepted: true }) })
  assert.equal((await service.submit([input('101')])).attempts[0]?.status, 'pending')
  snapshot.set('101', order('101', 5))
  const result = (await service.recheck(target('101'))).attempts[0]!
  assert.equal(result.status, 'confirmed')
  assert.equal(result.order?.status, 5)
  snapshot.set('101', order('101'))
  assert.equal((await service.submit([input('101')])).attempts[0]?.status, 'not_sent')
})

test('competing service instances observe an atomic per-order write lock during dispatch', async () => {
  using storage = tempStorage()
  const { snapshot, reader } = fixture([order('101')])
  let writes = 0
  let notifyEntered!: () => void
  let allowWrite!: () => void
  const entered = new Promise<void>(resolve => { notifyEntered = resolve })
  const release = new Promise<void>(resolve => { allowWrite = resolve })
  const gateway = { ...reader, write: async () => {
    writes++
    notifyEntered()
    await release
    snapshot.set('101', order('101', 5))
    return { accepted: true }
  } }
  using first = createReviewService([shop], storage.path, gateway)
  using second = createReviewService([shop], storage.path, gateway)
  const active = first.submit([input('101')])
  try {
    await entered
    assert.equal((await second.recheck(target('101'))).attempts[0]?.status, 'pending')
    assert.equal((await second.submit([input('101')])).attempts[0]?.status, 'not_sent')
    assert.equal(writes, 1)
  } finally {
    allowWrite()
    assert.equal((await active).attempts[0]?.status, 'confirmed')
  }
})
