// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const homeShop = 'DEMO-800001'
const europeanShop = 'DEMO-800009'
const westWarehouse = 'DEMO-VSTOCK-US-01'
const europeanWarehouse = 'DEMO-VSTOCK-EU-01'
const storageKey = 'youyou-oms:temu-virtual-warehouse-stock:v1'

vi.mock('../手工订单/模型', () => ({
  手工商品资料: [{ systemSku: 'DEMO-STORAGE-01', systemItemName: '折叠收纳箱' }],
}))

beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
})

async function loadModels() {
  const products = await import('./在线商品模型')
  const inventory = await import('./平台虚拟库存模型')
  return {
    ...products,
    ...inventory,
    getSemiRow: (shopId: string, skuId: string) => products.productRows.value.find(row =>
      row.source === 'SEMI' && row.shopId === shopId && row.skuId === skuId)!,
  }
}

describe('Temu 跨境半托管发货仓虚拟库存', () => {
  it('覆盖一个货品仓库数量并保留 0，商品快照、配对和相邻货品库存继续独立', async () => {
    const model = await loadModels()
    const target = model.getSemiRow(homeShop, '91010001001')
    const sibling = model.getSemiRow(homeShop, '91010001008')
    const zero = model.getSemiRow(homeShop, '91010001002')
    const snapshot = { virtualStock: target.virtualStock, systemSku: target.systemSku }

    expect(model.getSkuWarehouseInventory(target)).toMatchObject([{ warehouseId: westWarehouse, quantity: 48 }])
    expect(model.getSkuWarehouseInventory(zero)).toMatchObject([{ warehouseId: westWarehouse, quantity: 0 }])
    expect(model.setSkuWarehouseQuantity(target, westWarehouse, 48, 0)).toEqual({ ok: true })
    expect(model.getSkuWarehouseInventory(target)).toMatchObject([{ warehouseId: westWarehouse, quantity: 0 }])
    expect(model.getSkuWarehouseInventory(sibling)).toMatchObject([{ warehouseId: westWarehouse, quantity: 16 }])
    expect(model.getSemiRow(homeShop, target.skuId)).toMatchObject(snapshot)

    const local = model.productRows.value.find(row => row.source === 'LOCAL' && row.skuId === target.skuId)!
    expect(model.getSkuWarehouseInventory(local)).toEqual([])
    expect(model.setSkuWarehouseQuantity(local, westWarehouse, 48, 1)).toMatchObject({ ok: false })
    expect(model.getSkuWarehouseInventory({ ...target, shopId: local.shopId })).toEqual([])
  })

  it('拒绝无效数量、非本货品发货仓、过期数量及已变更为合作仓管发的货品', async () => {
    const model = await loadModels()
    const target = model.getSemiRow(homeShop, '91010001001')
    for (const quantity of [-1, 1.25, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(model.setSkuWarehouseQuantity(target, westWarehouse, 48, quantity)).toMatchObject({ ok: false })
    }
    expect(model.setSkuWarehouseQuantity(target, europeanWarehouse, 48, 1)).toMatchObject({ ok: false })

    const key = JSON.stringify([homeShop, target.skuId, westWarehouse])
    localStorage.setItem(storageKey, JSON.stringify({ [key]: 40 }))
    expect(model.setSkuWarehouseQuantity(target, westWarehouse, 48, 12)).toEqual({
      ok: false, message: '当前库存已变化，请重新核对后再调整。',
    })
    expect(model.getSkuWarehouseInventory(target)).toMatchObject([{ quantity: 40 }])

    model.productRows.value = model.productRows.value.map(row => row.key === target.key ? { ...row, shippingMode: 2 } : row)
    expect(model.getSkuWarehouseInventory(model.getSemiRow(homeShop, target.skuId))).toEqual([])
    expect(model.setSkuWarehouseQuantity(target, westWarehouse, 40, 12)).toMatchObject({ ok: false })
  })

  it('同个货品的仓库数量独立保存，商品重同步不清空库存，缺失数量保持只读', async () => {
    const model = await loadModels()
    expect(model.synchronizeProducts(europeanShop, 'EU')).toMatchObject({ ok: true, added: 2 })
    const target = model.getSemiRow(europeanShop, '91990009001')
    const unknown = model.getSemiRow(europeanShop, '91990009002')
    expect(model.getSkuWarehouseInventory(target)).toMatchObject([
      { warehouseId: europeanWarehouse, quantity: 18 }, { warehouseId: 'DEMO-VSTOCK-EU-02', quantity: 7 },
    ])
    expect(model.getSkuWarehouseInventory(unknown)).toMatchObject([{ warehouseId: europeanWarehouse, quantity: null }])
    expect(model.setSkuWarehouseQuantity(unknown, europeanWarehouse, 0, 12)).toMatchObject({ ok: false })
    expect(model.setSkuWarehouseQuantity(target, europeanWarehouse, 18, 12)).toEqual({ ok: true })
    expect(model.synchronizeProducts(europeanShop, 'EU')).toMatchObject({ ok: true, added: 0 })

    vi.resetModules()
    const reloaded = await loadModels()
    const afterSync = reloaded.getSemiRow(europeanShop, target.skuId)
    expect(reloaded.getSkuWarehouseInventory(afterSync)).toMatchObject([{ quantity: 12 }, { quantity: 7 }])
  })
})
