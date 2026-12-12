import { ref, watch } from 'vue'
import { activeAfterSaleActor, canViewAfterSale, type AfterSaleActor } from './权限'
import { resolveReshipOrderIdentity } from './重发订单关联'
export { afterSaleActors, activeAfterSaleActor, canViewAfterSale, type AfterSaleActor } from './权限'
import { createCustomerServiceLog, type CustomerServiceLog } from '@/组件/客服日志/日志工具'
import type { 全渠道订单, 订单路由, 金额 } from '../全渠道订单/类型'
import { 创建手工订单, 创建手工订单草稿, 原订单关联阻断原因, 校验手工订单, 手工订单路由, type 手工订单草稿 } from '../手工订单/模型'
import { 共享订单 } from '../订单处理/演示会话'
import { 查找所选仓库物流, 路由仓库键 } from '../订单处理/仓库物流选择模型'
import { resolveReturnItem, resolveReturnOrder } from '../eBay退换货申请/关联导航'
import { formatMinor, parseMoney } from '../eBay退换货申请/接口契约'
import { returnPlatformPresentation } from '../eBay退换货申请/模型'
import { resolveAfterSaleSource } from './来源关联'
import { resolveMailAfterSaleSource, resolveMailReshipGoods } from '../eBay站内信/重发来源'
import { mailOperationReason } from '../eBay站内信/权限与协作'
import type { ReturnRegistration } from './退货登记'
import type { DisputeRecord, InquiryRefund } from '../eBay纠纷/类型'
import { afterSaleSourceId, afterSaleSourceKind, resolveInquiryAfterSaleContext, resolveInquiryAfterSaleSource,
  type AfterSaleOrigin, type AfterSaleSourceKind, type AfterSaleSourceLine, type InquiryAfterSaleOrigin } from './来源身份'
export { afterSaleSourceId, afterSaleSourceKind, resolveInquiryAfterSaleContext, resolveInquiryAfterSaleSource,
  type AfterSaleSourceKind } from './来源身份'

export type AfterSaleKind = '全额退款' | '部分退款' | '退货' | '重发'
export const afterSaleKinds: AfterSaleKind[] = ['全额退款', '部分退款', '退货', '重发']
export const afterSaleReasons = [
  '平台退款', '质量问题', '未收到', '破损', '分开发货', '不合适', '描述不符', '发错货', '缺货', '少件', '买家平台退款',
  '无理由退货', '仓库退回', '退快递费', '少配件', '退差价', '派送失败退回了', '客户抱怨物流问题', '退货已签收', '修改好评', '客户要取消', '运费太贵',
]
export interface AfterSaleItem { lineId: string; sku?: string; title: string; quantity: number; reason: string }
export interface AfterSaleInput extends AfterSaleOrigin {
  requestId: string
  shopName: string
  systemOrderNo?: string
  kind: AfterSaleKind
  items: AfterSaleItem[]
  note?: string
  platformReason?: string
  amount?: 金额
  actionLabel?: string
  reshipDraft?: 手工订单草稿
}
export interface AfterSaleRecord extends AfterSaleInput {
  no: string
  platform: 'eBay'
  source: '本地办理' | '平台同步'
  approval: '待审核' | '已审核' | null
  createdBy: string
  createdAt: string
  reviewedBy?: string
  reviewedAt?: string
  executionResult: string
  executionError?: string
  inquiryRefundAttempts?: InquiryRefundAttempt[]
  actualAmount?: 金额
  /** 本次退货安排有独立平台确认后记录；免寄回为零。 */
  approvedReturnQty?: number
  returnRegistration?: ReturnRegistration
  /** 单次售后关联的仓库实收行；本原型仅有来源明确的虚构只读样例。 */
  warehouseReceipts?: Array<{ accountId?: string; receiptNo: string; warehouse: string; lineId: string; quantity: number }>
  manualOrderNo?: string
  reshipRoute?: 订单路由
  /** 仅记录本单真实发生的本地操作及来源结果更新，历史缺失不补造。 */
  logs?: CustomerServiceLog[]
  /** 主动只读核查的实际人员与取得时刻；不作为退款、退货或发运成功事实。 */
  resultCheck?: { at: string; status: 'success' | 'failed' | 'unconfirmed'; message: string; operator: string; sourceSucceededAt?: string }
}
export const afterSaleRecords = ref<AfterSaleRecord[]>([])
function findUniqueAfterSale(no: string): AfterSaleRecord | undefined {
  if (!no.trim()) return
  const matches = afterSaleRecords.value.filter(record => record.no === no)
  if (matches.length === 1) return matches[0]
}
function addLog(record: AfterSaleRecord, operator: string, action: string, content: string, result: string, at?: string) {
  ;(record.logs ??= []).push(createCustomerServiceLog(operator, action, content, result, at))
}
watch(() => afterSaleRecords.value.filter(record => record.manualOrderNo).map(record => {
  const order = resolveReshipOrderIdentity(record, 共享订单.value)
  return { no: record.no, orderNo: record.manualOrderNo!, status: order?.processingStatus || '',
    parcels: order?.fulfillmentOrders.filter(parcel => parcel.isActive).map(parcel => `${parcel.fulfillmentOrderNo}：${parcel.status}`).sort().join('；') || '' }
}), (rows, previous) => {
  for (const row of rows) {
    const before = previous?.find(item => item.no === row.no && item.orderNo === row.orderNo)
    if (!before || !row.status || before.status === row.status && before.parcels === row.parcels) continue
    const record = findUniqueAfterSale(row.no)
    if (record) addLog(record, '系统', '重发执行结果更新', `手工订单 ${row.orderNo}；OMS 处理状态：${before.status || '未取得'} → ${row.status}${row.parcels ? `；履约进展：${row.parcels}` : ''}`, '已更新')
  }
}, { flush: 'sync' })
export interface AfterSaleResult { ok: boolean; message: string; record?: AfterSaleRecord; reused?: boolean }

