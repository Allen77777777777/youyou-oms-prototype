import { computed, ref } from 'vue'
import { 渠道会话 } from '../仓配管理/渠道状态'

const supportedProviders = ['谷仓', '万邑通', '出口易'] as const
type ReturnWarehouseProvider = typeof supportedProviders[number]

export interface ReturnWarehouseTarget {
  key: string
  provider: ReturnWarehouseProvider
  providerId: string
  account: string
  accountId: string
  warehouse: string
  warehouseId: string
  warehouseCode: string
}

export interface ReturnMappingAddress {
  addressId?: string
  name: string
  addressLine1: string
  addressLine2?: string
  city: string
  stateOrProvince: string
  postalCode: string
  country: string
}

export type ReturnAddressInput = string | Partial<ReturnMappingAddress>

export interface ReturnAddressMappingDraft {
  shopId: string
  site: string
  alias: string
  address: ReturnMappingAddress
  targetKey: string
  enabled: boolean
}

export interface ReturnAddressMapping extends ReturnAddressMappingDraft {
  id: string
  version: number
  updatedAt: string
  updatedBy: string
}

export type ReturnWarehouseResolution =
  | { kind: 'matched'; mapping: ReturnAddressMapping; target: ReturnWarehouseTarget }
  | { kind: 'blocked'; reason: string; code: 'missing-scope' | 'missing-address' | 'unmatched' | 'ambiguous' }

const targetKey = (providerId: string, accountId: string, warehouseId: string) => JSON.stringify([providerId, accountId, warehouseId])
const hasProvider = (value: string): value is ReturnWarehouseProvider => supportedProviders.some(provider => provider === value)

export const returnWarehouseTargets = computed<ReturnWarehouseTarget[]>(() => {
  const targets = new Map<string, ReturnWarehouseTarget>()
  for (const { provider, providerId, account, accountId, warehouse, warehouseId } of 渠道会话.value) {
    if (!hasProvider(provider) || !providerId || !accountId || !warehouseId) continue
    const key = targetKey(providerId, accountId, warehouseId)
    if (!targets.has(key)) {
      // 渠道演示数据提供内部仓 ID，用同一虚构值演示自动带出的仓端代码。
      targets.set(key, { key, provider, providerId, account, accountId, warehouse, warehouseId, warehouseCode: warehouseId })
    }
  }
  return [...targets.values()]
})

export const GOODCANG_RETURN_ADDRESS: ReturnMappingAddress = {
  name: 'DEMO Goodcang Returns', addressLine1: '214 Demo Harbor Road', addressLine2: 'Unit GC',
  city: 'Demo East City', stateOrProvince: 'NJ', postalCode: '00001', country: 'US',
}
export const WINIT_RETURN_ADDRESS: ReturnMappingAddress = {
  name: 'DEMO WINIT Returns', addressLine1: '327 Sample Coast Avenue', addressLine2: '#DEMO-WYT-01',
  city: 'Demo West City', stateOrProvince: 'CA', postalCode: '00002', country: 'US',
}
export const CK1_RETURN_ADDRESS: ReturnMappingAddress = {
  name: 'DEMO CK1 Returns', addressLine1: '482 Example Terminal Drive', addressLine2: 'Unit CK1',
  city: 'Demo East City', stateOrProvince: 'NJ', postalCode: '00003', country: 'US',
}

export const returnMappingSites = [
  { value: 'EBAY_US', label: '美国' }, { value: 'EBAY_GB', label: '英国' }, { value: 'EBAY_DE', label: '德国' },
  { value: 'EBAY_AU', label: '澳大利亚' }, { value: 'EBAY_CA', label: '加拿大' }, { value: 'EBAY_FR', label: '法国' },
  { value: 'EBAY_IT', label: '意大利' }, { value: 'EBAY_ES', label: '西班牙' },
] as const

export function returnMappingSiteId(value?: string): string {
  const trimmed = value?.trim() ?? ''
  return returnMappingSites.find(site => site.label === trimmed)?.value ?? trimmed.toUpperCase()
}

