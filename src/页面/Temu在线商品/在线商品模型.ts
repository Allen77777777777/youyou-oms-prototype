import { ref } from 'vue'
import { 手工商品资料 } from '../手工订单/模型'
import { authorizedStores, fullManagedUnavailableMessage, getProductInventoryStatus, getRegionStatus, regionLabels, type AuthorizedStore, type Region } from '../Temu店铺授权/授权模型'
import { getSalesSite, type SalesSite } from '../Temu店铺授权/销售站点'

export type ProductScope = Region | 'STORE'

interface BoundSite {
  id: string
  name: string
}

export interface SemiProductSource {
  scope: ProductScope
  siteNames: string
  boundSites?: BoundSite[]
  status: string
}

export interface ProductMeasurement {
  dimensions?: { length: number; width: number; height: number; unit: 'mm' | 'cm' }
  weight?: { value: number; unit: 'g' }
}

interface SupplierPriceAmount {
  amount: string
  currency: string
}

export interface ProductSupplierPrice extends SupplierPriceAmount {
  siteId: string
  priceReviewStatus?: number
}

export interface OnlineProduct {
  shopId: string
  source?: 'LOCAL' | 'SEMI'
  salesSite?: string
  goodsCode?: string
  stock?: number
  retailPrice?: string
  skuId: string
  merchantSku: string
  goodsId: string
  skcId?: string
  skcCode?: string
  siteNames?: string
  boundSites?: BoundSite[]
  sources?: SemiProductSource[]
  imageUrl?: string
  categoryName?: string
  virtualStock?: number
  shippingMode?: number
  sellerMeasurement?: ProductMeasurement
  platformMeasurement?: ProductMeasurement
  skuSupplierPrice?: SupplierPriceAmount
  supplierPrices?: ProductSupplierPrice[]
  title: string
  specification: string
  status: string
  scope: ProductScope
}

export type ProductRow = OnlineProduct & { key: string; systemSku?: string; syncedAt: string }

export interface SemiSkcGroup {
  key: string
  skcId: string
  skcCode: string
  variants: ProductRow[]
  sources: SemiProductSource[]
}

export interface SemiProductGroup {
  key: string
  shopId: string
  spuId: string
  title: string
  skcs: SemiSkcGroup[]
  skuCount: number
  pairedCount: number
  syncedAt: string
}

type SyncResult = {
  ok: true
  status: 'completed' | 'partial' | 'failed'
  added: number
  updated: number
  unchanged: number
  rejected: string[]
  syncedAt: string
  lastCompleteAt?: string
}
type Failure = { ok: false; message: string }

export const localProducts = 手工商品资料

export function getProductKey(shopId: string, skuId: string, salesSite?: string): string {
  return JSON.stringify(salesSite ? [shopId, 'LOCAL', salesSite, skuId] : [shopId, skuId])
}

function currentSemiSource(row: OnlineProduct): SemiProductSource {
  return {
    scope: row.scope, siteNames: row.siteNames ?? '', status: row.status,
    ...(row.boundSites ? { boundSites: row.boundSites } : {}),
  }
}

function sameSemiSource(left: SemiProductSource, right: SemiProductSource): boolean {
  return left.scope === right.scope && left.siteNames === right.siteNames && left.status === right.status
    && left.boundSites?.length === right.boundSites?.length
    && (left.boundSites?.every((site, index) => {
      const other = right.boundSites?.[index]
      return site.id === other?.id && site.name === other.name
    }) ?? true)
}

export function getSemiSources(row: OnlineProduct): readonly SemiProductSource[] {
  if (row.source !== 'SEMI') return []
  return row.sources?.length ? row.sources : [currentSemiSource(row)]
}

export function semiSourceSites(source: SemiProductSource): { value: string; label: string; siteId?: string }[] {
  if (source.boundSites) {
    return source.boundSites.map(site => ({ value: `id:${site.id}`, label: site.name || site.id, siteId: site.id }))
  }
  const legacy = new Set(source.siteNames.split('、').map(name => name.trim()).filter(Boolean))
  return Array.from(legacy, label => ({ value: `name:${label}`, label }))
}

export function groupSemiProducts(rows: readonly ProductRow[]): SemiProductGroup[] {
  const products = new Map<string, { group: SemiProductGroup; skcs: Map<string, SemiSkcGroup> }>()
  for (const row of rows) {
    if (row.source !== 'SEMI' || !row.skcId) continue
    const key = JSON.stringify([row.shopId, row.goodsId])
    let product = products.get(key)
    if (!product) {
      product = {
        group: { key, shopId: row.shopId, spuId: row.goodsId, title: row.title, skcs: [], skuCount: 0, pairedCount: 0, syncedAt: row.syncedAt },
        skcs: new Map(),
      }
      products.set(key, product)
    }

    let skc = product.skcs.get(row.skcId)
    if (!skc) {
      skc = { key: JSON.stringify([row.shopId, row.goodsId, row.skcId]), skcId: row.skcId, skcCode: row.skcCode ?? '', variants: [], sources: [] }
      product.skcs.set(row.skcId, skc)
      product.group.skcs.push(skc)
    }
    skc.variants.push(row)
    for (const source of getSemiSources(row)) {
      if (!skc.sources.some(existing => sameSemiSource(existing, source))) skc.sources.push(source)
    }

    product.group.skuCount += 1
    if (row.systemSku) product.group.pairedCount += 1
    if (Date.parse(row.syncedAt) > Date.parse(product.group.syncedAt)) {
      product.group.title = row.title
      product.group.syncedAt = row.syncedAt
    }
  }
  return Array.from(products.values(), ({ group }) => group)
}

