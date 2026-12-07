import type { 全渠道订单, 订单路由 } from '../全渠道订单/类型'
import type { RelatedOrder } from './类型'

// 这笔虚构历史订单与破损来信的原订单由同一买家分别下单。
const sample = {
  shopId: 'shop-us', shopName: '演示店铺-US', buyerId: 'buyer_demo_r03', orderNo: 'DEMO-MAIL-HISTORY-1003',
  systemOrderNo: 'OMS-DEMO-MAIL-HISTORY-1003', lineId: 'DEMO-HISTORY-1003-L1', title: '便携阅读灯 · 深蓝',
  sku: 'LAMP-TRAVEL-BL', platformSku: 'DEMO-LAMP-TRAVEL-BL', quantity: 2,
  tracking: 'DEMO-TRACK-HISTORY-1003', orderedAt: '2026-09-18T06:15:00Z', shippedAt: '2026-09-20T08:30:00Z',
} as const

export function createMailReshipHistorySummary(buyerKey: string): RelatedOrder {
  const { shopId, shopName, buyerId, orderNo, lineId, title, sku, platformSku, quantity, shippedAt, tracking } = sample
  return { id: 'order-mail-reship-history', shopId, shopName, buyerId, buyerKey, orderNo, omsStatus: '已发货', amount: '42.00', currency: 'USD',
    product: { title, sku, quantity }, platformProduct: { title, sku: platformSku },
    items: [{ id: lineId, title, systemSku: sku, platformSku, quantity }],
    logistics: { state: 'ready', records: [{ id: 'DEMO-HISTORY-PARCEL-1003', title: '原单包裹', status: '已出库', description: '便携阅读灯已发货。', at: shippedAt, trackingNumber: tracking }] },
    activity: [], disputes: { state: 'ready', records: [] }, reviews: { state: 'ready', records: [] }, afterSales: { state: 'ready', records: [] } }
}

export function createMailReshipHistoryOrder(route: 订单路由): 全渠道订单 {
  const { shopId, shopName, buyerId, orderNo, systemOrderNo, lineId, title, sku, platformSku, quantity, orderedAt, shippedAt, tracking } = sample
  const total = { currency: 'USD', value: '42.00' }
  return { systemOrderNo, platformCode: 'eBay', platformOrderId: orderNo, platformOrderNo: orderNo, platformOrderStatus: 'FULFILLED',
    storeId: shopId, storeName: shopName, buyerExternalId: buyerId, orderType: '线上订单', fulfillmentMode: '自配送', processingStatus: '已发货',
    orderedAt, paidAt: orderedAt, createdAt: orderedAt, lastSyncedAt: shippedAt, fulfillmentCompletedAt: shippedAt, shipByLabel: '—', urgency: '正常',
    address: { fullName: 'Demo Recipient', countryCode: 'US', stateProvince: 'CA', city: 'Example City', addressLine1: '18 Demo Avenue', postalCode: '90000', telephone: '555-0103' },
    amount: { orderAmount: { ...total } }, items: [{ externalLineId: lineId, platformItemTitle: title, platformSku, systemItemName: title, systemSku: sku,
      orderedQuantity: quantity, fulfillableQuantity: 0, skuResolutionStatus: '成功', currencyCode: 'USD', unitPrice: { currency: 'USD', value: '21.00' }, itemTotal: { ...total } }],
    defaultRoute: { ...route }, fulfillmentOrders: [{ fulfillmentOrderNo: 'FL-DEMO-MAIL-HISTORY-1003', status: '已发货', isActive: true, route: { ...route },
      plannedQuantity: quantity, shippedQuantity: quantity, shippedAt, trackingNumber: tracking, items: [{ orderNo: systemOrderNo, externalLineId: lineId, quantity }] }],
    sync: { status: '已同步', normalizationStatus: '已标准化', latestAttempt: shippedAt, lastSuccess: shippedAt, message: '' }, tags: [], reviews: [], operationLogs: [] }
}
