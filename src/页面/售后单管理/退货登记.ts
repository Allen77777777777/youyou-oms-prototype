import { toRaw } from 'vue'
import { createCustomerServiceLog } from '@/组件/客服日志/日志工具'
import { resolveReturnItem, resolveReturnOrder, resolveReturnOutbound } from '../eBay退换货申请/关联导航'
import { isEscalated, isReturnClosed, returnKey, type ReturnAddress, type ReturnRecord, type ReturnShipment } from '../eBay退换货申请/模型'
import { 共享订单 } from '../订单处理/演示会话'
import { 仓库会话单据 } from '../仓配管理/仓配会话'
import { resolveReturnWarehouse, type ReturnWarehouseTarget } from '../退货地址映射/模型'
import { afterSaleFacts, afterSaleRecords, warehouseReceiptKey, type AfterSaleRecord } from './会话'
import { activeAfterSaleActor, canViewAfterSale } from './权限'
import { afterSaleSourceKind } from './来源身份'
import { resolveAfterSaleSource } from './来源关联'
import { returnRegistrationDemoFacts } from './退货登记演示资料'

export interface ReturnRegistrationItemInput { lineId?: string; sku?: string; title?: string; quantity?: number }
interface ReturnGoods { lineId: string; title: string; systemSku?: string; warehouseSku: string; quantity: number }
interface RegistrationRequest {
  warehouse: ReturnWarehouseTarget
  mappingId: string
  mappingVersion: number
  addressText: string
  addressSource: string
  origin?: ReturnAddress
  trackingNumber: string
  carrier: string
  originalNo: string
  goods: ReturnGoods[]
  disposition: string
}
interface TrackingInput { trackingNumber: string; carrier: string; evidence: string }
interface WarehouseFlow { number: string; state?: string | number }
interface RegistrationAttempt {
  request: RegistrationRequest
  method: '系统推送' | '人工关联'
  phase: 'created' | 'unknown' | 'failed'
  at: string
  number?: string
  rma?: string
  state?: string | number
  flows?: WarehouseFlow[]
  lookupAt?: string
  index: number
  syncError?: boolean
  queried?: boolean
  storedAt?: string
  dispositionResult?: string
}
export interface ReturnRegistration {
  reference: string
  paused?: boolean
  supplemental?: TrackingInput & { operator: string }
  attempt?: RegistrationAttempt
}

export const registrationIssueTypes = ['资料异常', '地址异常', '商品异常', '重复异常', '推送异常', '结果异常', '物流异常', '收货异常', '处置异常', '同步异常'] as const
type IssueType = typeof registrationIssueTypes[number]
function diagnostics() {
  const issues: string[] = [], issueTypes: IssueType[] = []
  function add(type: IssueType, text: string) {
    if (!issueTypes.includes(type)) issueTypes.push(type)
    if (!issues.includes(text)) issues.push(text)
  }
  return { issues, issueTypes, add }
}

const readyStates = new Set(['ITEM_READY_TO_SHIP', 'READY_FOR_SHIPPING'])
const preparingStates = new Set(['WAITING_FOR_RMA', 'WAITING_FOR_RETURN_LABEL', 'RMA_PENDING', 'RETURN_LABEL_PENDING'])
const day = 86_400_000
const normalized = (value?: string | null) => (value ?? '').trim().replace(/\s+/g, ' ').toUpperCase()
const carrierKey = (value?: string) => normalized(value).replace(/[\s.-]/g, '')
const positive = (value?: number | null): value is number => Number.isSafeInteger(value) && (value ?? 0) > 0
export function appliesToReturnRegistration(record: AfterSaleRecord) {
  return record.kind === '退货' && afterSaleSourceKind(record) === 'RETURN'
}

function scopedFixture(row: ReturnRecord) {
  const fixture = returnRegistrationDemoFacts(row.id)
  return fixture?.shopId === row.shopId && row.marketplaceId === 'EBAY_US' && fixture.orderNo === row.orderNo && fixture.sku === row.sku ? fixture : undefined
}

function visibleDetail(row: ReturnRecord) {
  const detail = row.detail
  if (!detail || detail.readStatus.detail.status !== 'success' || detail.contentOnHold || detail.itemOnHold || detail.identityConflicts?.summary || detail.identityConflicts?.detail) return
  return detail
}

function sourceMatches(record: AfterSaleRecord, row: ReturnRecord) {
  return appliesToReturnRegistration(record) && record.shopId === row.shopId && record.returnId === row.id && !!record.orderNo && record.orderNo === row.orderNo
}

