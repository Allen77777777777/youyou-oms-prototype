import { afterEach, describe, expect, it } from 'vitest'
import { platformServiceRows, syncPlatformServiceRows, type PlatformServiceGrant } from './平台物流服务目录'
import sandboxDirectory from './Temu沙盒物流服务.json'

const initialRows = [...platformServiceRows.value]

afterEach(() => {
  platformServiceRows.value = [...initialRows]
})

describe('Temu 平台物流渠道目录', () => {
  it('默认完整载入各站的业务字段，重复载入保留实查时间及同站唯一记录', () => {
    for (const site of sandboxDirectory.sites) {
      const rows = platformServiceRows.value.filter(row => row.siteCode === site.siteCode)
      expect(rows.map(row => ({
        shipCompanyId: row.shipCompanyId,
        shippingCompanyName: row.shippingCompanyName,
        shipLogisticsType: row.shipLogisticsType,
        logisticsProviderLabelList: row.logisticsProviderLabelList,
      }))).toEqual(site.services)
      expect(rows.every(row => row.regionId === site.regionId && row.syncedAt === sandboxDirectory.syncedAt)).toBe(true)
    }
    expect(syncPlatformServiceRows().map(result => result.ok && [result.site.code, result.count, result.added]))
      .toEqual(sandboxDirectory.sites.map(site => [site.siteCode, site.services.length, 0]))
    expect(platformServiceRows.value).toEqual(initialRows)
    expect(new Set(platformServiceRows.value.map(row => row.id)).size).toBe(initialRows.length)
  })

  it('每站只用一个有权限的店铺授权，同站重复服务合并，跨站同名仍可独立查询', () => {
    const service = {
      shipCompanyId: '90071992547409921', shippingCompanyName: '示例承运商 A',
      shipLogisticsType: 'Parcel Select', logisticsProviderLabelList: [],
    }
    const syncedAt = '2026-12-09 15:00:00'
    const grants: PlatformServiceGrant[] = [
      { siteCode: 'US', shopAuthorizationId: 'DEMO-US-1', canReadServiceTypes: false, services: null, syncedAt },
      { siteCode: 'US', shopAuthorizationId: 'DEMO-US-2', canReadServiceTypes: true, services: [service, { ...service, logisticsProviderLabelList: ['INTERLINE_CHANNEL'] }], syncedAt },
      { siteCode: 'US', shopAuthorizationId: 'DEMO-US-3', canReadServiceTypes: true, services: [{ ...service, shipLogisticsType: '未选授权的渠道' }], syncedAt },
      { siteCode: 'DE', shopAuthorizationId: 'DEMO-DE-1', canReadServiceTypes: true, services: [service], syncedAt },
    ]
    const results = syncPlatformServiceRows(grants)
    expect(results.filter(result => result.ok).map(result => result.count)).toEqual([1, 1])
    const sharedName = platformServiceRows.value.filter(row => row.shipCompanyId === service.shipCompanyId)
    expect(sharedName.map(row => row.siteCode)).toEqual(['US', 'DE'])
    expect(new Set(sharedName.map(row => row.id)).size).toBe(2)
    expect(sharedName[0]?.logisticsProviderLabelList).toEqual(['INTERLINE_CHANNEL'])
    expect(platformServiceRows.value.some(row => row.shipLogisticsType === '未选授权的渠道')).toBe(false)
  })

  it('无授权或查询失败的站点保留上次成功数据和时间，成功站点仍更新', () => {
    const syncedAt = '2026-12-09 15:00:00'
    const results = syncPlatformServiceRows([
      { siteCode: 'US', shopAuthorizationId: 'DEMO-US-1', canReadServiceTypes: true, services: null, syncedAt },
      { siteCode: 'DE', shopAuthorizationId: 'DEMO-DE-1', canReadServiceTypes: false, services: null, syncedAt },
      { siteCode: 'JP', shopAuthorizationId: 'DEMO-JP-1', canReadServiceTypes: true, services: [], syncedAt },
    ])
    expect(results.find(result => result.site.code === 'US')).toMatchObject({ ok: false, reason: '渠道查询失败' })
    expect(results.find(result => result.site.code === 'DE')).toMatchObject({ ok: false, reason: '缺少具备渠道查询权限的店铺授权' })
    expect(results.find(result => result.site.code === 'JP')).toMatchObject({ ok: true, count: 0 })
    expect(platformServiceRows.value).toEqual(initialRows.filter(row => row.siteCode !== 'JP'))
  })
})