export function canApproveReship(record: AfterSaleRecord, actor = activeAfterSaleActor.value): boolean {
  return record.kind === '重发' && record.approval === '待审核' && actor.canApprove && canViewAfterSale(record, actor) && canViewAfterSale({ shopId: record.reshipDraft?.storeId || record.shopId }, actor)
}
export function recordsForReturn(shopId: string, returnId: string): AfterSaleRecord[] {
  return recordsForSource(shopId, 'RETURN', returnId)
}

export function recordsForSource(shopId: string, kind: AfterSaleSourceKind, id: string, actor = activeAfterSaleActor.value): AfterSaleRecord[] {
  if (!id || !canViewAfterSale({ shopId }, actor)) return []
  return afterSaleRecords.value.filter(record => record.shopId === shopId && afterSaleSourceKind(record) === kind && afterSaleSourceId(record) === id)
}

function currentSource(input: AfterSaleInput, allowMissingOrderNo = false) {
  if (afterSaleSourceKind(input) !== 'RETURN') return
  const source = resolveAfterSaleSource(input).row
  return source && (allowMissingOrderNo || source.orderNo === input.orderNo) ? source : undefined
}

type WarehouseReceipt = NonNullable<AfterSaleRecord['warehouseReceipts']>[number]
/** 新凭证按仓账号隔离。仅历史样例无账号，沿用仓库身份；同仓混用两种身份时不能重复计收。 */
export function warehouseReceiptKey(line: WarehouseReceipt) {
  return JSON.stringify([line.accountId?.trim() ? 'account' : 'legacy', line.accountId?.trim() || line.warehouse.trim(), line.receiptNo.trim(), line.lineId])
}
function receiptIdentityConflict(line: WarehouseReceipt, other: WarehouseReceipt) {
  if (line.lineId !== other.lineId || line.receiptNo.trim() !== other.receiptNo.trim()) return false
  return line.accountId?.trim() && other.accountId?.trim()
    ? line.accountId.trim() === other.accountId.trim() : line.warehouse.trim() === other.warehouse.trim()
}
/** 未知、冲突或跨售后单重复认领时保留待核实。 */
function receivedQuantity(record: AfterSaleRecord): number | undefined {
  if (record.kind !== '退货' || !record.warehouseReceipts?.length) return
  const target = record.returnRegistration?.attempt?.request.warehouse
  const seen = new Map<string, number>()
  for (const line of record.warehouseReceipts) {
    if (target && (line.accountId?.trim() !== target.accountId || line.warehouse.trim() !== target.warehouse)) return
    if (!line.receiptNo.trim() || !line.warehouse.trim() || !record.items.some(i => i.lineId === line.lineId) || !Number.isSafeInteger(line.quantity) || line.quantity < 0) return
    const key = warehouseReceiptKey(line)
    if (seen.has(key) && seen.get(key) !== line.quantity) return
    if (record.warehouseReceipts.some(other => receiptIdentityConflict(line, other) && warehouseReceiptKey(other) !== key)) return
    if (afterSaleRecords.value.some(r => r.no !== record.no && r.warehouseReceipts?.some(other => receiptIdentityConflict(line, other)))) return
    seen.set(key, line.quantity)
  }
  return [...seen.values()].reduce((sum, quantity) => sum + quantity, 0)
}

export function afterSaleFacts(record: AfterSaleRecord) {
  if (afterSaleSourceKind(record) === 'BUYER_MESSAGE') {
    return { platformState: '—', platformStateCode: '', platformStatus: '—', platformStatusCode: '',
      platformReadNote: '', approvedReturnQty: undefined, receivedQty: undefined }
  }
  if (afterSaleSourceKind(record) === 'INR_REQUEST') {
    const { row, issue } = resolveInquiryAfterSaleSource(record)
    return {
      platformState: row?.inquiry?.state || '状态待核实', platformStateCode: '',
      platformStatus: row?.statusText || '总体状态待核实', platformStatusCode: row?.status || '', platformReadNote: issue,
      approvedReturnQty: undefined, receivedQty: undefined,
    }
  }
  // SUMMARY 可省略 orderId；展示按店铺＋Return ID 读取，已知原单身份冲突才阻断。
  const source = currentSource(record, true)
  return {
    ...returnPlatformPresentation(source),
    approvedReturnQty: record.kind === '退货' ? record.approvedReturnQty : undefined,
    receivedQty: receivedQuantity(record),
  }
}

export function afterSaleReturnSummary(shopId: string, returnId: string) {
  const records = recordsForReturn(shopId, returnId)
  const amounts = new Map<string, bigint>()
  let approvedReturnQty: number | undefined, receivedQty: number | undefined
  let hasUnverifiedRefund = false, hasUnverifiedReceipt = false
  for (const record of records) {
    if (record.kind === '退货') {
      if (record.approvedReturnQty !== undefined) approvedReturnQty = (approvedReturnQty ?? 0) + record.approvedReturnQty
      const received = receivedQuantity(record)
      if (received !== undefined) receivedQty = (receivedQty ?? 0) + received
      else if (record.approvedReturnQty !== 0) hasUnverifiedReceipt = true
    }
    if (record.kind !== '全额退款' && record.kind !== '部分退款') continue
    const amount = record.actualAmount
    const value = amount && parseMoney(amount.value, amount.currency)
    if (value == null || !amount) { hasUnverifiedRefund = true; continue }
    amounts.set(amount.currency, (amounts.get(amount.currency) ?? 0n) + value)
  }
  return { count: records.length, approvedReturnQty, receivedQty, hasUnverifiedReceipt, hasUnverifiedRefund,
    actualAmounts: [...amounts].map(([currency, value]) => ({ currency, value: formatMinor(value, currency) })) }
}

