import { beforeEach, describe, expect, it } from 'vitest'
import {
  CK1_RETURN_ADDRESS, GOODCANG_RETURN_ADDRESS, WINIT_RETURN_ADDRESS, createReturnAddressMappings, formatReturnWarehouseAddress,
  resolveReturnWarehouse, returnAddressMappings, returnWarehouseTargets, saveReturnAddressMapping,
} from './模型'

const scope = { shopId: 'shop-us', site: 'EBAY_US' }

beforeEach(() => { returnAddressMappings.value = createReturnAddressMappings() })

describe('退货地址匹配和配置', () => {
  it('分别定位三个示例仓账号和仓点，保留真实的演示身份键', () => {
    expect(resolveReturnWarehouse({ ...scope, address: GOODCANG_RETURN_ADDRESS })).toMatchObject({ kind: 'matched', target: { provider: '谷仓', accountId: 'DEMO-CF-ACCOUNT-GC', warehouseId: 'DEMO-CF-WAREHOUSE-GC' } })
    expect(resolveReturnWarehouse({ ...scope, address: WINIT_RETURN_ADDRESS })).toMatchObject({ kind: 'matched', target: { provider: '万邑通', warehouseId: 'DEMO-CF-WAREHOUSE-WYT' } })
    expect(resolveReturnWarehouse({ ...scope, address: CK1_RETURN_ADDRESS })).toMatchObject({ kind: 'matched', target: { provider: '出口易', warehouseId: 'DEMO-WAREHOUSE-5-2' } })
    expect(returnWarehouseTargets.value.filter(row => row.warehouseId === 'DEMO-WAREHOUSE-5-2').map(row => row.accountId)).toEqual(['DEMO-ACCOUNT-5-1', 'DEMO-ACCOUNT-5-2'])
  })

  it('仅在同店同站匹配，规范化空格大小写但保留万邑通退货识别后缀', () => {
    const text = formatReturnWarehouseAddress(WINIT_RETURN_ADDRESS).toLowerCase().replace(/, /gu, '  ')
    expect(resolveReturnWarehouse({ ...scope, address: text })).toMatchObject({ kind: 'matched' })
    expect(resolveReturnWarehouse({ ...scope, address: { ...WINIT_RETURN_ADDRESS, addressLine2: '#DEMO-WYT-02' } })).toMatchObject({ kind: 'blocked', code: 'unmatched' })
    expect(resolveReturnWarehouse({ ...scope, shopId: 'demo-parts-us', address: WINIT_RETURN_ADDRESS })).toMatchObject({ kind: 'blocked', code: 'unmatched' })
    expect(resolveReturnWarehouse({ ...scope, site: 'EBAY_GB', address: WINIT_RETURN_ADDRESS })).toMatchObject({ kind: 'blocked', code: 'unmatched' })
  })

  it('同店同站禁止同时启用冲突配置，停用立即生效并记录版本', () => {
    const [goodcang, winit] = returnAddressMappings.value
    const actor = { name: '演示配置人员' }
    expect(saveReturnAddressMapping({ ...goodcang!, targetKey: winit!.targetKey }, actor)).toMatchObject({ ok: false })
    expect(saveReturnAddressMapping({ ...goodcang!, enabled: false }, actor, goodcang)).toMatchObject({ ok: true, mapping: { version: 2, updatedBy: actor.name } })
    expect(resolveReturnWarehouse({ ...scope, address: GOODCANG_RETURN_ADDRESS })).toMatchObject({ kind: 'blocked', reason: '退货地址映射已停用' })
    expect(saveReturnAddressMapping(goodcang!, actor, goodcang)).toMatchObject({ ok: false, error: '配置已更新，请重新打开后保存' })
  })

  it('已知地址 ID 与本次地址冲突时不回退到另一个仓账号', () => {
    const [goodcang] = returnAddressMappings.value
    expect(saveReturnAddressMapping({ ...goodcang!, address: { ...GOODCANG_RETURN_ADDRESS, addressId: 'DEMO-STABLE-ADDRESS' } }, { name: '演示配置人员' }, goodcang)).toMatchObject({ ok: true })
    expect(resolveReturnWarehouse({ ...scope, address: { addressId: 'DEMO-STABLE-ADDRESS' } })).toMatchObject({ kind: 'matched', target: { provider: '谷仓' } })
    expect(resolveReturnWarehouse({ ...scope, address: { ...WINIT_RETURN_ADDRESS, addressId: 'DEMO-STABLE-ADDRESS' } })).toMatchObject({ kind: 'blocked', code: 'ambiguous' })
  })
})
