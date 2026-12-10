import { ref } from 'vue'
import { getSalesSite, salesSites, type SalesSite, type SalesSiteCode } from './销售站点'

export { getSalesSite, salesSites, type SalesSite, type SalesSiteCode } from './销售站点'

export type AuthorizationCategory = 'half-managed' | 'full-managed'
export const fullManagedUnavailableMessage = '全托管暂不对接'
export type Currency = 'USD' | 'CNY'
export type StoreType = 'cross-border' | 'local'
export type Region = 'US' | 'GLOBAL' | 'EU'
export const authorizationRegions: readonly Region[] = ['US', 'GLOBAL', 'EU']
type RegionStatus = 'authorized' | 'expiring' | 'expired'
export type AuthStatus = RegionStatus | 'partial'
export type ProductInventoryStatus = RegionStatus | 'missing'

export interface AuthorizationPeriod {
  authorizedAt: string
  expiresAt: string
}

export interface RegionAuthorization extends AuthorizationPeriod {
  region: Region
  orderSourceId?: string
  salesSite?: SalesSiteCode
  credentialVersion?: number
}

interface StoreIdentity {
  id: string
  platformName: string
}

interface StoreSummary extends StoreIdentity {
  name: string
  currency: Currency
  enabled: boolean
}

export interface HalfManagedStore extends StoreSummary {
  category: 'half-managed'
  type: StoreType
  salesSite?: SalesSiteCode
  regions: RegionAuthorization[]
  productInventoryAuthorization?: AuthorizationPeriod & { credentialVersion?: number }
}

export interface FullManagedStore extends StoreSummary {
  category: 'full-managed'
  authorization: AuthorizationPeriod
}

export type AuthorizedStore = HalfManagedStore | FullManagedStore

interface AuthorizationForm {
  name: string
  currency: Currency | '' | undefined
  storeId?: string
}

interface CrossBorderInput extends AuthorizationForm {
  category: 'half-managed'
  type: 'cross-border'
  region: Region
  codes: Partial<Record<Region, string>>
  productInventoryToken?: string
}

interface LocalInput extends AuthorizationForm {
  category: 'half-managed'
  type: 'local'
  salesSite?: string
  accessToken: string
}

interface FullManagedInput extends AuthorizationForm {
  category: 'full-managed'
  accessToken: string
}

export type AuthorizationInput = CrossBorderInput | LocalInput | FullManagedInput
export type AuthorizationResult = { ok: true; store: AuthorizedStore; unchanged?: boolean } | { ok: false; message: string }

export const categoryLabels: Record<AuthorizationCategory, string> = {
  'half-managed': '半托管',
  'full-managed': '全托管',
}

export const currencyLabels: Record<Currency, string> = {
  USD: 'USD 美元',
  CNY: 'CNY 人民币',
}

export const storeTypeLabels: Record<StoreType, string> = {
  'cross-border': '跨境店铺',
  local: '本土店铺',
}

export const regionLabels: Record<Region, string> = {
  US: '美国',
  GLOBAL: '全球',
  EU: '欧区',
}

export const authStatusLabels: Record<AuthStatus, string> = {
  authorized: '已授权',
  expiring: '即将到期',
  partial: '部分失效',
  expired: '已失效',
}

export const productInventoryStatusLabels: Record<ProductInventoryStatus, string> = {
  authorized: authStatusLabels.authorized,
  expiring: authStatusLabels.expiring,
  expired: authStatusLabels.expired,
  missing: '未授权',
}

export const productInventoryTokenLabel = '产品库存 Token'

export const storeNameMaxLength = 50
export const invalidDemoCode = 'DEMO-INVALID'
const dayInMs = 24 * 60 * 60 * 1000
const validityDays = 90
const expiringDays = 7

export function getCredentialLabel(region: Region, type: StoreType): string {
  if (type === 'local') return 'Access Token'
  return `${region === 'GLOBAL' ? 'Global ' : regionLabels[region]}订单发货 Token`
}

export function getRegionStatus(expiresAt: string, now = new Date()): RegionStatus {
  const remaining = Date.parse(expiresAt) - now.getTime()
  if (remaining <= 0) return 'expired'
  if (remaining <= expiringDays * dayInMs) return 'expiring'
  return 'authorized'
}