function currentPair(record: AfterSaleRecord, row: ReturnRecord) {
  const matches = afterSaleRecords.value.filter(other => other.no === record.no ||
    other.shopId === record.shopId && other.returnId === record.returnId && other.requestId === record.requestId && appliesToReturnRegistration(other))
  return matches.length === 1 && toRaw(matches[0]) === toRaw(record) && toRaw(resolveAfterSaleSource(record).row) === toRaw(row)
}

// 资格只控制对外创建。平台关闭或送达后，已有的仓单仍可查询、核实关联。
function platformGate(record: AfterSaleRecord, row: ReturnRecord) {
  const detail = visibleDetail(row)
  if (!detail || detail.readStatus.summary.status !== 'success') return { issue: '退货申请读取受限或失败，请核查来源' }
  const states = [row.state, row.status]
  if (isReturnClosed(row) || states.includes('RETURN_REJECTED')) return { notice: '申请已关闭或拒绝，已停止推仓。' }
  if (detail.keepItemInfo?.source === 'conflict') return { issue: '平台寄回要求有冲突，请核查' }
  if (row.keepItem || detail.keepItemInfo?.value === true || states.includes('ITEM_KEPT') || record.approvedReturnQty === 0) return { notice: '买家无需寄回，已停止推仓。' }
  if (isEscalated(row)) return { issue: '退货申请已升级纠纷，请核对寄回安排' }
  const active = detail.shipments.filter(shipment => shipment.active !== false)
  if (row.received || states.includes('ITEM_DELIVERED') || active.some(s => s.actualDeliveryDate || s.markAsReceived || s.deliveryStatus === 'DELIVERED' || s.trackingStatus === 'DELIVERED')) {
    return { logistics: '已送达，请查仓并关联已有仓单' }
  }
  // 本地未开放任何仓点的在途补报资格。
  if (states.includes('ITEM_SHIPPED') || active.some(s => s.actualShipDate || s.deliveryStatus === 'IN_TRANSIT' || s.trackingStatus === 'IN_TRANSIT')) {
    return { logistics: '包裹已寄出，仓点在途补报资格待核实，请先查仓' }
  }
  const ready = states.some(state => readyStates.has(state))
  const fixture = scopedFixture(row)
  if (fixture && fixture.mode !== 'application' && record.requestId === `seed-return-registration:${row.id}` && ready) return { ready: true }
  const latest = row.submissionAttempts?.filter(item => item.businessId === record.requestId).slice(-1)[0]
  const request = latest?.requestSnapshot
  if (latest?.outcome === 'unknown') return { issue: 'eBay 办理结果待核查' }
  if (latest?.outcome === 'failed') return { issue: 'eBay 办理失败' }
  if (latest?.outcome === 'confirmed' && latest.identity === JSON.stringify([returnKey(row), row.buyerId, row.orderNo]) &&
      request?.method === 'POST' && request.api !== 'return-graphql' && request.path === `/post-order/v2/return/${encodeURIComponent(row.id)}/decide` && request.body.keepOriginalItem === false) {
    if (request.body.decision === 'OFFER_RETURN' && ready && detail.keepItemInfo?.value === false) return { ready: true }
    if (request.body.decision === 'APPROVE' && (ready || states.some(state => preparingStates.has(state)))) return { ready: true }
  }
  if (record.source === '平台同步' && positive(record.approvedReturnQty)) return { issue: '平台已办理，请查仓核实原登记' }
  return { notice: '等待 eBay 确认买家需要寄回。' }
}

const addressParts = (address: ReturnAddress) => [address.name, address.addressLine1, address.addressLine2, address.city, address.stateOrProvince, address.postalCode, address.country]
const addressText = (address: ReturnAddress) => addressParts(address).filter(Boolean).join(', ')
const addressKey = (address: ReturnAddress) => JSON.stringify(addressParts(address).map(normalized))
const shipmentCarrier = (s: ReturnShipment) => s.carrierUsed?.trim() || s.carrierEnum?.trim() || s.carrierName?.trim()

