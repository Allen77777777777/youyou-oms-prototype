// @vitest-environment node
import { createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { createGateway, type ReviewOrder, type Shop } from './网关.mts'

const shop: Shop = {
  id: '9223372036854775805', name: '测试店铺', appKey: 'fixture-app', appSecret: 'fixture-secret',
  accessToken: 'fixture-token', allowWrites: true, requotePriceUnit: 'major', requoteReasonType: 2,
}

const order: ReviewOrder = {
  orderId: '9223372036854775807', shopId: shop.id, shopName: shop.name, status: 1, canBargain: true,
  originalAmountMinor: 1250, originalCurrency: 'USD', suggestedAmountMinor: 1100, suggestedCurrency: 'USD',
  siteIds: [100], siteNameList: ['美国'], skuLines: [{ goodsSkuId: '9223372036854775806' }], version: 'version', updatedAt: '',
}

const authType = 'bg.open.accesstoken.info.get.global'
const queryType = 'bg.semi.price.review.page.query.order'
const confirmType = 'bg.semi.price.review.confirm.order'
const requoteType = 'bg.semi.price.review.reject.order'

function permissionReply(scopeList = [queryType, confirmType, requoteType], mallId = shop.id) {
  return `{"success":true,"result":{"mallId":${mallId},"expiredTime":4102444800,"apiScopeList":${JSON.stringify(scopeList)}}}`
}

function mockFetchWithPermissions(authReply: string, ...responses: string[]) {
  return vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
    if (JSON.parse(String(init?.body)).type === authType) return new Response(authReply)
    const response = responses.shift()
    if (!response) throw new Error('测试请求次数超出预期')
    return new Response(response)
  })
}

function mockFetch(...responses: string[]) {
  return mockFetchWithPermissions(permissionReply(), ...responses)
}

function businessCalls(fetcher: ReturnType<typeof mockFetch>) {
  return fetcher.mock.calls.filter(([, init]) => JSON.parse(String(init?.body)).type !== authType)
}

afterEach(() => vi.useRealTimers())

it('分页读取 PA 网关并无损保存 int64、币种和源报价', async () => {
  const fetcher = mockFetch(
    '{"success":true,"result":{"total":2,"reviewSamplePriceList":[{"orderId":9223372036854775807,"orderStatus":1,"productSkuIdList":[9223372036854775806],"supplyPrice":1250,"priceCurrency":"USD","suggestSupplyPrice":1100,"suggestPriceCurrency":"USD","canBargain":true,"siteIds":[100],"siteNameList":["美国"]}]}}',
    '{"success":true,"result":{"total":2,"reviewSamplePriceList":[{"orderId":42,"orderStatus":0,"supplyPrice":1500,"priceCurrency":"ZZZ"}]}}',
  )
  const result = await createGateway(fetcher).list(shop)
  expect(result.complete).toBe(true)
  expect(result.orders[0]).toMatchObject({
    orderId: order.orderId, skuLines: order.skuLines, originalAmountMinor: 1250, originalCurrency: 'USD',
    suggestedAmountMinor: 1100, status: 1, canBargain: true, siteIds: [100],
  })
  expect(result.orders[1]).toMatchObject({ orderId: '42', status: 0, originalAmountMinor: null, originalCurrency: null })
  expect(fetcher.mock.calls.map(([url, init]) => ({ url, ...JSON.parse(String(init?.body)) }))).toMatchObject([
    { url: 'https://openapi-b-partner.temu.com/openapi/router', type: authType },
    { url: 'https://openapi-b-partner.temu.com/openapi/router', type: 'bg.semi.price.review.page.query.order', pageNo: 1 },
    { url: 'https://openapi-b-partner.temu.com/openapi/router', type: 'bg.semi.price.review.page.query.order', pageNo: 2 },
  ])
})

it('回查不采用未核验的 ID 范围过滤，冲突或不完整时不把原单当作不存在', async () => {
  const pageOne = '{"success":true,"result":{"total":2,"reviewSamplePriceList":[{"orderId":42,"orderStatus":1}]}}'
  const pageTwo = '{"success":true,"result":{"total":2,"reviewSamplePriceList":[{"orderId":42,"orderStatus":5}]}}'
  const fetcher = mockFetch(pageOne, pageTwo)
  await expect(createGateway(fetcher).find(shop, '42')).rejects.toThrow('回查范围不完整')
  for (const [, request] of fetcher.mock.calls) {
    const body = JSON.parse(String(request?.body))
    expect(body).not.toHaveProperty('idLt')
    expect(body).not.toHaveProperty('idGt')
  }
  const partial = mockFetch(pageOne, '{"success":true,"result":{"total":2,"reviewSamplePriceList":[]}}')
  await expect(createGateway(partial).find(shop, '42')).resolves.toMatchObject({ orderId: '42', status: 1 })
  const empty = mockFetch('{"success":true,"result":{"total":0,"reviewSamplePriceList":[]}}')
  await expect(createGateway(empty).find(shop, '42')).resolves.toBeNull()
})

