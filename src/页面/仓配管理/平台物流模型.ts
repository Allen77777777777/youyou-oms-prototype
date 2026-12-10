import { computed, ref } from 'vue'
import { authorizedStores, getRegionStatus, getSalesSite, regionLabels, type Region } from '../Temu店铺授权/授权模型'
import { 创建渠道配置样例, 创建标发联动渠道样例, type 渠道配置 } from './物流渠道配置'
import { Temu仓配分离试点 } from './Temu仓配分离配置'
import type { SalesSiteCode } from '../Temu店铺授权/销售站点'
import sandboxSnapshot from './Temu沙盒发货仓.json'

export interface PlatformScope {
  key: string
  shopName: string
  shopId: string
  shopType: string
  siteLabel: string
  siteCode?: SalesSiteCode
  regionLabel: string
  region: Region
  unavailableReason?: string
}

const sandboxSources: { scope: PlatformScope; warehouses: WarehouseSource[] }[] = sandboxSnapshot.sites.flatMap(source => {
  const site = getSalesSite(source.siteCode)
  if (!site) return []
  const shopId = `TEMU-SANDBOX-${site.code}`
  const scope: PlatformScope = {
    key: JSON.stringify([shopId, site.gateway, site.code]),
    shopId,
    shopName: `Temu ${site.label}沙盒店`,
    shopType: '本土测试店',
    siteLabel: site.label,
    siteCode: site.code,
    regionLabel: regionLabels[site.gateway],
    region: site.gateway,
  }
  return [{ scope, warehouses: source.warehouses }]
})

const authorizedPlatformScopes = computed<PlatformScope[]>(() => authorizedStores.value.flatMap(store => {
  if (store.category !== 'half-managed') return []

  return store.regions.map(authorization => {
    const { region, orderSourceId } = authorization
    const site = getSalesSite(store.type === 'local' ? store.salesSite : authorization.salesSite ?? (region === 'US' ? 'US' : undefined))
    const expiry = Date.parse(authorization.expiresAt)
    let unavailableReason: string | undefined
    if (!store.enabled) unavailableReason = '店铺已停用'
    else if (!Number.isFinite(expiry) || getRegionStatus(authorization.expiresAt) === 'expired') unavailableReason = '订单授权已失效'
    else if (store.type === 'cross-border' && !orderSourceId) unavailableReason = '订单授权来源待核验'
    else if (site?.gateway !== region) unavailableReason = '销售站点待核验'

    return {
      key: JSON.stringify([store.id, region, site?.code ?? '', orderSourceId ?? '']),
      shopId: store.id,
      shopName: store.name,
      shopType: store.type === 'local' ? '本土店铺' : '跨境半托管',
      siteLabel: site?.label ?? '站点待核验',
      siteCode: site?.code,
      regionLabel: regionLabels[region],
      region,
      unavailableReason,
    }
  })
}))

export const platformScopes = computed(() => [
  ...sandboxSources.map(source => source.scope),
  ...authorizedPlatformScopes.value,
])

interface WarehouseSource {
  warehouseId: string
  warehouseName: string
  enableBuyShippingLabel: boolean | null
  warehouseBrand?: string
  warehouseManagementType?: number
  defaultWarehouse?: boolean
  regionId1?: number
  cooperativeWarehouseAuthorizationStatus?: boolean | null
  pushOrderToOpenPlatform?: boolean | null
  supportsUspsGroundAdvantage?: boolean | null
  isLocalTrial?: boolean
}

export interface PlatformWarehouse extends WarehouseSource {
  id: string
  scopeKey: string
  mappingId: string
  syncedAt: string
  sourceState: 'current' | 'missing'
}

const sourceFields = [
  'warehouseName', 'enableBuyShippingLabel', 'warehouseBrand', 'warehouseManagementType', 'defaultWarehouse',
  'regionId1', 'cooperativeWarehouseAuthorizationStatus', 'pushOrderToOpenPlatform', 'supportsUspsGroundAdvantage',
] as const satisfies readonly (keyof WarehouseSource)[]

// Three identifiers together select a dispatch location. The same warehouse name
// or warehouse ID may be represented by more than one warehouse account.
export const systemWarehouses = [...new Map([
  ...创建标发联动渠道样例(),
  ...创建渠道配置样例(),
].map(row => {
  const id = JSON.stringify([row.providerId, row.accountId, row.warehouseId])
  return [id, { id, name: row.warehouse, provider: row.provider, account: row.account }] as const
})).values()]

function toWarehouse(scopeKey: string, source: WarehouseSource, syncedAt: string, mappingId = ''): PlatformWarehouse {
  return {
    ...source,
    id: JSON.stringify([scopeKey, source.warehouseId]),
    scopeKey,
    mappingId,
    syncedAt,
    sourceState: 'current',
  }
}

