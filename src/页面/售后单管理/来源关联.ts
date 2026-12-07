import { returnSession } from '../eBay退换货申请/数据'
import type { ReturnRecord } from '../eBay退换货申请/模型'
import { canViewAfterSale } from './权限'
import { resolveMailAfterSaleMessage } from '../eBay站内信/重发来源'
import { canViewMail } from '../eBay站内信/权限与协作'
import { afterSaleSourceKind, resolveInquiryAfterSaleSource, type AfterSaleOrigin } from './来源身份'

export type AfterSaleSourceIdentity = AfterSaleOrigin

export function afterSaleSourceLabel(record: AfterSaleSourceIdentity): string {
  if (afterSaleSourceKind(record) === 'BUYER_MESSAGE') return 'eBay站内信'
  return afterSaleSourceKind(record) === 'INR_REQUEST' ? 'eBay未收到货请求' : 'eBay退货申请'
}

export function afterSaleSourceBuyer(record: AfterSaleSourceIdentity): string | undefined {
  if (!canViewAfterSale(record)) return
  if (afterSaleSourceKind(record) === 'BUYER_MESSAGE') {
    return canViewMail(record) ? resolveMailAfterSaleMessage(record).conversation?.buyerId : undefined
  }
  if (afterSaleSourceKind(record) === 'INR_REQUEST') {
    const source = resolveInquiryAfterSaleSource(record).row
    return source?.inquiry?.inquiryContentOnHold ? undefined : source?.buyer || undefined
  }
  const source = resolveAfterSaleSource(record).row
  return source?.detail?.contentOnHold ? undefined : source?.buyerId
}

/** 展示与只读核查共用来源身份；缺省订单号不是身份冲突，写入/审核资格仍单独复验。 */
export function resolveAfterSaleSource(
  record: AfterSaleSourceIdentity, records: readonly ReturnRecord[] = returnSession.records,
): { row?: ReturnRecord; issue: string } {
  if (afterSaleSourceKind(record) !== 'RETURN') return { issue: '' }
  if (!record.shopId || !record.returnId) return { issue: '来源店铺或申请号缺失，请核实来源关联' }
  const matches = records.filter(row => row.shopId === record.shopId && row.id === record.returnId)
  if (!matches.length) return { issue: '未找到关联退货申请，请核实来源关联' }
  if (matches.length !== 1) return { issue: '来源申请存在重复记录，请核实后查看' }
  const row = matches[0]!
  if (row.detail?.identityConflicts?.summary || row.detail?.identityConflicts?.detail) return { issue: '来源申请摘要或详情存在身份冲突，请核实来源关联' }
  if (row.orderNo && record.orderNo && row.orderNo !== record.orderNo) return { issue: '来源申请与售后单的订单号冲突，请核实来源关联' }
  // 内容隐藏不抹去申请状态或核查入口；物流、附件等阅读区继续按来源 contentOnHold 遮蔽。
  return { row, issue: '' }
}