export function hasUnresolvedOrCompletedInquiryRefund(inquiry: DisputeRecord['inquiry']): boolean {
  return ['UNKNOWN', 'ACCEPTED', 'COMPLETED'].includes(inquiry?.refundOutcome || '') || Boolean(inquiry?.refunds?.some(refund =>
    !refund.id.trim() || (refund.statusCode !== 'FAILED' && refund.statusCode !== 'REJECTED')))
}

function inquiryReshipStageBlock(source: DisputeRecord): string {
  if (source.kind !== 'INR_REQUEST' || source.status !== 'OPEN' || source.owner === '已结束' ||
      source.links.some(link => link.kind === 'EBAY_CASE')) return '当前未收到货请求已结束或已升级，请核实后再安排补寄'
  const refundConflict = afterSaleRecords.value.some(record => record.kind === '全额退款' && record.shopId === source.shopId &&
    afterSaleSourceKind(record) === 'INR_REQUEST' && afterSaleSourceId(record) === source.id && record.orderNo === source.orderId &&
    hasInquiryRefundConflict(record))
  if (source.pending || refundConflict || hasUnresolvedOrCompletedInquiryRefund(source.inquiry)) {
    return '请先核实本请求的在途办理及退款结果，再安排补寄'
  }
  return ''
}

export function canShowInquiryReship(source: DisputeRecord, actor = activeAfterSaleActor.value): boolean {
  return !inquiryReshipStageBlock(source) && canViewAfterSale(source, actor)
}

function inquiryReshipEligibility(source: DisputeRecord): string {
  const stageBlock = inquiryReshipStageBlock(source)
  if (stageBlock) return stageBlock
  if (source.inquiry?.inquiryContentOnHold) return '本次请求商品资料受限，请先核实'
  const context = resolveInquiryAfterSaleContext(source)
  if (!context) return '原订单、本次涉及商品行、系统 SKU 或数量尚未核实'
  return 原订单关联阻断原因(context.order.systemOrderNo).join('；')
}

export function inquiryReshipBlockReason(source: DisputeRecord, actor = activeAfterSaleActor.value): string {
  return canViewAfterSale(source, actor) ? inquiryReshipEligibility(source) : '当前人员没有该店铺的办理权限'
}

/** 跨申请只提示可靠的同店同原单同商品行记录。跨来源总量规则仍由业务另行确认。 */
export function priorInquiryReshipRecords(source: DisputeRecord, actor = activeAfterSaleActor.value): AfterSaleRecord[] {
  if (!canViewAfterSale(source, actor)) return []
  const context = resolveInquiryAfterSaleContext(source)
  if (!context) return []
  const lineIds = new Set(context.lines.map(line => line.lineId))
  return afterSaleRecords.value.filter(record => record.kind === '重发' && record.shopId === source.shopId &&
    record.orderNo === source.orderId && record.systemOrderNo === context.order.systemOrderNo &&
    record.items.some(item => lineIds.has(item.lineId)))
}

function validateInquiryAfterSale(input: AfterSaleInput, ownNo?: string): string[] {
  const { row, issue } = resolveInquiryAfterSaleSource(input)
  if (!row) return [issue]
  if (input.kind !== '全额退款' && input.kind !== '重发') return ['未收到货请求不适用此售后处理方式']
  const context = resolveInquiryAfterSaleContext(row)
  if (!context || context.order.systemOrderNo !== input.systemOrderNo) return ['原订单、本次涉及商品行、系统 SKU 或数量尚未核实']
  const isReship = input.kind === '重发'
  const lines = new Map(context.lines.map(line => [line.lineId, line]))
  if ((!isReship && input.items.length !== lines.size) || input.items.some(item => {
    const line = lines.get(item.lineId)
    return !line || item.sku !== line.sku || (!ownNo && item.title !== line.title) ||
      (isReship ? item.quantity > line.maxQuantity : item.quantity !== line.maxQuantity)
  })) return ['本次售后商品、SKU 或数量与已核实的原订单商品行不一致']
  if (!isReship) {
    const estimate = row.inquiry?.refundEstimate
    if (!estimate || !input.amount || estimate.currency !== input.amount.currency ||
      parseMoney(estimate.value, estimate.currency) !== parseMoney(input.amount.value, input.amount.currency)) return ['本次平台预计退款金额或币种已变化，请重新核对']
    return []
  }
  // 可用性在提交和审核时复核，不能通过售后管理绕过当前原请求的门禁。
  const blockReason = inquiryReshipEligibility(row)
  if (blockReason) return [blockReason]
  const reserved = afterSaleRecords.value.filter(record => record.no !== ownNo && record.kind === '重发' &&
    record.shopId === input.shopId && afterSaleSourceKind(record) === 'INR_REQUEST' && afterSaleSourceId(record) === row.id)
  if (reserved.some(record => record.orderNo !== input.orderNo || record.systemOrderNo !== input.systemOrderNo)) {
    return ['本请求已有重发售后单的原订单关联存在冲突，请先核实']
  }
  const exceeds = input.items.some(item => item.quantity + reserved.flatMap(record => record.items)
    .filter(other => other.lineId === item.lineId).reduce((quantity, other) => quantity + other.quantity, 0) > lines.get(item.lineId)!.maxQuantity)
  return exceeds ? ['本次与已有待审或已审重发数量合计超出请求数量，请查看关联售后单'] : []
}