// FULL 的运单与独立轨迹的读取状态分开。未有号的活动面单也必须参与唯一性和目的地核验。
function readParcel(row: ReturnRecord, supplemental?: TrackingInput) {
  const detail = visibleDetail(row)
  const active = detail?.shipments.filter(item => item.active !== false) ?? []
  const sourceConflict = !!detail?.shipments.some(item => item.registrationConflict)
  const validityUnknown = active.some(item => item.active !== true)
  const shipment = active[0]
  const multiple = active.length > 1 && (!shipment?.shipmentId || active.some(item =>
    item.shipmentId !== shipment.shipmentId || normalized(item.trackingNumber) !== normalized(shipment.trackingNumber) ||
    carrierKey(shipmentCarrier(item)) !== carrierKey(shipmentCarrier(shipment)) ||
    (item.destinationAddress && addressKey(item.destinationAddress)) !== (shipment.destinationAddress && addressKey(shipment.destinationAddress))))
  const unique = !multiple && !sourceConflict ? shipment : undefined
  const fixture = detail && scopedFixture(row)
  const address = !multiple && !sourceConflict ? unique?.destinationAddress ?? fixture?.confirmedAddress : undefined
  const addressSource = unique?.destinationAddress ? '本次退货面单目的地' : address ? '本次确认寄回地址' : ''
  const origin = unique?.originAddress ?? fixture?.verifiedOrigin
  const trackingNumber = unique?.trackingNumber.trim() || supplemental?.trackingNumber || ''
  const carrier = (unique && shipmentCarrier(unique)) || supplemental?.carrier || ''
  const addressConflict = !!(address && fixture?.confirmedAddress && addressKey(address) !== addressKey(fixture.confirmedAddress))
  const trackingConflict = !!(unique && supplemental && (normalized(trackingNumber) !== normalized(supplemental.trackingNumber) || carrierKey(carrier) !== carrierKey(supplemental.carrier)))
  return { address, addressSource, origin, trackingNumber, carrier, multiple, sourceConflict, validityUnknown, addressConflict, trackingConflict, platformNumber: unique?.trackingNumber.trim() }
}

function invalidTracking(row: ReturnRecord, number: string) {
  const key = normalized(number)
  if (!key) return '缺少退货跟踪号'
  if ([row.id, row.orderNo, row.detail?.rmaNumber, ...(row.outbounds ?? []).flatMap(o => [o.no, o.externalNo, o.tracking])].some(value => normalized(value) === key)) return '请使用本次退货运单，不能使用授权号、订单号或原发货单号'
  if (row.detail?.shipments.some(s => s.active === false && normalized(s.trackingNumber) === key)) return '退货面单已失效，请核实当前运单'
  return ''
}

function validSender(origin?: ReturnAddress) {
  return !!origin && !!origin.name.trim() && !!origin.addressLine1.trim() && !!origin.city.trim() && !!origin.postalCode.trim() &&
    /^[A-Z]{2}$/.test(origin.country) && (origin.country !== 'US' || /^[A-Z]{2}$/.test(origin.stateOrProvince)) && (origin.country !== 'AU' || !!origin.stateOrProvince.trim())
}

interface CheckedGoods { originalNo?: string; goods?: ReturnGoods[]; disposition?: string; issue?: string }
function readGoods(row: ReturnRecord, items: readonly ReturnRegistrationItemInput[], warehouse: ReturnWarehouseTarget, record?: AfterSaleRecord): CheckedGoods {
  const quantity = items.reduce((total, item) => total + (item.quantity ?? 0), 0)
  if (!items.length || !positive(quantity) || items.some(item => !positive(item.quantity) || !item.lineId) ||
      !positive(row.quantity) || quantity > row.quantity || row.detail?.quantityConflict ||
      record && (!positive(record.approvedReturnQty) || quantity !== record.approvedReturnQty)) return { issue: '退货商品与本次批准数量不一致，请核对' }
  // 当前 eBay 接入提供一个已核实的交易行。不得取首行遗漏同包内未能定位的其他商品。
  const item = items[0]
  if (!item?.lineId || items.length !== 1) return { issue: '需核清整包所有退货商品的归属' }
  const fixture = scopedFixture(row)
  if (fixture) {
    if (!row.detail?.itemId || !row.detail.transactionId || item.lineId !== JSON.stringify([row.detail.itemId, row.detail.transactionId]) || item.sku && item.sku !== fixture.sku) return { issue: '退货商品归属待确认' }
    if (warehouse.key !== fixture.warehouseKey || warehouse.provider !== fixture.provider) return { issue: '目标仓账号或仓点与已核实的退货资料不符' }
    const used = afterSaleRecords.value.reduce((sum, other) => {
      const attempt = other.returnRegistration?.attempt
      if (other.no === record?.no || !attempt || attempt.phase === 'failed' || attempt.request.warehouse.accountId !== warehouse.accountId || attempt.request.originalNo !== fixture.originalNo) return sum
      return sum + attempt.request.goods.reduce((count, line) => count + (line.lineId === item.lineId ? line.quantity : 0), 0)
    }, 0)
    if (quantity + used > fixture.quantity) return { issue: '超过原出库行可登记数量，请核对已推送及待核查的登记' }
    return { originalNo: fixture.originalNo, goods: [{ lineId: item.lineId, title: fixture.goods, systemSku: item.sku, quantity, warehouseSku: fixture.warehouseSku }], disposition: fixture.disposition }
  }
  const order = resolveReturnOrder(row, 共享订单.value)
  const orderItem = resolveReturnItem(row, 共享订单.value)
  if (!order || !orderItem || orderItem.externalLineId !== item.lineId) return { issue: '原订单商品关联待确认' }
  const matches = (row.outbounds ?? []).flatMap(context => {
    const outbound = resolveReturnOutbound(row, context, 仓库会话单据.value, 共享订单.value)
    const detail = outbound?.outboundDetail
    if (!outbound || !detail?.snapshotReliable || outbound.status !== '已出库') return []
    return detail.items.filter(line => line.sourceOrderNo === order.systemOrderNo && line.externalLineId === item.lineId && (line.shippedQuantity ?? 0) >= quantity)
      .map(line => ({ outbound, line }))
  })
  if (matches.length !== 1 || !matches[0]?.outbound.externalNo) return { issue: '原出库单或包裹参考号待核对' }
  const { outbound, line } = matches[0]
  if (outbound.provider !== warehouse.provider || outbound.account !== warehouse.account || outbound.warehouse !== warehouse.warehouse) return { issue: '目标仓点的原出库关联待确认' }
  if (!line.warehouseSku) return { issue: '缺少仓库 SKU 对应关系' }
  // 非专用样例没有已授权的服务、换标、费用和退货中心能力资料，不能用仓库默认策略代填。
  return { issue: '仓库退货服务与处理方式待确认', originalNo: outbound.externalNo }
}