export function getAuthorizationStatus(store: AuthorizedStore, now = new Date()): AuthStatus {
  if (store.category === 'full-managed') return getRegionStatus(store.authorization.expiresAt, now)
  const regionStatuses = store.regions.map(({ expiresAt }) => getRegionStatus(expiresAt, now))
  if (regionStatuses.every(status => status === 'expired')) return 'expired'
  if (regionStatuses.includes('expired')) return 'partial'
  return regionStatuses.includes('expiring') ? 'expiring' : 'authorized'
}

/** 跨境店铺的产品库存授权按店铺独立记录，不能用区域订单发货授权推导。 */
export function getProductInventoryStatus(store: AuthorizedStore, now = new Date()): ProductInventoryStatus | undefined {
  if (store.category !== 'half-managed' || store.type !== 'cross-border') return undefined
  const authorization = store.productInventoryAuthorization
  if (!authorization) return 'missing'

  const authorizedAt = Date.parse(authorization.authorizedAt)
  const expiresAt = Date.parse(authorization.expiresAt)
  const currentTime = now.getTime()
  if (!Number.isFinite(currentTime) || !Number.isFinite(authorizedAt) || !Number.isFinite(expiresAt)
    || expiresAt <= authorizedAt || authorizedAt > currentTime) {
    return 'missing'
  }
  return getRegionStatus(authorization.expiresAt, now)
}

interface DemoShop extends StoreIdentity {
  type: StoreType
  regions: Region[]
  salesSite?: SalesSiteCode
}

interface SeedStore {
  shop: DemoShop
  name: string
  enabled: boolean
  validity: Partial<Record<Region, number>>
  productInventoryValidity?: number
}

function demoIdentity(id: number, platformName: string): StoreIdentity {
  return { id: `DEMO-${id}`, platformName }
}

function demoShop(id: number, platformName: string, type: 'cross-border', ...regions: Region[]): DemoShop {
  return { ...demoIdentity(id, platformName), type, regions }
}

function localDemoShop(id: number, platformName: string, site: SalesSiteCode): DemoShop {
  return { ...demoIdentity(id, platformName), type: 'local', salesSite: site, regions: [getSalesSite(site)!.gateway] }
}

// These codes identify authored samples only. No Temu credentials are stored or sent.
const newDemoShops = [
  demoShop(800101, 'Cedar Lane', 'cross-border', 'US', 'GLOBAL'),
  demoShop(800102, 'Mesa Home', 'cross-border', 'US', 'GLOBAL'),
  demoShop(800103, 'Nova Living', 'cross-border', 'EU'),
  localDemoShop(800104, 'Quiet Harbor US', 'US'),
  localDemoShop(800105, 'Camino Supply MX', 'MX'),
  localDemoShop(800106, 'Fern House DE', 'DE'),
  localDemoShop(800107, 'Aster Maison FR', 'FR'),
  localDemoShop(800108, 'Hana Studio JP', 'JP'),
  demoShop(800109, 'Alpine House', 'cross-border', 'EU'),
]

const seedStores: SeedStore[] = [
  { shop: demoShop(800001, 'Northlight Home', 'cross-border', 'US', 'GLOBAL'), name: '优优家居跨境店', enabled: true, validity: { US: 62, GLOBAL: 55 }, productInventoryValidity: 45 },
  { shop: demoShop(800002, 'Riverstone Outdoor', 'cross-border', 'EU'), name: '户外用品欧区店', enabled: true, validity: { EU: 4 }, productInventoryValidity: -3 },
  { shop: localDemoShop(800003, 'Pacific Daily US', 'US'), name: '美国本土日用品店', enabled: true, validity: { US: 43 } },
  { shop: demoShop(800004, 'Evergreen Studio', 'cross-border', 'GLOBAL'), name: '全球园艺用品店', enabled: false, validity: { GLOBAL: -9 } },
  { shop: demoShop(800005, 'Atlas Supply', 'cross-border', 'US', 'GLOBAL'), name: '运动配件跨境店', enabled: true, validity: { US: 23, GLOBAL: -3 }, productInventoryValidity: 35 },
  { shop: localDemoShop(800006, 'Maple Coast CA', 'CA'), name: '加拿大本土家居店', enabled: true, validity: { GLOBAL: 6 } },
  { shop: demoShop(800007, 'Oakline Parts', 'cross-border', 'US'), name: '美国汽配跨境店', enabled: true, validity: { US: 71 }, productInventoryValidity: 55 },
  { shop: localDemoShop(800008, 'Birch Daily DE', 'DE'), name: '德国本土日用品店', enabled: false, validity: { EU: -14 } },
  { shop: demoShop(800009, 'Linden Home', 'cross-border', 'EU'), name: '欧洲多站家居店', enabled: true, validity: { EU: 48 }, productInventoryValidity: 54 },
]