it('接受建议价只写原单号，签名保留精确数字，外层成功回执不要求 result 为布尔', async () => {
  vi.setSystemTime(new Date('2026-12-09T00:00:00Z'))
  const fetcher = mockFetch('{"success":true,"requestId":"receipt-1","result":null}')
  await expect(createGateway(fetcher).write(shop, order, { type: 'confirm' })).resolves.toEqual({ accepted: true, requestId: 'receipt-1' })

  const body = String(businessCalls(fetcher)[0]?.[1]?.body)
  expect(body).toContain('"orderId":9223372036854775807')
  expect(body).not.toContain('skuId')
  const signedText = 'fixture-secretaccess_tokenfixture-tokenapp_keyfixture-appdata_typeJSONorderId9223372036854775807timestamp1796774400typebg.semi.price.review.confirm.orderversionV1fixture-secret'
  expect(JSON.parse(body).sign).toBe(createHash('md5').update(signedText).digest('hex').toUpperCase())
})

it('重报使用已核验配置，按币种精度编排逐 SKU 报价及原因', async () => {
  const fetcher = mockFetch('{"success":true}', '{"success":true}', '{"success":true}')
  const gateway = createGateway(fetcher)
  const action = {
    type: 'requote' as const,
    prices: [{ goodsSkuId: order.skuLines[0]!.goodsSkuId, amountMinor: 1299 }],
    reason: '  供应成本变化  ',
  }
  await expect(gateway.write({ ...shop, requotePriceUnit: undefined }, order, action)).resolves.toMatchObject({ accepted: false })
  expect(fetcher).not.toHaveBeenCalled()
  await gateway.write(shop, order, action)
  await gateway.write({ ...shop, requotePriceUnit: 'minor' }, order, action)
  await gateway.write(shop, { ...order, originalCurrency: 'KWD' }, action)
  const body = businessCalls(fetcher).map(([, request]) => String(request?.body))
  expect(body[0]).toContain('"priceItemList":[{"productSkuId":9223372036854775806,"price":12.99}]')
  expect(body[0]).toContain('"bargainReasonList":[{"type":2,"reason":"供应成本变化"}]')
  expect(body[0]).toContain('"type":"bg.semi.price.review.reject.order"')
  expect(body[1]).toContain('"price":1299')
  expect(body[2]).toContain('"price":1.299')
})

it('区分明确权限拒绝、待核查故障与异常回包，并保护原始诊断内容', async () => {
  const fetcher = mockFetch(
    '{"success":false,"errorCode":3000032,"errorMsg":"fixture-token"}',
    '{"success":false,"errorCode":4000000,"errorMsg":"fixture-secret","requestId":"request-2"}',
    '{"result":true}',
  )
  const gateway = createGateway(fetcher)
  const action = { type: 'confirm' as const }
  const denied = await gateway.write(shop, order, action)
  expect(denied).toMatchObject({ accepted: false, message: expect.stringContaining('3000032') })
  expect(denied.message).not.toContain(shop.accessToken)
  await expect(gateway.write(shop, order, action)).rejects.toMatchObject({
    requestId: 'request-2', message: 'Temu 未返回可核实的成功结果（4000000）。',
  })
  await expect(gateway.write(shop, order, action)).rejects.toThrow('缺少有效的操作结果')
})

it('核对原授权店铺和逐项 API 权限，拒绝不属于原店或没有写权限的操作', async () => {
  const mismatchedMall = mockFetchWithPermissions(permissionReply([queryType, confirmType], '123'))
  const mismatchGateway = createGateway(mismatchedMall)
  await expect(mismatchGateway.list(shop)).rejects.toThrow('授权所属店铺与配置不一致')
  await expect(mismatchGateway.write(shop, order, { type: 'confirm' })).resolves.toMatchObject({ accepted: false })
  expect(businessCalls(mismatchedMall)).toHaveLength(0)

  const fetcher = mockFetchWithPermissions(permissionReply([queryType, confirmType]),
    '{"success":true,"result":{"total":1,"reviewSamplePriceList":[{"orderId":42,"orderStatus":1}]}}',
    '{"success":true}',
  )
  const gateway = createGateway(fetcher)
  await expect(gateway.list(shop)).resolves.toMatchObject({ orders: [{ canConfirm: true, canRequote: false }] })
  await expect(gateway.write(shop, order, {
    type: 'requote', prices: [{ goodsSkuId: order.skuLines[0]!.goodsSkuId, amountMinor: 1299 }], reason: '成本变化',
  })).resolves.toMatchObject({ accepted: false, message: expect.stringContaining(requoteType) })
  await expect(gateway.write(shop, order, { type: 'confirm' })).resolves.toMatchObject({ accepted: true })
  expect(fetcher).toHaveBeenCalledTimes(3)
  expect(businessCalls(fetcher).map(([, request]) => JSON.parse(String(request?.body)).type)).toEqual([queryType, confirmType])
})