export function productScopeLabel(store: AuthorizedStore | undefined, scope: ProductScope): string {
  if (scope === 'STORE') return '全托管'
  if (store?.category !== 'half-managed' || store.type !== 'local') {
    return scope === 'GLOBAL' ? '全球其他地区（美国、欧区除外）' : regionLabels[scope]
  }
  const site = getSalesSite(store.salesSite)
  return site?.gateway === scope ? site.label : '站点待核验'
}

export function productScopes(store: AuthorizedStore, now = new Date()): { value: ProductScope; label: string; disabled: boolean; reason?: string }[] {
  if (store.category === 'full-managed') return []
  const productStatus = getProductInventoryStatus(store, now)
  const shopReason = !store.enabled ? '店铺已停用'
    : productStatus === 'missing' ? '未授权产品库存'
    : productStatus === 'expired' ? '产品库存授权已失效' : undefined
  const option = (value: ProductScope, label: string, expiresAt?: string) => {
    const reason = shopReason ?? (expiresAt && getRegionStatus(expiresAt, now) === 'expired' ? '授权已失效' : undefined)
    return reason ? { value, label, disabled: true, reason } : { value, label, disabled: false }
  }

  if (store.type === 'cross-border') {
    const regions = new Set(store.regions.map(authorization => authorization.region))
    return Array.from(regions, region => option(region, productScopeLabel(store, region)))
  }
  return store.regions.map(({ region, expiresAt }) =>
    option(region, productScopeLabel(store, region), expiresAt))
}

// 托管货品文档按 SKC 返回列表，ID 在服务端应做无损解析。以下为本地模拟此形状的响应。
interface CatalogVolume {
  len?: number | null
  width?: number | null
  height?: number | null
}

interface CatalogMeasurementUnits {
  dimensions?: 'cm' | 'mm'
  weight?: 'g'
}

interface CatalogSku {
  productSkuId: string
  extCode?: string
  virtualStock?: number | null
  productSkuSaleExtAttr?: { productSkuShippingMode?: number | null }
  productSkuWhExtAttr?: {
    productSkuVolume?: CatalogVolume | null
    productSkuWeight?: { value?: number | null } | null
    productSkuWmsVolume?: CatalogVolume | null
    productSkuWmsWeight?: { value?: number | null } | null
  }
  productSkuSpecList?: { parentSpecName?: string; specName: string }[]
}

interface CatalogItem {
  productId: string
  productSkcId: string
  extCode?: string
  productName: string
  mainImageUrl?: string | null
  leafCat?: { catName?: string | null } | null
  categories?: { leafCat?: { catName?: string | null } | null } | null
  skcSiteStatus?: number
  productSemiManaged?: { bindSites?: { siteId: number | string; siteName?: string | null }[] }
  productSkuSummaries: CatalogSku[]
}