// 跨申请查重，原仓扫描号、RMA 和退货跟踪号不能混用。未获店铺权限时只提示冲突。
function conflictingSales(number: string, carrier: string, record?: AfterSaleRecord) {
  if (!number) return []
  return afterSaleRecords.value.filter(other => {
    if (other.no === record?.no || !appliesToReturnRegistration(other)) return false
    const previous = other.returnRegistration?.attempt?.request
    const manual = returnRegistrationDemoFacts(other.returnId)
    const known = previous ?? (manual?.manualNo && manual.shopId === other.shopId && manual.orderNo === other.orderNo
      ? { trackingNumber: manual.tracking, carrier: 'USPS' } : undefined)
    return !!known && normalized(known.trackingNumber) === normalized(number) &&
      (!carrier || !known.carrier || carrierKey(known.carrier) === carrierKey(carrier))
  })
}

function checkRegistration(row: ReturnRecord, items?: readonly ReturnRegistrationItemInput[], record?: AfterSaleRecord, supplemental = record?.returnRegistration?.supplemental) {
  const parcel = readParcel(row, supplemental)
  const { address, addressSource, origin, trackingNumber, carrier } = parcel
  const match = address ? resolveReturnWarehouse({ shopId: row.shopId, site: row.marketplaceId, address }) : undefined
  const warehouse = match?.kind === 'matched' ? match.target : undefined
  const lines = warehouse && items ? readGoods(row, items, warehouse, record) : undefined
  const { issues, issueTypes, add } = diagnostics()
  if (!visibleDetail(row)) add('资料异常', '退货申请资料待确认')
  else if (parcel.sourceConflict) add('物流异常', '同一退货运单的面单或运输资料不一致，请核对来源')
  else if (parcel.multiple) add('物流异常', '存在多条活动退货运单，请核实唯一有效包裹')
  else if (parcel.validityUnknown) add('物流异常', '退货运单有效性待核实，暂不推仓')
  else {
    if (parcel.addressConflict) add('地址异常', '退货面单与本次确认寄回的地址冲突')
    if (!address) add('地址异常', '缺少本次实际退货地址，请核对面单或买家取得的地址')
    if (match?.kind === 'blocked') add('地址异常', match.reason)
    if (parcel.trackingConflict) add('物流异常', '平台和补录的退货运单不一致')
    const invalid = invalidTracking(row, trackingNumber)
    if (invalid) add(trackingNumber ? '物流异常' : '资料异常', invalid)
    if (trackingNumber && !carrier) add('资料异常', '缺少退货承运商')
    if (warehouse?.provider === '谷仓') {
      if (!validSender(origin)) add('资料异常', '缺少完整的退件寄出方地址')
      if (trackingNumber && !/^[A-Za-z0-9_-]{1,50}$/.test(trackingNumber)) add('物流异常', '退货跟踪号不符合谷仓格式')
    }
    if (warehouse?.provider === '出口易' && (trackingNumber.length > 100 || carrier.length > 100)) add('物流异常', '退货跟踪号或承运商超过出口易长度限制')
    if (lines?.issue) add(lines.issue.includes('仓点') ? '地址异常' : '商品异常', lines.issue)
  }
  const conflicts = conflictingSales(trackingNumber, carrier, record)
  const conflictNos = conflicts.filter(other => canViewAfterSale(other)).map(other => other.no)
  if (conflicts.length) add('重复异常', '同一退货运单已用于其他售后单，请核实包裹归属')
  const formattedAddress = address ? addressText(address) : undefined
  const request: RegistrationRequest | undefined = !issues.length && match?.kind === 'matched' && trackingNumber && formattedAddress && lines?.goods && lines.originalNo && lines.disposition
    ? { warehouse: match.target, mappingId: match.mapping.id, mappingVersion: match.mapping.version, addressText: formattedAddress, addressSource,
      trackingNumber, carrier, origin: origin && { ...origin }, originalNo: lines.originalNo, goods: lines.goods, disposition: lines.disposition } : undefined
  return { addressText: formattedAddress, addressSource, addressConflict: parcel.addressConflict, trackingNumber, carrier, warehouse, issues, issueTypes, request, goods: lines?.goods,
    disposition: lines?.disposition, originalNo: lines?.originalNo, conflictNos, platformNumber: parcel.platformNumber, multiple: parcel.multiple, sourceConflict: parcel.sourceConflict, validityUnknown: parcel.validityUnknown }
}

