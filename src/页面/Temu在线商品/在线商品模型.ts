import { ref } from 'vue'
import { 手工商品资料 } from '../手工订单/模型'
import { authorizedStores, getRegionStatus, regionLabels, type AuthorizedStore, type Region } from '../Temu店铺授权/授权模型'

export type ProductScope = Region | 'STORE'

export interface OnlineProduct {
  shopId: string
  skuId: string
  merchantSku: string
  goodsId: string
  title: string
  specification: string
  status: 'active' | 'inactive'
  scope: ProductScope
}

export type ProductRow = OnlineProduct & { key: string; systemSku?: string; syncedAt: string }
type SyncSuccess = { ok: true; added: number; updated: number; unchanged: number; syncedAt: string }
type Failure = { ok: false; message: string }

export const localProducts = 手工商品资料

export function getProductKey(shopId: string, skuId: string): string {
  return JSON.stringify([shopId, skuId])
}

export function productScopes(store: AuthorizedStore, now = new Date()): { value: ProductScope; label: string; disabled: boolean }[] {
  if (store.category === 'full-managed') {
    return [{ value: 'STORE', label: '整个店铺', disabled: !store.enabled || getRegionStatus(store.authorization.expiresAt, now) === 'expired' }]
  }
  return store.regions.map(({ region, expiresAt }) => ({
    value: region,
    label: regionLabels[region],
    disabled: !store.enabled || getRegionStatus(expiresAt, now) === 'expired',
  }))
}

/* 本地虚构商品快照与平台响应，店铺身份复用授权页面的会话。同名或同编码商品不会据此自动配对。 */
const initialProducts: (OnlineProduct & { systemSku?: string })[] = [
  { shopId: 'DEMO-800001', scope: 'US', goodsId: '90010001001', skuId: '91010001001', merchantSku: 'HOME-BOX-GY-24', title: '可折叠布艺收纳箱', specification: '浅灰 / 24 L', status: 'active', systemSku: 'DEMO-STORAGE-01' },
  { shopId: 'DEMO-800001', scope: 'US', goodsId: '90010001001', skuId: '91010001002', merchantSku: 'HOME-BOX-BG-24', title: '可折叠布艺收纳箱', specification: '米白 / 24 L', status: 'active' },
  { shopId: 'DEMO-800001', scope: 'US', goodsId: '90010001002', skuId: '91010001003', merchantSku: 'HOME-RACK-WH', title: '台面双层置物架', specification: '白色 / 两层', status: 'inactive' },
  { shopId: 'DEMO-800001', scope: 'US', goodsId: '90010001003', skuId: '91010001004', merchantSku: 'HOME-BASKET-BK', title: '金属手提收纳篮', specification: '黑色 / 中号', status: 'inactive' },
  { shopId: 'DEMO-800001', scope: 'GLOBAL', goodsId: '90010001004', skuId: '91010001005', merchantSku: 'HOME-LAMP-SAND', title: '可调光便携台灯', specification: '砂岩白', status: 'active' },
  { shopId: 'DEMO-800001', scope: 'GLOBAL', goodsId: '90010001004', skuId: '91010001006', merchantSku: 'HOME-LAMP-PINE', title: '可调光便携台灯', specification: '松柏绿', status: 'active' },
  { shopId: 'DEMO-800007', scope: 'US', goodsId: '90070001001', skuId: '91070001001', merchantSku: 'AUTO-WH-7781', title: '前轮毂轴承总成', specification: '前轴 / 单件', status: 'active', systemSku: 'YY-WH-7781-US' },
  { shopId: 'DEMO-800007', scope: 'US', goodsId: '90070001002', skuId: '91070001002', merchantSku: 'AUTO-AF-0312', title: '活性炭空调滤芯', specification: '单件装', status: 'active', systemSku: 'YY-AF-0312-JP' },
  { shopId: 'DEMO-800007', scope: 'US', goodsId: '90070001003', skuId: '91070001003', merchantSku: '', title: '车载遮阳挡', specification: '银色 / 大号', status: 'active' },
  { shopId: 'DEMO-800011', scope: 'STORE', goodsId: '90011001001', skuId: '91010001001', merchantSku: 'HOME-BOX-GY-24', title: '可折叠布艺收纳箱', specification: '浅灰 / 24 L', status: 'active' },
  { shopId: 'DEMO-800011', scope: 'STORE', goodsId: '90011001002', skuId: '91011001002', merchantSku: 'KITCHEN-BTL-500', title: '不锈钢随行保温杯', specification: '海盐蓝 / 500 mL', status: 'active' },
]

const platformProducts: OnlineProduct[] = initialProducts
  .filter(product => product.skuId !== '91010001004')
  .map(({ systemSku: _localPairing, ...product }) => product.skuId === '91010001003'
    ? { ...product, status: 'active' }
    : product)
platformProducts.push({
  shopId: 'DEMO-800001', scope: 'US', goodsId: '90010001001', skuId: '91010001007',
  merchantSku: 'HOME-BOX-GN-24', title: '可折叠布艺收纳箱', specification: '橄榄绿 / 24 L', status: 'active',
})