const seed = (id: string, alias: string, address: ReturnMappingAddress, key: string): ReturnAddressMapping => ({
  id, alias, address: { ...address }, targetKey: key, site: 'EBAY_US', shopId: 'shop-us', enabled: true,
  version: 1, updatedAt: '2026-12-11T02:00:00Z', updatedBy: '演示初始化',
})

export function createReturnAddressMappings(): ReturnAddressMapping[] {
  return [
    seed('DEMO-RETURN-MAP-GC', '谷仓美东退货地址', GOODCANG_RETURN_ADDRESS, targetKey('DEMO-CF-PROVIDER-GC', 'DEMO-CF-ACCOUNT-GC', 'DEMO-CF-WAREHOUSE-GC')),
    seed('DEMO-RETURN-MAP-WYT', '万邑通美西退货地址', WINIT_RETURN_ADDRESS, targetKey('DEMO-CF-PROVIDER-WYT', 'DEMO-CF-ACCOUNT-WYT', 'DEMO-CF-WAREHOUSE-WYT')),
    seed('DEMO-RETURN-MAP-CK1', '出口易美东退货地址', CK1_RETURN_ADDRESS, targetKey('DEMO-PROVIDER-5', 'DEMO-ACCOUNT-5-1', 'DEMO-WAREHOUSE-5-2')),
  ]
}

export const returnAddressMappings = ref<ReturnAddressMapping[]>(createReturnAddressMappings())

export function emptyReturnAddressMapping(shopId = '', site = ''): ReturnAddressMappingDraft {
  return { shopId, site, alias: '', address: { name: '', addressLine1: '', addressLine2: '', city: '', stateOrProvince: '', postalCode: '', country: '', addressId: '' }, targetKey: '', enabled: true }
}

const addressFields = ['name', 'addressLine1', 'addressLine2', 'city', 'stateOrProvince', 'postalCode', 'country'] as const
const normalizePart = (value?: string) => value?.normalize('NFC').trim().replace(/\s+/gu, ' ').toUpperCase() ?? ''
const normalizeAddressText = (text: string) => normalizePart(text.replace(/[,，\n\r]+/gu, ' '))
const hasFullAddress = (address: Partial<ReturnMappingAddress>) => !!(address.addressLine1?.trim() && address.city?.trim() && address.postalCode?.trim() && address.country?.trim())

export function formatReturnWarehouseAddress(address: Partial<ReturnMappingAddress>): string {
  return addressFields.map(field => address[field]?.trim()).filter(Boolean).join(', ')
}

function samePhysicalAddress(left: ReturnAddressInput, right: ReturnAddressInput): boolean {
  if (typeof left === 'string' || typeof right === 'string') {
    const leftText = typeof left === 'string' ? left : formatReturnWarehouseAddress(left)
    const rightText = typeof right === 'string' ? right : formatReturnWarehouseAddress(right)
    return !!leftText.trim() && normalizeAddressText(leftText) === normalizeAddressText(rightText)
  }
  return hasFullAddress(left) && hasFullAddress(right) && addressFields.every(field => normalizePart(left[field]) === normalizePart(right[field]))
}