export function previewReturnRegistration(row: ReturnRecord, items?: readonly ReturnRegistrationItemInput[]) {
  const result = checkRegistration(row, items)
  return { addressText: result.addressText, warehouseName: result.warehouse?.warehouse, trackingNumber: result.trackingNumber, issue: result.issues[0] }
}

function dispositionView(attempt?: RegistrationAttempt, policy?: string) {
  const disposition = policy === 'NS' ? '拍照暂存' : policy === '1' ? '质检' : policy === 'ApplyReturnToShelves' ? '重新上架' : '—'
  const deadline = attempt?.storedAt ? new Date(Date.parse(attempt.storedAt) + 15 * day).toISOString() : undefined
  let task = ''
  if (attempt?.phase === 'created' && !attempt.dispositionResult) {
    if (attempt.state === 'WP') task = '仓库待客户处理，请核对处置要求'
    if (policy === 'NS' && attempt.state === 'OC') {
      const left = deadline ? Date.parse(deadline) - Date.now() : undefined
      task = left === undefined ? '暂存起算时间待核实，请立即查仓' : left <= 0 ? '暂存已逾期，请立即核实仓库处置结果'
        : left <= 3 * day ? '暂存即将到期，请尽快在仓库办理处置' : '拍照暂存待处理，请在截止时间前办理'
    }
  }
  return { disposition, deadline, task, owner: task || deadline ? '仓储运营' : '', dispositionResult: attempt?.dispositionResult ?? '—' }
}

function goodsView(record: AfterSaleRecord, goods: ReturnGoods[], hidden: boolean) {
  const total = record.warehouseReceipts?.length ? afterSaleFacts(record).receivedQty : undefined
  return goods.map(item => {
    const receipts = record.warehouseReceipts?.filter(line => line.lineId === item.lineId)
    const receivedQty = total == null || !receipts?.length ? undefined : [...new Map(receipts.map(line =>
      [warehouseReceiptKey(line), line.quantity])).values()].reduce((count, n) => count + n, 0)
    return { ...item, title: hidden ? '平台已隐藏商品内容' : item.title, receivedQty,
      difference: receivedQty == null ? undefined : receivedQty - item.quantity }
  })
}