const storageKey = 'youyou-oms:temu-online-products:v1'
const knownProducts = new Set([...initialProducts, ...platformProducts].map(product => getProductKey(product.shopId, product.skuId)))

function isLocalSku(sku: string): boolean {
  return localProducts.some(product => product.systemSku === sku)
}

function parseStoredRows(value: unknown): ProductRow[] | undefined {
  if (!Array.isArray(value)) return undefined
  const rows = new Map<string, ProductRow>()
  for (const product of value) {
    if (!product || typeof product !== 'object') return undefined
    const { shopId, skuId, merchantSku, goodsId, title, specification, status, scope, syncedAt, systemSku } = product
    if (typeof shopId !== 'string' || typeof skuId !== 'string' || typeof merchantSku !== 'string'
      || typeof goodsId !== 'string' || !goodsId || typeof title !== 'string' || !title || typeof specification !== 'string'
      || (status !== 'active' && status !== 'inactive') || !['US', 'EU', 'GLOBAL', 'STORE'].includes(scope)
      || typeof syncedAt !== 'string' || !Number.isFinite(Date.parse(syncedAt))) return undefined
    const key = getProductKey(shopId, skuId)
    if (!knownProducts.has(key) || rows.has(key)) return undefined
    rows.set(key, {
      key, shopId, skuId, merchantSku, goodsId, title, specification, status, scope, syncedAt,
      systemSku: typeof systemSku === 'string' && isLocalSku(systemSku) ? systemSku : undefined,
    })
  }
  return initialProducts.every(product => rows.has(getProductKey(product.shopId, product.skuId))) ? [...rows.values()] : undefined
}

function loadRows(): ProductRow[] {
  try {
    const raw = globalThis.localStorage?.getItem(storageKey)
    const saved = raw ? parseStoredRows(JSON.parse(raw)) : undefined
    if (saved) return saved
  } catch {
    // 页面仍可在浏览器禁用或无法读取存储时使用。
  }
  return initialProducts.map(product => ({
    ...product,
    key: getProductKey(product.shopId, product.skuId),
    syncedAt: '2026-11-25T06:30:00.000Z',
    systemSku: product.systemSku && isLocalSku(product.systemSku) ? product.systemSku : undefined,
  }))
}

export const productRows = ref<ProductRow[]>(loadRows())
export const lastProductSync = ref<(SyncSuccess & { shopId: string; scope: ProductScope })>()

function saveRows(rows: ProductRow[]) {
  productRows.value = rows
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify(rows))
  } catch {
    // 当前页面会话内修改依然生效。
  }
}

export function synchronizeProducts(shopId: string, scope: ProductScope): SyncSuccess | Failure {
  const store = authorizedStores.value.find(candidate => candidate.id === shopId)
  if (!store) return { ok: false, message: '店铺未找到，请重新选择店铺' }
  if (!store.enabled) return { ok: false, message: '店铺已停用，请先在 Temu 店铺授权中启用' }
  const now = new Date()
  const selection = productScopes(store, now).find(candidate => candidate.value === scope)
  if (!selection) return { ok: false, message: '该店铺未配置此同步范围，请重新选择' }
  if (selection.disabled) return { ok: false, message: '所选范围的授权已失效，请先更新店铺授权' }

  const result: SyncSuccess = { ok: true, added: 0, updated: 0, unchanged: 0, syncedAt: now.toISOString() }
  const rows = new Map(productRows.value.map(product => [product.key, product]))
  for (const product of platformProducts) {
    if (product.shopId !== shopId || product.scope !== scope) continue
    const key = getProductKey(product.shopId, product.skuId)
    const previous = rows.get(key)
    if (!previous) result.added += 1
    else if (previous.goodsId !== product.goodsId || previous.merchantSku !== product.merchantSku || previous.scope !== product.scope
      || previous.status !== product.status || previous.title !== product.title || previous.specification !== product.specification) result.updated += 1
    else result.unchanged += 1
    rows.set(key, { ...product, key, systemSku: previous?.systemSku, syncedAt: result.syncedAt })
  }
  saveRows([...rows.values()])
  lastProductSync.value = { ...result, shopId, scope }
  return result
}

export function setProductPairing(key: string, expectedSku: string | undefined, nextSku: string | undefined): { ok: true } | Failure {
  const current = productRows.value.find(product => product.key === key)
  if (!current) return { ok: false, message: '商品未找到，请刷新列表后重试' }
  if (current.systemSku !== expectedSku) return { ok: false, message: '配对关系已变更，请重新打开商品后操作' }
  if (nextSku !== undefined && !isLocalSku(nextSku)) return { ok: false, message: '系统 SKU 不可用，请重新选择' }
  if (current.systemSku !== nextSku) {
    saveRows(productRows.value.map(product => product.key === key ? { ...product, systemSku: nextSku } : product))
  }
  return { ok: true }
}
