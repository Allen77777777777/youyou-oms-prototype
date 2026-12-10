// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HalfManagedStore } from '../Temu店铺授权/授权模型'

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
    expect(synchronizeProducts(homeShop, 'US')).toMatchObject({ ok: true, added: 1, updated: 1, unchanged: 3 })
    expect(lastProductSync.value).toMatchObject({ shopId: homeShop, scope: 'US' })
    expect(productRows.value.length).toBe(initialCount + 1)
    expect(productRows.value.find(row => row.key === getProductKey(homeShop, '91010001001'))!.systemSku).toBe(previousPairing)
    expect(productRows.value.find(row => row.key === getProductKey(homeShop, '91010001003'))!.status).toBe('平台值 1')
    expect(productRows.value.find(row => row.key === getProductKey(homeShop, '91010001004'))!.status).toBe('未返回')
    expect(productRows.value.find(row => row.key === globalRow.key)).toEqual(globalRow)
    expect(synchronizeProducts(homeShop, 'US')).toMatchObject({ ok: true, added: 0, updated: 0, unchanged: 5 })
    expect(productRows.value.length).toBe(initialCount + 1)
  })

  it('按店铺和 SPU 分组，在每个 SKC 下保留独立 SKU 和配对进度', async () => {
    const { groupSemiProducts, productRows, setProductPairing } = await import('./在线商品模型')
    const rows = productRows.value
    const initial = groupSemiProducts(rows).find(group => group.shopId === homeShop && group.spuId === '90010001001')!
    expect(initial).toMatchObject({ skuCount: 3, pairedCount: 1, skcs: [
      { skcId: '92010001001', skcCode: 'HOME-BOX', variants: [{ skuId: '91010001001' }, { skuId: '91010001008' }] },
      { skcId: '92010001008', skcCode: 'HOME-BOX-BG', variants: [{ skuId: '91010001002' }] },
    ] })
    expect(initial.skcs[0]!.sources).toEqual([{
      scope: 'US', siteNames: '美国', boundSites: [{ id: '100', name: '美国' }], status: '平台值 1',
    }])
    const beige = initial.skcs[1]!.variants[0]!
    const duplicate = { ...beige, key: 'other shop example', shopId: 'OTHER' }
    const matchedGroups = groupSemiProducts([beige, duplicate, ...rows.filter(row => row.source !== 'SEMI')])
    expect(matchedGroups.map(group => group.key)).toEqual([initial.key, JSON.stringify(['OTHER', beige.goodsId])])
    expect(matchedGroups[0]?.skcs.map(skc => skc.key)).toEqual([initial.skcs[1]!.key])
    expect(matchedGroups[0]?.skuCount).toBe(1)

    expect(setProductPairing(beige.key, undefined, 'DEMO-STORAGE-01')).toEqual({ ok: true })
    const after = groupSemiProducts(productRows.value).find(group => group.key === initial.key)!
    expect(after.pairedCount).toBe(2)
    expect(after.skcs[0]?.variants[1]?.systemSku).toBeUndefined()
  })

  it('同一货品在两次区域读取得到不同站点和状态时仍只配对一次，且保存来源组合', async () => {
    const { getProductKey, getSemiSources, groupSemiProducts, productRows, semiSourceSites, synchronizeProducts } = await import('./在线商品模型')
    const key = getProductKey(homeShop, '91010001001')
    const initialCount = productRows.value.length
    expect(synchronizeProducts(homeShop, 'GLOBAL')).toMatchObject({ ok: true, added: 0, updated: 2, unchanged: 2 })
    expect(synchronizeProducts(homeShop, 'GLOBAL')).toMatchObject({ ok: true, added: 0, updated: 0, unchanged: 4 })
    expect(productRows.value).toHaveLength(initialCount)
    expect(synchronizeProducts(homeShop, 'US')).toMatchObject({ ok: true, added: 1, updated: 1, unchanged: 3 })
    const grouped = groupSemiProducts(productRows.value).find(group => group.shopId === homeShop && group.spuId === '90010001001')!
    expect(grouped).toMatchObject({ skuCount: 4, pairedCount: 1 })
    expect(grouped.skcs.find(skc => skc.skcId === '92010001009')).toMatchObject({
      skcCode: '', sources: [{ scope: 'US', siteNames: '美国', status: '平台值 0' }],
    })

    const paired = productRows.value.find(row => row.key === key)!
    const filters = (row: typeof paired, site: string, status: string) => getSemiSources(row).some(source =>
      semiSourceSites(source).some(option => option.value === site) && source.status === status)
    expect(filters(paired, 'id:100', '平台值 2')).toBe(false)
    expect(filters(paired, 'id:100', '平台值 1')).toBe(true)
    expect(filters(paired, 'id:702', '平台值 2')).toBe(true)

    vi.resetModules()
    const reloaded = await import('./在线商品模型')
    const saved = reloaded.productRows.value.find(row => row.key === key)!
    expect(saved.systemSku).toBe('DEMO-STORAGE-01')
    expect(saved.supplierPrices).toMatchObject([{ siteId: '100', amount: '8.90', currency: 'USD' }])
    expect(reloaded.getSemiSources(saved)).toEqual(expect.arrayContaining([
      { scope: 'US', siteNames: '美国', boundSites: [{ id: '100', name: '美国' }], status: '平台值 1' },
      { scope: 'GLOBAL', siteNames: '日本、加拿大', boundSites: [{ id: '701', name: '日本' }, { id: '702', name: '加拿大' }], status: '平台值 2' },
    ]))
  })

  it('按站点 ID 区分同名绑定并识别站点 ID 的变化，旧名称来源继续可查', async () => {
    const { getProductKey, getSemiSources, productRows, readCatalogItem, semiSourceSites, synchronizeProducts } = await import('./在线商品模型')
    const [candidate] = readCatalogItem(homeShop, 'US', {
      productId: '90010001001', productSkcId: '92010001001', productName: '收纳盒',
      productSemiManaged: { bindSites: [{ siteId: 100, siteName: '美国' }, { siteId: '109', siteName: '美国' }] },
      productSkuSummaries: [{ productSkuId: '91010001001' }],
    })
    expect(semiSourceSites(getSemiSources(candidate!)[0]!)).toEqual([
      { value: 'id:100', label: '美国', siteId: '100' }, { value: 'id:109', label: '美国', siteId: '109' },
    ])
    expect(semiSourceSites({ scope: 'US', siteNames: '美国、美国', status: '未返回' })).toEqual([{ value: 'name:美国', label: '美国' }])

    const key = getProductKey(homeShop, '91010001001')
    productRows.value.find(row => row.key === key)!.boundSites = [{ id: '109', name: '美国' }]
    expect(synchronizeProducts(homeShop, 'US')).toMatchObject({ ok: true, updated: 2 })
    const synced = productRows.value.find(row => row.key === key)!
    expect(semiSourceSites(getSemiSources(synced)[0]!)).toEqual([{ value: 'id:100', label: '美国', siteId: '100' }])
    expect(synced.systemSku).toBe('DEMO-STORAGE-01')
  })

  it('欧洲多站店首次同步追加同一个 SKC 的两个 SKU，保留既有配对并且复查不重增', async () => {
    const model = await import('./在线商品模型')
    const euShop = 'DEMO-800009'
    const original = model.getProductKey(homeShop, '91010001001')
    expect(model.setProductPairing(original, 'DEMO-STORAGE-01', 'YY-WH-7781-US')).toEqual({ ok: true })
    expect(model.productRows.value.filter(row => row.shopId === euShop)).toHaveLength(0)
    expect(model.synchronizeProducts(euShop, 'EU')).toMatchObject({ ok: true, added: 2, updated: 0, unchanged: 0 })
    const key = model.getProductKey(euShop, '91990009001')
    expect(model.setProductPairing(key, undefined, 'DEMO-STORAGE-01')).toEqual({ ok: true })
    vi.resetModules()

    const reloaded = await import('./在线商品模型')
    expect(reloaded.synchronizeProducts(euShop, 'EU')).toMatchObject({ ok: true, added: 0, updated: 0, unchanged: 2 })
    expect(reloaded.groupSemiProducts(reloaded.productRows.value).find(group => group.shopId === euShop)).toMatchObject({
      skuCount: 2, pairedCount: 1, skcs: [{
        skcId: '92990009001', sources: [{ scope: 'EU', boundSites: [{ id: '105', name: '德国' }, { id: '157', name: '法国' }], status: '平台值 1' }],
      }],
    })
    expect(reloaded.productRows.value.find(row => row.key === key)).toMatchObject({
      skuSupplierPrice: { amount: '8.10', currency: 'EUR' },
      supplierPrices: [{ siteId: '105', amount: '7.90', currency: 'EUR' }, { siteId: '157', amount: '8.40', currency: 'EUR' }],
    })
    expect(reloaded.productRows.value.find(row => row.skuId === '91990009002')).toMatchObject({
      skuSupplierPrice: undefined, supplierPrices: [{ siteId: '105', amount: '0.00', currency: 'EUR' }],
    })
    expect(reloaded.productRows.value.find(row => row.key === original)?.systemSku).toBe('YY-WH-7781-US')
  })

  it('按跨境货品 SKU 展开同 SKC 的多个变体，区分两层货号，保留大整数标识及平台状态原值', async () => {
    const { readCatalogItem } = await import('./在线商品模型')
    const template = {
      productId: '90071992547409931', productSkcId: '90071992547409932', productName: '收纳盒', extCode: 'BOX',
      skcSiteStatus: 55, productSemiManaged: { bindSites: [{ siteId: 1, siteName: '美国' }] },
      productSkuSummaries: [
        { productSkuId: '90071992547409933', extCode: 'BOX-S', productSkuSpecList: [{ parentSpecName: '尺码', specName: 'S' }] },
        { productSkuId: '90071992547409934' }, { productSkuId: '', extCode: 'BOX-M' },
      ],
    }
    expect(readCatalogItem(homeShop, 'US', template)).toMatchObject([
      { goodsId: template.productId, skcId: template.productSkcId, skcCode: 'BOX', skuId: '90071992547409933', merchantSku: 'BOX-S', specification: '尺码 S', siteNames: '美国', status: '平台值 55' },
      { skuId: '90071992547409934', merchantSku: '', skcCode: 'BOX', status: '平台值 55' },
    ])
    expect(readCatalogItem(homeShop, 'US', { ...template, productSkcId: '' })).toEqual([])
    expect(readCatalogItem(homeShop, 'US', { ...template, skcSiteStatus: undefined })[0]?.status).toBe('未返回')
  })

  it('保留来源类目、货品图片、零虚拟库存与发货模式，并独立读取单位已核实的两组测量', async () => {
    const { readCatalogItem } = await import('./在线商品模型')
    const item = {
      productId: '900001', productSkcId: '920001', productName: '收纳袋', mainImageUrl: 'https://example.test/product.png',
      categories: { leafCat: { catName: '收纳袋' } },
      productSkuSummaries: [
        { productSkuId: '910001', virtualStock: 0, productSkuSaleExtAttr: { productSkuShippingMode: 2 },
          productSkuWhExtAttr: {
            productSkuVolume: { len: 35, width: 25, height: 5 }, productSkuWeight: { value: 420 },
            productSkuWmsVolume: { len: 350, width: 250, height: 55 }, productSkuWmsWeight: { value: 435 },
          } },
        { productSkuId: '910002', virtualStock: null, productSkuSaleExtAttr: { productSkuShippingMode: 99 },
          productSkuWhExtAttr: { productSkuWmsVolume: { len: 35, width: 25 }, productSkuWmsWeight: null } },
      ],
    }
    const rows = readCatalogItem(homeShop, 'US', item, { seller: { dimensions: 'cm', weight: 'g' }, platform: { dimensions: 'mm', weight: 'g' } })
    expect(rows[0]).toMatchObject({
      categoryName: '收纳袋', imageUrl: 'https://example.test/product.png', virtualStock: 0, shippingMode: 2,
      sellerMeasurement: { dimensions: { length: 35, width: 25, height: 5, unit: 'cm' }, weight: { value: 420, unit: 'g' } },
      platformMeasurement: { dimensions: { length: 350, width: 250, height: 55, unit: 'mm' }, weight: { value: 435, unit: 'g' } },
    })
    expect(rows[0]?.supplierPrices).toBeUndefined()
    expect(rows[0]?.skuSupplierPrice).toBeUndefined()
    expect(rows[1]).toMatchObject({ shippingMode: 99, virtualStock: undefined, sellerMeasurement: undefined, platformMeasurement: undefined })
    const unverified = readCatalogItem(homeShop, 'US', item, { platform: { weight: 'g' } })[0]!
    expect(unverified.sellerMeasurement).toBeUndefined()
    expect(unverified.platformMeasurement).toEqual({ dimensions: undefined, weight: { value: 435, unit: 'g' } })
  })

  it('供货价按店铺及货品三级标识读取，分开保留 SKU 金额和站点金额', async () => {
    const model = await import('./在线商品模型')
    const [row] = model.readCatalogItem(homeShop, 'US', {
      productId: '90071992547409931', productSkcId: '90071992547409932', productName: '收纳盒',
      productSemiManaged: { bindSites: [{ siteId: 100 }, { siteId: 101 }, { siteId: 102 }] },
      productSkuSummaries: [{ productSkuId: '90071992547409933' }],
    })
    const item = {
      productId: '90071992547409931', productSkcId: '90071992547409932', productSkuId: '90071992547409933',
      supplierPrice: '12.60', currencyType: 'USD',
    }
    const empty = { skuSupplierPrice: undefined, supplierPrices: undefined }
    expect(model.readSupplierPrices(row!, homeShop, { productSkuSupplierPriceList: [{
      ...item, siteSupplierPrices: [
        { siteId: 100, supplierPrice: 0, priceReviewStatus: 0 },
        { siteId: 101, supplierPrice: '12.99', priceReviewStatus: null },
        { siteId: 102, supplierPrice: null },
      ],
    }] })).toMatchObject({
      skuSupplierPrice: { amount: '12.60', currency: 'USD' },
      supplierPrices: [
        { siteId: '100', amount: '0', currency: 'USD', priceReviewStatus: 0 },
        { siteId: '101', amount: '12.99', currency: 'USD', priceReviewStatus: undefined },
      ],
    })
    expect(model.readSupplierPrices(row!, homeShop, { productSkuSupplierPriceList: [item] })).toEqual({
      skuSupplierPrice: { amount: '12.60', currency: 'USD' }, supplierPrices: undefined,
    })
    expect(model.readSupplierPrices(row!, 'another-shop', { productSkuSupplierPriceList: [item] })).toEqual(empty)
    expect(model.readSupplierPrices(row!, homeShop, { productSkuSupplierPriceList: [{ ...item, productSkcId: 'other' }] })).toEqual(empty)
    expect(model.readSupplierPrices(row!, homeShop, { productSkuSupplierPriceList: [{ ...item, currencyType: null }] })).toEqual(empty)
  })

  it('旧缓存回填货品展示字段，保留已有的同步来源、时间和用户配对', async () => {
    const model = await import('./在线商品模型')
    const pairedKey = model.getProductKey(homeShop, '91010001001')
    model.synchronizeProducts(homeShop, 'GLOBAL')
    model.setProductPairing(pairedKey, 'DEMO-STORAGE-01', 'YY-WH-7781-US')
    const original = model.productRows.value.find(row => row.key === pairedKey)!
    const historical = model.productRows.value.map(row => {
      const { imageUrl, categoryName, sellerMeasurement, platformMeasurement, virtualStock, shippingMode,
        skuSupplierPrice, supplierPrices, ...priorFields } = row
      return { ...priorFields, supplyPrice: { amount: '999.99', currency: 'CNY', source: 'LOCAL_RECORD' } }
    })
    localStorage.setItem(storageKey, JSON.stringify(historical))
    vi.resetModules()
    const reloaded = await import('./在线商品模型')
    expect(reloaded.productRows.value.find(row => row.key === pairedKey)).toMatchObject({
      syncedAt: original.syncedAt, sources: original.sources, systemSku: 'YY-WH-7781-US',
      categoryName: '家用收纳箱', virtualStock: 48, shippingMode: 1,
      sellerMeasurement: { weight: { value: 560, unit: 'g' } },
      platformMeasurement: { weight: { value: 585, unit: 'g' } },
      skuSupplierPrice: { amount: '8.90', currency: 'USD' },
      supplierPrices: [{ siteId: '100', amount: '8.90', currency: 'USD' }],
    })
    const local = reloaded.productRows.value.find(row => row.source === 'LOCAL' && row.skuId === '91010001001')
    expect(local?.supplierPrices).toBeUndefined()
    expect(local?.skuSupplierPrice).toBeUndefined()
    expect(reloaded.productRows.value.find(row => row.key === pairedKey)).not.toHaveProperty('supplyPrice')
  })

  it('升级旧版浏览器样例时保留用户改配，补全对应货品标识和站点状态', async () => {
    const old = await import('./在线商品模型')
    const rows = old.productRows.value.map(({ skcId, skcCode, siteNames, ...row }) =>
      row.shopId === homeShop ? { ...row, status: 'active', systemSku: 'YY-WH-7781-US' } : row)
    localStorage.setItem(storageKey, JSON.stringify(rows))
    vi.resetModules()
    const current = await import('./在线商品模型')
    expect(current.productRows.value.find(row => row.key === old.getProductKey(homeShop, '91010001001'))).toMatchObject({
      systemSku: 'YY-WH-7781-US', skcId: '92010001001', status: '平台值 1',
    })
  })

  it('更正旧收纳箱演示分组并补入新规格时保留浏览器配对和成功同步时间', async () => {
    const old = await import('./在线商品模型')
    const beigeKey = old.getProductKey(homeShop, '91010001002')
    const syncedAt = '2026-12-08T03:45:11.000Z'
    const rows = old.productRows.value.filter(row => row.skuId !== '91010001008').map(row => row.key === beigeKey ? {
      ...row, skcId: '92010001001', skcCode: 'HOME-BOX', systemSku: 'YY-WH-7781-US', syncedAt,
    } : row)
    localStorage.setItem(storageKey, JSON.stringify(rows))
    vi.resetModules()
    const current = await import('./在线商品模型')
    expect(current.productRows.value.find(row => row.key === beigeKey)).toMatchObject({
      systemSku: 'YY-WH-7781-US', skcId: '92010001008', skcCode: 'HOME-BOX-BG', syncedAt,
    })
    expect(current.productRows.value.find(row => row.skuId === '91010001008')?.skcId).toBe('92010001001')
    expect(current.synchronizeProducts(homeShop, 'US')).toMatchObject({ ok: true })
  })

  it.each(['goodsId', 'skcId'] as const)('同一 SKU 的 %s 归属冲突时保留原行并提交其他有效记录', async field => {
    const { getProductKey, productRows, synchronizeProducts, lastProductSync } = await import('./在线商品模型')
    const key = getProductKey(homeShop, '91010001002')
    const original = productRows.value.find(row => row.key === key)!
    original[field] = '其他归属'
    original.systemSku = 'DEMO-STORAGE-01'
    const snapshot = { ...original }

    expect(synchronizeProducts(homeShop, 'US')).toMatchObject({
      ok: true, status: 'partial', added: 1, updated: 1, unchanged: 2,
      rejected: [expect.stringContaining('SKU 91010001002 的 SPU 或 SKC 归属冲突')],
    })
    expect(productRows.value.find(row => row.key === key)).toEqual(snapshot)
    expect(productRows.value.find(row => row.key === getProductKey(homeShop, '91010001007'))).toBeDefined()
    expect(lastProductSync.value).toMatchObject({ status: 'partial', shopId: homeShop, scope: 'US', lastCompleteAt: undefined })
  })

  it('冲突覆盖全部返回记录时保留原数据和上次完整同步时间', async () => {
    const { productRows, synchronizeProducts, lastProductSync } = await import('./在线商品模型')
    expect(synchronizeProducts(homeShop, 'US')).toMatchObject({ ok: true, status: 'completed' })
    const lastCompleteAt = lastProductSync.value?.syncedAt
    expect(lastCompleteAt).toBeDefined()
    productRows.value = productRows.value.map(row =>
      row.shopId === homeShop && row.scope === 'US' ? { ...row, goodsId: '其他归属' } : row,
    )
    const before = JSON.stringify(productRows.value)
    const savedBefore = localStorage.getItem(storageKey)

    expect(synchronizeProducts(homeShop, 'US')).toMatchObject({
      ok: true, status: 'failed', added: 0, updated: 0, unchanged: 0, lastCompleteAt,
    })
    expect(lastProductSync.value?.rejected).toHaveLength(5)
    expect(JSON.stringify(productRows.value)).toBe(before)
    expect(localStorage.getItem(storageKey)).toBe(savedBefore)
  })

  it('跨境商品同步复用有效的店铺产品授权，区域订单凭证已失效仍可读取该区域商品', async () => {
    const { productScopes, productRows, synchronizeProducts } = await import('./在线商品模型')
    const { authorizedStores, getAuthorizationStatus, setStoreEnabled } = await import('../Temu店铺授权/授权模型')
    const partial = authorizedStores.value.find(store => store.id === 'DEMO-800005')!
    const before = productRows.value

    expect(getAuthorizationStatus(partial)).toBe('partial')
    expect(productScopes(partial)).toEqual([
      { value: 'US', label: '美国', disabled: false },
      { value: 'GLOBAL', label: '全球其他地区（美国、欧区除外）', disabled: false },
    ])
    expect(synchronizeProducts('missing', 'US')).toMatchObject({ ok: false, message: expect.stringContaining('未找到') })
    setStoreEnabled(homeShop, false)
    expect(synchronizeProducts(homeShop, 'US')).toMatchObject({ ok: false, message: expect.stringContaining('已停用') })
    expect(productRows.value).toBe(before)
    expect(synchronizeProducts(partial.id, 'GLOBAL')).toMatchObject({ ok: true })
  })

  it('全托管历史商品保留配对与时间，直接调用同步或配对均不写入', async () => {
    const { authorizedStores } = await import('../Temu店铺授权/授权模型')
    const { productScopes, productRows, lastProductSync, synchronizeProducts, setProductPairing } = await import('./在线商品模型')
    const historical = productRows.value.find(row => row.shopId === managedShop)!
    const before = JSON.stringify(productRows.value)
    const unavailable = { ok: false, message: '全托管暂不对接' }
    expect(productScopes(authorizedStores.value.find(store => store.id === managedShop)!)).toEqual([])
    expect(synchronizeProducts(managedShop, 'STORE')).toEqual(unavailable)
    expect(synchronizeProducts(managedShop, 'US')).toEqual(unavailable)
    expect(setProductPairing(historical.key, historical.systemSku, 'DEMO-STORAGE-01')).toEqual(unavailable)
    expect(setProductPairing(historical.key, historical.systemSku, undefined)).toEqual(unavailable)
    expect(JSON.stringify(productRows.value)).toBe(before)
    expect(lastProductSync.value).toBeUndefined()
    expect(localStorage.getItem(storageKey)).toBeNull()
  })

  it('共用 EU 网关的本土店按各自授权站点显示，旧店资料保留原同步范围', async () => {
    const { productScopes, synchronizeProducts } = await import('./在线商品模型')
    const { authorizedStores } = await import('../Temu店铺授权/授权模型')
    const german: HalfManagedStore = {
      id: 'DEMO-LOCAL-DE', salesSite: 'DE',
      category: 'half-managed', type: 'local', currency: 'USD', enabled: true,
      name: '测试店', platformName: '测试店',
      regions: [{ region: 'EU', authorizedAt: '2026-11-01', expiresAt: '2099-12-01' }],
    }
    const french: HalfManagedStore = { ...german, id: 'DEMO-LOCAL-FR', salesSite: 'FR' }
    const legacy: HalfManagedStore = { ...german, id: 'DEMO-LOCAL-OLD', salesSite: undefined }
    authorizedStores.value.push(german, french, legacy)

    expect(productScopes(german)).toEqual([{ value: 'EU', label: '德国', disabled: false }])
    expect(productScopes(french)).toEqual([{ value: 'EU', label: '法国', disabled: false }])
    expect(productScopes(legacy)).toEqual([{ value: 'EU', label: '站点待核验', disabled: false }])
    expect(synchronizeProducts(french.id, 'US')).toMatchObject({ ok: false })
    expect(synchronizeProducts(legacy.id, 'EU')).toMatchObject({ ok: true })
    expect(synchronizeProducts(german.id, 'EU')).toMatchObject({ ok: true })
  })

  it('跨境店的多份欧区订单授权共用一个商品同步选项，按整店商品授权判断可用性', async () => {
    const { productScopes } = await import('./在线商品模型')
    const now = new Date('2026-12-08T00:00:00Z')
    const current = { authorizedAt: '2026-12-01T00:00:00Z', expiresAt: '2027-01-01T00:00:00Z' }
    const expired = { ...current, expiresAt: '2026-12-07T00:00:00Z' }
    const store: HalfManagedStore = {
      id: 'DEMO-EU', name: '跨境欧区店', platformName: 'European Shop', currency: 'USD', enabled: true,
      category: 'half-managed', type: 'cross-border', productInventoryAuthorization: current,
      regions: [{ region: 'EU', ...expired }, { region: 'EU', ...current }, { region: 'US', ...expired }],
    }
    expect(productScopes(store, now)).toEqual([
      { value: 'EU', label: '欧区', disabled: false },
      { value: 'US', label: '美国', disabled: false },
    ])
    store.productInventoryAuthorization = expired
    expect(productScopes(store, now).find(scope => scope.value === 'EU')).toMatchObject({
      disabled: true, reason: '产品库存授权已失效',
    })
  })

  it('缺少或过期的产品库存授权禁止跨境同步，完成同店铺授权后恢复', async () => {
    const { productScopes, productRows, synchronizeProducts } = await import('./在线商品模型')
    const { authorizedStores, getAuthorizationStatus, saveAuthorization, setStoreEnabled } = await import('../Temu店铺授权/授权模型')
    const euShop = authorizedStores.value.find(store => store.id === 'DEMO-800002')!
    const before = productRows.value

    expect(getAuthorizationStatus(euShop)).toBe('expiring')
    expect(productScopes(euShop)).toEqual([{ value: 'EU', label: '欧区', disabled: true, reason: '产品库存授权已失效' }])
    expect(synchronizeProducts(euShop.id, 'EU')).toMatchObject({ ok: false, message: expect.stringContaining('产品库存授权已失效') })
    setStoreEnabled('DEMO-800004', true)
    expect(synchronizeProducts('DEMO-800004', 'GLOBAL')).toMatchObject({ ok: false, message: expect.stringContaining('未授权产品库存') })
    expect(productRows.value).toBe(before)

    expect(saveAuthorization({
      storeId: euShop.id, name: euShop.name, currency: euShop.currency, category: 'half-managed',
      type: 'cross-border', region: 'EU', codes: { EU: 'DEMO-800002-EU' }, productInventoryToken: 'DEMO-800002-PRODUCT',
    })).toMatchObject({ ok: true })
    expect(synchronizeProducts(euShop.id, 'EU')).toMatchObject({ ok: true })
  })

  it('按店铺和 SKU ID 独立配对，并拒绝不可用 SKU 和过期的编辑值', async () => {
    const { getProductKey, productRows, setProductPairing } = await import('./在线商品模型')
    const homeKey = getProductKey(homeShop, '91010001001')
    const localKey = getProductKey('DEMO-800003', '91010001001', 'US')
    const sku = 'DEMO-STORAGE-01'

    expect(productRows.value.find(row => row.key === localKey)?.systemSku).toBeUndefined()
    expect(setProductPairing(localKey, undefined, '不存在的商品')).toMatchObject({ ok: false })
    expect(setProductPairing(localKey, undefined, sku)).toEqual({ ok: true })
    expect(setProductPairing(localKey, undefined, 'YY-WH-7781-US')).toMatchObject({ ok: false, message: expect.stringContaining('已变更') })
    expect(setProductPairing(localKey, sku, undefined)).toEqual({ ok: true })
    expect(productRows.value.find(row => row.key === localKey)?.systemSku).toBeUndefined()
    expect(productRows.value.find(row => row.key === homeKey)?.systemSku).toBe(sku)
  })

  it('批量配对按选中的货品分别设置目标，并在任何一行已变更或无法配对时整批保留', async () => {
    const { getProductKey, productRows, setProductPairings, setProductPairing } = await import('./在线商品模型')
    const paired = getProductKey(homeShop, '91010001001')
    const unpaired = getProductKey(homeShop, '91010001008')
    const otherStore = getProductKey('DEMO-800003', '91010001001', 'US')
    const storage = 'DEMO-STORAGE-01'
    const bearing = 'YY-WH-7781-US'
    const airFilter = 'YY-AF-0312-JP'
    const first = { key: unpaired, expectedSku: undefined, nextSku: storage }
    const second = { key: paired, expectedSku: storage, nextSku: bearing }
    const third = { key: otherStore, expectedSku: undefined, nextSku: airFilter }

    expect(setProductPairing(paired, storage, airFilter)).toEqual({ ok: true })
    const before = productRows.value
    const cache = localStorage.getItem(storageKey)
    expect(setProductPairings([first, second, third])).toMatchObject({ ok: false, message: expect.stringContaining('SKU 91010001001：配对关系已变更') })
    expect(setProductPairings([first, first])).toMatchObject({ ok: false, message: expect.stringContaining('同一货品') })
    expect(setProductPairings([first, { ...third, nextSku: '不存在的商品' }])).toMatchObject({ ok: false, message: expect.stringContaining('系统 SKU 不可用') })
    expect(setProductPairings([first, { key: getProductKey(managedShop, '91010001001'), expectedSku: undefined, nextSku: storage }]))
      .toMatchObject({ ok: false, message: expect.stringContaining('全托管暂不对接') })
    expect(productRows.value).toBe(before)
    expect(localStorage.getItem(storageKey)).toBe(cache)

    expect(setProductPairings([first, { ...second, expectedSku: airFilter }, third])).toEqual({ ok: true })
    const result = new Map(productRows.value.map(row => [row.key, row.systemSku]))
    expect([result.get(unpaired), result.get(paired), result.get(otherStore)]).toEqual([storage, bearing, airFilter])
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
    expect(recovered.productRows.value).toHaveLength(15)
  })

  it('本土按店铺、销售站点及销售 SKU 拆行，按同商品同 SKU 取零售价，保留零库存及缺值', async () => {
    const { getProductKey, readLocalGoods } = await import('./在线商品模型')
    const { getSalesSite } = await import('../Temu店铺授权/销售站点')
    const item = { goodsId: '10001', goodsName: 'Glass', outGoodsSn: 'GLASS', goodsStatus: 'NEW_RAW',
      skuInfoList: [{ skuId: '90071992547409936', stock: 0 }, { skuId: '90071992547409937', skuSn: 'GLASS-L', stock: 5 }] }
    const detail = { goodsId: '10001', skuList: [{ skuId: '90071992547409937', price: { retailPrice: { amount: '12.00', currency: 'EUR' } } }] }
    const rows = readLocalGoods('same', getSalesSite('FR')!, item, detail)
    expect(rows).toMatchObject([
      { skuId: '90071992547409936', goodsCode: 'GLASS', merchantSku: '', stock: 0, retailPrice: undefined, status: 'NEW_RAW', salesSite: 'FR' },
      { skuId: '90071992547409937', source: 'LOCAL', scope: 'EU', merchantSku: 'GLASS-L', stock: 5, retailPrice: '12.00 EUR' },
    ])
    expect(readLocalGoods('same', getSalesSite('FR')!, item, { ...detail, goodsId: 'OTHER' })[1]?.retailPrice).toBeUndefined()
    expect(getProductKey('same', rows[0]!.skuId, 'FR')).not.toBe(getProductKey('same', rows[0]!.skuId, 'DE'))
    expect(getProductKey('same', rows[0]!.skuId, 'FR')).not.toBe(getProductKey('same', rows[0]!.skuId))
    expect(readLocalGoods('same', getSalesSite('FR')!, { ...item, skuInfoList: undefined })).toEqual([])
  })

  it('优先使用本土同商品同 SKU 的首张有效线上详情图，缺图时使用列表商品缩略图', async () => {
    const { readLocalGoods } = await import('./在线商品模型')
    const { getSalesSite } = await import('../Temu店铺授权/销售站点')
    const site = getSalesSite('FR')!
    const item = {
      goodsId: '10001', goodsName: 'Glass', thumbUrl: ' https://images.example.test/goods.jpg ',
      skuInfoList: [{ skuId: '20001' }, { skuId: '20002' }, { skuId: '20003' }],
    }
    const detail = {
      goodsId: '10001', skuList: [
        { skuId: '20002', images: [null, ' ', 'invalid', ' https://images.example.test/large.jpg ', 'https://images.example.test/alternate.jpg'] },
        { skuId: '20003', images: ['data:image/png;not-a-platform-url'] },
        { skuId: 'OTHER', images: ['https://images.example.test/other.jpg'] },
      ],
    }
    expect(readLocalGoods('shop', site, item, detail).map(row => row.imageUrl)).toEqual([
      'https://images.example.test/goods.jpg', 'https://images.example.test/large.jpg', 'https://images.example.test/goods.jpg',
    ])
    expect(readLocalGoods('shop', site, item, { ...detail, goodsId: 'OTHER' }).map(row => row.imageUrl))
      .toEqual(Array(3).fill('https://images.example.test/goods.jpg'))
    expect(readLocalGoods('shop', site, { ...item, thumbUrl: null }).every(row => row.imageUrl === undefined)).toBe(true)
  })

  it('本土零售价保留来源小数位和零值，缺少金额或币种时留空', async () => {
    const { readLocalGoods } = await import('./在线商品模型')
    const { getSalesSite } = await import('../Temu店铺授权/销售站点')
    const prices = [
      { amount: '3.140', currency: 'KWD' }, { amount: '0', currency: 'JPY' },
      { amount: '19.250', currency: ' ' }, { amount: null, currency: 'USD' },
    ]
    const skuList = prices.map((retailPrice, index) => ({ skuId: String(index), price: { retailPrice } }))
    const item = { goodsId: '10001', goodsName: 'Glass', skuInfoList: skuList.map(({ skuId }) => ({ skuId })) }
    expect(readLocalGoods('shop', getSalesSite('FR')!, item, { goodsId: item.goodsId, skuList }).map(row => row.retailPrice))
      .toEqual(['3.140 KWD', '0 JPY', undefined, undefined])
  })

  it('本土重复同步保留配对，库存更新按 SKU，其他店同 ID 不受影响，按 SKU 隔离商品归属冲突', async () => {
    const { getProductKey, productRows, synchronizeProducts, setProductPairing } = await import('./在线商品模型')
    const usKey = getProductKey('DEMO-800003', '91010001001', 'US')
    const caKey = getProductKey('DEMO-800006', '91010001001', 'CA')
    expect(setProductPairing(usKey, undefined, 'DEMO-STORAGE-01')).toEqual({ ok: true })
    expect(synchronizeProducts('DEMO-800003', 'US')).toMatchObject({ ok: true, added: 1, updated: 1, unchanged: 1 })
    expect(synchronizeProducts('DEMO-800003', 'US')).toMatchObject({ ok: true, added: 0, updated: 0, unchanged: 3 })
    expect(productRows.value.find(row => row.key === usKey)?.systemSku).toBe('DEMO-STORAGE-01')
    expect(productRows.value.find(row => row.key === caKey)?.systemSku).toBeUndefined()
    const conflicting = productRows.value.find(row => row.key === usKey)!
    conflicting.goodsId = 'other'
    const before = { ...conflicting }
    expect(synchronizeProducts('DEMO-800003', 'US')).toMatchObject({
      ok: true, status: 'partial', unchanged: 2,
      rejected: [expect.stringContaining('商品 ID 归属冲突')],
    })
    expect(productRows.value.find(row => row.key === usKey)).toEqual(before)
  })

  it('从只有跨境与全托记录的旧缓存补入本土样例，保留原有配对', async () => {
    const old = await import('./在线商品模型')
    const cached = old.productRows.value.filter(row => row.source !== 'LOCAL').map(row => ({ ...row, systemSku: 'YY-WH-7781-US' }))
    localStorage.setItem(storageKey, JSON.stringify(cached))
    vi.resetModules()
    const current = await import('./在线商品模型')
    expect(current.productRows.value.filter(row => row.source === 'LOCAL')).toHaveLength(3)
    expect(current.productRows.value.find(row => row.key === old.getProductKey(homeShop, '91010001001'))?.systemSku).toBe('YY-WH-7781-US')
    const historical = current.productRows.value.find(row => row.shopId === managedShop)!
    expect(historical.systemSku).toBe('YY-WH-7781-US')
    expect(current.setProductPairing(historical.key, historical.systemSku, undefined)).toEqual({ ok: false, message: '全托管暂不对接' })
    expect(historical.systemSku).toBe('YY-WH-7781-US')
  })
})
