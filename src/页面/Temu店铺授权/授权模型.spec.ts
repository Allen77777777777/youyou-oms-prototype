import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  type AuthorizationInput,
  type AuthorizedStore,
  authorizedStores,
  getAuthorizationStatus,
  authorizationRegions,
  type Region,
  getLocalDemoCodes,
  getSalesSite,
  getProductInventoryDemoCode,
  getProductInventoryStatus,
  getRegionStatus,
  invalidDemoCode,
  previewAuthorization,
  previewOrderAuthorization,
  saveAuthorization,
  salesSites,
  setStoreEnabled,
  updateStoreName,
} from './授权模型'

const now = new Date('2026-11-24T08:00:00.000Z')
const copyStores = (stores: AuthorizedStore[]) => stores.map(store => store.category === 'half-managed'
  ? {
    ...store, regions: store.regions.map(region => ({ ...region })),
    ...(store.productInventoryAuthorization ? { productInventoryAuthorization: { ...store.productInventoryAuthorization } } : {}),
  }
  : { ...store, authorization: { ...store.authorization } })
const initialStores = copyStores(authorizedStores.value)
const usOrder: Extract<AuthorizationInput, { type: 'cross-border' }> = {
  category: 'half-managed',
  currency: 'USD',
  name: '  美区与全球店  ',
  type: 'cross-border',
  region: 'US',
  codes: { US: 'DEMO-800101-US' },
  productInventoryToken: 'DEMO-800101-PRODUCT',
}

const fullManaged: Extract<AuthorizationInput, { category: 'full-managed' }> = {
  category: 'full-managed', currency: 'CNY', name: '全托文具店', accessToken: 'DEMO-800201-ACCESS',
}

const localGerman: Extract<AuthorizationInput, { type: 'local' }> = {
  category: 'half-managed', type: 'local', name: '德国家居店', currency: 'USD',
  salesSite: 'DE', accessToken: 'DEMO-800106-DE',
}

function europeanOrder(code: string, storeId?: string): Extract<AuthorizationInput, { type: 'cross-border' }> {
  return {
    category: 'half-managed', type: 'cross-border', region: 'EU', currency: 'USD', name: '欧洲家居店', storeId,
    codes: { EU: code }, productInventoryToken: 'DEMO-800109-PRODUCT',
  }
}

afterEach(() => {
  authorizedStores.value = copyStores(initialStores)
  vi.useRealTimers()
})

