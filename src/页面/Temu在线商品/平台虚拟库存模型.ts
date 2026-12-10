import { shallowRef } from 'vue'
import { productRows, type ProductRow } from './在线商品模型'

export interface PlatformWarehouseStock {
  warehouseId: string
  warehouseName: string
  quantity: number | null
}

interface DemoInventoryLine {
  shopId: string
  productSkcId: string
  productSkuId: string
  warehouseId: string
  skuStockQuantity: number | null
}

// 发货仓 ID 及虚拟库存为独立样例，关联的是店铺和货品 SKU。
const demoWarehouseNames = new Map([
  ['DEMO-VSTOCK-US-01', '美西发货仓'],
  ['DEMO-VSTOCK-US-02', '美国东部发货仓'],
  ['DEMO-VSTOCK-EU-01', '欧洲发货仓 A'],
  ['DEMO-VSTOCK-EU-02', '欧洲发货仓 B'],
])

const demoInventory: readonly DemoInventoryLine[] = [
  { shopId: 'DEMO-800001', productSkcId: '92010001001', productSkuId: '91010001001', warehouseId: 'DEMO-VSTOCK-US-01', skuStockQuantity: 48 },
  { shopId: 'DEMO-800001', productSkcId: '92010001001', productSkuId: '91010001008', warehouseId: 'DEMO-VSTOCK-US-01', skuStockQuantity: 16 },
  { shopId: 'DEMO-800001', productSkcId: '92010001008', productSkuId: '91010001002', warehouseId: 'DEMO-VSTOCK-US-01', skuStockQuantity: 0 },
  { shopId: 'DEMO-800007', productSkcId: '92070001002', productSkuId: '91070001002', warehouseId: 'DEMO-VSTOCK-US-02', skuStockQuantity: 84 },
  { shopId: 'DEMO-800009', productSkcId: '92990009001', productSkuId: '91990009001', warehouseId: 'DEMO-VSTOCK-EU-01', skuStockQuantity: 18 },
  { shopId: 'DEMO-800009', productSkcId: '92990009001', productSkuId: '91990009001', warehouseId: 'DEMO-VSTOCK-EU-02', skuStockQuantity: 7 },
  { shopId: 'DEMO-800009', productSkcId: '92990009001', productSkuId: '91990009002', warehouseId: 'DEMO-VSTOCK-EU-01', skuStockQuantity: null },
]

const storageKey = 'youyou-oms:temu-virtual-warehouse-stock:v1'
const inventoryKey = (line: DemoInventoryLine) => JSON.stringify([line.shopId, line.productSkuId, line.warehouseId])
const editableKeys = new Set(demoInventory.filter(line => line.skuStockQuantity !== null).map(inventoryKey))
const isQuantity = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

function readStoredQuantities(): Map<string, number> | undefined {
  try {
    const storage = globalThis.localStorage
    if (!storage) return undefined
    const raw = storage.getItem(storageKey)
    const parsed: unknown = raw === null ? {} : JSON.parse(raw)
    const quantities = new Map<string, number>()
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return quantities
    for (const [key, value] of Object.entries(parsed)) {
      if (editableKeys.has(key) && isQuantity(value)) quantities.set(key, value)
    }
    return quantities
  } catch {
    return undefined
  }
}

const warehouseQuantities = shallowRef(readStoredQuantities() ?? new Map<string, number>())
let storageUnavailable = false

function inventoryLines(row: ProductRow) {
  if (row.source !== 'SEMI' || row.shippingMode !== 1) return []
  return demoInventory.filter(line =>
    line.shopId === row.shopId && line.productSkcId === row.skcId && line.productSkuId === row.skuId)
}

export function getSkuWarehouseInventory(row: ProductRow): PlatformWarehouseStock[] {
  return inventoryLines(row).map(line => ({
    warehouseId: line.warehouseId,
    warehouseName: demoWarehouseNames.get(line.warehouseId) ?? line.warehouseId,
    quantity: warehouseQuantities.value.get(inventoryKey(line)) ?? line.skuStockQuantity,
  }))
}

export function setSkuWarehouseQuantity(
  row: ProductRow, warehouseId: string, expectedQuantity: number, nextQuantity: number,
): { ok: true } | { ok: false; message: string } {
  if (!isQuantity(nextQuantity)) return { ok: false, message: '请输入 0 或正整数库存数量。' }
  const current = productRows.value.find(candidate => candidate.key === row.key && candidate.shopId === row.shopId
    && candidate.skuId === row.skuId && candidate.skcId === row.skcId)
  if (!current) return { ok: false, message: '货品资料已变化，请刷新商品后重试。' }
  if (current.source !== 'SEMI' || current.shippingMode !== 1) {
    return { ok: false, message: '当前货品没有可调整的卖家自发货库存。' }
  }
  const warehouse = inventoryLines(current).find(line => line.warehouseId === warehouseId)
  if (!warehouse) return { ok: false, message: '请重新选择当前货品的发货仓。' }
  if (warehouse.skuStockQuantity === null) return { ok: false, message: '当前仓库库存未返回，请查询库存后再调整。' }

  const stored = storageUnavailable ? undefined : readStoredQuantities()
  if (stored) warehouseQuantities.value = stored
  const key = inventoryKey(warehouse)
  const quantity = warehouseQuantities.value.get(key) ?? warehouse.skuStockQuantity
  if (quantity !== expectedQuantity) return { ok: false, message: '当前库存已变化，请重新核对后再调整。' }
  if (quantity === nextQuantity) return { ok: true }

  const quantities = new Map(warehouseQuantities.value)
  quantities.set(key, nextQuantity)
  if (!storageUnavailable) {
    try {
      globalThis.localStorage?.setItem(storageKey, JSON.stringify(Object.fromEntries(quantities)))
    } catch {
      storageUnavailable = true
    }
  }
  warehouseQuantities.value = quantities
  return { ok: true }
}