function validateReship(input: AfterSaleInput, ownNo?: string): string[] {
  const source = currentSource(input)
  if (!source) return ['未找到唯一匹配的来源店铺、申请及原订单']
  if (source.detail?.readStatus.summary.status !== 'success' || source.detail.readStatus.detail.status !== 'success') return ['退货申请资料读取不完整，请先刷新并核实商品']
  const order = resolveReturnOrder(source, 共享订单.value)
  const item = resolveReturnItem(source, 共享订单.value)
  if (!order || !item?.systemSku || item.skuResolutionStatus !== '成功' || !order.systemOrderNo || order.systemOrderNo !== input.systemOrderNo) return ['原订单或本次申请对应的系统商品尚未核实']
  if (source.detail?.contentOnHold || source.detail?.itemOnHold || source.detail?.quantityConflict) return ['申请商品资料受限或数量存在冲突，请先核实']
  const quantity = source.quantity
  if (!quantity || !Number.isSafeInteger(quantity) || quantity < 1) return ['申请商品数量不明，请先核实']
  const errors = 原订单关联阻断原因(order.systemOrderNo)
  const selected = input.items[0]
  if (input.items.length !== 1 || !selected || selected.lineId !== item.externalLineId || selected.sku !== item.systemSku) {
    errors.push('重发商品、数量须与本次申请对应的原订单商品行一致')
  } else {
    const reserved = afterSaleRecords.value
      .filter(r => r.no !== ownNo && r.kind === '重发' && r.shopId === input.shopId && r.returnId === input.returnId)
      .flatMap(r => r.items).filter(i => i.lineId === item.externalLineId).reduce((n, i) => n + i.quantity, 0)
    if (selected.quantity + reserved > Math.min(quantity, item.orderedQuantity)) errors.push('本次与已有待审或已审重发数量合计超出申请数量，请查看关联售后单')
  }
  return errors
}

export function mailReshipAllowance(order: 全渠道订单, lines: AfterSaleSourceLine[], ownNo?: string) {
  const quantities = new Map(lines.map(line => [line.lineId, 0]))
  const prior = afterSaleRecords.value.filter(record => record.no !== ownNo && record.kind === '重发' &&
    afterSaleSourceKind(record) === 'BUYER_MESSAGE' && record.shopId === order.storeId && record.orderNo === (order.platformOrderId || order.platformOrderNo))
  for (const record of prior) {
    if (record.systemOrderNo !== order.systemOrderNo || record.buyerId !== order.buyerExternalId) return { issue: '原订单已有站内信重发记录的身份不一致，请先核实', lines: [] }
    for (const item of record.items) {
      const line = lines.find(l => l.lineId === item.lineId)
      if (!line || line.sku !== item.sku || !Number.isSafeInteger(item.quantity) || item.quantity <= 0) return { issue: '原订单已有站内信重发明细存在冲突，请先核实', lines: [] }
      quantities.set(item.lineId, quantities.get(item.lineId)! + item.quantity)
    }
  }
  return { issue: '', lines: lines.map(line => ({ ...line, remainingQuantity: Math.max(0, line.maxQuantity - quantities.get(line.lineId)!) })) }
}

function validateMailReship(input: AfterSaleInput, ownNo?: string): string[] {
  if (input.kind !== '重发') return ['买家来信仅支持创建重发售后单']
  const source = resolveMailAfterSaleSource(input, Boolean(ownNo))
  if (source.issue) return [source.issue]
  const goods = resolveMailReshipGoods(source)
  if (!goods || goods.order.systemOrderNo !== input.systemOrderNo) return ['来信关联的原订单、商品行或系统 SKU 尚未核实']
  const blocked = 原订单关联阻断原因(goods.order.systemOrderNo)
  if (blocked.length) return blocked
  const allowance = mailReshipAllowance(goods.order, goods.lines, ownNo)
  if (allowance.issue) return [allowance.issue]
  for (const item of input.items) {
    const line = allowance.lines.find(l => l.lineId === item.lineId)
    if (!line || line.sku !== item.sku || (!ownNo && line.title !== item.title)) return ['本次售后商品与已核实的原订单商品行不一致']
    if (item.quantity > line.remainingQuantity) return ['本次与已有站内信重发数量合计超出原单订购数量，请核对已有售后单']
  }
  return []
}

