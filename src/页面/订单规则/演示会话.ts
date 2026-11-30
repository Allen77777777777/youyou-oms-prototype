import { ref } from 'vue'
import { 创建规则样例, 按规则优先级排序, 有效规则优先级, type 订单规则, type 规则类型 } from './规则逻辑'

const 投保规则样例: 订单规则[] = ['USD', 'EUR'].map((currency, index) => ({
  id: `RULE-INSURANCE-${currency}`, name: `演示店 · 包裹超过 100 ${currency}`, type: '投保规则',
  enabled: true, priority: (index + 1) * 10, mode: '全部满足', action: '本包裹需要投保',
  conditions: [
    { field: 'packageGoodsAmount', operator: '大于', value: '100', currency },
    { field: 'storeId', operator: '等于', value: '', values: ['demo-insurance'] },
  ],
  version: 1, updatedAt: '2026-11-24 09:00:00 UTC+8', note: '',
}))
const 补充规则: 订单规则[] = [
  { id: 'RULE-MERGE-BASIC', name: '综合店 · 美国订单入池', type: '合单规则', enabled: true, priority: 10, mode: '全部满足', conditions: [{ field: 'platformCode', operator: '等于', value: 'eBay' }, { field: 'countryCode', operator: '等于', value: 'US' }, { field: 'storeId', operator: '等于', value: 'demo-merge-basic', values: ['demo-merge-basic'] }], action: '进入合单池', version: 1, updatedAt: '2026-11-13 09:00:00 UTC+8', note: '筛选综合店符合条件的美国订单进入公共合单池。' },
  { id: 'RULE-MERGE-READY', name: '家居店 · 美国订单入池', type: '合单规则', enabled: true, priority: 20, mode: '全部满足', conditions: [{ field: 'platformCode', operator: '等于', value: 'eBay' }, { field: 'countryCode', operator: '等于', value: 'US' }, { field: 'storeId', operator: '等于', value: 'demo-merge-ready', values: ['demo-merge-ready'] }], action: '进入合单池', version: 1, updatedAt: '2026-11-13 09:05:00 UTC+8', note: '筛选家居店符合条件的美国订单进入公共合单池。' },
  { id: 'RULE-MERGE-SCHEDULED', name: '户外店 · 美国订单入池', type: '合单规则', enabled: true, priority: 30, mode: '全部满足', conditions: [{ field: 'platformCode', operator: '等于', value: 'eBay' }, { field: 'countryCode', operator: '等于', value: 'US' }, { field: 'storeId', operator: '等于', value: 'demo-merge-scheduled', values: ['demo-merge-scheduled'] }], action: '进入合单池', version: 1, updatedAt: '2026-11-13 09:10:00 UTC+8', note: '筛选户外店符合条件的美国订单进入公共合单池。' },
  { id: 'RULE-REVIEW-GB-AUTO', name: '英国未履约订单自动审核', type: '审单规则', enabled: true, priority: 30, mode: '全部满足', conditions: [{ field: 'platformCode', operator: '等于', value: 'eBay' }, { field: 'countryCode', operator: '等于', value: 'GB' }, { field: 'platformOrderStatus', operator: '等于', value: 'NOT_STARTED' }], action: '自动审核', version: 1, updatedAt: '2026-11-04 09:00:00 UTC+8', note: '' },
  { id: 'RULE-REVIEW-PARTIAL', name: 'eBay 部分履约订单人工核对', type: '审单规则', enabled: true, priority: 5, mode: '全部满足', conditions: [{ field: 'platformCode', operator: '等于', value: 'eBay' }, { field: 'platformOrderStatus', operator: '等于', value: 'IN_PROGRESS' }], action: '留在待审核', version: 1, updatedAt: '2026-10-16 09:00:00 UTC+8', note: '' },
  { id: 'RULE-REVIEW-EU', name: '欧洲自配送订单审核建议', type: '审单规则', enabled: false, priority: 20, mode: '全部满足', conditions: [{ field: 'platformCode', operator: '等于', value: 'eBay' }, { field: 'countryCode', operator: '等于', value: 'DE' }], action: '留在待审核', version: 1, updatedAt: '2026-10-16 09:05:00 UTC+8', note: '' },
  { id: 'RULE-CONFIRM-MANUAL', name: '英国订单无需标发', type: '订单标发规则', enabled: false, priority: 20, mode: '全部满足', conditions: [{ field: 'countryCode', operator: '等于', value: 'GB' }], action: '无需标发', version: 1, updatedAt: '2026-10-16 09:10:00 UTC+8', note: '' },
]
// 本地评审样例，不代表优优生产配置；新建和复制仍默认停用。
const 收件规则样例: 订单规则[] = [
  { id: 'RULE-RECIPIENT-US', name: '美国订单 · 首组数字解析', type: '收件信息规则', enabled: true, priority: 10, mode: '全部满足', conditions: [{ field: 'countryCode', operator: '等于', value: 'US' }], action: '门牌号解析', recipientAction: { sourceOrder: 'address1-address2', method: 'firstNumber', tokenMode: 'alphanumeric', addressMode: 'keep' }, version: 1, updatedAt: '2026-11-13 10:00:00 UTC+8', note: '从第一个数字开始解析，详细地址保留门牌。' },
  { id: 'RULE-RECIPIENT-DE', name: '德国订单 · 末组数字解析', type: '收件信息规则', enabled: true, priority: 20, mode: '全部满足', conditions: [{ field: 'countryCode', operator: '等于', value: 'DE' }], action: '门牌号解析', recipientAction: { sourceOrder: 'address1-address2', method: 'lastNumber', tokenMode: 'alphanumeric', addressMode: 'remove' }, version: 1, updatedAt: '2026-11-13 10:00:00 UTC+8', note: '从最后一个数字开始解析，从处理后的详细地址中移除。' },
  { id: 'RULE-RECIPIENT-GB', name: '英国订单 · 门牌号在前', type: '收件信息规则', enabled: false, priority: 30, mode: '全部满足', conditions: [{ field: 'countryCode', operator: '等于', value: 'GB' }], action: '门牌号解析', recipientAction: { sourceOrder: 'address1', method: 'leadingNumber', tokenMode: 'digits', addressMode: 'keep' }, version: 1, updatedAt: '2026-11-13 10:00:00 UTC+8', note: '仅识别地址 1 行首的纯数字门牌。' },
]
export const 共享规则 = ref([...创建规则样例(), ...补充规则, ...收件规则样例, ...投保规则样例])
export type 规则操作 = '新增' | '编辑' | '复制' | '启用' | '停用' | '调整优先级' | '删除'
export interface 规则操作日志 { time: string; text: string; ruleId?: string; ruleName?: string; action?: 规则操作; operator?: string }
export const 共享规则日志 = ref<规则操作日志[]>([])
export function 记录规则操作(规则: Pick<订单规则, 'id' | 'name'>, action: 规则操作, text: string, time = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) + ' UTC+8') {
  共享规则日志.value.unshift({ ruleId: 规则.id, ruleName: 规则.name, action, operator: '演示用户', time, text })
}