const additionalLocalShops = salesSites
  .filter(site => !newDemoShops.some(shop => shop.salesSite === site.code))
  .map(site => localDemoShop(1000000 + Number.parseInt(site.code.replace('/', ''), 36), `Willow Market · ${site.label}`, site.code))
const demoShops = [...newDemoShops, ...additionalLocalShops, ...seedStores.map(({ shop }) => shop)]
const legacyLocalStoreIds = new Set(['DEMO-800003', 'DEMO-800006', 'DEMO-800008', 'DEMO-800104', 'DEMO-800105', 'DEMO-800106'])

interface OrderSource {
  storeId: string
  region: Region
  orderSourceId: string
  salesSite?: SalesSiteCode
}

// 模拟已核实的同店关系与订单授权身份。来源编号不由 Token、网关或国家推算。
const orderSources: OrderSource[] = [
  { storeId: 'DEMO-800001', region: 'US', orderSourceId: 'OS-1101' },
  { storeId: 'DEMO-800001', region: 'GLOBAL', orderSourceId: 'OS-1102' },
  { storeId: 'DEMO-800002', region: 'EU', orderSourceId: 'OS-1103' },
  { storeId: 'DEMO-800004', region: 'GLOBAL', orderSourceId: 'OS-1104' },
  { storeId: 'DEMO-800005', region: 'US', orderSourceId: 'OS-1105' },
  { storeId: 'DEMO-800005', region: 'GLOBAL', orderSourceId: 'OS-1106' },
  { storeId: 'DEMO-800007', region: 'US', orderSourceId: 'OS-1107' },
  { storeId: 'DEMO-800009', region: 'EU', orderSourceId: 'OS-1108', salesSite: 'DE' },
  { storeId: 'DEMO-800009', region: 'EU', orderSourceId: 'OS-1109', salesSite: 'FR' },
  { storeId: 'DEMO-800101', region: 'US', orderSourceId: 'OS-1201' },
  { storeId: 'DEMO-800101', region: 'GLOBAL', orderSourceId: 'OS-1202' },
  { storeId: 'DEMO-800102', region: 'US', orderSourceId: 'OS-1203' },
  { storeId: 'DEMO-800102', region: 'GLOBAL', orderSourceId: 'OS-1204' },
  { storeId: 'DEMO-800103', region: 'EU', orderSourceId: 'OS-1205' },
  { storeId: 'DEMO-800109', region: 'EU', orderSourceId: 'OS-1206', salesSite: 'DE' },
  { storeId: 'DEMO-800109', region: 'EU', orderSourceId: 'OS-1207', salesSite: 'FR' },
]

interface VerifiedOrderCredential extends DemoCredential {
  source: OrderSource
  version: number
}

const orderCredentials: VerifiedOrderCredential[] = orderSources.flatMap(source => {
  const shop = demoShops.find(item => item.id === source.storeId)!
  const code = source.salesSite ? `${shop.id}-${source.salesSite}-ORDER` : demoCode(shop.id, source.region)
  const identity = { storeId: shop.id, platformName: shop.platformName, source }
  return [{ ...identity, code, version: 1 }, { ...identity, code: `${code}-V2`, version: 2 }]
})

interface FullManagedFixture {
  shop: StoreIdentity
  name: string
  currency: Currency
  enabled: boolean
  daysUntilExpiry: number
}

const fullManagedFixtures: FullManagedFixture[] = [
  { shop: demoIdentity(800011, 'Meadow Home'), name: '四季家居全托管店', currency: 'CNY', enabled: true, daysUntilExpiry: 61 },
  { shop: demoIdentity(800012, 'Westfield Outdoor'), name: '越野用品全托管店', currency: 'USD', enabled: true, daysUntilExpiry: 5 },
  { shop: demoIdentity(800013, 'Seaside Stationery'), name: '晴海文具全托管店', currency: 'CNY', enabled: false, daysUntilExpiry: -8 },
]

function offsetDate(date: Date, days: number): string {
  return new Date(date.getTime() + days * dayInMs).toISOString()
}

function authorizationPeriod(now: Date, daysUntilExpiry = validityDays): AuthorizationPeriod {
  return {
    authorizedAt: offsetDate(now, daysUntilExpiry - validityDays),
    expiresAt: offsetDate(now, daysUntilExpiry),
  }
}