function afterSaleIdentityError(input: AfterSaleInput): string {
  const sourceKind = afterSaleSourceKind(input)
  const sourceId = afterSaleSourceId(input)
  const sourceConflict = sourceKind === 'BUYER_MESSAGE' || sourceKind === 'INR_REQUEST' ? !!input.returnId :
    sourceKind !== 'RETURN' || !!input.sourceId && input.sourceId !== input.returnId
  return sourceConflict || ![input.requestId, input.shopId, input.shopName, sourceId, input.orderNo].every(v => v?.trim())
    ? '本次处理标识、来源店铺或申请身份不完整' : ''
}
export function validateAfterSale(input: AfterSaleInput, ownNo?: string, platformSync = false): string[] {
  const identityError = afterSaleIdentityError(input)
  const errors = identityError ? [identityError] : []
  if (!afterSaleKinds.includes(input.kind)) errors.push('处理方式不适用')
  if (!input.items.length || new Set(input.items.map(i => i.lineId)).size !== input.items.length ||
      input.items.some(i => !i.lineId.trim() || !i.title.trim() || !Number.isSafeInteger(i.quantity) || i.quantity < 1)) {
    errors.push('请核对本次商品、明细身份和有效数量')
  }
  // 新单须选现行原因，历史单已保存的非空原值继续用于追溯。
  const saved = ownNo ? findUniqueAfterSale(ownNo) : undefined
  if (input.items.some(i => !afterSaleReasons.includes(i.reason) &&
      !(i.reason && saved?.items.some(old => old.lineId === i.lineId && old.reason === i.reason)))) errors.push('请选择系统售后原因')
  if ((input.note?.trim().length ?? 0) > 500) errors.push('内部备注最多 500 字')
  if (input.amount && (parseMoney(input.amount.value, input.amount.currency) ?? 0n) <= 0n) errors.push('本次金额或币种无效')
  if (!platformSync && (input.kind === '全额退款' || input.kind === '部分退款') && !input.amount) errors.push('请核对本次退款金额和币种')
  if (afterSaleSourceKind(input) === 'INR_REQUEST') errors.push(...validateInquiryAfterSale(input, ownNo))
  else if (afterSaleSourceKind(input) === 'BUYER_MESSAGE') errors.push(...validateMailReship(input, ownNo))
  else if (input.kind === '重发') errors.push(...validateReship(input, ownNo))
  return errors
}

function snapshot<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T }
function inputSignature(input: AfterSaleInput): string {
  return JSON.stringify([input.orderNo, input.systemOrderNo, input.kind, input.items, input.note || '', input.amount, input.actionLabel,
    input.conversationId, input.mailOrderId, input.buyerId, input.mailOrderSelection ?? 'current'])
}
function makeRecord(input: AfterSaleInput, source: AfterSaleRecord['source'], actorName: string, initialRefundAttempt?: InquiryRefundAttempt): AfterSaleResult {
  const identityError = afterSaleIdentityError(input)
  if (identityError) return { ok: false, message: identityError }
  const sourceKind = afterSaleSourceKind(input), sourceId = afterSaleSourceId(input)
  const matches = afterSaleRecords.value.filter(r => r.shopId === input.shopId && afterSaleSourceKind(r) === sourceKind &&
    afterSaleSourceId(r) === sourceId && r.requestId === input.requestId &&
    (sourceKind !== 'BUYER_MESSAGE' || r.conversationId === input.conversationId))
  const same = matches[0]
  if (same) {
    if (sourceKind === 'BUYER_MESSAGE') {
      const original = resolveMailAfterSaleSource(same)
      if (original.issue) return { ok: false, message: original.issue }
    }
    if (matches.length !== 1 || !findUniqueAfterSale(same.no) || same.source !== source || inputSignature(same) !== inputSignature(input) ||
        initialRefundAttempt && same.inquiryRefundAttempts?.[0]?.id !== initialRefundAttempt.id) {
      return { ok: false, message: '该次处理已生成售后单，内容不同，请核实原记录' }
    }
    return { ok: true, message: '已返回该次处理的售后单', record: same, reused: true }
  }
  const errors = validateAfterSale(input, undefined, source === '平台同步')
  if (errors.length) return { ok: false, message: errors.join('；') }
  const now = new Date().toISOString()
  const day = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10).replace(/-/g, '')
  let seq = afterSaleRecords.value.length + 1
  let no = ''
  do { no = `SH-${day}-${String(seq++).padStart(4, '0')}` } while (afterSaleRecords.value.some(r => r.no === no))
  const draft = input.reshipDraft
  const route = draft && 查找所选仓库物流(手工订单路由.value, draft.warehouse, draft.channel)
  const record: AfterSaleRecord = {
    ...snapshot(input), no, source, platform: 'eBay', createdAt: now, createdBy: actorName,
    approval: input.kind === '重发' ? '待审核' : null,
    executionResult: input.kind === '重发' ? '等待重发审核' : '已登记，待核实执行结果',
    ...(initialRefundAttempt && { inquiryRefundAttempts: [initialRefundAttempt] }),
    ...(route && { reshipRoute: { ...route } }),
    logs: [createCustomerServiceLog(source === '平台同步' ? '系统 · eBay同步' : actorName, '创建售后单', `类型：${input.kind}；${sourceKind === 'BUYER_MESSAGE' ? '买家来信' : sourceKind === 'INR_REQUEST' ? '未收到货请求' : '来源申请'}：${sourceId}；${input.kind === '重发' ? '待审核，尚未创建手工订单' : '登记本次办理，不代表执行或退款成功'}`, '成功', now)],
  }
  afterSaleRecords.value.unshift(record)
  return { ok: true, message: input.kind === '重发' ? '重发售后单已提交审核' : '售后单已创建', record: afterSaleRecords.value[0]! }
}
export function createAfterSale(input: AfterSaleInput, actor = activeAfterSaleActor.value): AfterSaleResult {
  if (!canViewAfterSale(input, actor)) return { ok: false, message: '当前人员没有该店铺的办理权限' }
  if (input.reshipDraft && !canViewAfterSale({ shopId: input.reshipDraft.storeId }, actor)) return { ok: false, message: '当前人员没有所选发货店铺的办理权限' }
  if (afterSaleSourceKind(input) === 'INR_REQUEST' && input.kind === '全额退款') return { ok: false, message: '未收到货请求的退款须关联本地原办理' }
  if (afterSaleSourceKind(input) === 'BUYER_MESSAGE') {
    const source = resolveMailAfterSaleSource(input)
    const reason = source.issue || mailOperationReason(source.conversation, 'process')
    if (reason || actor.id !== activeAfterSaleActor.value.id) return { ok: false, message: reason || '当前办理人员已变化，请重新确认' }
  }
  return makeRecord(input, '本地办理', actor.name)
}
/** 首次退款同时登记售后单和首个执行尝试，避免保存未关联的售后单。 */
export function createInquiryRefundAfterSale(input: AfterSaleInput, attemptId: string, actor = activeAfterSaleActor.value): AfterSaleResult {
  if (!canViewAfterSale(input, actor)) return { ok: false, message: '当前人员没有该店铺的办理权限' }
  if (afterSaleSourceKind(input) !== 'INR_REQUEST' || input.kind !== '全额退款' || !attemptId.trim() || !input.amount) {
    return { ok: false, message: '未收到货退款售后单缺少有效来源、金额或执行身份' }
  }
  const existing = recordsForSource(input.shopId, 'INR_REQUEST', afterSaleSourceId(input), actor)
  if (existing.some(record => record.kind === '全额退款' && record.requestId !== input.requestId)) {
    return { ok: false, message: '该未收到货请求已有全额退款售后单，请核查原办理' }
  }
  return makeRecord(input, '本地办理', actor.name, { id: attemptId, amount: { ...input.amount }, outcome: 'PENDING' })
}
/** 来源回查只登记业务事实，不产生任何平台写请求。 */
export function createPlatformAfterSale(input: AfterSaleInput): AfterSaleResult {
  if (input.kind === '重发') return { ok: false, message: '重发仅支持商家内部办理' }
  if (afterSaleSourceKind(input) === 'INR_REQUEST') return { ok: false, message: '未收到货请求的退款须关联本地原办理' }
  return makeRecord(input, '平台同步', 'eBay')
}
export function updateAfterSaleResult(no: string, result: string, actualAmount?: 金额 | null): void {
  const record = findUniqueAfterSale(no)
  if (record && afterSaleSourceKind(record) === 'RETURN') setAfterSaleResult(record, result, actualAmount)
}
function setAfterSaleResult(record: AfterSaleRecord, result: string, actualAmount?: 金额 | null): void {
  if (record.kind === '重发' || !result.trim()) return
  const previous = JSON.stringify([record.executionResult, record.actualAmount])
  const before = record.executionResult
  record.executionResult = result
  if (actualAmount === null) delete record.actualAmount
  if (actualAmount && (record.kind === '全额退款' || record.kind === '部分退款') && parseMoney(actualAmount.value, actualAmount.currency) !== null) record.actualAmount = { ...actualAmount }
  if (JSON.stringify([record.executionResult, record.actualAmount]) !== previous) addLog(record, '系统', '执行结果更新', `办理结果：${before || '未取得'} → ${record.executionResult}${actualAmount !== undefined ? `；本笔实退：${record.actualAmount ? record.actualAmount.value + ' ' + record.actualAmount.currency : '未确认金额'}` : ''}`, '已更新')
}

