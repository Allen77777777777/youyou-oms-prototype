import { createCustomerServiceLog } from '@/组件/客服日志/日志工具'
import { resolveReturnItem, resolveReturnOrder, resolveReturnOutbound } from '../eBay退换货申请/关联导航'
import { isEscalated, isReturnClosed, returnKey, type ReturnAddress, type ReturnRecord } from '../eBay退换货申请/模型'
import { 共享订单 } from '../订单处理/演示会话'
import { 仓库会话单据 } from '../仓配管理/仓配会话'
import { resolveReturnWarehouse, type ReturnWarehouseTarget } from '../退货地址映射/模型'
import { afterSaleRecords, type AfterSaleRecord } from './会话'
import { activeAfterSaleActor, canViewAfterSale } from './权限'
import { afterSaleSourceKind } from './来源身份'
import { returnRegistrationDemoFacts } from './退货登记演示资料'

export interface ReturnRegistrationItemInput { lineId?: string; sku?: string; title?: string; quantity?: number }
interface ReturnGoods { lineId: string; title: string; warehouseSku: string; quantity: number }
interface RegistrationRequest {
  warehouse: ReturnWarehouseTarget
  addressText: string
  trackingNumber: string
  carrier: string
  originalNo: string
  goods: ReturnGoods[]
  disposition: string
}
export interface ReturnRegistration {
  reference: string
  supplemental?: { trackingNumber: string; carrier: string; evidence: string; operator: string }
  attempt?: { request: RegistrationRequest; phase: 'created' | 'unknown' | 'failed'; at: string; number?: string; rma?: string; state?: string | number; lookupAt?: string; index: number; syncError?: boolean }
}

const statusStages = {
  谷仓: [1, 4, 5],
  万邑通: ['OD', 'RE', 'OC'],
  出口易: ['WaitReceiving', 'Processing', 'CompletedProcessing'],
} as const
const readyStates = new Set(['ITEM_READY_TO_SHIP', 'READY_FOR_SHIPPING', 'ITEM_SHIPPED'])
const preparingStates = new Set(['WAITING_FOR_RMA', 'WAITING_FOR_RETURN_LABEL', 'RMA_PENDING', 'RETURN_LABEL_PENDING'])

export function appliesToReturnRegistration(record: AfterSaleRecord) {
  return record.kind === '退货' && afterSaleSourceKind(record) === 'RETURN'
}

function scopedFixture(row: ReturnRecord) {
  const fixture = returnRegistrationDemoFacts(row.id)
  return fixture?.shopId === row.shopId && fixture.orderNo === row.orderNo && fixture.sku === row.sku ? fixture : undefined
}

function visibleDetail(row: ReturnRecord) {
  const detail = row.detail
  if (!detail || detail.readStatus.detail.status !== 'success' || detail.contentOnHold || detail.itemOnHold || detail.identityConflicts?.summary || detail.identityConflicts?.detail) return
  return detail
}

function sourceMatches(record: AfterSaleRecord, row: ReturnRecord) {
  return appliesToReturnRegistration(record) && record.shopId === row.shopId && record.returnId === row.id && !!record.orderNo && record.orderNo === row.orderNo
}

function platformReady(record: AfterSaleRecord, row: ReturnRecord) {
  const detail = visibleDetail(row)
  if (!detail || isReturnClosed(row) || isEscalated(row) || row.keepItem || detail.keepItemInfo?.value === true || detail.keepItemInfo?.source === 'conflict' || row.received) return false
  if ([row.state, row.status].some(state => ['ITEM_KEPT', 'ITEM_DELIVERED', 'RETURN_REJECTED'].includes(state))) return false
  if (!record.approvedReturnQty || detail.readStatus.summary.status !== 'success') return false
  const fixture = scopedFixture(row)
  if (fixture && fixture.mode !== 'application' && record.requestId === `seed-return-registration:${row.id}`) return readyStates.has(row.state) || readyStates.has(row.status)
  const latest = row.submissionAttempts?.filter(item => item.businessId === record.requestId).slice(-1)[0]
  const request = latest?.requestSnapshot
  if (latest?.outcome !== 'confirmed' || latest.identity !== JSON.stringify([returnKey(row), row.buyerId, row.orderNo]) ||
    !request || request.method !== 'POST' || request.api === 'return-graphql' || request.path !== `/post-order/v2/return/${encodeURIComponent(row.id)}/decide` || request.body.keepOriginalItem !== false) return false
  if (request.body.decision === 'OFFER_RETURN') return (readyStates.has(row.state) || readyStates.has(row.status)) && detail.keepItemInfo?.value === false
  return request.body.decision === 'APPROVE' && [row.state, row.status].some(state => readyStates.has(state) || preparingStates.has(state))
}