function createInitialStores(now: Date): AuthorizedStore[] {
  const halfManaged: HalfManagedStore[] = seedStores.map(({ shop, name, enabled, validity, productInventoryValidity }) => ({
    category: 'half-managed',
    id: shop.id,
    platformName: shop.platformName,
    type: shop.type,
    ...(shop.salesSite ? { salesSite: shop.salesSite } : {}),
    name,
    currency: 'USD',
    enabled,
    regions: shop.type === 'local'
      ? shop.regions.map(region => ({ region, ...authorizationPeriod(now, validity[region]) }))
      : orderSources.filter(source => source.storeId === shop.id).map(({ region, salesSite, orderSourceId }) => ({
        region, orderSourceId, ...(salesSite ? { salesSite } : {}), credentialVersion: 1, ...authorizationPeriod(now, validity[region]),
      })),
    ...(productInventoryValidity === undefined ? {} : {
      productInventoryAuthorization: { ...authorizationPeriod(now, productInventoryValidity), credentialVersion: productInventoryValidity < 0 ? 0 : 1 },
    }),
  }))
  const fullManaged: FullManagedStore[] = fullManagedFixtures.map(({ shop, name, currency, enabled, daysUntilExpiry }) => ({
    category: 'full-managed',
    ...shop,
    name,
    currency,
    enabled,
    authorization: authorizationPeriod(now, daysUntilExpiry),
  }))
  return [...halfManaged, ...fullManaged]
}

export const authorizedStores = ref<AuthorizedStore[]>(createInitialStores(new Date()))

function demoCode(storeId: string, region: Region): string {
  return `${storeId}-${region}`
}

function productInventoryDemoCode(storeId: string): string {
  return `${storeId}-PRODUCT`
}

export function getProductInventoryDemoCode(storeId: string): string | undefined {
  return demoShops.some(shop => shop.id === storeId && shop.type === 'cross-border') ? productInventoryDemoCode(storeId) : undefined
}

interface DemoCredential {
  code: string
  platformName: string
  storeId: string
}

export function getLocalDemoCodes(siteCode?: string, storeId?: string): DemoCredential[] {
  if (!getSalesSite(siteCode)) return []
  return demoShops
    .filter(shop => shop.type === 'local' && shop.salesSite === siteCode && (!storeId || shop.id === storeId))
    .map(shop => ({ code: `${shop.id}-${shop.salesSite}`, platformName: shop.platformName, storeId: shop.id }))
}

export function getDemoCodes(type: StoreType, region: Region, storeId?: string): DemoCredential[] {
  if (type === 'cross-border') {
    return orderCredentials.filter(item => item.source.region === region && (!storeId || storeId === item.storeId))
  }
  return demoShops
    .filter(shop => shop.type === type && (!storeId || shop.id === storeId) &&
      shop.regions.includes(region))
    .map(shop => ({ code: demoCode(shop.id, region), platformName: shop.platformName, storeId: shop.id }))
}

function validateStoreName(inputName: string, stores: readonly AuthorizedStore[], storeId?: string): string {
  if (!inputName) return '请输入店铺名称。'
  if (inputName.length > storeNameMaxLength) return `店铺名称最多 ${storeNameMaxLength} 个字符。`
  const normalizedName = inputName.toLocaleLowerCase()
  if (stores.some(store => store.id !== storeId && store.name.toLocaleLowerCase() === normalizedName)) {
    return '此店铺名称已被使用，请填写其他名称。'
  }
  return ''
}

interface CredentialField {
  label: string
  value: string | undefined
  demos: readonly DemoCredential[]
  mismatchMessage?: string
}

type CredentialResult = { ok: true; shop: StoreIdentity } | { ok: false; message: string }

function resolveCredential(field: CredentialField, currentId?: string): CredentialResult {
  const credential = field.value?.trim()
  if (!credential) return { ok: false, message: `请输入${field.label}。` }
  if (credential === invalidDemoCode) return { ok: false, message: `${field.label}校验失败，凭证已失效，请重新获取。` }
  const demo = field.demos.find(option => option.code === credential)
  if (!demo) {
    if (credential === 'DEMO-800109-EU-UNCONFIRMED') {
      return { ok: false, message: '无法核实该凭证的订单授权来源。请核实它属于新增授权还是原授权续期。' }
    }
    return { ok: false, message: field.mismatchMessage ?? `${field.label}校验失败，请确认 Token 与所选店铺类型、授权类别及区域一致。` }
  }
  if (currentId && currentId !== demo.storeId) {
    return { ok: false, message: `${field.label}关联到其他店铺，请填写原店铺的 Token。` }
  }
  return { ok: true, shop: { id: demo.storeId, platformName: demo.platformName } }
}

