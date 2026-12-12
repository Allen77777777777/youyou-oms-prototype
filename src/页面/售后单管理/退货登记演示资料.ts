import type { ReturnAddress, ReturnRecord, ReturnShipment } from '../eBay退换货申请/模型'
import { CK1_RETURN_ADDRESS, createReturnAddressMappings, GOODCANG_RETURN_ADDRESS, WINIT_RETURN_ADDRESS } from '../退货地址映射/模型'

// 仅本地评审。每个场景独立提供原出库和买家实际取得的退货资料，不随编辑映射改变原仓身份。
const originalTargets = createReturnAddressMappings()
const originalMappingIds = { 谷仓: 'DEMO-RETURN-MAP-GC', 万邑通: 'DEMO-RETURN-MAP-WYT', 出口易: 'DEMO-RETURN-MAP-CK1' }
const dispositions = { 谷仓: '1', 万邑通: 'NS', 出口易: 'ApplyReturnToShelves' } as const
const confirmedSender: ReturnAddress = {
  name: 'Demo Sender', addressLine1: '15 Example Road', city: 'Demo City', stateOrProvince: 'NJ', postalCode: '00001', country: 'US',
}

export const returnRegistrationDemos = [
  { id: 'DEMO-RT-WH-GC', goods: '折叠收纳盒 · 米白色', provider: '谷仓', address: GOODCANG_RETURN_ADDRESS, mode: 'application', tracking: 'DEMO-RT-GC-01' },
  { id: 'DEMO-RT-WH-WINIT', goods: '衣柜分隔板 · 透明', provider: '万邑通', address: WINIT_RETURN_ADDRESS, mode: 'created', tracking: 'DEMO-RT-WYT-01' },
  { id: 'DEMO-RT-WH-CK1', goods: '桌面文件架 · 三层', quantity: 2, provider: '出口易', address: CK1_RETURN_ADDRESS, mode: 'created', tracking: 'DEMO-RT-CK1-01' },
  { id: 'DEMO-RT-WH-WAIT', goods: '藤编收纳篮 · 小号', provider: '谷仓', address: GOODCANG_RETURN_ADDRESS, mode: 'blocked', tracking: '' },
  { id: 'DEMO-RT-WH-ADDRESS', goods: '玻璃收纳罐 · 500 ml', provider: '谷仓', address: { ...GOODCANG_RETURN_ADDRESS, addressLine1: '499 Example Return Avenue' }, mode: 'blocked', tracking: 'DEMO-RT-ADDRESS-01' },
  { id: 'DEMO-RT-WH-CHECK', goods: '帆布购物袋 · 藏青色', provider: '谷仓', address: GOODCANG_RETURN_ADDRESS, mode: 'unknown', tracking: 'DEMO-RT-CHECK-01' },
  { id: 'DEMO-RT-WH-RETRY', goods: '滑动储物盒 · 窄款', provider: '谷仓', address: GOODCANG_RETURN_ADDRESS, mode: 'failed', tracking: 'DEMO-RT-RETRY-01' },
  { id: 'DEMO-RT-WH-MANUAL', goods: '便携折叠凳 · 深绿', provider: '万邑通', address: WINIT_RETURN_ADDRESS, mode: 'manual', tracking: 'DEMO-RT-MANUAL-01', manualNo: 'RT-DEMO-RETURN-MANUAL-01' },
  { id: 'DEMO-RT-WH-CHANGE', goods: '手提电脑支架 · 银灰色', provider: '谷仓', address: GOODCANG_RETURN_ADDRESS, mode: 'created', tracking: 'DEMO-RT-CHANGE-01' },
  { id: 'DEMO-RT-WH-SHORT', goods: '旅行洗漱包 · 天蓝色', quantity: 2, provider: '谷仓', address: GOODCANG_RETURN_ADDRESS, mode: 'created', tracking: 'DEMO-RT-SHORT-01' },
  { id: 'DEMO-RT-WH-DUE', goods: '双层保温杯 · 350 ml', provider: '万邑通', address: WINIT_RETURN_ADDRESS, mode: 'created', tracking: 'DEMO-RT-DUE-01' },
  // CHECK 已提交且结果未知，随后另一笔资料误填同一运单。后者应拦截，不能共用前一笔仓单。
  { id: 'DEMO-RT-WH-DUP', goods: '车载遮阳帘 · 灰色', provider: '谷仓', address: GOODCANG_RETURN_ADDRESS, mode: 'blocked', tracking: 'DEMO-RT-CHECK-01' },
] as const

export function returnRegistrationDemoFacts(id: string) {
  const scenario = returnRegistrationDemos.find(item => item.id === id)
  if (!scenario) return
  return {
    ...scenario,
    shopId: 'shop-us', orderNo: `DEMO-ORDER-${id}`, sku: `SKU-${id}`, warehouseSku: `WH-SKU-${id}`,
    originalNo: `DEMO-OUT-${id}`, disposition: dispositions[scenario.provider], quantity: 'quantity' in scenario ? scenario.quantity : 1,
    warehouseKey: originalTargets.find(mapping => mapping.id === originalMappingIds[scenario.provider])?.targetKey ?? '',
    confirmedAddress: { ...scenario.address }, verifiedOrigin: { ...confirmedSender },
    manualNo: 'manualNo' in scenario ? scenario.manualNo : undefined,
  }
}