describe('Temu 店铺授权', () => {
  it.each([['DE', 'FR'], ['FR', 'DE']])('同一欧区按核验身份依次追加 %s 和 %s 两项订单授权，共用整店商品授权', (one, two) => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const first = saveAuthorization(europeanOrder(`DEMO-800109-${one}-ORDER`))
    if (!first.ok || first.store.category !== 'half-managed') throw new Error('Expected first region authorization.')
    const original = first.store
    vi.setSystemTime(new Date(now.getTime() + 86400000))
    const next = saveAuthorization(europeanOrder(`DEMO-800109-${two}-ORDER`, original.id))
    if (!next.ok || next.store.category !== 'half-managed') throw new Error('Expected additional region authorization.')
    expect(next.store.regions.map(row => row.salesSite)).toEqual([one, two])
    expect(next.store.regions.map(row => row.region)).toEqual(['EU', 'EU'])
    expect(new Set(next.store.regions.map(row => row.orderSourceId)).size).toBe(2)
    expect(next.store.regions[0]).toEqual(original.regions[0])
    expect(next.store.productInventoryAuthorization).toEqual(original.productInventoryAuthorization)
    expect(authorizedStores.value).toHaveLength(initialStores.length + 1)
    const repeat = saveAuthorization(europeanOrder(`DEMO-800109-${two}-ORDER`, original.id))
    expect(repeat).toMatchObject({ ok: true, unchanged: true, store: next.store })
    expect(JSON.stringify(next.store)).not.toContain('DEMO-800109-DE-ORDER')
  })

  it('订单凭证重复提交不延寿；轮换仅替换同来源，旧凭证不能回滚；过期凭证重放不延寿', () => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const submit = (code: string) => saveAuthorization(europeanOrder(code, 'DEMO-800109'))
    saveAuthorization(europeanOrder('DEMO-800109-DE-ORDER'))
    const both = submit('DEMO-800109-FR-ORDER')
    if (!both.ok || both.store.category !== 'half-managed') throw new Error('Expected both grants.')
    vi.setSystemTime(new Date(now.getTime() + 7 * 86400000))
    const duplicate = submit('DEMO-800109-DE-ORDER')
    expect(duplicate).toMatchObject({ ok: true, unchanged: true, store: both.store })
    const renewed = submit('DEMO-800109-DE-ORDER-V2')
    if (!renewed.ok || renewed.store.category !== 'half-managed') throw new Error('Expected renewed grant.')
    expect(renewed.store.regions).toHaveLength(2)
    expect(renewed.store.regions[0]).toMatchObject({ orderSourceId: both.store.regions[0]!.orderSourceId, credentialVersion: 2 })
    expect(renewed.store.regions[0]!.expiresAt).not.toBe(both.store.regions[0]!.expiresAt)
    expect(renewed.store.regions[1]).toEqual(both.store.regions[1])
    expect(renewed.store.productInventoryAuthorization).toEqual(both.store.productInventoryAuthorization)
    expect(submit('DEMO-800109-DE-ORDER')).toMatchObject({ ok: false, message: expect.stringContaining('已被替换') })
    vi.setSystemTime(new Date(now.getTime() + 110 * 86400000))
    const expired = submit('DEMO-800109-DE-ORDER-V2')
    expect(expired).toMatchObject({ ok: false, message: expect.stringContaining('已到期') })
    expect(authorizedStores.value.find(shop => shop.id === both.store.id)).toEqual(renewed.store)
  })

  it('来源身份信息不足、旧记录无法区分、错店或错类型商品凭证不覆盖任何授权', () => {
    const first = saveAuthorization(europeanOrder('DEMO-800109-DE-ORDER'))
    if (!first.ok || first.store.category !== 'half-managed') throw new Error('Expected cross-border fixture.')
    const next = europeanOrder('DEMO-800109-FR-ORDER', first.store.id)
    for (const productInventoryToken of ['DEMO-800103-PRODUCT', 'DEMO-800109-DE-ORDER', invalidDemoCode]) {
      expect(saveAuthorization({ ...next, productInventoryToken }).ok).toBe(false)
    }
    expect(saveAuthorization({ ...next, codes: { EU: 'DEMO-800109-EU-UNCONFIRMED' } })).toMatchObject({
      ok: false, message: expect.stringContaining('核实'),
    })
    expect(saveAuthorization({ ...next, codes: { EU: 'DEMO-800103-EU' } }).ok).toBe(false)
    expect(authorizedStores.value.find(shop => shop.id === first.store.id)).toEqual(first.store)
    const legacy = { ...first.store, regions: first.store.regions.map(({ region, authorizedAt, expiresAt }) => ({ region, authorizedAt, expiresAt })) }
    expect(previewAuthorization(next, [legacy])).toMatchObject({ ok: false, message: expect.stringContaining('无法区分') })
    expect(previewAuthorization({ ...next, codes: { EU: 'DEMO-800109-DE-ORDER' } }, [legacy]).ok).toBe(false)
    expect(legacy.regions).toHaveLength(1)
  })
  it('跨境订单发货先校验店铺及所选区域，未确认时不保存', () => {
    const stepOne = previewOrderAuthorization(usOrder, initialStores, now)
    expect(stepOne).toMatchObject({
      ok: true,
      store: {
        id: 'DEMO-800101',
        name: '美区与全球店',
        platformName: 'Cedar Lane',
        category: 'half-managed',
        currency: 'USD',
        type: 'cross-border',
        enabled: true,
        regions: [
          { region: 'US', authorizedAt: '2026-11-24T08:00:00.000Z', expiresAt: '2027-02-22T08:00:00.000Z' },
        ],
      },
    })
    expect(JSON.stringify(stepOne)).not.toContain('DEMO-800101-US')
    expect(JSON.stringify(stepOne)).not.toContain('DEMO-800101-PRODUCT')
    expect(authorizedStores.value).toHaveLength(initialStores.length)
  })

  it('首次授权将所选区域和整店商品权限一起校验、保存', () => {
    expect(getProductInventoryDemoCode('DEMO-800101')).toBe('DEMO-800101-PRODUCT')
    expect(getProductInventoryDemoCode('DEMO-800104')).toBeUndefined()
    expect(saveAuthorization({ ...usOrder, productInventoryToken: undefined })).toMatchObject({ ok: false, message: expect.stringContaining('请输入产品库存 Token') })
    expect(saveAuthorization({ ...usOrder, productInventoryToken: 'DEMO-800102-PRODUCT' })).toMatchObject({ ok: false, message: expect.stringContaining('不同店铺') })
    expect(saveAuthorization({ ...usOrder, productInventoryToken: usOrder.codes.US })).toMatchObject({ ok: false, message: expect.stringContaining('凭证类型') })
    expect(saveAuthorization({ ...usOrder, productInventoryToken: invalidDemoCode })).toMatchObject({ ok: false, message: expect.stringContaining('凭证已失效') })
    expect(authorizedStores.value).toHaveLength(initialStores.length)

    const result = saveAuthorization(usOrder)
    expect(result).toMatchObject({ ok: true, store: { id: 'DEMO-800101', regions: [{ region: 'US' }] } })
    if (!result.ok || result.store.category !== 'half-managed') throw new Error('Expected half-managed result.')
    expect(getProductInventoryStatus(result.store)).toBe('authorized')
    expect(result.store.productInventoryAuthorization).toMatchObject({
      authorizedAt: result.store.regions[0]?.authorizedAt,
      expiresAt: result.store.regions[0]?.expiresAt,
    })
    expect(JSON.stringify(authorizedStores.value)).not.toContain('DEMO-800101-PRODUCT')
    expect(JSON.stringify(authorizedStores.value)).not.toContain('DEMO-800101-US')
  })

  it('仅接受一个真实网关和一个对应的订单凭证，拒绝旧组合与跨区凭证', () => {
    expect(authorizationRegions).toEqual(['US', 'GLOBAL', 'EU'])
    expect(previewAuthorization({ ...usOrder, region: 'US_GLOBAL' as Region }).ok).toBe(false)
    expect(previewAuthorization({ ...usOrder, codes: {} }).ok).toBe(false)
    expect(previewAuthorization({ ...usOrder, codes: { US: 'DEMO-800101-GLOBAL' } }).ok).toBe(false)
    expect(previewAuthorization({ ...usOrder, codes: { US: invalidDemoCode } }).ok).toBe(false)
    expect(saveAuthorization({ ...usOrder, codes: { ...usOrder.codes, GLOBAL: 'DEMO-800101-GLOBAL' } })).toMatchObject({
      ok: false, message: expect.stringContaining('一个区域'),
    })
    expect(authorizedStores.value).toHaveLength(initialStores.length)
  })

  it('本土店按销售站点路由，德国与法国共用 EU 网关但保留各自的平台店铺身份', () => {
    const german = saveAuthorization(localGerman)
    const french = saveAuthorization({ ...localGerman, name: '法国店', salesSite: 'FR', accessToken: 'DEMO-800107-FR' })
    expect(german).toMatchObject({ ok: true, store: { id: 'DEMO-800106', salesSite: 'DE', regions: [{ region: 'EU' }] } })
    expect(french).toMatchObject({ ok: true, store: { id: 'DEMO-800107', salesSite: 'FR', regions: [{ region: 'EU' }] } })
    expect(saveAuthorization({ ...localGerman, name: '另一德国店' })).toMatchObject({ ok: false, message: expect.stringContaining('已授权') })
    expect(JSON.stringify(authorizedStores.value)).not.toContain(localGerman.accessToken)
  })

  it('本土店未选站点、错误站点、错托管类型或不可核验的 Token 均不能授权', () => {
    for (const salesSite of [undefined, '', 'EU', 'GLOBAL', 'FR', 'JP']) {
      expect(saveAuthorization({ ...localGerman, salesSite }).ok).toBe(false)
    }
    for (const accessToken of ['', invalidDemoCode, 'DEMO-800103-EU', 'DEMO-800201-ACCESS', 'unverified']) {
      expect(saveAuthorization({ ...localGerman, accessToken }).ok).toBe(false)
    }
    expect(authorizedStores.value).toEqual(initialStores)
  })

  it('只含旧网关的店铺须显式核验原店及站点；续期不能换同网关内的国家或店铺', () => {
    const old = authorizedStores.value.find(store => store.id === 'DEMO-800008')!
    if (old.category !== 'half-managed') throw new Error('Expected local shop.')
    delete old.salesSite
    const renew = { ...localGerman, storeId: old.id, accessToken: 'DEMO-800008-EU' }
    expect(saveAuthorization({ ...renew, salesSite: undefined }).ok).toBe(false)
    expect(saveAuthorization({ ...renew, salesSite: 'FR' }).ok).toBe(false)
    expect(saveAuthorization({ ...renew, salesSite: 'JP', accessToken: 'DEMO-800108-JP' }).ok).toBe(false)
    expect(saveAuthorization({ ...renew, accessToken: localGerman.accessToken })).toMatchObject({ ok: false, message: expect.stringContaining('其他店铺') })
    expect(old.salesSite).toBeUndefined()
    expect(saveAuthorization(renew)).toMatchObject({
      ok: true, store: { id: old.id, enabled: old.enabled, salesSite: 'DE', regions: [{ region: 'EU' }] },
    })
    expect(saveAuthorization({ ...renew, salesSite: 'FR', accessToken: 'DEMO-800107-FR' })).toMatchObject({ ok: false, message: expect.stringContaining('原销售站点') })
    expect(authorizedStores.value).toHaveLength(initialStores.length)
  })

  it('已配置站点均可体验本土授权，特殊网关和原始站点代码依官方映射', () => {
    expect(getSalesSite('UK/GB')?.gateway).toBe('EU')
    expect(getSalesSite('AE')?.gateway).toBe('EU')
    expect(getSalesSite('KAS')?.label).toBe('KAS')
    expect(getSalesSite('JP')?.gateway).toBe('GLOBAL')
    expect(salesSites).toHaveLength(40)
    for (const site of salesSites) {
      const example = getLocalDemoCodes(site.code).find(demo => !initialStores.some(store => store.id === demo.storeId))
      expect(example, site.code).toBeDefined()
      expect(previewAuthorization({ ...localGerman, salesSite: site.code, accessToken: example!.code })).toMatchObject({
        ok: true, store: { id: example!.storeId, salesSite: site.code, regions: [{ region: site.gateway }] },
      })
    }
  })

  it('拒绝重复店名和重复平台店铺 ID，并保留已写入的状态', () => {
    const created = saveAuthorization(usOrder)
    expect(created.ok).toBe(true)
    expect(saveAuthorization({ ...usOrder, name: '另一店名' })).toEqual({
      ok: false, message: expect.stringContaining('该平台店铺已授权'),
    })
    expect(saveAuthorization({
      ...usOrder, codes: { US: 'DEMO-800102-US' },
    })).toEqual({ ok: false, message: expect.stringContaining('店铺名称已被使用') })
    expect(authorizedStores.value).toHaveLength(initialStores.length + 1)
  })

  it('续权只更新所选订单区域，并原样保留有效的店铺级商品权限', () => {
    const existing = initialStores.find(({ id }) => id === 'DEMO-800005')!
    if (existing.category !== 'half-managed' || existing.type !== 'cross-border') throw new Error('Expected cross-border fixture.')
    const renewal: AuthorizationInput = {
      category: 'half-managed', currency: 'CNY', name: '不应用的店名',
      type: existing.type, region: 'GLOBAL', storeId: existing.id, codes: { GLOBAL: 'DEMO-800005-GLOBAL-V2' },
    }
    expect(previewAuthorization({ ...renewal, codes: { GLOBAL: 'DEMO-800101-GLOBAL' } }).ok).toBe(false)
    expect(previewAuthorization({ ...renewal, region: 'EU', codes: { EU: 'DEMO-800103-EU' } }).ok).toBe(false)
    expect(setStoreEnabled(existing.id, false).ok).toBe(true)
    const result = saveAuthorization(renewal)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    if (result.store.category !== 'half-managed') throw new Error('Expected half-managed result.')
    expect(result.store.name).toBe(existing.name)
    expect(result.store.currency).toBe(existing.currency)
    expect(result.store.enabled).toBe(false)
    expect(result.store.regions[0]).toEqual(existing.regions[0])
    expect(result.store.regions[1]?.expiresAt).not.toBe(existing.regions[1]?.expiresAt)
    expect(result.store.productInventoryAuthorization).toEqual(existing.productInventoryAuthorization)
    expect(authorizedStores.value).toHaveLength(initialStores.length)
  })

  it.each([['US', 'GLOBAL'], ['GLOBAL', 'US']] as const)('先授权 %s，再补授权 %s，保留原区域及商品期限', (one, two) => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const first = saveAuthorization({ ...usOrder, region: one, codes: { [one]: `DEMO-800101-${one}` } })
    if (!first.ok || first.store.category !== 'half-managed') throw new Error('Expected half-managed result.')
    expect(first.store.regions.map(item => item.region)).toEqual([one])

    vi.setSystemTime(new Date('2026-11-25T08:00:00.000Z'))
    const addition: AuthorizationInput = {
      ...usOrder, storeId: first.store.id, region: two, codes: { [two]: `DEMO-800101-${two}` }, productInventoryToken: undefined,
    }
    expect(previewOrderAuthorization({ ...addition, region: 'EU', codes: { EU: 'DEMO-800103-EU' } }).ok).toBe(false)
    expect(previewOrderAuthorization(addition)).toMatchObject({ ok: true, store: { regions: [{ region: one }, { region: two }] } })
    expect(authorizedStores.value.find(store => store.id === first.store.id)).toEqual(first.store)

    const result = saveAuthorization(addition)
    if (!result.ok || result.store.category !== 'half-managed') throw new Error('Expected half-managed result.')
    expect(result.store.regions[0]).toEqual(first.store.regions[0])
    expect(result.store.regions[1]).toMatchObject({ region: two, authorizedAt: '2026-11-25T08:00:00.000Z' })
    expect(result.store.productInventoryAuthorization).toEqual(first.store.productInventoryAuthorization)
    expect(saveAuthorization(addition)).toMatchObject({ ok: true, unchanged: true, store: result.store })
    expect(authorizedStores.value).toHaveLength(initialStores.length + 1)
  })

  it('独立处理过期、缺失或无效的商品授权，第二步失败不刷新订单授权', () => {
    const old = initialStores.find(store => store.id === 'DEMO-800002')!
    if (old.category !== 'half-managed' || old.type !== 'cross-border') throw new Error('Expected cross-border fixture.')
    const renewal: AuthorizationInput = {
      category: 'half-managed', currency: old.currency, name: old.name, type: old.type,
      region: 'EU', storeId: old.id, codes: { EU: 'DEMO-800002-EU' },
    }
    expect(getAuthorizationStatus(old)).toBe('expiring')
    expect(getProductInventoryStatus(old)).toBe('expired')
    expect(getProductInventoryStatus({ ...old, productInventoryAuthorization: undefined })).toBe('missing')
    expect(getProductInventoryStatus({ ...old, productInventoryAuthorization: { authorizedAt: 'unknown', expiresAt: '2027-01-10T08:00:00.000Z' } })).toBe('missing')
    expect(previewOrderAuthorization(renewal)).toMatchObject({ ok: true, store: { id: old.id } })
    expect(saveAuthorization(renewal)).toMatchObject({ ok: false, message: expect.stringContaining('请输入产品库存 Token') })
    expect(authorizedStores.value.find(store => store.id === old.id)).toEqual(old)

    const renewed = saveAuthorization({ ...renewal, productInventoryToken: 'DEMO-800002-PRODUCT' })
    if (!renewed.ok) throw new Error(renewed.message)
    expect(getProductInventoryStatus(renewed.store)).toBe('authorized')
    expect(getAuthorizationStatus(renewed.store)).toBe('expiring')
    expect(renewed.store).toMatchObject({ regions: old.regions })
    const local = initialStores.find(store => store.category === 'half-managed' && store.type === 'local')!
    const full = initialStores.find(store => store.category === 'full-managed')!
    expect(getProductInventoryStatus(local)).toBeUndefined()
    expect(getProductInventoryStatus(full)).toBeUndefined()
  })

  it('编辑名称与店铺开关不会修改区域授权时间或授权状态', () => {
    const existing = initialStores[3]!
    expect(updateStoreName(existing.id, initialStores[0]!.name).ok).toBe(false)
    expect(updateStoreName(existing.id, '  新的店铺名称  ').ok).toBe(true)
    const updated = setStoreEnabled(existing.id, true)
    expect(updated.ok).toBe(true)
    if (!updated.ok) throw new Error(updated.message)
    expect(updated.store.name).toBe('新的店铺名称')
    expect(updated.store).toMatchObject({ ...existing, name: '新的店铺名称', enabled: true })
    expect(getAuthorizationStatus(updated.store)).toBe('expired')
  })

  it('区分到期预警、全部失效和部分区域失效', () => {
    expect(getRegionStatus('2026-12-01T08:00:00.001Z', now)).toBe('authorized')
    expect(getRegionStatus('2026-12-01T08:00:00.000Z', now)).toBe('expiring')
    expect(getRegionStatus(now.toISOString(), now)).toBe('expired')
    expect(getAuthorizationStatus(initialStores[4]!)).toBe('partial')
  })

  it('全托管暂不对接，新增、续期和跨类别更新都不会写入授权资料', () => {
    const existing = initialStores.find(store => store.id === 'DEMO-800013')!
    const unavailable = { ok: false, message: '全托管暂不对接' }
    expect(previewOrderAuthorization(fullManaged)).toEqual(unavailable)
    expect(previewAuthorization({ ...fullManaged, accessToken: '手输文本' })).toEqual(unavailable)
    expect(saveAuthorization(fullManaged)).toEqual(unavailable)
    expect(saveAuthorization({ ...fullManaged, storeId: existing.id })).toEqual(unavailable)
    expect(saveAuthorization({ ...usOrder, storeId: existing.id })).toEqual(unavailable)
    expect(getAuthorizationStatus(existing)).toBe('expired')
    expect(updateStoreName(existing.id, '新名称')).toEqual(unavailable)
    expect(setStoreEnabled(existing.id, true)).toEqual(unavailable)
    expect(authorizedStores.value).toEqual(initialStores)
  })

  it('跨境半托管继续验证币种和凭证来源', () => {
    expect(previewAuthorization({ ...usOrder, currency: '' })).toEqual({ ok: false, message: '请选择店铺币种。' })
    expect(previewAuthorization({ ...usOrder, codes: { US: '未经核实的凭证' } }).ok).toBe(false)
  })
})