export function returnRegistrationView(record: AfterSaleRecord, source?: ReturnRecord) {
  const row = source && sourceMatches(record, source) && !source.detail?.contentOnHold && canViewAfterSale(record) ? source : undefined
  const attempt = row ? record.returnRegistration?.attempt : undefined
  const check = row ? checkRegistration(row, record.items, record) : undefined
  const gate = row ? platformGate(record, row) : undefined
  const ready = !!gate?.ready
  const manual = row && scopedFixture(row)?.mode === 'manual'
  const paused = !attempt && (!!record.returnRegistration?.paused || !!manual)
  const canOperate = !!row && !!visibleDetail(row) && !attempt
  const goods = goodsView(record, attempt?.request.goods ?? check?.goods ?? [], !!row?.detail?.itemOnHold)
  const disposition = dispositionView(attempt, attempt?.request.disposition ?? check?.disposition)
  const { issues, issueTypes, add } = diagnostics()
  let notice = ''
  if (!row) add('资料异常', '来源申请不可用，请先核实关联和权限')
  else if (!attempt) {
    if (paused) add('结果异常', manual ? '仓后台已有登记，请关联原仓单' : '已暂停自动推送，请核查并关联已有仓单')
    if (gate?.issue) add('资料异常', gate.issue)
    if (gate?.logistics && !manual) add('物流异常', gate.logistics)
    if ((ready || paused) && check) {
      issues.push(...check.issues)
      for (const type of check.issueTypes) if (!issueTypes.includes(type)) issueTypes.push(type)
    }
    notice = gate?.notice || (ready && !paused && check?.request ? '资料齐全，待推送。' : '')
  } else {
    if (attempt.phase === 'unknown') add('结果异常', '创建结果待核查')
    if (attempt.phase === 'failed') add('推送异常', '仓库拒绝创建，原出库单退货资格未通过。已停止推送，请人工核查')
    if (attempt.syncError) add('同步异常', '仓库状态同步失败，保留上次结果')
    if (!visibleDetail(row)) add('资料异常', '来源资料受限或读取失败，请核对原登记')
    else if (check) {
      if (check.multiple || check.issueTypes.includes('物流异常') || normalized(check.trackingNumber) !== normalized(attempt.request.trackingNumber) ||
          carrierKey(check.carrier) !== carrierKey(attempt.request.carrier)) add('物流异常', '当前退货运单与原登记不一致，请核查原仓单')
      if (check.addressConflict || !check.multiple && !check.sourceConflict && normalized(check.addressText) !== normalized(attempt.request.addressText) ||
          check.warehouse && check.warehouse.key !== attempt.request.warehouse.key) add('地址异常', '当前退货地址或仓点与原登记不一致，请核查原仓单')
      if (check.issueTypes.includes('商品异常')) add('商品异常', '当前商品或数量与原登记不一致，请核查原仓单')
    }
    if (attempt.phase === 'created') {
      if (!attempt.number) notice = '仓库已确认创建，仓库流水号待回查。'
      if (attempt.state === 0 || attempt.state === '0' || attempt.state === 'PD') add('结果异常', '仓库草稿待提交，请核实原仓单')
      if ([6, '6', 'CD', 'VO', 'STOP'].includes(attempt.state ?? '')) add('结果异常', '仓单已取消、废弃或终止，请核查包裹去向')
      if (goods.some(line => line.difference != null && line.difference !== 0)) add('收货异常', '仓库实收数量与登记数量不一致')
      if (record.warehouseReceipts?.length && goods.length && goods.every(line => line.receivedQty == null)) add('收货异常', '仓库实收凭证归属或数量待核实')
      if (disposition.task) add('处置异常', disposition.task)
    }
  }
  const flows: WarehouseFlow[] = attempt?.flows ?? (attempt?.number ? [{ number: attempt.number, state: attempt.state }] : [])
  return {
    status: (row ? attempt : record.returnRegistration?.attempt)?.phase === 'created' ? '已创建' : '未创建', attempt, check, issues, issueTypes, ready, notice, paused,
    canPause: canOperate && !paused && (ready || !!gate?.logistics || record.source === '平台同步'),
    canResume: canOperate && paused && !manual && ready, canLink: canOperate && paused,
    canSupplement: canOperate && ready && !check?.platformNumber && !check?.multiple && !check?.sourceConflict && !check?.validityUnknown, canValidate: canOperate && ready && !paused,
    canRefresh: !!attempt && attempt.phase !== 'failed', willSubmit: !!check?.request && ready && !attempt && !manual,
    method: attempt?.method ?? '—', goods, flows, ...disposition, registrationTracking: attempt?.request.trackingNumber ?? check?.trackingNumber ?? '',
    conflictNos: attempt ? [] : check?.conflictNos ?? [],
  } as const
}

function localRegistration(record: AfterSaleRecord): ReturnRegistration {
  record.returnRegistration ??= { reference: `RR-${record.no}` }
  return record.returnRegistration
}
function logRegistration(record: AfterSaleRecord, action: string, content: string, operator = activeAfterSaleActor.value.name, at?: string) {
  record.logs ??= []
  record.logs.push(createCustomerServiceLog(operator, action, content, '已记录', at))
}

