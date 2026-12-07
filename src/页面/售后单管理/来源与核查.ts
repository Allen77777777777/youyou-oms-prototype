import { createCustomerServiceLog } from '@/组件/客服日志/日志工具'
import { refreshDisputeWithHandlers } from '../eBay纠纷/处理人'
import { reconcileRecordedInquiryRefund } from '../eBay纠纷/售后联动'
import { formatReturnTime } from '../eBay退换货申请/模型'
import { syncReturnWithSales } from '../eBay退换货申请/售后联动'
import { 共享订单 } from '../订单处理/演示会话'
import { afterSaleRecords, hasInquiryRefundConflict, type AfterSaleRecord } from './会话'
import { afterSaleResultPresentation, inquiryRefundConflictMessage } from './办理结果'
import { activeAfterSaleActor, canViewAfterSale, type AfterSaleActor } from './权限'
import { resolveAfterSaleSource } from './来源关联'
import { resolveMailAfterSaleSource } from '../eBay站内信/重发来源'
import { afterSaleSourceId, afterSaleSourceKind, resolveInquiryAfterSaleSource } from './来源身份'

export { resolveAfterSaleSource } from './来源关联'
export interface AfterSaleCheckResult { ok: boolean; status: 'success' | 'failed' | 'unconfirmed'; message: string }

/** 主动核查仅回读来源；退款按原办理凭据更新，不重新提交平台动作或重发订单。 */
export function refreshAfterSaleResult(
  input: AfterSaleRecord, actor: AfterSaleActor = activeAfterSaleActor.value, now = new Date().toISOString(),
): AfterSaleCheckResult {
  const sourceKind = afterSaleSourceKind(input)
  const sourceId = afterSaleSourceId(input)
  const matches = afterSaleRecords.value.filter(record => record.no === input.no)
  const record = matches.length === 1 ? matches[0] : undefined
  if (!record || record.shopId !== input.shopId || afterSaleSourceKind(record) !== sourceKind || afterSaleSourceId(record) !== sourceId ||
      record.requestId !== input.requestId || record.orderNo !== input.orderNo || !canViewAfterSale(record, actor)) {
    return { ok: false, status: 'failed', message: '售后单不存在或没有当前店铺的核查权限' }
  }
  if (sourceKind === 'BUYER_MESSAGE' && (record.conversationId !== input.conversationId || record.buyerId !== input.buyerId ||
      record.mailOrderId !== input.mailOrderId || (record.mailOrderSelection ?? 'current') !== (input.mailOrderSelection ?? 'current'))) {
    return { ok: false, status: 'failed', message: '来源来信或所选原订单与原办理不一致' }
  }
  const source = resolveAfterSaleSource(record)
  const inquiry = sourceKind === 'INR_REQUEST' ? resolveInquiryAfterSaleSource(record) : undefined
  const previousSuccess = inquiry?.row?.syncedAt || source.row?.lastSyncedAt || record.resultCheck?.sourceSucceededAt
  const finish = (status: AfterSaleCheckResult['status'], message: string, sourceSucceededAt = previousSuccess): AfterSaleCheckResult => {
    record.resultCheck = { at: now, status, message, operator: actor.name, ...(sourceSucceededAt ? { sourceSucceededAt } : {}) }
    ;(record.logs ??= []).push(createCustomerServiceLog(actor.name, '刷新办理结果',
      `本次办理 ${record.requestId}；${message}`, status === 'success' ? '查询成功' : status === 'unconfirmed' ? '仍待核查' : '查询失败', now))
    return { ok: status !== 'failed', status, message }
  }
  const retained = previousSuccess ? `保留上次成功读取 ${formatReturnTime(previousSuccess)} 的资料` : '尚无成功读取记录，已有资料仍待核实'
  const report = (ownUnknown: boolean, sourceSucceededAt?: string) => {
    const presentation = afterSaleResultPresentation(record, 共享订单.value, actor)
    const unresolved = !record.executionResult.trim() || presentation.group === '待核查' || ownUnknown
    const resultText = hasInquiryRefundConflict(record) ? `${presentation.text}；${inquiryRefundConflictMessage}` : presentation.text
    return finish(unresolved ? 'unconfirmed' : 'success',
      unresolved ? `来源资料已读取，本次办理仍待核查；${resultText}` : `查询成功；本次办理：${resultText}`,
      sourceSucceededAt || previousSuccess)
  }
  try {
    if (sourceKind === 'BUYER_MESSAGE') {
      const mail = resolveMailAfterSaleSource(record)
      return mail.issue ? finish('failed', mail.issue) : report(false)
    }
    if (inquiry) {
      if (!inquiry.row) return finish('failed', `${inquiry.issue}；${retained}`)
      const attempt = record.inquiryRefundAttempts?.slice(-1)[0]
      const pending = inquiry.row.pending
      const binding = inquiry.row.inquiry?.refundAfterSale
      const ownPendingRefund = record.kind === '全额退款' && pending?.action === 'REFUND' &&
        binding?.no === record.no && binding?.requestId === record.requestId &&
        pending.refundAfterSale?.no === record.no && pending.refundAfterSale?.requestId === record.requestId &&
        Boolean(attempt && pending.operationId === attempt.id && ['PENDING', 'UNKNOWN', 'ACCEPTED'].includes(attempt.outcome))
      if (!ownPendingRefund) {
        if (record.kind === '全额退款') reconcileRecordedInquiryRefund(inquiry.row, record)
        const unresolved = attempt && ['PENDING', 'UNKNOWN', 'ACCEPTED'].includes(attempt.outcome)
        return report(Boolean(unresolved), inquiry.row.syncedAt)
      }
      refreshDisputeWithHandlers(inquiry.row, now)
      const current = resolveInquiryAfterSaleSource(record)
      if (!current.row) return finish('failed', `${current.issue}；本次结果未确认`)
      if (current.row.syncedAt !== now) return finish('failed', `未取得本次来源读取结果；${retained}`)
      const outcome = record.inquiryRefundAttempts?.slice(-1)[0]?.outcome
      return report(outcome === 'PENDING' || outcome === 'UNKNOWN' || outcome === 'ACCEPTED', current.row.syncedAt)
    }
    if (!source.row) return finish('failed', `${source.issue}；${retained}`)
    const result = syncReturnWithSales(source.row, now)
    if (result.status !== 'success') return finish('failed', `${result.message}；${retained}`)
    const current = resolveAfterSaleSource(record)
    if (!current.row) return finish('failed', `${current.issue}；本次结果未确认`)
    const ownSubmission = current.row.afterSaleSubmission
    const ownUnknown = ownSubmission?.no === record.no && ownSubmission.requestId === record.requestId && current.row.outcome === 'unknown'
    return report(ownUnknown, current.row.lastSyncedAt)
  } catch {
    // 不将接口报文或可能含客户信息的异常原文写入业务日志。
    return finish('failed', `办理结果读取失败，请稍后重新核查；${retained}`)
  }
}