export function resolveReturnWarehouse(
  input: { shopId: string; site?: string; address?: ReturnAddressInput | null },
  mappings: readonly ReturnAddressMapping[] = returnAddressMappings.value,
): ReturnWarehouseResolution {
  const site = returnMappingSiteId(input.site)
  if (!input.shopId.trim() || !site) return { kind: 'blocked', code: 'missing-scope', reason: '缺少退货申请店铺或站点' }
  const address = input.address
  if (!address || !(typeof address === 'string' ? address.trim() : address.addressId?.trim() || hasFullAddress(address))) {
    return { kind: 'blocked', code: 'missing-address', reason: '本次退货地址未取得或不完整' }
  }
  const scoped = mappings.filter(mapping => mapping.shopId === input.shopId.trim() && mapping.site === site)
  const addressId = typeof address === 'string' ? '' : address.addressId?.trim()
  const identified = addressId ? scoped.filter(mapping => mapping.address.addressId === addressId) : []
  const activeIdMatches = identified.filter(mapping => mapping.enabled)
  const byId = activeIdMatches.length ? activeIdMatches : identified
  if (byId.length && typeof address !== 'string' && hasFullAddress(address) && byId.some(mapping => !samePhysicalAddress(address, mapping.address))) {
    return { kind: 'blocked', code: 'ambiguous', reason: 'eBay 地址 ID 与本次退货地址不一致，请核对映射' }
  }
  const matches = byId.length ? byId : scoped.filter(mapping => {
    return (!addressId || !mapping.address.addressId) && samePhysicalAddress(address, mapping.address)
  })
  const enabled = matches.filter(mapping => mapping.enabled)
  if (new Set(enabled.map(mapping => mapping.targetKey)).size > 1) return { kind: 'blocked', code: 'ambiguous', reason: '退货地址匹配到多个仓库账号或仓点' }
  const mapping = enabled[0]
  const target = mapping && returnWarehouseTargets.value.find(item => item.key === mapping.targetKey)
  if (mapping && target) return { kind: 'matched', mapping: { ...mapping, address: { ...mapping.address } }, target: { ...target } }
  const reason = mapping ? '已配置的退货仓账号或仓点不可用' : matches.length ? '退货地址映射已停用' : '退货地址未匹配退货仓'
  return { kind: 'blocked', code: 'unmatched', reason }
}

export function saveReturnAddressMapping(
  draft: ReturnAddressMappingDraft,
  actor: { name: string },
  current?: Pick<ReturnAddressMapping, 'id' | 'version'>,
  now = new Date().toISOString(),
): { ok: true; mapping: ReturnAddressMapping } | { ok: false; error: string } {
  const source = current && returnAddressMappings.value.find(row => row.id === current.id)
  if (current && source?.version !== current.version) return { ok: false, error: '配置已更新，请重新打开后保存' }
  const shopId = draft.shopId.trim()
  const site = returnMappingSiteId(draft.site)
  const address = { ...draft.address, country: draft.address.country.trim().toUpperCase(), addressId: draft.address.addressId?.trim() }
  const alias = draft.alias.trim()
  if (!shopId || !site || !alias || !hasFullAddress(address) || !draft.targetKey) {
    return { ok: false, error: '请完整填写店铺、站点、地址别名、退货地址和目标仓库' }
  }
  if (!/^[A-Z]{2}$/u.test(address.country)) return { ok: false, error: '国家／地区代码请输入两位字母，如 US' }
  if ((draft.enabled || source?.targetKey !== draft.targetKey) && !returnWarehouseTargets.value.some(target => target.key === draft.targetKey)) return { ok: false, error: '所选退货仓库已不可用，请重新选择' }

  const duplicates = returnAddressMappings.value.filter(row => row.id !== current?.id && row.shopId === shopId && row.site === site && (
    (!!address.addressId && row.address.addressId === address.addressId) || samePhysicalAddress(row.address, address)
  ))
  if (draft.enabled && duplicates.some(row => row.enabled)) {
    const conflict = duplicates.some(row => row.enabled && row.targetKey !== draft.targetKey)
    return { ok: false, error: conflict ? '同一店铺和站点的该退货地址已映射到其他仓库账号或仓点' : '同一店铺和站点已存在相同地址的启用配置' }
  }

  const mapping: ReturnAddressMapping = {
    ...draft, shopId, site, alias, address, id: source?.id ?? crypto.randomUUID(),
    version: (source?.version ?? 0) + 1, updatedAt: now, updatedBy: actor.name,
  }
  returnAddressMappings.value = source ? returnAddressMappings.value.map(row => row.id === source.id ? mapping : row) : [...returnAddressMappings.value, mapping]
  return { ok: true, mapping }
}