const addressParts = (address: ReturnAddress) => [address.name, address.addressLine1, address.addressLine2, address.city, address.stateOrProvince, address.postalCode, address.country]
const addressText = (address: ReturnAddress) => addressParts(address).filter(Boolean).join(', ')
const addressKey = (address: ReturnAddress) => JSON.stringify(addressParts(address).map(value => (value ?? '').trim().replace(/\s+/g, ' ').toUpperCase()))

interface RegistrationParcel { address?: ReturnAddress | null; trackingNumber?: string; carrier?: string; origin?: ReturnAddress | null; issue?: string }

function readParcel(row: ReturnRecord, supplemental?: ReturnRegistration['supplemental']): RegistrationParcel {
  const detail = visibleDetail(row)
  if (!detail) return { issue: '退货申请资料待确认' }
  const shipments = detail.shipments.filter(item => item.active !== false && item.trackingNumber.trim())
  if (shipments.length > 1) return { issue: '有多条退货运单，请核对本次包裹' }
  const shipment = shipments[0]
  const address = shipment?.destinationAddress ?? detail.sellerAddress
  const trackingNumber = shipment?.trackingNumber.trim() || supplemental?.trackingNumber
  const carrier = shipment?.carrierName || shipment?.carrierEnum || supplemental?.carrier
  const fields = { address, trackingNumber, carrier, origin: shipment?.originAddress ?? detail.buyerAddress }
  if (shipment && shipment.readStatus !== 'success') return { ...fields, issue: '退货运单来源待确认' }
  if (shipment && supplemental && trackingNumber !== supplemental.trackingNumber) return { ...fields, issue: '平台和补录的跟踪号不一致' }
  if (shipment?.destinationAddress && detail.sellerAddress && addressKey(shipment.destinationAddress) !== addressKey(detail.sellerAddress)) return { ...fields, issue: '退货面单和申请的目的地不一致' }
  if (!shipment?.destinationAddress && !scopedFixture(row) && detail.keepItemInfo?.value !== false) return { ...fields, address: null, issue: '本次退货地址待确认' }
  return fields
}

function readGoods(row: ReturnRecord, items: readonly ReturnRegistrationItemInput[], warehouse: ReturnWarehouseTarget) {
  const item = items[0]
  if (items.length !== 1 || !item?.lineId || !item.quantity || !Number.isSafeInteger(item.quantity) || !row.quantity || item.quantity > row.quantity || row.detail?.quantityConflict) return { issue: '退货商品或数量待核对' }
  const fixture = scopedFixture(row)
  if (fixture) {
    if (item.lineId !== JSON.stringify([row.detail?.itemId, row.detail?.transactionId])) return { issue: '退货商品归属待确认' }
    if (warehouse.provider !== fixture.provider) return { issue: '退货仓与原出库资料不符' }
    return { originalNo: fixture.originalNo, goods: [{ lineId: item.lineId, title: fixture.goods, quantity: item.quantity, warehouseSku: fixture.warehouseSku }], disposition: fixture.disposition }
  }
  const order = resolveReturnOrder(row, 共享订单.value)
  const orderItem = resolveReturnItem(row, 共享订单.value)
  if (!order || !orderItem || orderItem.externalLineId !== item.lineId) return { issue: '原订单商品关联待确认' }
  const matches = (row.outbounds ?? []).flatMap(context => {
    const outbound = resolveReturnOutbound(row, context, 仓库会话单据.value, 共享订单.value)
    const detail = outbound?.outboundDetail
    if (!outbound || !detail?.snapshotReliable || outbound.status !== '已出库') return []
    return detail.items.filter(line => line.sourceOrderNo === order.systemOrderNo && line.externalLineId === item.lineId && (line.shippedQuantity ?? 0) >= item.quantity!)
      .map(line => ({ outbound, line }))
  })
  if (matches.length !== 1 || !matches[0]?.outbound.externalNo) return { issue: '原出库单或包裹参考号待核对' }
  const { outbound, line } = matches[0]
  if (outbound.provider !== warehouse.provider || outbound.account !== warehouse.account || outbound.warehouse !== warehouse.warehouse) return { issue: '目标仓点的原出库关联待确认' }
  if (!line.warehouseSku) return { issue: '缺少仓库 SKU 对应关系' }
  if (warehouse.provider !== '谷仓') return { issue: '仓库退货处理方式待确认' }
  return { originalNo: outbound.externalNo, goods: [{ lineId: item.lineId, title: line.goods, quantity: item.quantity, warehouseSku: line.warehouseSku }], disposition: '' }
}