function applyOrderCredential(
  regions: readonly RegionAuthorization[], input: CrossBorderInput, now: Date,
): { ok: true; regions: RegionAuthorization[]; changed: boolean } | { ok: false; message: string } {
  const updated = [...regions]
  const region = input.region
  const code = input.codes[region]?.trim()
  const credential = orderCredentials.find(candidate => candidate.code === code && candidate.source.region === region)
  if (!credential) return { ok: false, message: '无法核实该凭证的订单授权来源。' }

  const { source, version } = credential
  const matches = updated.filter(item => item.orderSourceId === source.orderSourceId)
  const existing = matches[0]
  if (matches.length > 1 || (existing && (existing.region !== region || existing.salesSite !== source.salesSite || existing.credentialVersion === undefined))
    || (!existing && updated.some(item => item.region === region && !item.orderSourceId))) {
    return { ok: false, message: '无法区分该区域的新增授权与原授权续期，请先核实已有订单授权身份。' }
  }
  if (existing && existing.credentialVersion! > version) {
    return { ok: false, message: '此订单发货 Token 已被替换，请使用该授权来源的当前凭证。' }
  }
  if (existing?.credentialVersion === version) {
    if (getRegionStatus(existing.expiresAt, now) === 'expired') {
      return { ok: false, message: '此订单发货 Token 已到期，请使用该授权来源更新后的凭证。' }
    }
    return { ok: true, regions: updated, changed: false }
  }

  const record: RegionAuthorization = {
    region, orderSourceId: source.orderSourceId, credentialVersion: version,
    ...(source.salesSite ? { salesSite: source.salesSite } : {}), ...authorizationPeriod(now),
  }
  if (existing) updated[updated.indexOf(existing)] = record
  else updated.push(record)
  return { ok: true, regions: updated, changed: true }
}

export function previewOrderAuthorization(
  input: AuthorizationInput,
  stores: readonly AuthorizedStore[] = authorizedStores.value,
  now = new Date(),
): AuthorizationResult {
  const { storeId, category } = input
  const current = stores.find(store => store.id === storeId)
  if (category === 'full-managed' || current?.category === 'full-managed') return { ok: false, message: fullManagedUnavailableMessage }
  if (storeId && !current) return { ok: false, message: '原授权店铺已不存在，请返回列表刷新。' }

  const name = current?.name ?? input.name.trim()
  const nameError = validateStoreName(name, stores, storeId)
  if (nameError) return { ok: false, message: nameError }
  const currency = current?.currency ?? input.currency
  if (currency !== 'USD' && currency !== 'CNY') return { ok: false, message: '请选择店铺币种。' }

  let field: CredentialField
  let selectedSite: SalesSite | undefined
  if (current && current.type !== input.type) return { ok: false, message: '更新授权仅支持原店铺类型。' }
  if (input.type === 'local') {
    selectedSite = getSalesSite(input.salesSite)
    if (!selectedSite) return { ok: false, message: '请选择本土店铺的销售国家／站点。' }
    const { code, gateway } = selectedSite
    if (current?.salesSite && current.salesSite !== code) {
      return { ok: false, message: '本土店铺更新授权仅支持原销售站点。' }
    }
    if (current && !current.regions.some(item => item.region === gateway)) {
      return { ok: false, message: '所选站点与店铺原授权网关不一致。' }
    }
    const demos = getLocalDemoCodes(code)
    // 旧样例以网关为后缀，仍须用该样例实际绑定的店铺和站点校验。
    const previousCodes = demos
      .filter(demo => legacyLocalStoreIds.has(demo.storeId))
      .map(demo => ({ ...demo, code: demoCode(demo.storeId, gateway) }))
    field = {
      label: 'Access Token', value: input.accessToken, demos: [...demos, ...previousCodes],
      mismatchMessage: 'Access Token 校验失败，请核对本土店铺类型和销售站点，并填写该站点的店铺凭证。',
    }
  } else {
    const { type, region, codes } = input
    if (!authorizationRegions.includes(region)) return { ok: false, message: '请选择一个订单授权区域。' }
    if (Object.entries(codes).some(([area, token]) => area !== region && token?.trim())) {
      return { ok: false, message: '每次只能提交一个区域的订单发货 Token。' }
    }
    field = { label: getCredentialLabel(region, type), value: codes[region], demos: getDemoCodes(type, region) }
  }

  const resolved = resolveCredential(field, storeId)
  if (!resolved.ok) return resolved
  const identity = resolved.shop
  if (!current && stores.some(store => store.id === identity.id)) {
    return { ok: false, message: '该平台店铺已授权，请在列表中选择更新授权。' }
  }
  const summary: StoreSummary = { id: identity.id, platformName: identity.platformName, name, currency, enabled: current?.enabled ?? true }
  const period = authorizationPeriod(now)

  if (input.type === 'local' && selectedSite) {
    return { ok: true, store: { ...summary, category: input.category, type: input.type, salesSite: selectedSite.code, regions: [{ region: selectedSite.gateway, ...period }] } }
  }
  if (input.type !== 'cross-border') return { ok: false, message: '请选择本土店铺的销售国家／站点。' }
  const merged = applyOrderCredential(current?.regions ?? [], input, now)
  if (!merged.ok) return merged
  if (!merged.changed && current) return { ok: true, store: current, unchanged: true }
  return {
    ok: true,
    store: {
      ...summary, category: input.category, type: input.type, regions: merged.regions,
      ...(current?.productInventoryAuthorization ? { productInventoryAuthorization: current.productInventoryAuthorization } : {}),
    },
  }
}