type InquiryRefundOutcome = 'UNKNOWN' | 'ACCEPTED' | 'FAILED' | 'COMPLETED'
interface InquiryRefundAttempt {
  id: string; amount: 金额; outcome: 'PENDING' | InquiryRefundOutcome; refundId?: string; error?: string
  conflictingRefundIds?: string[]
}
interface InquiryRefundBinding { no: string; requestId: string; attemptId: string; amount?: 金额 }
type InquiryRefundEvidence = Pick<InquiryRefund, 'id' | 'statusCode'> & Partial<Pick<InquiryRefund, 'amount' | 'status'>>
type InquiryRefundResult = { outcome: Exclude<InquiryRefundOutcome, 'COMPLETED'>; message?: string } |
  { outcome: 'COMPLETED'; receipt: InquiryRefundEvidence }

export function hasInquiryRefundConflict(record: AfterSaleRecord): boolean {
  return record.kind === '全额退款' && afterSaleSourceKind(record) === 'INR_REQUEST' &&
    Boolean(record.inquiryRefundAttempts?.some(attempt => attempt.conflictingRefundIds?.length))
}

function inquiryRefundRecord(origin: InquiryAfterSaleOrigin, binding: InquiryRefundBinding): AfterSaleRecord | undefined {
  if (![origin.shopId, origin.sourceId, origin.orderNo, binding.no, binding.requestId, binding.attemptId].every(value => value.trim())) return
  if (!resolveInquiryAfterSaleSource(origin).row) return
  const record = findUniqueAfterSale(binding.no)
  if (record?.requestId === binding.requestId && record.shopId === origin.shopId && !record.returnId &&
      afterSaleSourceKind(record) === 'INR_REQUEST' && afterSaleSourceId(record) === origin.sourceId &&
      record.orderNo === origin.orderNo && record.kind === '全额退款' && record.source === '本地办理') return record
}

/** 保存本次确认的估算和真实执行身份。重新核验后的尝试沿用原售后单，保留先前结果。 */
export function markInquiryAfterSaleRefundAttempt(origin: InquiryAfterSaleOrigin, binding: InquiryRefundBinding): boolean {
  const record = inquiryRefundRecord(origin, binding)
  const amount = binding.amount ?? record?.amount
  if (!record || !canViewAfterSale(record) || hasInquiryRefundConflict(record) || !amount || (parseMoney(amount.value, amount.currency) ?? 0n) <= 0n ||
      validateInquiryAfterSale({ ...record, amount }, record.no).length) return false
  const attempts = record.inquiryRefundAttempts || []
  const latest = attempts[attempts.length - 1]
  if (latest?.id === binding.attemptId) return latest.outcome === 'PENDING' && latest.amount.currency === amount.currency && latest.amount.value === amount.value
  if (latest?.outcome !== 'FAILED' || attempts.some(attempt => attempt.id === binding.attemptId)) return false
  attempts.push({ id: binding.attemptId, amount: { ...amount }, outcome: 'PENDING' })
  delete record.executionError
  setAfterSaleResult(record, '已登记，待核实执行结果')
  return true
}