function checkRegistration(row: ReturnRecord, items?: readonly ReturnRegistrationItemInput[], supplemental?: ReturnRegistration['supplemental']) {
  const parcel = readParcel(row, supplemental)
  const { address, trackingNumber, carrier } = parcel
  const match = address ? resolveReturnWarehouse({ shopId: row.shopId, site: row.marketplaceId, address }) : undefined
  const warehouse = match?.kind === 'matched' ? match.target : undefined
  const lines = warehouse && items ? readGoods(row, items, warehouse) : undefined
  const issues = [parcel.issue, match?.kind === 'blocked' ? match.reason : !address ? '缺少可核实的退货地址' : '',
    !trackingNumber ? '缺少退货跟踪号' : '', warehouse?.provider === '出口易' && !carrier ? '缺少退货承运商' : '',
    warehouse?.provider === '谷仓' && !parcel.origin ? '缺少退件寄出方地址' : '', lines?.issue].filter((issue): issue is string => !!issue)
  const formattedAddress = address ? addressText(address) : undefined
  const request = !issues.length && warehouse && trackingNumber && formattedAddress && lines?.goods && lines.originalNo
    ? { warehouse, addressText: formattedAddress, trackingNumber, carrier: carrier || '', originalNo: lines.originalNo, goods: lines.goods, disposition: lines.disposition } : undefined
  return { addressText: formattedAddress, trackingNumber, carrier, warehouse, issues, request, goods: lines?.goods, originalNo: lines?.originalNo }
}

export function previewReturnRegistration(row: ReturnRecord, items?: readonly ReturnRegistrationItemInput[]) {
  const result = checkRegistration(row, items)
  return { addressText: result.addressText, warehouseName: result.warehouse?.warehouse, trackingNumber: result.trackingNumber, issue: result.issues[0] }
}

export function returnRegistrationView(record: AfterSaleRecord, source?: ReturnRecord) {
  const row = source && sourceMatches(record, source) ? source : undefined
  const attempt = record.returnRegistration?.attempt
  const check = row ? checkRegistration(row, record.items, record.returnRegistration?.supplemental) : undefined
  const ready = row ? platformReady(record, row) : false
  const issues = attempt?.phase === 'unknown' ? ['创建结果待核查']
    : attempt?.phase === 'failed' ? ['仓库明确未创建', ...(check?.issues ?? [])] : attempt ? [] : ready && check ? [...check.issues] : []
  if (!attempt && row?.outcome === 'unknown') issues.push('eBay 办理结果待核查')
  if (!attempt && row?.outcome === 'failed') issues.push('eBay 办理失败')
  if (ready && !attempt && row && scopedFixture(row)?.mode === 'manual') issues.push('仓后台已有登记，请关联原仓单')
  if (!attempt && ready && check?.trackingNumber && hasOtherAttempt(record, check.trackingNumber)) issues.push('同一退货运单已关联其他登记，请核实包裹归属')
  if (attempt?.phase === 'created' && (check?.issues.includes('退货面单和申请的目的地不一致') ||
    check?.warehouse && check.warehouse.key !== attempt.request.warehouse.key ||
    check?.addressText && check.addressText.toUpperCase() !== attempt.request.addressText.toUpperCase() ||
    check?.trackingNumber && check.trackingNumber !== attempt.request.trackingNumber)) issues.push('已登记资料与当前退货资料不一致')
  if (attempt?.syncError) issues.push('仓库状态同步失败，保留上次结果')
  return { status: attempt?.phase === 'created' ? '已创建' : '未创建', attempt, check, issues, ready } as const
}