// 本地仓方回执。只有带独立实收凭证的样例才写入实收，不从状态码推算。
function receive(record: AfterSaleRecord, attempt: RegistrationAttempt, receiptNo: string, quantity: number) {
  const lineId = attempt.request.goods[0]?.lineId
  const { warehouse, accountId } = attempt.request.warehouse
  if (!lineId || record.warehouseReceipts?.some(line => line.accountId === accountId && line.receiptNo === receiptNo && line.lineId === lineId)) return
  record.warehouseReceipts ??= []
  record.warehouseReceipts.push({ receiptNo, accountId, warehouse, lineId, quantity })
}

const statusStages = {
  谷仓: [1, 4, 5],
  万邑通: ['OD', 'RE', 'OC'],
  出口易: ['WaitReceiving', 'Processing', 'CompletedProcessing'],
} as const

function readWarehouseResult(record: AfterSaleRecord, attempt: RegistrationAttempt, now: string) {
  const provider = attempt.request.warehouse.provider
  attempt.number ??= `${provider === '万邑通' ? 'RT' : provider === '谷仓' ? 'GC-R' : 'CK1-R'}-${record.no}`
  if (provider === '万邑通') attempt.rma ??= `RMA-${record.no}`
  const stages = statusStages[provider]
  attempt.index = Math.min(attempt.index + 1, stages.length - 1)
  attempt.state = stages[attempt.index]
  attempt.lookupAt = now
  if (attempt.syncError) attempt.syncError = false
  if (record.returnId === 'DEMO-RT-WH-CK1') {
    attempt.flows = [{ number: attempt.number, state: attempt.state }, { number: `${attempt.number}-02`, state: attempt.state }]
    if (attempt.index >= 1) for (const flow of attempt.flows) receive(record, attempt, `RCV-${flow.number}`, 1)
  }
  if (attempt.index >= 1 && ['DEMO-RT-WH-GC', 'DEMO-RT-WH-SHORT', 'DEMO-RT-WH-DUE'].includes(record.returnId)) {
    receive(record, attempt, `DEMO-RETURN-RECEIPT-${record.returnId}`, 1)
  }
  if (attempt.state === 'OC' && attempt.request.disposition === 'NS') {
    if (attempt.storedAt) attempt.dispositionResult = '仓方已确认后续上架'
    else attempt.storedAt = record.returnId === 'DEMO-RT-WH-DUE' ? new Date(Date.parse(now) - 13 * day).toISOString() : now
  }
}

/** 唯一创建入口。当前会话先占用原售后单并冻结快照，再应用结果，明确拒绝也不释放。 */
export function syncReturnRegistration(record: AfterSaleRecord, row: ReturnRecord) {
  if (!sourceMatches(record, row) || record.returnRegistration?.attempt || record.returnRegistration?.paused || !currentPair(record, row)) return
  const fixture = scopedFixture(row)
  if (fixture?.mode === 'manual' || !platformGate(record, row).ready) return
  const request = checkRegistration(row, record.items, record).request
  if (!request) return
  const now = new Date().toISOString()
  const historical = ['DEMO-RT-WH-DUE', 'DEMO-RT-WH-SHORT'].includes(row.id)
  const at = historical ? new Date(Date.parse(record.createdAt) + day).toISOString() : now
  const registration = localRegistration(record)
  registration.attempt = { request, method: '系统推送', phase: 'unknown', at, index: -1 }
  const attempt = registration.attempt
  attempt.phase = fixture?.mode === 'unknown' || fixture?.mode === 'failed' ? fixture.mode : 'created'
  if (attempt.phase === 'created' && request.warehouse.provider !== '出口易') {
    if (historical) attempt.index = row.id === 'DEMO-RT-WH-SHORT' ? 0 : 1
    readWarehouseResult(record, attempt, now)
  }
  const summary = attempt.phase === 'created' ? '仓库确认创建' : attempt.phase === 'unknown' ? '创建结果待核查' : '仓库拒绝创建，原出库单退货资格未通过'
  logRegistration(record, '退货登记', `${registration.reference} · ${request.warehouse.warehouse} · ${summary}`, '系统', at)
}

export function pauseReturnRegistration(record: AfterSaleRecord, row: ReturnRecord) {
  if (!currentPair(record, row) || !returnRegistrationView(record, row).canPause) return '当前无法暂停，请核对原登记'
  localRegistration(record).paused = true
  logRegistration(record, '暂停自动推送', '转人工核查仓库登记')
  return ''
}

export function resumeReturnRegistration(record: AfterSaleRecord, row: ReturnRecord) {
  if (!currentPair(record, row) || !returnRegistrationView(record, row).canResume) return '当前无法恢复，请先核实仓库是否已有登记'
  localRegistration(record).paused = false
  logRegistration(record, '恢复自动推送', '已核实无人工仓单，按当前资料重新校验')
  syncReturnRegistration(record, row)
  return ''
}