function isNonnegativeNumber(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function readMeasurement(volume: CatalogVolume | null | undefined, weightValue: number | null | undefined,
  units: CatalogMeasurementUnits | undefined): ProductMeasurement | undefined {
  const dimensions = units?.dimensions && isNonnegativeNumber(volume?.len)
    && isNonnegativeNumber(volume?.width) && isNonnegativeNumber(volume?.height)
    ? { length: volume.len, width: volume.width, height: volume.height, unit: units.dimensions }
    : undefined
  const weight = units?.weight && isNonnegativeNumber(weightValue) ? { value: weightValue, unit: units.weight } : undefined
  return dimensions || weight ? { dimensions, weight } : undefined
}

export function readCatalogItem(shopId: string, scope: ProductScope, item: CatalogItem,
  units?: { seller?: CatalogMeasurementUnits; platform?: CatalogMeasurementUnits }): OnlineProduct[] {
  if (!item.productId || !item.productSkcId) return []
  const boundSites = Array.from(new Map((item.productSemiManaged?.bindSites ?? []).map(site => {
    const id = String(site.siteId)
    return [id, { id, name: site.siteName?.trim() || id }] as const
  })).values())
  const siteNames = boundSites.map(site => site.name).join('、')
  const categoryName = item.leafCat?.catName?.trim() || item.categories?.leafCat?.catName?.trim() || undefined
  return item.productSkuSummaries.filter(sku => sku.productSkuId).map(sku => {
    const measure = sku.productSkuWhExtAttr
    return {
      shopId, scope, source: 'SEMI', goodsId: item.productId, skcId: item.productSkcId, skcCode: item.extCode ?? '',
      skuId: sku.productSkuId, merchantSku: sku.extCode ?? '', title: item.productName, siteNames, boundSites,
      categoryName, imageUrl: item.mainImageUrl?.trim() || undefined,
      virtualStock: isNonnegativeNumber(sku.virtualStock) ? sku.virtualStock : undefined,
      shippingMode: sku.productSkuSaleExtAttr?.productSkuShippingMode ?? undefined,
      sellerMeasurement: readMeasurement(measure?.productSkuVolume, measure?.productSkuWeight?.value, units?.seller),
      platformMeasurement: readMeasurement(measure?.productSkuWmsVolume, measure?.productSkuWmsWeight?.value, units?.platform),
      specification: (sku.productSkuSpecList ?? []).map(spec => spec.parentSpecName
        ? `${spec.parentSpecName} ${spec.specName}` : spec.specName).join(' / '),
      status: item.skcSiteStatus == null ? '未返回' : `平台值 ${item.skcSiteStatus}`,
    }
  })
}

interface SupplierPriceResult {
  productSkuSupplierPriceList?: {
    productId: string
    productSkcId: string
    productSkuId: string
    supplierPrice?: number | string | null
    currencyType?: string | null
    siteSupplierPrices?: {
      siteId: number | string
      supplierPrice?: number | string | null
      priceReviewStatus?: number | null
    }[] | null
  }[] | null
}

function readSupplierPriceAmount(value?: number | string | null): string | undefined {
  if (typeof value === 'number') return isNonnegativeNumber(value) ? String(value) : undefined
  const amount = value?.trim()
  return amount && /^\d+(\.\d+)?$/.test(amount) ? amount : undefined
}

// 演示回包金额为可展示的十进制值，站点与 SKU 使用同一个回包币种。生产接入需先验证两项语义。
export function readSupplierPrices(product: OnlineProduct, shopId: string, result?: SupplierPriceResult) {
  const entry = product.source === 'SEMI' && product.shopId === shopId
    ? result?.productSkuSupplierPriceList?.find(price =>
      price.productSkuId === product.skuId && price.productId === product.goodsId && price.productSkcId === product.skcId)
    : undefined
  const currency = entry?.currencyType?.trim()
  if (!entry || !currency) return { skuSupplierPrice: undefined, supplierPrices: undefined }

  const amount = readSupplierPriceAmount(entry.supplierPrice)
  const skuSupplierPrice = amount === undefined ? undefined : { amount, currency }
  const supplierPrices: ProductSupplierPrice[] = []
  for (const sitePrice of entry.siteSupplierPrices ?? []) {
    const siteId = String(sitePrice.siteId).trim()
    const siteAmount = readSupplierPriceAmount(sitePrice.supplierPrice)
    if (siteId && siteAmount !== undefined) {
      supplierPrices.push({ siteId, amount: siteAmount, currency, priceReviewStatus: sitePrice.priceReviewStatus ?? undefined })
    }
  }
  return { skuSupplierPrice, supplierPrices: supplierPrices.length ? supplierPrices : undefined }
}

// Long 型 SKU ID 由服务端无损解析为字符串。线上版本详情可以缺少价格或缺少某个 SKU。
interface LocalGoods {
  goodsId: string
  goodsName: string
  goodsStatus?: string
  outGoodsSn?: string
  thumbUrl?: string | null
  skuInfoList?: {
    skuId: string
    skuSn?: string
    specList?: { parentSpecName?: string; specName: string }[]
    stock?: number
  }[]
}

interface LocalGoodsDetail {
  goodsId: string
  skuList?: {
    skuId: string
    images?: (string | null)[] | null
    price?: { retailPrice?: { amount?: string | null; currency?: string | null } | null } | null
  }[]
}

function readLocalImage(value?: string | null): string | undefined {
  const candidate = value?.trim()
  if (!candidate) return undefined
  try {
    const url = new URL(candidate)
    if (url.protocol === 'http:' || url.protocol === 'https:') return candidate
  } catch {
    // 无法解析的来源链接不影响商品和配对资料。
  }
  return undefined
}

export function readLocalGoods(shopId: string, site: SalesSite, item: LocalGoods, detail?: LocalGoodsDetail): OnlineProduct[] {
  if (!item.goodsId) return []
  const detailSkus = detail?.goodsId === item.goodsId ? detail.skuList : undefined
  const productThumbnail = readLocalImage(item.thumbUrl)
  return (item.skuInfoList ?? []).filter(sku => sku.skuId).map(sku => {
    const onlineSku = detailSkus?.find(entry => entry.skuId === sku.skuId)
    const price = onlineSku?.price?.retailPrice
    const amount = price?.amount?.trim()
    const currency = price?.currency?.trim()
    const variantImage = onlineSku?.images?.map(readLocalImage).find(Boolean)
    return {
      shopId, source: 'LOCAL', salesSite: site.code, scope: site.gateway, goodsId: item.goodsId,
      goodsCode: item.outGoodsSn ?? '', skuId: sku.skuId, merchantSku: sku.skuSn ?? '',
      title: item.goodsName, status: item.goodsStatus || '未返回', stock: sku.stock,
      imageUrl: variantImage ?? productThumbnail,
      retailPrice: amount && currency ? `${amount} ${currency}` : undefined,
      specification: (sku.specList ?? []).map(spec => [spec.parentSpecName, spec.specName].filter(Boolean).join(' ')).join(' / '),
    }
  })
}

const usLocalShop = 'DEMO-800003'
const canadaLocalShop = 'DEMO-800006'
const usSite = getSalesSite('US')!
const canadaSite = getSalesSite('CA')!
const localMugs: LocalGoods = {
  goodsId: '99030001001', goodsName: '双层玻璃杯', goodsStatus: 'ACTIVE', outGoodsSn: 'GLASS-DW',
  skuInfoList: [
    { skuId: '91010001001', skuSn: 'GLASS-250', specList: [{ parentSpecName: '容量', specName: '250 mL' }], stock: 0 },
    { skuId: '93030001002', skuSn: 'GLASS-350', specList: [{ parentSpecName: '容量', specName: '350 mL' }], stock: 26 },
  ],
}
const usMugDetail: LocalGoodsDetail = {
  goodsId: localMugs.goodsId, skuList: [
    { skuId: '91010001001', price: { retailPrice: { amount: '15.99', currency: 'USD' } } },
    { skuId: '93030001002', price: { retailPrice: { amount: '18.50', currency: 'USD' } } },
  ],
}

const homeShop = 'DEMO-800001'
const autoShop = 'DEMO-800007'
const europeShop = 'DEMO-800009'
const usSites = { bindSites: [{ siteId: 100, siteName: '美国' }] }
const globalSites = { bindSites: [{ siteId: 701, siteName: '日本' }, { siteId: 702, siteName: '加拿大' }] }
const largeGrayBoxSkuId = '91010001008'

// temu.goods.price.list.get 的独立模拟 result。一次按店铺授权读取货品 SKU 的供货价和各站点报价。
const demoSupplierPriceResults: Record<string, SupplierPriceResult> = {
  [homeShop]: { productSkuSupplierPriceList: [
    { productId: '90010001001', productSkcId: '92010001001', productSkuId: '91010001001',
      supplierPrice: '8.90', currencyType: 'USD', siteSupplierPrices: [{ siteId: 100, supplierPrice: '8.90' }] },
    { productId: '90010001001', productSkcId: '92010001001', productSkuId: largeGrayBoxSkuId,
      supplierPrice: '11.40', currencyType: 'USD', siteSupplierPrices: [{ siteId: 100, supplierPrice: '11.40' }] },
    { productId: '90010001001', productSkcId: '92010001008', productSkuId: '91010001002', supplierPrice: '8.90', currencyType: 'USD' },
    { productId: '90010001002', productSkcId: '92010001002', productSkuId: '91010001003',
      supplierPrice: '12.60', currencyType: 'USD', siteSupplierPrices: [{ siteId: 100, supplierPrice: '12.60' }] },
    { productId: '90010001004', productSkcId: '92010001004', productSkuId: '91010001005',
      currencyType: 'JPY', siteSupplierPrices: [{ siteId: 701, supplierPrice: '1680' }] },
  ] },
  [autoShop]: { productSkuSupplierPriceList: [
    { productId: '90070001001', productSkcId: '92070001001', productSkuId: '91070001001',
      supplierPrice: '36.50', currencyType: 'USD', siteSupplierPrices: [{ siteId: 100, supplierPrice: '36.50' }] },
  ] },
  [europeShop]: { productSkuSupplierPriceList: [
    { productId: '90990009001', productSkcId: '92990009001', productSkuId: '91990009001',
      supplierPrice: '8.10', currencyType: 'EUR', siteSupplierPrices: [
        { siteId: 105, supplierPrice: '7.90' }, { siteId: 157, supplierPrice: '8.40' },
      ] },
    { productId: '90990009001', productSkcId: '92990009001', productSkuId: '91990009002',
      currencyType: 'EUR', siteSupplierPrices: [{ siteId: 105, supplierPrice: '0.00' }, { siteId: 157, supplierPrice: null }] },
  ] },
}

function withDemoSupplierPrices(product: OnlineProduct) {
  return { ...product, ...readSupplierPrices(product, product.shopId, demoSupplierPriceResults[product.shopId]) }
}

function readDemoCatalogItem(shopId: string, scope: ProductScope, item: CatalogItem): OnlineProduct[] {
  // 虚构样例明确以厘米和克提供尺寸／重量。接入时由已核验的来源单位决定。
  const units = { dimensions: 'cm', weight: 'g' } as const
  return readCatalogItem(shopId, scope, item, { seller: units, platform: units })
}

type DemoMeasure = [length: number, width: number, height: number, grams: number]

function demoCatalogSku(virtualStock: number, shippingMode: number, seller?: DemoMeasure, platform?: DemoMeasure) {
  const toVolume = ([len, width, height]: DemoMeasure) => ({ len, width, height })
  return {
    virtualStock,
    productSkuSaleExtAttr: { productSkuShippingMode: shippingMode },
    productSkuWhExtAttr: {
      productSkuVolume: seller && toVolume(seller), productSkuWeight: seller && { value: seller[3] },
      productSkuWmsVolume: platform && toVolume(platform), productSkuWmsWeight: platform && { value: platform[3] },
    },
  } satisfies Partial<CatalogSku>
}

const homeBox: CatalogItem = {
  productId: '90010001001', productSkcId: '92010001001', extCode: 'HOME-BOX', productName: '可折叠布艺收纳箱',
  leafCat: { catName: '家用收纳箱' },
  skcSiteStatus: 1, productSemiManaged: usSites, productSkuSummaries: [
    { productSkuId: '91010001001', extCode: 'HOME-BOX-GY-24', ...demoCatalogSku(48, 1, [38, 26, 5, 560], [39, 26, 5.5, 585]),
      productSkuSpecList: [{ parentSpecName: '颜色', specName: '浅灰' }, { parentSpecName: '容量', specName: '24 L' }] },
    { productSkuId: largeGrayBoxSkuId, extCode: 'HOME-BOX-GY-36', ...demoCatalogSku(16, 1, [44, 32, 5, 720]),
      productSkuSpecList: [{ parentSpecName: '颜色', specName: '浅灰' }, { parentSpecName: '容量', specName: '36 L' }] },
  ],
}
const beigeBox: CatalogItem = {
  ...homeBox, productSkcId: '92010001008', extCode: 'HOME-BOX-BG', skcSiteStatus: undefined,
  productSkuSummaries: [
    { productSkuId: '91010001002', extCode: 'HOME-BOX-BG-24', ...demoCatalogSku(0, 1, [38, 26, 5, 560]),
      productSkuSpecList: [{ parentSpecName: '颜色', specName: '米白' }, { parentSpecName: '容量', specName: '24 L' }] },
  ],
}
const greenBox: CatalogItem = {
  ...homeBox, productSkcId: '92010001009', extCode: undefined, skcSiteStatus: 0,
  productSkuSummaries: [
    { productSkuId: '91010001007', extCode: 'HOME-BOX-GN-24', ...demoCatalogSku(12, 1, [38, 26, 5, 560]),
      productSkuSpecList: [{ parentSpecName: '颜色', specName: '橄榄绿' }, { parentSpecName: '容量', specName: '24 L' }] },
  ],
}
const rack: CatalogItem = {
  productId: '90010001002', productSkcId: '92010001002', extCode: 'HOME-RACK', productName: '台面双层置物架',
  leafCat: { catName: '厨房置物架' }, skcSiteStatus: 2, productSemiManaged: usSites,
  productSkuSummaries: [{ productSkuId: '91010001003', extCode: 'HOME-RACK-WH',
    ...demoCatalogSku(32, 2, [43, 24, 9, 1180], [44, 25, 9, 1240]), productSkuSpecList: [{ specName: '白色 / 两层' }] }],
}

const initialProducts: (OnlineProduct & { systemSku?: string })[] = [
  ...readDemoCatalogItem(homeShop, 'US', homeBox),
  ...readDemoCatalogItem(homeShop, 'US', beigeBox),
  ...readDemoCatalogItem(homeShop, 'US', rack),
  ...readDemoCatalogItem(homeShop, 'US', {
    productId: '90010001003', productSkcId: '92010001003', extCode: 'HOME-BASKET', productName: '金属手提收纳篮',
    leafCat: { catName: '家用收纳篮' }, productSemiManaged: usSites,
    productSkuSummaries: [{ productSkuId: '91010001004', extCode: 'HOME-BASKET-BK', productSkuSpecList: [{ specName: '黑色 / 中号' }] }],
  }),
  ...readDemoCatalogItem(homeShop, 'GLOBAL', {
    productId: '90010001004', productSkcId: '92010001004', extCode: 'HOME-LAMP', productName: '可调光便携台灯',
    leafCat: { catName: '台灯' }, skcSiteStatus: 1, productSemiManaged: globalSites,
    productSkuSummaries: [
      { productSkuId: '91010001005', extCode: 'HOME-LAMP-SAND', ...demoCatalogSku(21, 1, [32, 16, 16, 650]), productSkuSpecList: [{ specName: '砂岩白' }] },
      { productSkuId: '91010001006', extCode: 'HOME-LAMP-PINE', ...demoCatalogSku(9, 1, [32, 16, 16, 650]), productSkuSpecList: [{ specName: '松柏绿' }] },
    ],
  }),
  ...readDemoCatalogItem(autoShop, 'US', {
    productId: '90070001001', productSkcId: '92070001001', productName: '前轮毂轴承总成', skcSiteStatus: 1, productSemiManaged: usSites,
    leafCat: { catName: '轮毂轴承' }, productSkuSummaries: [
      { productSkuId: '91070001001', extCode: 'AUTO-WH-7781', ...demoCatalogSku(7, 2, [22, 20, 15, 3200], [22.5, 20, 15, 3270]),
        productSkuSpecList: [{ specName: '前轴 / 单件' }] },
    ],
  }),
  ...readDemoCatalogItem(autoShop, 'US', {
    productId: '90070001002', productSkcId: '92070001002', productName: '活性炭空调滤芯', skcSiteStatus: 1, productSemiManaged: usSites,
    leafCat: { catName: '空调滤清器' }, productSkuSummaries: [
      { productSkuId: '91070001002', extCode: 'AUTO-AF-0312', ...demoCatalogSku(84, 1, [27, 20, 4, 174]), productSkuSpecList: [{ specName: '单件装' }] },
    ],
  }),
  ...readDemoCatalogItem(autoShop, 'US', {
    productId: '90070001003', productSkcId: '92070001003', productName: '车载遮阳挡', skcSiteStatus: 0, productSemiManaged: usSites,
    leafCat: { catName: '汽车遮阳挡' }, productSkuSummaries: [
      { productSkuId: '91070001003', ...demoCatalogSku(0, 1, [34, 31, 4, 240]), productSkuSpecList: [{ specName: '银色 / 大号' }] },
    ],
  }),
  ...readLocalGoods(usLocalShop, usSite, localMugs, usMugDetail),
  ...readLocalGoods(canadaLocalShop, canadaSite, {
    goodsId: '99060001001', goodsName: '磨砂玻璃水瓶', goodsStatus: 'InActive', outGoodsSn: 'BOTTLE-FROST',
    skuInfoList: [{ skuId: '91010001001', specList: [{ specName: '500 mL' }] }],
  }),
  { shopId: 'DEMO-800011', scope: 'STORE', goodsId: '90011001001', skuId: '91010001001', merchantSku: 'HOME-BOX-GY-24', title: '可折叠布艺收纳箱', specification: '浅灰 / 24 L', status: 'active' },
  { shopId: 'DEMO-800011', scope: 'STORE', goodsId: '90011001002', skuId: '91011001002', merchantSku: 'KITCHEN-BTL-500', title: '不锈钢随行保温杯', specification: '海盐蓝 / 500 mL', status: 'active' },
]

const demoPairings = new Map([
  [getProductKey(homeShop, '91010001001'), 'DEMO-STORAGE-01'],
  [getProductKey(autoShop, '91070001001'), 'YY-WH-7781-US'],
  [getProductKey(autoShop, '91070001002'), 'YY-AF-0312-JP'],
])

const platformProducts: OnlineProduct[] = initialProducts
  .filter(product => product.shopId !== usLocalShop && !['91010001003', '91010001004'].includes(product.skuId))
platformProducts.push(...readLocalGoods(usLocalShop, usSite, {
  ...localMugs, skuInfoList: [...localMugs.skuInfoList!.map(sku => sku.skuSn === 'GLASS-350' ? { ...sku, stock: 19 } : sku),
    { skuId: '93030001003', skuSn: 'GLASS-450', specList: [{ parentSpecName: '容量', specName: '450 mL' }], stock: 8 }],
}, usMugDetail))
platformProducts.push(
  ...readDemoCatalogItem(homeShop, 'US', { ...rack, skcSiteStatus: 1 }),
  ...readDemoCatalogItem(homeShop, 'US', greenBox),
  ...readDemoCatalogItem(homeShop, 'GLOBAL', { ...homeBox, skcSiteStatus: 2, productSemiManaged: globalSites }),
  ...readDemoCatalogItem(europeShop, 'EU', {
    productId: '90990009001', productSkcId: '92990009001', extCode: 'DEMO-EU-FABRIC-BASKET', productName: '帆布收纳篮',
    leafCat: { catName: '家用收纳篮' }, skcSiteStatus: 1,
    productSemiManaged: { bindSites: [{ siteId: 105, siteName: '德国' }, { siteId: 157, siteName: '法国' }] },
    productSkuSummaries: [
      { productSkuId: '91990009001', extCode: 'DEMO-EU-BASKET-M', productSkuSaleExtAttr: { productSkuShippingMode: 1 },
        productSkuSpecList: [{ specName: '中号' }] },
      { productSkuId: '91990009002', extCode: 'DEMO-EU-BASKET-L', productSkuSaleExtAttr: { productSkuShippingMode: 1 },
        productSkuSpecList: [{ specName: '大号' }] },
    ],
  }),
)

const storageKey = 'youyou-oms:temu-online-products:v1'
const knownProducts = new Map([...platformProducts, ...initialProducts].map(product => [getProductKey(product.shopId, product.skuId, product.salesSite), product]))

function catalogDisplayFields(product: OnlineProduct) {
  const { imageUrl, categoryName, virtualStock, shippingMode, sellerMeasurement, platformMeasurement, skuSupplierPrice, supplierPrices } = product
  return { imageUrl, categoryName, virtualStock, shippingMode, sellerMeasurement, platformMeasurement, skuSupplierPrice, supplierPrices }
}

function isLocalSku(sku: string): boolean {
  return localProducts.some(product => product.systemSku === sku)
}

const productScopesForStorage = ['US', 'EU', 'GLOBAL', 'STORE']

function isBoundSiteList(value: unknown): value is BoundSite[] {
  return Array.isArray(value) && value.every(site => site && typeof site === 'object'
    && typeof site.id === 'string' && !!site.id && typeof site.name === 'string')
}

function isStoredSource(source: unknown): source is SemiProductSource {
  if (!source || typeof source !== 'object' || !('scope' in source) || !('siteNames' in source) || !('status' in source)) return false
  return typeof source.scope === 'string' && productScopesForStorage.includes(source.scope)
    && typeof source.siteNames === 'string' && typeof source.status === 'string'
    && (!('boundSites' in source) || isBoundSiteList(source.boundSites))
}

function parseStoredRows(value: unknown): ProductRow[] | undefined {
  if (!Array.isArray(value)) return undefined
  const rows = new Map<string, ProductRow>()
  for (const product of value) {
    if (!product || typeof product !== 'object') return undefined
    const { shopId, skuId, merchantSku, goodsId, title, specification, status, scope, syncedAt, systemSku } = product
    if (typeof shopId !== 'string' || typeof skuId !== 'string' || typeof merchantSku !== 'string'
      || typeof goodsId !== 'string' || !goodsId || typeof title !== 'string' || !title || typeof specification !== 'string'
      || typeof status !== 'string' || !productScopesForStorage.includes(scope)
      || typeof syncedAt !== 'string' || !Number.isFinite(Date.parse(syncedAt))) return undefined
    const key = getProductKey(shopId, skuId, product.salesSite)
    const known = knownProducts.get(key)
    if (!known || rows.has(key)) return undefined
    // 旧浏览器样例使用相同虚构 ID。只迁移该组既知样例的配对，跨境站点状态按新样例重新展示。
    const isLegacyDemo = known.skcId && !product.skcId && known.goodsId === goodsId
      && (status === 'active' || status === 'inactive')
    // 初版收纳箱样例没有分别表达两种颜色的 SKC，替换这两项虚构归属，保留用户在浏览器操作的配对与时间。
    const isOldBoxGroup = shopId === homeShop && goodsId === homeBox.productId && product.skcId === homeBox.productSkcId
      && (skuId === '91010001002' || skuId === '91010001007')
    const { supplyPrice: _legacySupplyPrice, ...storedProduct } = product
    const upgraded: OnlineProduct = isLegacyDemo || isOldBoxGroup ? known : storedProduct
    const sources = known.source === 'SEMI' && Array.isArray(upgraded.sources) ? upgraded.sources.filter(isStoredSource) : undefined
    rows.set(key, {
      ...(known.source === 'SEMI' ? catalogDisplayFields(known) : {}),
      ...withDemoSupplierPrices({ ...upgraded, source: known.source }), key, shopId, skuId, syncedAt, sources,
      boundSites: known.source === 'SEMI' && isBoundSiteList(upgraded.boundSites) ? upgraded.boundSites : undefined,
      systemSku: typeof systemSku === 'string' && isLocalSku(systemSku) ? systemSku : undefined,
    })
  }
  for (const product of initialProducts) {
    const key = getProductKey(product.shopId, product.skuId, product.salesSite)
    if (rows.has(key)) continue
    if (product.source !== 'LOCAL' && product.skuId !== largeGrayBoxSkuId) return undefined
    rows.set(key, { ...withDemoSupplierPrices(product), key, syncedAt: '2026-12-08T02:00:00.000Z' })
  }
  return [...rows.values()]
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
    ...withDemoSupplierPrices(product),
    key: getProductKey(product.shopId, product.skuId, product.salesSite),
    syncedAt: '2026-11-25T06:30:00.000Z',
    systemSku: demoPairings.get(getProductKey(product.shopId, product.skuId, product.salesSite)),
  }))
}