const deliveredSamples = new Set(['DEMO-RT-WH-SHORT', 'DEMO-RT-WH-DUE', 'DEMO-RT-WH-MANUAL'])

export function createReturnRegistrationDemoRows(base: ReturnRecord, historical = false): ReturnRecord[] {
  return returnRegistrationDemos.filter(scenario => (scenario.mode !== 'application') === historical).map(scenario => {
    const fixture = returnRegistrationDemoFacts(scenario.id)!
    const row = structuredClone(base)
    const detail = row.detail!
    // 已入仓样例相对演示当天定位，保留创建、寄回、到仓、暂存各自的时间。
    const daysAgo = scenario.id === 'DEMO-RT-WH-DUE' ? 20 : deliveredSamples.has(scenario.id) ? 4 : 0
    const now = daysAgo ? new Date(Date.now() - daysAgo * 86_400_000).toISOString() : '2026-12-11T02:00:00Z'
    const approved = scenario.mode !== 'application'
    const address: ReturnAddress = { ...scenario.address }
    const tracking = scenario.tracking
    const shipments: ReturnShipment[] = tracking ? [{
      shipmentId: `PACKAGE-${scenario.id}`, carrierEnum: 'USPS', carrierName: 'USPS', trackingNumber: tracking,
      deliveryStatus: '', actualShipDate: null, actualDeliveryDate: null, markAsReceived: false,
      originAddress: fixture.verifiedOrigin, destinationAddress: fixture.confirmedAddress,
      scans: [], active: true, readStatus: 'success', carrierUsed: 'USPS',
    }] : []
    Object.assign(row, {
      id: scenario.id, orderNo: fixture.orderNo, buyerId: `buyer_${scenario.id}`, title: scenario.goods, sku: fixture.sku,
      quantity: fixture.quantity, shipped: fixture.quantity, systemOrderNo: undefined, orderProducts: null, outbounds: null, warehouse: undefined, orderChannel: undefined,
      tracking: tracking || null, shipping: tracking ? '已取得退货运单' : '等待退货运单',
      state: approved ? 'ITEM_READY_TO_SHIP' : 'RETURN_REQUESTED', status: approved ? 'READY_FOR_SHIPPING' : 'RETURN_REQUESTED',
      createdAt: now, updatedAt: now, lastSyncedAt: now, deadline: null, logs: [], notes: [], history: [],
      handlerAssignment: undefined, mailRecipient: undefined, mock: undefined,
      options: approved ? ['SELLER_SEND_MESSAGE'] : ['SELLER_APPROVE_REQUEST'],
    })
    Object.assign(detail, {
      sellerAddress: address, shipments, files: [], itemId: `ITEM-${scenario.id}`, transactionId: `TXN-${scenario.id}`,
      itemTitle: scenario.goods, summaryQuantity: fixture.quantity, fullQuantity: fixture.quantity, itemPicture: null, orderAddress: null,
      buyerComment: 'I would like to return this item.', sellerDue: null, buyerDue: null, timeoutAt: null,
      keepItemInfo: { value: approved ? false : null, source: approved ? 'history' : 'unknown', note: '' },
      availableActions: row.options.map(actionType => ({ actionType })),
    })
    for (const read of Object.values(detail.readStatus)) {
      read.attemptedAt = now
      read.succeededAt = now
    }
    return row
  })
}

/** 已提交样例随后取得的独立来源资料。只修改本次申请，保留推仓时的运单快照。 */
export function applyReturnRegistrationDemoUpdate(row: ReturnRecord) {
  const detail = row.detail
  const shipment = detail?.shipments[0]
  if (!detail || !shipment) return
  if (row.id === 'DEMO-RT-WH-CHANGE') {
    if (shipment.trackingNumber !== 'DEMO-RT-CHANGE-01') return
    row.tracking = shipment.trackingNumber = 'DEMO-RT-CHANGE-02'
    row.shipping = '买家已更新退货运单'
    row.updatedAt = new Date().toISOString()
    row.history.push({ at: row.updatedAt, author: '买家', activity: 'BUYER_PROVIDE_TRACKING_INFO', text: 'The return tracking number has changed to DEMO-RT-CHANGE-02.' })
  } else if (deliveredSamples.has(row.id)) {
    const start = Date.parse(row.createdAt)
    const shipped = new Date(start + 2 * 86_400_000).toISOString()
    const delivered = new Date(start + (row.id === 'DEMO-RT-WH-DUE' ? 5 : 3) * 86_400_000).toISOString()
    row.state = row.status = 'ITEM_DELIVERED'
    row.shipping = '承运商已送达'
    row.updatedAt = delivered
    shipment.actualShipDate = shipped
    shipment.actualDeliveryDate = delivered
    shipment.deliveryStatus = shipment.trackingStatus = 'DELIVERED'
    shipment.scans = [
      { at: shipped, description: '承运商已揽收', location: '' },
      { at: delivered, description: '包裹已送达退货仓', location: '' },
    ]
  } else return
  row.lastSyncedAt = row.updatedAt
  for (const key of ['summary', 'detail', 'tracking'] as const) {
    detail.readStatus[key] = { status: 'success', attemptedAt: row.updatedAt, succeededAt: row.updatedAt, error: '' }
  }
}
