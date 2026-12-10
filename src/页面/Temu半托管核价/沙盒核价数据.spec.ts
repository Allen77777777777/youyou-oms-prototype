import { describe, expect, it } from 'vitest'
import { 关联核价商品资料, 创建沙盒核价单, 格式化核价金额, 核价操作限制, 核价状态标签, 模拟提交核价, 解析核价金额 } from './沙盒核价数据'

describe('Temu 半托管沙盒核价', () => {
  const 提交时间 = '2026-12-09T14:35:00+08:00'

  it('按两位小数精确解析金额，并拒绝无效报价', () => {
    expect(解析核价金额(' 19.99 ', 'USD')).toBe(1999)
    expect(解析核价金额('5.7', 'EUR')).toBe(570)
    expect(格式化核价金额(1999, 'USD')).toBe('USD 19.99')
    expect(格式化核价金额(null, 'EUR')).toBe('—')
    for (const value of ['', '0', '-1', '1.234', '1e3', '1,23', '90071992547409.92']) {
      expect(解析核价金额(value, 'USD')).toBeNull()
    }
  })

  it('同意建议价后进入价格同步中，并阻断重复提交', () => {
    const [order] = 创建沙盒核价单()
    if (!order) throw new Error('缺少待确认样例')
    const result = 模拟提交核价({ ...order, suggestedCurrency: 'CAD' }, { type: 'confirm' }, 提交时间)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)

    expect(result.order).toMatchObject({ status: 5, updatedAt: 提交时间, originalCurrency: 'USD', suggestedCurrency: 'CAD' })
    expect(核价状态标签[order.status]).toBe('待供应商确认')
    expect(模拟提交核价(result.order, { type: 'confirm' }, 提交时间).ok).toBe(false)
  })

  it('用现有店铺的货品 SKU 关联同一 SPU 下的多个 SKC', () => {
    const [order] = 创建沙盒核价单()
    if (!order) throw new Error('缺少待确认样例')
    expect(order).toMatchObject({
      shopId: 'DEMO-800001', productId: '90010001001', productName: '可折叠布艺收纳箱',
      siteIds: [100], siteNameList: ['美国'],
    })
    expect(order.catalogProduct?.source).toBe('SEMI')
    expect(order.skuLines.map(({ catalogProduct, ...line }) => line)).toEqual([
      { goodsSkuId: '91010001001', platformSku: 'HOME-BOX-GY-24', systemSku: 'DEMO-STORAGE-01', skcId: '92010001001', skcCode: 'HOME-BOX', specification: '颜色 浅灰 / 容量 24 L' },
      { goodsSkuId: '91010001008', platformSku: 'HOME-BOX-GY-36', systemSku: undefined, skcId: '92010001001', skcCode: 'HOME-BOX', specification: '颜色 浅灰 / 容量 36 L' },
      { goodsSkuId: '91010001002', platformSku: 'HOME-BOX-BG-24', systemSku: undefined, skcId: '92010001008', skcCode: 'HOME-BOX-BG', specification: '颜色 米白 / 容量 24 L' },
    ])

    const withoutSameStore = 关联核价商品资料([{ ...order, shopId: 'DEMO-OTHER' }])[0]
    expect(withoutSameStore?.productId).toBeUndefined()
    expect(withoutSameStore?.skuLines[0]).toEqual({ goodsSkuId: '91010001001' })
  })

  it('重新报价须覆盖同一核价单的每个货品 SKU，等待平台回传新单头报价', () => {
    const orders = 创建沙盒核价单()
    const [order] = orders
    if (!order) throw new Error('缺少待确认样例')
    const [first, second, third] = order.skuLines
    const sameSkuOtherSite = orders.find(record => record.orderId === '900000001206')
    if (!first || !second || !third || !sameSkuOtherSite) throw new Error('缺少多 SKU 或跨站点样例')
    expect(sameSkuOtherSite.skuLines[0]?.goodsSkuId).toBe(first.goodsSkuId)
    expect(核价操作限制(sameSkuOtherSite, 'requote')).toBe('该核价单当前不可重新报价。')
    expect(模拟提交核价(order, {
      type: 'requote',
      prices: [{ goodsSkuId: first.goodsSkuId, amountMinor: 1255 }],
      reason: '需覆盖包装成本',
    }, 提交时间).ok).toBe(false)

    const prices = [
      { goodsSkuId: third.goodsSkuId, amountMinor: 1385 },
      { goodsSkuId: second.goodsSkuId, amountMinor: 1505 },
      { goodsSkuId: first.goodsSkuId, amountMinor: 1255 },
    ]
    expect(模拟提交核价(order, {
      type: 'requote',
      prices,
      reason: '   ',
    }, 提交时间)).toEqual({ ok: false, message: '请填写重新报价原因。' })

    const result = 模拟提交核价(order, {
      type: 'requote',
      prices,
      reason: '需覆盖包装成本',
    }, 提交时间)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)

    expect(result.order).toMatchObject({
      status: 0,
      canBargain: false,
      originalAmountMinor: 1299,
      suggestedAmountMinor: null,
      suggestedCurrency: null,
    })
    expect(result.order.skuLines).toEqual(order.skuLines)
    expect(order.suggestedAmountMinor).toBe(1149)
    expect(sameSkuOtherSite.originalAmountMinor).toBe(1190)
  })
})