export const productRows = ref<ProductRow[]>(loadRows())
export const lastProductSync = ref<(SyncResult & { shopId: string; scope: ProductScope })>()
const lastCompleteSyncByScope = new Map<string, string>()

function saveRows(rows: ProductRow[]) {
  productRows.value = rows
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify(rows))
  } catch {
    // 当前页面会话内修改依然生效。
  }
}

export function synchronizeProducts(shopId: string, scope: ProductScope): SyncResult | Failure {
  const store = authorizedStores.value.find(candidate => candidate.id === shopId)
  if (!store) return { ok: false, message: '店铺未找到，请重新选择店铺' }
  if (store.category === 'full-managed') return { ok: false, message: fullManagedUnavailableMessage }
  if (!store.enabled) return { ok: false, message: '店铺已停用，请先在 Temu 店铺授权中启用' }
  const now = new Date()
  const selection = productScopes(store, now).find(candidate => candidate.value === scope)
  if (!selection) return { ok: false, message: '该店铺未配置此同步范围，请重新选择' }
  if (selection.disabled) return { ok: false, message: `${selection.reason}，请先更新店铺授权` }

  const result: SyncResult = {
    ok: true, status: 'completed', added: 0, updated: 0, unchanged: 0, rejected: [], syncedAt: now.toISOString(),
  }
  const rows = new Map(productRows.value.map(product => [product.key, product]))
  for (const catalogProduct of platformProducts) {
    if (catalogProduct.shopId !== shopId || catalogProduct.scope !== scope) continue
    if (catalogProduct.source === 'LOCAL' && (store.type !== 'local' || catalogProduct.salesSite !== store.salesSite)) continue
    if (!catalogProduct.skuId.trim() || !catalogProduct.goodsId.trim()
      || (catalogProduct.source === 'SEMI' && !catalogProduct.skcId?.trim())) {
      result.rejected.push(`平台 SKU ${catalogProduct.skuId || '缺失'}的商品身份不完整，请核对平台记录`)
      continue
    }
    const product = withDemoSupplierPrices(catalogProduct)
    const key = getProductKey(product.shopId, product.skuId, product.salesSite)
    const previous = rows.get(key)
    if (previous && product.source === 'LOCAL' && previous.goodsId !== product.goodsId) {
      result.rejected.push(`本土 SKU ${product.skuId} 的商品 ID 归属冲突，请核对平台记录`)
      continue
    }
    if (previous && product.skcId && (previous.goodsId !== product.goodsId || previous.skcId !== product.skcId)) {
      result.rejected.push(`货品 SKU ${product.skuId} 的 SPU 或 SKC 归属冲突，请核对平台记录`)
      continue
    }
    const source = product.source === 'SEMI' ? currentSemiSource(product) : undefined
    const previousSources = previous ? getSemiSources(previous) : []
    const previousSource = previousSources.find(candidate => candidate.scope === scope)
    const scopeChanged = source ? !previousSource || !sameSemiSource(previousSource, source)
      : previous?.scope !== product.scope || previous?.status !== product.status
    if (!previous) result.added += 1
    else if (previous.goodsId !== product.goodsId || previous.merchantSku !== product.merchantSku || scopeChanged
      || previous.skcId !== product.skcId || previous.skcCode !== product.skcCode
      || previous.goodsCode !== product.goodsCode || previous.stock !== product.stock || previous.retailPrice !== product.retailPrice
      || previous.title !== product.title || previous.specification !== product.specification
      || JSON.stringify(catalogDisplayFields(previous)) !== JSON.stringify(catalogDisplayFields(product))) result.updated += 1
    else result.unchanged += 1
    const next: ProductRow = { ...product, key, systemSku: previous?.systemSku, syncedAt: result.syncedAt }
    if (source) {
      next.sources = previousSource
        ? previousSources.map(candidate => candidate.scope === scope ? source : candidate)
        : [...previousSources, source]
    }
    rows.set(key, next)
  }
  const scopeKey = JSON.stringify([shopId, scope])
  if (result.rejected.length) {
    result.status = result.added + result.updated + result.unchanged > 0 ? 'partial' : 'failed'
  } else {
    lastCompleteSyncByScope.set(scopeKey, result.syncedAt)
  }
  if (result.status !== 'failed') saveRows([...rows.values()])
  result.lastCompleteAt = lastCompleteSyncByScope.get(scopeKey)
  lastProductSync.value = { ...result, shopId, scope }
  return result
}