export function previewAuthorization(
  input: AuthorizationInput,
  stores: readonly AuthorizedStore[] = authorizedStores.value,
  now = new Date(),
): AuthorizationResult {
  const order = previewOrderAuthorization(input, stores, now)
  if (!order.ok || input.category !== 'half-managed' || input.type !== 'cross-border' || order.store.category !== 'half-managed') return order

  const status = getProductInventoryStatus(order.store, now)
  const token = input.productInventoryToken?.trim()
  const reusable = status === 'authorized' || status === 'expiring'
  if (!token) return reusable ? order : { ok: false, message: `请输入${productInventoryTokenLabel}。` }
  if (token === invalidDemoCode) return { ok: false, message: `${productInventoryTokenLabel}校验失败，凭证已失效，请重新获取。` }

  const productShop = demoShops.find(shop => {
    const code = productInventoryDemoCode(shop.id)
    return shop.type === 'cross-border' && (code === token || `${code}-V2` === token)
  })
  if (!productShop) return { ok: false, message: `${productInventoryTokenLabel}校验失败，请核对凭证类型后重新填写。` }
  if (productShop.id !== order.store.id) return { ok: false, message: `${productInventoryTokenLabel}与订单发货 Token 属于不同店铺，请填写同一店铺的凭证。` }

  const version = token === productInventoryDemoCode(productShop.id) ? 1 : 2
  const previousVersion = order.store.productInventoryAuthorization?.credentialVersion
  if (previousVersion !== undefined && previousVersion > version) {
    return { ok: false, message: `${productInventoryTokenLabel}已被替换，请使用当前凭证。` }
  }
  if (previousVersion === version || (previousVersion === undefined && reusable && version === 1)) {
    return reusable ? order : { ok: false, message: `${productInventoryTokenLabel}已到期，请提供更新后的凭证。` }
  }
  const productInventoryAuthorization = { ...authorizationPeriod(now), credentialVersion: version }
  return { ok: true, store: { ...order.store, productInventoryAuthorization } }
}

export function saveAuthorization(input: AuthorizationInput): AuthorizationResult {
  const result = previewAuthorization(input)
  if (!result.ok || result.unchanged) return result
  authorizedStores.value = input.storeId
    ? authorizedStores.value.map(store => store.id === input.storeId ? result.store : store)
    : [result.store, ...authorizedStores.value]
  return result
}

export function updateStoreName(id: string, value: string): AuthorizationResult {
  const current = authorizedStores.value.find(store => store.id === id)
  if (!current) return { ok: false, message: '店铺不存在，请返回列表刷新。' }
  if (current.category === 'full-managed') return { ok: false, message: fullManagedUnavailableMessage }
  const name = value.trim()
  const nameError = validateStoreName(name, authorizedStores.value, id)
  if (nameError) return { ok: false, message: nameError }
  current.name = name
  return { ok: true, store: current }
}

export function setStoreEnabled(id: string, enabled: boolean): AuthorizationResult {
  const current = authorizedStores.value.find(store => store.id === id)
  if (!current) return { ok: false, message: '店铺不存在，请返回列表刷新。' }
  if (current.category === 'full-managed') return { ok: false, message: fullManagedUnavailableMessage }
  current.enabled = enabled
  return { ok: true, store: current }
}