function localRegistration(record: AfterSaleRecord): ReturnRegistration {
  return record.returnRegistration ??= { reference: `RR-${record.no}` }
}
function logRegistration(record: AfterSaleRecord, action: string, content: string, operator = '系统', at?: string) {
  const logs = record.logs ??= []
  logs.push(createCustomerServiceLog(operator, action, content, '已记录', at))
}
function fillMockWarehouseNumber(record: AfterSaleRecord, attempt: NonNullable<ReturnRegistration['attempt']>) {
  const { provider } = attempt.request.warehouse
  attempt.number = `${provider === '万邑通' ? 'RT' : provider === '谷仓' ? 'GC-R' : 'CK1-R'}-${record.no}`
  if (provider === '万邑通') attempt.rma = `RMA-${record.no}`
}
function hasOtherAttempt(record: AfterSaleRecord, trackingNumber: string) {
  return afterSaleRecords.value.some(other => other !== record && other.shopId === record.shopId && other.returnId === record.returnId && other.returnRegistration?.attempt?.request.trackingNumber === trackingNumber)
}
function submitMockRegistration(record: AfterSaleRecord, request: RegistrationRequest, phase: NonNullable<ReturnRegistration['attempt']>['phase'], retry = false) {
  const now = new Date().toISOString()
  const attempt: NonNullable<ReturnRegistration['attempt']> = { request, phase, at: now, index: -1 }
  localRegistration(record).attempt = attempt
  if (attempt.phase === 'created' && request.warehouse.provider !== '出口易') {
    fillMockWarehouseNumber(record, attempt)
    attempt.index = 0
    attempt.state = statusStages[request.warehouse.provider][0]
    attempt.lookupAt = now
  }
  const summary = phase === 'created' ? `${request.warehouse.provider}模拟创建成功` : phase === 'unknown' ? '模拟提交结果待核查' : '模拟仓库明确未创建'
  logRegistration(record, retry ? '重试退货登记' : '退货登记', summary, retry ? activeAfterSaleActor.value.name : '系统', now)
}

/** 浏览器演示按一次业务记录执行，未知结果必须沿原尝试回查。 */
export function syncReturnRegistration(record: AfterSaleRecord, row: ReturnRecord) {
  const mode = scopedFixture(row)?.mode
  if (!sourceMatches(record, row) || record.returnRegistration?.attempt || !platformReady(record, row) || mode === 'manual') return
  const request = checkRegistration(row, record.items, record.returnRegistration?.supplemental).request
  if (!request) return
  if (hasOtherAttempt(record, request.trackingNumber)) return
  submitMockRegistration(record, request, mode === 'unknown' || mode === 'failed' ? mode : 'created')
}

export function retryReturnRegistration(record: AfterSaleRecord, row: ReturnRecord) {
  if (!canViewAfterSale(record) || record.returnRegistration?.attempt?.phase !== 'failed' || !sourceMatches(record, row) || !platformReady(record, row)) return '当前没有明确未创建的原登记'
  const result = checkRegistration(row, record.items, record.returnRegistration.supplemental)
  if (!result.request) return result.issues[0] || '请先补齐退货登记资料'
  if (hasOtherAttempt(record, result.request.trackingNumber)) return '同一退货运单已关联其他登记'
  submitMockRegistration(record, result.request, 'created', true)
  return ''
}

