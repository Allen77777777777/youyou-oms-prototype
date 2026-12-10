import { ref } from 'vue'
import { getSalesSite, type SalesSiteCode } from '../Temu店铺授权/销售站点'
import sandboxDirectory from './Temu沙盒物流服务.json'

const sandboxSources = sandboxDirectory.sites.flatMap(({ siteCode, regionId, services }) => {
  const site = getSalesSite(siteCode)
  return site ? [{ site: { code: site.code, label: site.label, regionId }, services }] : []
})
export const platformServiceSites = sandboxSources.map(source => source.site)

export interface PlatformServiceRow {
  id: string
  siteCode: SalesSiteCode
  siteLabel: string
  regionId: string
  shipCompanyId: string
  shippingCompanyName: string
  shipLogisticsType: string
  logisticsProviderLabelList: string[]
  syncedAt: string
}

type Service = Pick<PlatformServiceRow, 'shipCompanyId' | 'shippingCompanyName' | 'shipLogisticsType' | 'logisticsProviderLabelList'>
type ServiceSite = typeof platformServiceSites[number]
export interface PlatformServiceGrant {
  siteCode: ServiceSite['code']
  shopAuthorizationId: string
  canReadServiceTypes: boolean
  services: readonly Service[] | null
  syncedAt: string
}

export type PlatformServiceSyncResult = { site: ServiceSite } & (
  | { ok: true; count: number; added: number }
  | { ok: false; reason: string }
)

// 沙盒授权引用只帮助选择当前清单。实际店铺 Token 由服务端管理。
const sandboxGrants: readonly PlatformServiceGrant[] = sandboxSources.map(({ site, services }) => ({
  siteCode: site.code,
  shopAuthorizationId: `TEMU-SANDBOX-SERVICES-${site.code}`,
  canReadServiceTypes: true,
  services,
  syncedAt: sandboxDirectory.syncedAt,
}))

function serviceRows(site: ServiceSite, services: readonly Service[], syncedAt: string) {
  const rows = new Map<string, PlatformServiceRow>()
  for (const service of services) {
    const id = JSON.stringify([site.regionId, service.shipCompanyId, service.shipLogisticsType])
    const existing = rows.get(id)
    const labels = [...(existing?.logisticsProviderLabelList ?? []), ...service.logisticsProviderLabelList]
    rows.set(id, {
      ...service,
      logisticsProviderLabelList: [...new Set(labels)],
      id,
      siteCode: site.code,
      siteLabel: site.label,
      regionId: site.regionId,
      syncedAt,
    })
  }
  return rows
}

export const platformServiceRows = ref(sandboxSources.flatMap(({ site, services }) =>
  [...serviceRows(site, services, sandboxDirectory.syncedAt).values()]))

/** 每个站点使用一个具备接口权限的授权。某站同步失败时保留上一份成功快照。 */
export function syncPlatformServiceRows(grants: readonly PlatformServiceGrant[] = sandboxGrants): PlatformServiceSyncResult[] {
  const previous = platformServiceRows.value
  const refreshed: PlatformServiceRow[] = []
  const results = platformServiceSites.map((site): PlatformServiceSyncResult => {
    const current = previous.filter(row => row.siteCode === site.code)
    const grant = grants.find(item => item.siteCode === site.code && item.shopAuthorizationId && item.canReadServiceTypes)

    if (!grant?.services) {
      refreshed.push(...current)
      return { site, ok: false, reason: grant ? '渠道查询失败' : '缺少具备渠道查询权限的店铺授权' }
    }

    const incoming = serviceRows(site, grant.services, grant.syncedAt)
    const previousIds = new Set(current.map(row => row.id))
    refreshed.push(...incoming.values())
    return { site, ok: true, count: incoming.size, added: [...incoming.keys()].filter(id => !previousIds.has(id)).length }
  })
  platformServiceRows.value = refreshed
  return results
}
