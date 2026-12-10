import { afterEach, describe, expect, it } from 'vitest'
import { authorizedStores } from '../Temu店铺授权/授权模型'
import { isQuoteWarehouse, platformScopes, platformWarehouses, saveWarehouseMapping, syncPlatformWarehouses, systemWarehouses, 查找Temu发货仓映射 } from './平台物流模型'
import { 创建Temu仓配分离渠道样例 } from './物流渠道配置'
import { Temu仓配分离试点 } from './Temu仓配分离配置'
import sandboxSnapshot from './Temu沙盒发货仓.json'

const initial = platformWarehouses.value.map(row => ({ ...row }))
const configuredStore = authorizedStores.value.find(row => row.id === 'DEMO-800001')!
const sandboxUs = platformScopes.value.find(scope => scope.shopId === 'TEMU-SANDBOX-US')!

afterEach(() => {
  platformWarehouses.value = initial.map(row => ({ ...row }))
  configuredStore.enabled = true
})

describe('Temu 平台物流', () => {
  it('专用试点按店铺、站点和发货仓实体身份核对同一份映射', () => {
    const channel = 创建Temu仓配分离渠道样例()
    const { shopId, siteCode, temuWarehouseId, scopeKey } = Temu仓配分离试点
    const resolved = 查找Temu发货仓映射(channel, shopId, siteCode)
    expect(resolved?.warehouseId).toBe(temuWarehouseId)
    expect(查找Temu发货仓映射(channel, shopId, 'DE')).toBeUndefined()
    expect(查找Temu发货仓映射({ ...channel, accountId: 'other' }, shopId, siteCode)).toBeUndefined()
    expect(syncPlatformWarehouses(scopeKey).ok).toBe(true)
    expect(查找Temu发货仓映射(channel, shopId, siteCode)).toEqual(resolved)
    expect(saveWarehouseMapping(resolved!.id, '').ok).toBe(true)
    expect(查找Temu发货仓映射(channel, shopId, siteCode)).toBeUndefined()
  })

  it('每个沙盒店铺原样读取自己的仓库 ID，与同网关其他站点及优优店铺隔离', () => {
    for (const site of sandboxSnapshot.sites) {
      const scope = platformScopes.value.find(item => item.shopId === `TEMU-SANDBOX-${site.siteCode}`)!
      const rows = platformWarehouses.value.filter(row => row.scopeKey === scope.key)
      expect(rows.map(row => row.warehouseId)).toEqual(site.warehouses.map(row => row.warehouseId))
      rows.forEach((row, index) => expect(row).toMatchObject(site.warehouses[index]!))
      expect(rows.every(row => !row.mappingId && row.syncedAt === sandboxSnapshot.syncedAt)).toBe(true)
    }
    const eu = platformScopes.value.filter(scope => scope.shopId === 'DEMO-800009')
    expect(eu.map(scope => scope.siteLabel)).toEqual(['德国', '法国'])
    expect(eu[0]!.key).not.toBe(eu[1]!.key)
    expect(platformScopes.value.some(scope => scope.shopId === 'DEMO-800011')).toBe(false)
    expect(syncPlatformWarehouses(eu[0]!.key).ok).toBe(false)
    expect(platformWarehouses.value.some(row => row.scopeKey === eu[0]!.key)).toBe(false)
  })

  it('重新载入同一沙盒清单时保留映射和平台取得的时间', () => {
    const rows = initial.filter(row => row.scopeKey === sandboxUs.key)
    const eligible = rows.find(row => row.enableBuyShippingLabel)!
    const second = rows.find(row => row.id !== eligible.id)!
    const mapping = systemWarehouses[0]!.id
    expect(saveWarehouseMapping(eligible.id, mapping).ok).toBe(true)
    expect(saveWarehouseMapping(second.id, mapping).ok).toBe(false)
    expect(syncPlatformWarehouses(sandboxUs.key)).toEqual({ ok: true, added: 0, updated: 0, count: rows.length })
    const synced = platformWarehouses.value.find(row => row.id === eligible.id)!
    expect(synced.mappingId).toBe(mapping)
    expect(synced.syncedAt).toBe(sandboxSnapshot.syncedAt)
    expect(isQuoteWarehouse(synced)).toBe(true)
  })

  it('成功清单未返回的旧仓保留已有映射，并拦截新映射和购单试查', () => {
    const existing = initial.find(row => row.scopeKey === sandboxUs.key)!
    const historical = { ...existing, id: 'history', warehouseId: 'HISTORY-1', mappingId: systemWarehouses[0]!.id }
    platformWarehouses.value.push(historical)
    expect(syncPlatformWarehouses(sandboxUs.key).ok).toBe(true)
    const retained = platformWarehouses.value.find(row => row.id === historical.id)!
    expect(retained).toEqual({ ...historical, sourceState: 'missing' })
    expect(saveWarehouseMapping(retained.id, systemWarehouses[1]!.id).ok).toBe(false)
    expect(isQuoteWarehouse(retained)).toBe(false)
  })

  it('授权停用时保留已有资料，拒绝同步与重新绑定', () => {
    const scope = platformScopes.value.find(row => row.shopId === configuredStore.id && row.region === 'US')!
    const historical = { ...initial[0]!, id: 'retained', scopeKey: scope.key, mappingId: systemWarehouses[0]!.id }
    platformWarehouses.value.push(historical)
    configuredStore.enabled = false
    expect(syncPlatformWarehouses(scope.key)).toEqual({ ok: false, message: '店铺已停用' })
    expect(saveWarehouseMapping(historical.id, systemWarehouses[1]!.id).ok).toBe(false)
    expect(platformWarehouses.value.find(row => row.id === historical.id)).toEqual(historical)
  })
})