export function addVerifiedReturnTracking(record: AfterSaleRecord, row: ReturnRecord, input: { trackingNumber: string; carrier: string; evidence: string }) {
  if (!canViewAfterSale(record) || !sourceMatches(record, row) || !platformReady(record, row) || record.returnRegistration?.attempt || readParcel(row).trackingNumber) return '当前不能补录退货运单，请核对来源和原登记'
  const trackingNumber = input.trackingNumber.trim(), carrier = input.carrier.trim(), evidence = input.evidence.trim()
  if (!/^[A-Za-z0-9_-]{1,50}$/.test(trackingNumber) || !carrier || !evidence) return '请填写有效的跟踪号、承运商及凭证来源'
  localRegistration(record).supplemental = { trackingNumber, carrier, evidence, operator: activeAfterSaleActor.value.name }
  logRegistration(record, '补录退货运单', '已保存本次退货登记的运单凭证', activeAfterSaleActor.value.name)
  syncReturnRegistration(record, row)
  return ''
}

export function refreshReturnWarehouse(record: AfterSaleRecord) {
  const attempt = record.returnRegistration?.attempt
  if (!canViewAfterSale(record) || !attempt || attempt.phase === 'failed') return '当前没有可查询的仓库登记'
  if (attempt.phase === 'unknown') {
    attempt.phase = 'created'
    logRegistration(record, '查询创建结果', '模拟回查找到原退货单', activeAfterSaleActor.value.name)
  }
  if (record.returnId === 'DEMO-RT-WH-CHECK' && attempt.index === 0 && attempt.syncError === undefined) {
    attempt.syncError = true
    logRegistration(record, '刷新仓库状态', '模拟查询未取得新状态，保留上次结果', activeAfterSaleActor.value.name)
    return '仓库状态同步失败，已保留上次结果。'
  }
  if (!attempt.number) fillMockWarehouseNumber(record, attempt)
  const stages = statusStages[attempt.request.warehouse.provider]
  attempt.index = Math.min(attempt.index + 1, stages.length - 1)
  attempt.state = stages[attempt.index]
  attempt.lookupAt = new Date().toISOString()
  if (attempt.syncError) attempt.syncError = false
  // 这两条模拟查询回执明确包含商品实收明细。其余原码只更新状态。
  if (attempt.index === 1 && (record.returnId === 'DEMO-RT-WH-GC' || record.returnId === 'DEMO-RT-WH-CK1')) {
    const lineId = attempt.request.goods[0]?.lineId
    const receiptNo = `DEMO-RETURN-RECEIPT-${record.returnId}`
    if (lineId && !record.warehouseReceipts?.some(item => item.receiptNo === receiptNo && item.lineId === lineId)) {
      const receipts = record.warehouseReceipts ??= []
      receipts.push({ receiptNo, lineId, warehouse: attempt.request.warehouse.warehouse, quantity: 1 })
    }
  }
  logRegistration(record, '刷新仓库状态', `本次模拟回执原值 ${attempt.state}`, activeAfterSaleActor.value.name, attempt.lookupAt)
  return ''
}

export function registrationDemoWarehouseNumber(record: AfterSaleRecord) {
  if (record.returnId !== 'DEMO-RT-WH-MANUAL') return
  return 'RT-DEMO-RETURN-MANUAL-01'
}

export function linkExistingReturnWarehouse(record: AfterSaleRecord, row: ReturnRecord, warehouseNo: string) {
  const expected = registrationDemoWarehouseNumber(record)
  if (!canViewAfterSale(record) || !expected || warehouseNo.trim() !== expected || !sourceMatches(record, row) || record.returnRegistration?.attempt || !platformReady(record, row)) return '未能核实本次仓单，请检查仓账号、运单及商品归属'
  const request = checkRegistration(row, record.items, record.returnRegistration?.supplemental).request
  if (!request || afterSaleRecords.value.some(other => other !== record && other.returnRegistration?.attempt?.number === expected)) return '退货资料不足或该仓单已关联'
  localRegistration(record).attempt = { request, phase: 'created', at: new Date().toISOString(), number: expected, index: -1 }
  logRegistration(record, '关联已有仓单', '已关联经核对的模拟仓库退货单', activeAfterSaleActor.value.name)
  return ''
}