function markInquiryRefundConflict(record: AfterSaleRecord, attempt: InquiryRefundAttempt, refundId: string, reason: string) {
  const conflicts = attempt.conflictingRefundIds ??= []
  if (conflicts.includes(refundId)) return
  conflicts.push(refundId)
  addLog(record, '系统', '核查退款回执', `原执行尝试 ${attempt.id}；退款凭证 ${refundId} ${reason}`, '待核查')
}

function reconcileInquiryRefundEvidence(record: AfterSaleRecord, attempt: InquiryRefundAttempt, receipt: InquiryRefundEvidence): boolean {
  const { id, statusCode, amount } = receipt
  if (!id?.trim() || id !== id.trim() || (statusCode && statusCode !== 'COMPLETED') || afterSaleRecords.value.some(other =>
    other.shopId === record.shopId && other.inquiryRefundAttempts?.some(prior => prior !== attempt &&
      (prior.refundId === id || prior.conflictingRefundIds?.includes(id))))) return false

  if (attempt.outcome === 'FAILED') {
    markInquiryRefundConflict(record, attempt, id, '与已核实的失败结果冲突')
    return false
  }

  const amountValue = amount && parseMoney(amount.value, amount.currency)
  const knownAmount = amount && amount.currency === attempt.amount.currency && amountValue != null && amountValue > 0n ?
    { currency: amount.currency, value: amount.value } : undefined
  if (attempt.outcome === 'COMPLETED') {
    if (attempt.refundId !== id) return false
    if (record.actualAmount && amount && amountValue != null && (amount.currency !== record.actualAmount.currency ||
        amountValue !== parseMoney(record.actualAmount.value, record.actualAmount.currency))) {
      markInquiryRefundConflict(record, attempt, id, '与已核实的实退金额或币种冲突')
      return false
    }
    if (record.actualAmount || !knownAmount) return true
  }
  attempt.outcome = 'COMPLETED'
  attempt.refundId = id
  setAfterSaleResult(record, knownAmount ? '平台已确认退款' : '平台已确认退款，实退金额待核实', knownAmount)
  return true
}

/** 只将本次模拟回查已取得的结果回写原办理，不能按当前请求状态或最新金额拟合。 */
export function updateInquiryAfterSaleRefund(
  origin: InquiryAfterSaleOrigin, binding: InquiryRefundBinding,
  result: InquiryRefundResult,
): boolean {
  const record = inquiryRefundRecord(origin, binding)
  const attempts = record?.inquiryRefundAttempts || []
  const matches = attempts.filter(attempt => attempt.id === binding.attemptId)
  const attempt = matches[0]
  if (!record || matches.length !== 1 || !attempt) return false
  const latest = attempts[attempts.length - 1]
  if (attempt !== latest && (result.outcome !== 'COMPLETED' || attempt.outcome !== 'FAILED')) return false
  if (result.outcome === 'COMPLETED') return reconcileInquiryRefundEvidence(record, attempt, result.receipt)
  if (attempt.outcome === 'COMPLETED') return false
  const error = result.message?.trim() || '平台已明确本次退款未成功'
  if (attempt.outcome === 'FAILED') return result.outcome === 'FAILED' && attempt.error === error
  if (attempt.outcome === 'ACCEPTED' && result.outcome === 'UNKNOWN') return true

  attempt.outcome = result.outcome
  if (result.outcome === 'FAILED') {
    attempt.error = error
    record.executionError = error
    setAfterSaleResult(record, '平台退款明确失败')
  } else setAfterSaleResult(record, result.outcome === 'ACCEPTED' ? '平台已受理退款，等待资金结果' : '退款结果待核查')
  return true
}

function reshipReviewItems(record: AfterSaleRecord): 手工订单草稿['items'] {
  const quantities = new Map<string, number>()
  for (const item of record.items) {
    const sku = item.sku || ''
    quantities.set(sku, (quantities.get(sku) ?? 0) + item.quantity)
  }
  return [...quantities].map(([systemSku, quantity]) => ({ systemSku, quantity }))
}

