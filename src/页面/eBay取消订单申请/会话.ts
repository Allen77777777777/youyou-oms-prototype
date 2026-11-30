import { reactive } from 'vue'
import type { RelatedOrder } from '../eBay站内信/类型'
import { demoMailRecipient } from '../eBay站内信/申请收件身份'
import { sellerCancellationBlockedReason } from '../eBay站内信/卖家取消资格'
import { cancelReasonLabel } from './原因映射'
import { cancelKey, createCancellations, recordCancellationOperation, type CancelRecord, type SellerCancellationSource } from './模型'

export const cancellationSession = reactive({ records: createCancellations() })

type CancellationOrderIdentity = Pick<CancelRecord, 'shopId' | 'orderId' | 'buyer'>
type ExistingCancellation = { kind: 'existing'; record: CancelRecord }
type BlockedCancellation = { kind: 'blocked'; message: string }

/** 按单读取原型的共享取消来源，历史已拒绝的申请退出当前办理。 */
export function probeSellerCancellation(identity: CancellationOrderIdentity): { kind: 'available' } | ExistingCancellation | BlockedCancellation {
  if (![identity.shopId, identity.orderId, identity.buyer].every(value => value.trim())) {
    return { kind: 'blocked', message: '店铺、订单或买家身份待核实。' }
  }
  const matches = cancellationSession.records.filter(row => row.shopId === identity.shopId && row.orderId === identity.orderId)
  if (matches.some(row => row.buyer !== identity.buyer || !row.cancelId.trim()
    || cancellationSession.records.filter(candidate => cancelKey(candidate) === cancelKey(row)).length !== 1)) {
    return { kind: 'blocked', message: '原取消记录的身份存在冲突，请先核对。' }
  }
  const current = matches.filter(row => row.cancelState !== 'CLOSED' || row.cancelStatus !== 'CANCEL_REJECTED')
  if (current.length > 1) return { kind: 'blocked', message: '同单存在多笔待核对的取消记录，请先核查。' }
  if (current[0]) return { kind: 'existing', record: current[0] }
  return { kind: 'available' }
}

interface SellerCancellationInput {
  order: RelatedOrder
  source: SellerCancellationSource
  operator: string
  marketplaceId: string
  site: string
  payment: 'paid' | 'unpaid'
}
let sellerSequence = 0

/** 仅在当前演示会话模拟平台创建，提交时原子复查并写入，供两个页面共用。 */
export function createSellerCancellation(input: SellerCancellationInput, now = new Date().toISOString()):
{ kind: 'created'; record: CancelRecord } | ExistingCancellation | BlockedCancellation {
  const { order, source, operator, marketplaceId, site, payment } = input
  const identity = { shopId: order.shopId, orderId: order.orderNo, buyer: order.buyerId }
  const current = probeSellerCancellation(identity)
  if (current.kind !== 'available') return current
  const blocked = sellerCancellationBlockedReason(order, new Date(now))
  if (blocked) return { kind: 'blocked', message: blocked }
  const evidence = order.sellerCancellation
  if (evidence?.marketplaceId !== marketplaceId || evidence.site !== site || evidence.payment !== payment) {
    return { kind: 'blocked', message: '订单站点或付款状态已变化，请重新核对。' }
  }
  if (![source.conversationId, source.messageId, operator, marketplaceId, site].every(value => value.trim())) {
    return { kind: 'blocked', message: '来源站内信、店铺或操作人待核实。' }
  }

  const amount = Number(order.amount)
  if (!order.amount.trim() || !Number.isFinite(amount) || amount < 0 || !order.currency.trim()) {
    return { kind: 'blocked', message: '订单金额或币种待核实。' }
  }
  const products = order.items?.map(item => ({ title: item.title, sku: item.platformSku || item.systemSku || '', quantity: item.quantity }))
  if (!products?.length || products.some(item => !item.title.trim() || !Number.isInteger(item.quantity) || item.quantity <= 0)) {
    return { kind: 'blocked', message: '整单商品资料待核实。' }
  }

  const paid = payment === 'paid'
  const cancelState = paid ? 'REFUND_PENDING' : 'CLOSED'
  const cancelStatus = paid ? 'CANCEL_PENDING' : 'CANCEL_CLOSED_FOR_COMMITMENT'
  let cancelId: string
  do {
    cancelId = `CXL-DEMO-S-${String(++sellerSequence).padStart(4, '0')}`
  } while (cancellationSession.records.some(row => row.shopId === identity.shopId && row.cancelId === cancelId))
  const reasonCode = 'BUYER_ASKED_CANCEL'
  const record: CancelRecord = {
    ...identity, cancelId, shop: order.shopName || order.shopId, site, marketplaceId, requestor: 'SELLER',
    sellerCancellationSource: { ...source }, mailRecipient: demoMailRecipient(identity.shopId, identity.buyer), products,
    reason: cancelReasonLabel(reasonCode), reasonCode, createdAt: now, lastSyncedAt: now,
    cancelState, cancelStatus, currency: order.currency, amount,
    activityHistories: [{ activityParty: 'SELLER', activityType: 'SELLER_CREATE_CANCEL', actionDate: now, stateFrom: 'INITIAL', stateTo: cancelState }],
    omsStatus: order.omsStatus, warehouse: '', shipped: evidence.shippedQuantity, activeWarehouse: evidence.activeWarehouseExecution,
    eligibility: true, submission: 'confirmed', submissionNote: '', notes: [], logs: [],
  }
  recordCancellationOperation(record, operator, '卖家取消订单', `买家要求取消。来源会话 ${source.conversationId}，消息 ${source.messageId}`, '已建立取消记录', now)
  cancellationSession.records.unshift(record)
  return { kind: 'created', record }
}