interface ProductPairingChange {
  key: string
  expectedSku: string | undefined
  nextSku: string | undefined
}

function applyProductPairings(changes: readonly ProductPairingChange[], batch: boolean): { ok: true } | Failure {
  if (!changes.length) return { ok: false, message: '请选择要配对的商品和对应的系统 SKU' }
  const rows = new Map(productRows.value.map(product => [product.key, product]))
  const updates = new Map<string, string | undefined>()
  let changed = false
  for (const { key, expectedSku, nextSku } of changes) {
    const current = rows.get(key)
    if (!current) return { ok: false, message: '商品未找到，请刷新列表后重试' }
    const prefix = batch ? `SKU ${current.skuId}：` : ''
    if (updates.has(key)) return { ok: false, message: `${prefix}同一货品有多条配对设置，请核对后重试` }
    if (current.scope === 'STORE' || authorizedStores.value.some(store => store.id === current.shopId && store.category === 'full-managed')) {
      return { ok: false, message: `${prefix}${fullManagedUnavailableMessage}` }
    }
    if (current.systemSku !== expectedSku) return { ok: false, message: `${prefix}配对关系已变更，请重新打开商品后操作` }
    if ((batch || nextSku !== undefined) && (nextSku === undefined || !isLocalSku(nextSku))) {
      return { ok: false, message: `${prefix}系统 SKU 不可用，请重新选择` }
    }
    updates.set(key, nextSku)
    if (current.systemSku !== nextSku) changed = true
  }
  if (changed) saveRows(productRows.value.map(product => updates.has(product.key) ? { ...product, systemSku: updates.get(product.key) } : product))
  return { ok: true }
}

export function setProductPairing(key: string, expectedSku: string | undefined, nextSku: string | undefined): { ok: true } | Failure {
  return applyProductPairings([{ key, expectedSku, nextSku }], false)
}

export function setProductPairings(changes: readonly (ProductPairingChange & { nextSku: string })[]): { ok: true } | Failure {
  return applyProductPairings(changes, true)
}