const trial = Temu仓配分离试点
const trialSource: WarehouseSource = {
  warehouseId: trial.temuWarehouseId,
  warehouseName: '4PX 美西发货仓（演示）',
  enableBuyShippingLabel: true,
  warehouseManagementType: 3,
  defaultWarehouse: true,
  isLocalTrial: true,
}
const trialMappingId = JSON.stringify([trial.warehouseProviderId, trial.accountId, trial.warehouseId])
const trialSyncedAt = '2026-12-09 15:00:00'
const initialWarehouses = [
  ...sandboxSources.flatMap(({ scope, warehouses }) => warehouses.map(warehouse => toWarehouse(scope.key, warehouse, sandboxSnapshot.syncedAt))),
  toWarehouse(trial.scopeKey, trialSource, trialSyncedAt, trialMappingId),
]
export const platformWarehouses = ref<PlatformWarehouse[]>(initialWarehouses)

type Failure = { ok: false; message: string }
type SyncResult = { ok: true; added: number; updated: number; count: number } | Failure

export function syncPlatformWarehouses(scopeKey: string): SyncResult {
  const scope = platformScopes.value.find(item => item.key === scopeKey)
  if (!scope) return { ok: false, message: '请重新选择有效的店铺订单授权' }
  if (scope.unavailableReason) return { ok: false, message: scope.unavailableReason }
  const sources = scopeKey === trial.scopeKey ? [trialSource] : sandboxSources.find(source => source.scope.key === scopeKey)?.warehouses
  if (!sources) return { ok: false, message: '该订单授权暂无已获取的 Temu 发货仓清单' }

  const prior = new Map(platformWarehouses.value.filter(row => row.scopeKey === scopeKey).map(row => [row.warehouseId, row]))
  let added = 0
  let updated = 0
  const next = sources.map(source => {
    const previous = prior.get(source.warehouseId)
    if (previous) {
      prior.delete(source.warehouseId)
      if (previous.sourceState !== 'current' || sourceFields.some(field => previous[field] !== source[field])) updated++
    } else {
      added++
    }
    return toWarehouse(scopeKey, source, scopeKey === trial.scopeKey ? trialSyncedAt : sandboxSnapshot.syncedAt, previous?.mappingId)
  })
  platformWarehouses.value = [
    ...platformWarehouses.value.filter(row => row.scopeKey !== scopeKey),
    ...next,
    ...Array.from(prior.values(), (row): PlatformWarehouse => ({ ...row, sourceState: 'missing' })),
  ]
  return { ok: true, added, updated, count: sources.length }
}

export function saveWarehouseMapping(rowId: string, mappingId: string): { ok: true } | Failure {
  const row = platformWarehouses.value.find(warehouse => warehouse.id === rowId)
  const scope = platformScopes.value.find(item => item.key === row?.scopeKey)
  if (!row || !scope) return { ok: false, message: '发货仓或订单授权已变更，请刷新列表' }
  if (row.mappingId === mappingId) return { ok: true }
  if (mappingId) {
    if (scope.unavailableReason) return { ok: false, message: scope.unavailableReason }
    if (row.sourceState !== 'current') return { ok: false, message: '平台已不再返回该仓，请重新核对发货地址' }
    if (!systemWarehouses.some(item => item.id === mappingId)) return { ok: false, message: '请选择有效的中台仓库与账号' }
    if (platformWarehouses.value.some(item => item.id !== row.id && item.scopeKey === row.scopeKey && item.mappingId === mappingId)) {
      return { ok: false, message: '该中台仓库及账号在当前授权范围内已有映射，请先核对实际发货地址' }
    }
  }
  row.mappingId = mappingId
  return { ok: true }
}

export function isQuoteWarehouse(row: PlatformWarehouse) {
  return row.sourceState === 'current' && row.enableBuyShippingLabel === true && Boolean(row.mappingId)
}

export function 查找Temu发货仓映射(channel: Pick<渠道配置, 'providerId' | 'accountId' | 'warehouseId'>, shopId: string, siteCode: string): PlatformWarehouse | undefined {
  const scopes = platformScopes.value.filter(scope => scope.shopId === shopId && scope.siteCode === siteCode && !scope.unavailableReason)
  if (scopes.length !== 1) return
  const mappingId = JSON.stringify([channel.providerId, channel.accountId, channel.warehouseId])
  const matches = platformWarehouses.value.filter(row => row.scopeKey === scopes[0]!.key && row.mappingId === mappingId && isQuoteWarehouse(row))
  return matches.length === 1 ? matches[0] : undefined
}