export function previewVerifiedReturnTracking(record: AfterSaleRecord, row: ReturnRecord, input: TrackingInput) {
  const supplemental = { trackingNumber: input.trackingNumber.trim(), carrier: input.carrier.trim(), evidence: input.evidence.trim(), operator: activeAfterSaleActor.value.name }
  const { trackingNumber, carrier, evidence } = supplemental
  const view = returnRegistrationView(record, row)
  const error = !view.canSupplement || !currentPair(record, row) ? '当前不能补录退货运单，请核对来源和原登记'
    : !trackingNumber || trackingNumber.length > 100 || !carrier || carrier.length > 100 || !evidence ? '请填写有效的跟踪号、承运商及凭证来源'
    : view.check?.warehouse?.provider === '谷仓' && !/^[A-Za-z0-9_-]{1,50}$/.test(trackingNumber) ? '退货跟踪号不符合谷仓格式'
    : invalidTracking(row, trackingNumber)
  if (error) return { willSubmit: false, issue: error, error }
  const check = checkRegistration(row, record.items, record, supplemental)
  return { willSubmit: !view.paused && !!check.request, issue: check.issues[0] || (view.paused ? '已暂停自动推送' : ''), error: '', supplemental }
}

export function addVerifiedReturnTracking(record: AfterSaleRecord, row: ReturnRecord, input: TrackingInput) {
  const { supplemental, error } = previewVerifiedReturnTracking(record, row, input)
  if (!supplemental) return error
  localRegistration(record).supplemental = supplemental
  logRegistration(record, '补录退货运单', '已保存本次登记的运单凭证')
  syncReturnRegistration(record, row)
  return ''
}

export function refreshReturnWarehouse(record: AfterSaleRecord) {
  const attempt = record.returnRegistration?.attempt
  const row = resolveAfterSaleSource(record).row
  if (!row || !currentPair(record, row) || !returnRegistrationView(record, row).canRefresh || !attempt) return '当前没有可查询的仓库登记'
  if (attempt.phase === 'unknown') {
    if (!attempt.queried) {
      attempt.queried = true
      logRegistration(record, '查询创建结果', '尚未查到唯一匹配的仓单，保留原登记')
      return '尚未查到唯一匹配的仓单，请稍后继续查询。'
    }
    attempt.phase = 'created'
    logRegistration(record, '查询创建结果', '核实原仓退货单，已补回创建结果')
  }
  if (record.returnId === 'DEMO-RT-WH-CHECK' && attempt.index === 0 && attempt.syncError === undefined) {
    attempt.syncError = true
    logRegistration(record, '刷新仓库状态', '查询未取得新状态，保留上次结果')
    return '仓库状态同步失败，已保留上次结果。'
  }
  readWarehouseResult(record, attempt, new Date().toISOString())
  logRegistration(record, '刷新仓库状态', `仓库状态 ${attempt.state}${attempt.dispositionResult ? ' · ' + attempt.dispositionResult : ''}`)
  return ''
}

export function registrationDemoWarehouseNumber(record: AfterSaleRecord) {
  return returnRegistrationDemoFacts(record.returnId)?.manualNo
}

export function linkExistingReturnWarehouse(record: AfterSaleRecord, row: ReturnRecord, warehouseNo: string) {
  const fixture = scopedFixture(row)
  const view = returnRegistrationView(record, row)
  const request = view.check?.request
  const number = warehouseNo.trim()
  if (!view.canLink || !currentPair(record, row) || !fixture?.manualNo || number !== fixture.manualNo || !request || request.trackingNumber !== fixture.tracking ||
      carrierKey(request.carrier) !== 'USPS' || request.goods[0]?.quantity !== fixture.quantity) return '未能核实本次仓单，请检查仓账号、运单及商品归属'
  if (afterSaleRecords.value.some(other => {
    const attempt = other.returnRegistration?.attempt
    return attempt?.request.warehouse.accountId === request.warehouse.accountId && (attempt.number === number || attempt.flows?.some(flow => flow.number === number))
  })) return '该仓单已关联其他登记'
  const registration = localRegistration(record)
  registration.paused = false
  registration.attempt = { request, method: '人工关联', phase: 'created', at: new Date().toISOString(), number, index: -1 }
  logRegistration(record, '关联已有仓单', `已核实并关联 ${request.warehouse.warehouse} 原退货单 ${number}`)
  return ''
}
