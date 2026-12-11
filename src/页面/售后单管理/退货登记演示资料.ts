import type { ReturnAddress, ReturnRecord, ReturnShipment } from '../eBay退换货申请/模型'
import { CK1_RETURN_ADDRESS, GOODCANG_RETURN_ADDRESS, WINIT_RETURN_ADDRESS } from '../退货地址映射/模型'

export const returnRegistrationDemos = [
  { id: 'DEMO-RT-WH-GC', goods: '折叠收纳盒 · 谷仓预报', provider: '谷仓', address: GOODCANG_RETURN_ADDRESS, mode: 'application', tracking: 'DEMO-RT-GC-01' },
  { id: 'DEMO-RT-WH-WINIT', goods: '衣柜分隔板 · 万邑通退件', provider: '万邑通', address: WINIT_RETURN_ADDRESS, mode: 'created', tracking: 'DEMO-RT-WYT-01' },
  { id: 'DEMO-RT-WH-CK1', goods: '桌面文件架 · 出口易退件', provider: '出口易', address: CK1_RETURN_ADDRESS, mode: 'created', tracking: 'DEMO-RT-CK1-01' },
  { id: 'DEMO-RT-WH-WAIT', goods: '收纳篮 · 缺退货跟踪号', provider: '谷仓', address: GOODCANG_RETURN_ADDRESS, mode: 'blocked', tracking: '' },
  { id: 'DEMO-RT-WH-ADDRESS', goods: '玻璃收纳罐 · 缺地址映射', provider: '谷仓', address: { ...GOODCANG_RETURN_ADDRESS, addressLine1: '499 Example Return Avenue' }, mode: 'blocked', tracking: 'DEMO-RT-ADDRESS-01' },
  { id: 'DEMO-RT-WH-CHECK', goods: '帆布购物袋 · 建单待核查', provider: '谷仓', address: GOODCANG_RETURN_ADDRESS, mode: 'unknown', tracking: 'DEMO-RT-CHECK-01' },
  { id: 'DEMO-RT-WH-RETRY', goods: '滑动储物盒 · 仓库明确未创建', provider: '谷仓', address: GOODCANG_RETURN_ADDRESS, mode: 'failed', tracking: 'DEMO-RT-RETRY-01' },
  { id: 'DEMO-RT-WH-MANUAL', goods: '折叠凳 · 已在仓后台登记', provider: '万邑通', address: WINIT_RETURN_ADDRESS, mode: 'manual', tracking: 'DEMO-RT-MANUAL-01' },
] as const

export function returnRegistrationDemoFacts(id: string) {
  const scenario = returnRegistrationDemos.find(item => item.id === id)
  if (!scenario) return
  return {
    ...scenario,
    shopId: 'shop-us', orderNo: `DEMO-ORDER-${id}`, sku: `SKU-${id}`, warehouseSku: `WH-SKU-${id}`,
    originalNo: `DEMO-OUT-${id}`, disposition: scenario.provider === '出口易' ? 'ApplyReturnToShelves' : scenario.provider === '万邑通' ? 'NS' : '',
  }
}

export function createReturnRegistrationDemoRows(base: ReturnRecord, historical = false): ReturnRecord[] {
  return returnRegistrationDemos.filter(scenario => (scenario.mode !== 'application') === historical).map(scenario => {
    const fixture = returnRegistrationDemoFacts(scenario.id)!
    const row = structuredClone(base)
    const detail = row.detail!
    const now = '2026-12-11T02:00:00Z'
    const approved = scenario.mode !== 'application'
    const address: ReturnAddress = { ...scenario.address }
    const tracking = scenario.tracking
    const shipments: ReturnShipment[] = tracking ? [{
      shipmentId: `PACKAGE-${scenario.id}`, carrierEnum: 'USPS', carrierName: 'USPS', trackingNumber: tracking,
      deliveryStatus: '', actualShipDate: null, actualDeliveryDate: null, markAsReceived: false,
      originAddress: detail.buyerAddress, destinationAddress: address, scans: [], active: true, readStatus: 'success',
    }] : []
    Object.assign(row, {
      id: scenario.id, orderNo: fixture.orderNo, buyerId: `buyer_${scenario.id}`, title: scenario.goods, sku: fixture.sku,
      systemOrderNo: undefined, orderProducts: null, outbounds: null, warehouse: undefined, orderChannel: undefined,
      tracking: tracking || null, shipping: tracking ? '已取得退货运单' : '等待退货运单',
      state: approved ? 'ITEM_READY_TO_SHIP' : 'RETURN_REQUESTED', status: approved ? 'READY_FOR_SHIPPING' : 'RETURN_REQUESTED',
      createdAt: now, updatedAt: now, lastSyncedAt: now, deadline: null, logs: [], notes: [], history: [],
      handlerAssignment: undefined, mailRecipient: undefined, mock: undefined,
      options: approved ? ['SELLER_SEND_MESSAGE'] : ['SELLER_APPROVE_REQUEST'],
    })
    Object.assign(detail, {
      sellerAddress: address, shipments, files: [], itemId: `ITEM-${scenario.id}`, transactionId: `TXN-${scenario.id}`,
      itemPicture: null, orderAddress: null, keepItemInfo: { value: approved ? false : null, source: approved ? 'history' : 'unknown', note: '' },
      availableActions: row.options.map(actionType => ({ actionType })),
    })
    return row
  })
}
