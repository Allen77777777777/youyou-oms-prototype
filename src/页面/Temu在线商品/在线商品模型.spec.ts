// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const homeShop = 'DEMO-800001'
const managedShop = 'DEMO-800011'
const storageKey = 'youyou-oms:temu-online-products:v1'

vi.mock('../手工订单/模型', () => ({
  手工商品资料: [
    { systemSku: 'DEMO-STORAGE-01', systemItemName: '折叠收纳箱' },
    { systemSku: 'YY-WH-7781-US', systemItemName: '前轮毂轴承总成' },
    { systemSku: 'YY-AF-0312-JP', systemItemName: '活性炭空调滤芯' },
  ],
}))

beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
})

describe('Temu 在线商品', () => {
  it('只同步当前授权范围，重复同步不增行，保留配对和本次未返回的商品', async () => {
    const { getProductKey, lastProductSync, productRows, synchronizeProducts } = await import('./在线商品模型')
    const initialCount = productRows.value.length
    const globalRow = productRows.value.find(row => row.scope === 'GLOBAL')!
    const previousPairing = productRows.value.find(row => row.key === getProductKey(homeShop, '91010001001'))!.systemSku

    expect(previousPairing).toBe('DEMO-STORAGE-01')
    expect(synchronizeProducts(homeShop, 'US')).toMatchObject({ ok: true, added: 1, updated: 1, unchanged: 2 })
    expect(lastProductSync.value).toMatchObject({ shopId: homeShop, scope: 'US' })
    expect(productRows.value.length).toBe(initialCount + 1)
    expect(productRows.value.find(row => row.key === getProductKey(homeShop, '91010001001'))!.systemSku).toBe(previousPairing)
    expect(productRows.value.find(row => row.key === getProductKey(homeShop, '91010001003'))!.status).toBe('active')
    expect(productRows.value.find(row => row.key === getProductKey(homeShop, '91010001004'))!.status).toBe('inactive')
    expect(productRows.value.find(row => row.key === globalRow.key)).toEqual(globalRow)
    expect(synchronizeProducts(homeShop, 'US')).toMatchObject({ ok: true, added: 0, updated: 0, unchanged: 4 })
    expect(productRows.value.length).toBe(initialCount + 1)
  })

  it('提交时检查店铺及范围权限，并保留失效范围之外的有效授权', async () => {
    const { productScopes, productRows, synchronizeProducts } = await import('./在线商品模型')
    const { authorizedStores, setStoreEnabled } = await import('../Temu店铺授权/授权模型')
    const partial = authorizedStores.value.find(store => store.id === 'DEMO-800005')!
    const before = productRows.value

    expect(productScopes(partial)).toEqual([
      { value: 'US', label: '美国', disabled: false },
      { value: 'GLOBAL', label: '全球', disabled: true },
    ])
    expect(synchronizeProducts(partial.id, 'GLOBAL')).toMatchObject({ ok: false, message: expect.stringContaining('失效') })
    expect(synchronizeProducts(managedShop, 'US')).toMatchObject({ ok: false, message: expect.stringContaining('未配置') })
    expect(synchronizeProducts('missing', 'US')).toMatchObject({ ok: false, message: expect.stringContaining('未找到') })
    setStoreEnabled(homeShop, false)
    expect(synchronizeProducts(homeShop, 'US')).toMatchObject({ ok: false, message: expect.stringContaining('已停用') })
    expect(productRows.value).toBe(before)
    expect(synchronizeProducts(managedShop, 'STORE')).toMatchObject({ ok: true, unchanged: 2 })
  })

  it('按店铺和 SKU ID 独立配对，并拒绝不可用 SKU 和过期的编辑值', async () => {
    const { getProductKey, productRows, setProductPairing } = await import('./在线商品模型')
    const homeKey = getProductKey(homeShop, '91010001001')
    const managedKey = getProductKey(managedShop, '91010001001')
    const sku = 'DEMO-STORAGE-01'

    expect(productRows.value.find(row => row.key === managedKey)?.systemSku).toBeUndefined()
    expect(setProductPairing(managedKey, undefined, '不存在的商品')).toMatchObject({ ok: false })
    expect(setProductPairing(managedKey, undefined, sku)).toEqual({ ok: true })
    expect(setProductPairing(managedKey, undefined, 'YY-WH-7781-US')).toMatchObject({ ok: false, message: expect.stringContaining('已变更') })
    expect(setProductPairing(managedKey, sku, undefined)).toEqual({ ok: true })
    expect(productRows.value.find(row => row.key === managedKey)?.systemSku).toBeUndefined()
    expect(productRows.value.find(row => row.key === homeKey)?.systemSku).toBe(sku)
  })

  it('在重载后保留同步及配对结果，并从无效缓存恢复', async () => {
    const before = await import('./在线商品模型')
    const key = before.getProductKey(homeShop, '91010001007')
    before.synchronizeProducts(homeShop, 'US')
    before.setProductPairing(key, undefined, 'DEMO-STORAGE-01')

    vi.resetModules()
    const reloaded = await import('./在线商品模型')
    expect(reloaded.productRows.value.find(row => row.key === key)?.systemSku).toBe('DEMO-STORAGE-01')
    expect(reloaded.lastProductSync.value).toBeUndefined()

    localStorage.setItem(storageKey, '{unparseable')
    vi.resetModules()
    const recovered = await import('./在线商品模型')
    expect(recovered.productRows.value.find(row => row.key === key)).toBeUndefined()
    expect(recovered.productRows.value).toHaveLength(11)
  })
})