/** 审核弹窗才准备发货草稿，生成或修改草稿本身不会建手工单。 */
export function getReshipReviewDraft(record: AfterSaleRecord): 手工订单草稿 {
  if (record.reshipDraft) return snapshot(record.reshipDraft)
  const draft = 创建手工订单草稿()
  const source = currentSource(record)
  const inquiry = afterSaleSourceKind(record) === 'INR_REQUEST' ? resolveInquiryAfterSaleSource(record).row : undefined
  const mail = afterSaleSourceKind(record) === 'BUYER_MESSAGE' ? resolveMailReshipGoods(resolveMailAfterSaleSource(record)) : undefined
  const order = source ? resolveReturnOrder(source, 共享订单.value) : inquiry ? resolveInquiryAfterSaleContext(inquiry)?.order : mail?.order
  draft.scenario = '售后补寄'
  draft.originalOrderNo = record.systemOrderNo || ''
  draft.storeId = order?.storeId || ''
  draft.reason = record.note?.trim() || record.items[0]?.reason || ''
  draft.items = reshipReviewItems(record)
  if (!order || order.systemOrderNo !== record.systemOrderNo || source?.detail?.contentOnHold) return draft
  // 屏蔽脱敏值，只带实际关联原单可用字段，不以买家默认地址或卖家退货地址补空。
  for (const [key, value] of Object.entries(order.address)) {
    if (typeof value === 'string' && !/\*|•/.test(value)) Object.assign(draft.address, { [key]: value })
  }
  const lines = new Set(record.items.map(i => i.lineId))
  const actualRoutes = order.fulfillmentOrders.filter(f => f.isActive && f.items?.some(i => i.orderNo === order.systemOrderNo && lines.has(i.externalLineId)))
  const sourceRoute = order.fulfillmentOrders.length ? (actualRoutes.length === 1 ? actualRoutes[0]?.route : undefined) : order.defaultRoute
  if (sourceRoute) {
    const route = 查找所选仓库物流(手工订单路由.value, 路由仓库键(sourceRoute), sourceRoute.shippingChannelCode)
    if (route && (!sourceRoute.shippingChannelId || sourceRoute.shippingChannelId === route.shippingChannelId)) {
      draft.warehouse = 路由仓库键(route)
      draft.channel = route.shippingChannelCode
    }
  }
  return draft
}
export function approveReship(no: string, actor = activeAfterSaleActor.value, reviewDraft?: 手工订单草稿): AfterSaleResult {
  const record = findUniqueAfterSale(no)
  if (!record || !canViewAfterSale(record, actor)) return { ok: false, message: '售后单不存在或不在当前店铺权限范围' }
  if (record.kind !== '重发') return { ok: false, message: '该处理方式无需审核' }
  if (!actor.canApprove) return { ok: false, message: '当前人员没有重发审核权限' }
  if (record.reshipDraft && !canViewAfterSale({ shopId: record.reshipDraft.storeId }, actor)) return { ok: false, message: '发货店铺不在当前审核权限范围' }
  const requestId = 'after-sale:' + record.no
  const associatedOrders = 共享订单.value.filter(order => order.manualOrder?.afterSaleNo === record.no || order.manualOrder?.requestId === requestId)
  if (record.approval === '已审核') {
    const order = resolveReshipOrderIdentity(record, 共享订单.value)
    if (!order || associatedOrders.length !== 1 || associatedOrders[0] !== order ||
        (record.reshipDraft && order.storeId !== record.reshipDraft.storeId)) {
      return { ok: false, message: '原补寄手工订单关联待核查，请核实原订单', record }
    }
    if (!canViewAfterSale({ shopId: order.storeId }, actor)) return { ok: false, message: '发货店铺不在当前审核权限范围' }
    return { ok: true, message: '该售后单已审核，已返回原手工订单', record }
  }
  if (record.approval !== '待审核') return { ok: false, message: '重发售后单的审核状态待核查', record }
  const existing = associatedOrders[0]
  if (associatedOrders.length > 1 || (existing && (existing.manualOrder?.requestId !== requestId ||
      existing.manualOrder.afterSaleNo !== record.no || existing.manualOrder.scenario !== '售后补寄' ||
      existing.manualOrder.originalOrderNo !== record.systemOrderNo))) {
    return { ok: false, message: '原补寄手工订单关联待核查，请核实原订单', record }
  }
  const problems = validateAfterSale(record, record.no)
  if (problems.length) return { ok: false, message: problems.join('；'), record }
  // 手工订单服务同一稳定业务键只创建一次；先取得真实本地单号，再写审核事实。
  const draft = { ...snapshot(reviewDraft ?? getReshipReviewDraft(record)), requestId }
  if (draft.storeId && !canViewAfterSale({ shopId: draft.storeId }, actor)) return { ok: false, message: '发货店铺不在当前审核权限范围', record }
  if (existing && existing.storeId !== draft.storeId) return { ok: false, message: '原补寄手工订单的发货店铺存在冲突，请先核实', record }
  const reviewItems = reshipReviewItems(record)
  if (draft.scenario !== '售后补寄' || draft.originalOrderNo !== record.systemOrderNo || draft.items.length !== reviewItems.length ||
      draft.items.some((item, index) => item.systemSku !== reviewItems[index]?.systemSku || item.quantity !== reviewItems[index]?.quantity)) return { ok: false, message: '手工订单的原单、商品和数量须与本次重发一致', record }
  if (Object.values(draft.address).some(value => typeof value === 'string' && /\*|•/.test(value))) return { ok: false, message: '收件资料含脱敏值，请核实后补齐', record }
  const errors = 校验手工订单(draft)
  if (errors.length) return { ok: false, message: errors.join('；'), record }
  const order = 创建手工订单(draft, record.no)
  if (!order.成功 || !order.订单) {
    addLog(record, actor.name, '审核重发', '手工订单未创建成功，请核实后再办理', '失败')
    return { ok: false, message: order.信息, record }
  }
  Object.assign(record, { approval: '已审核', reviewedBy: actor.name, reviewedAt: new Date().toISOString(),
    reshipDraft: draft, reshipRoute: order.订单.defaultRoute && { ...order.订单.defaultRoute }, manualOrderNo: order.订单.systemOrderNo, executionResult: '已创建手工订单' })
  addLog(record, actor.name, '审核重发', `审核状态：待审核 → 已审核；关联手工订单：${record.manualOrderNo}；OMS 待审核，尚未发货`, '成功', record.reviewedAt)
  return { ok: true, message: '重发审核通过，手工订单已进入待审核', record }
}