function 写入同类顺序(类型: 规则类型, 同类: 订单规则[]) {
  let index = 0
  const 全部 = 共享规则.value.map(项 => 项.type === 类型 ? 同类[index++]! : 项)
  共享规则.value = 全部.concat(同类.slice(index))
}

export function 写入规则配置(保存项: 订单规则) {
  const 同类 = 按规则优先级排序(共享规则.value.filter(项 => 项.type === 保存项.type))
  const 原位置 = 同类.findIndex(项 => 项.id === 保存项.id)
  if (原位置 < 0) 同类.push(保存项)
  else 同类[原位置] = 保存项
  写入同类顺序(保存项.type, 按规则优先级排序(同类))
}

export function 移动规则优先级(sourceId: string, targetId: string): boolean {
  const 来源 = 共享规则.value.find(项 => 项.id === sourceId)
  if (!来源 || sourceId === targetId) return false
  const 同类 = 按规则优先级排序(共享规则.value.filter(项 => 项.type === 来源.type))
  const from = 同类.indexOf(来源), to = 同类.findIndex(项 => 项.id === targetId)
  if (to < 0 || 同类.some(项 => !有效规则优先级(项.priority))) return false

  const 原序 = 同类.map((规则, index) => ({ 规则, 位置: index + 1, 数字: 规则.priority }))
  const 新序 = [...原序]
  新序.splice(from, 1)
  新序.splice(to, 0, 原序[from]!)
  const time = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) + ' UTC+8'
  for (let index = Math.min(from, to); index <= Math.max(from, to); index++) {
    const { 规则, 位置, 数字 } = 新序[index]!
    规则.priority = 原序[index]!.数字
    规则.version++
    规则.updatedAt = time
    记录规则操作(规则, '调整优先级', `优先级 ${数字} → ${规则.priority}；匹配顺序：第 ${位置} 位 → 第 ${index + 1} 位`, time)
  }
  写入同类顺序(来源.type, 新序.map(项 => 项.规则))
  return true
}
