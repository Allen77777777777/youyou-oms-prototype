import type { 全渠道订单, 脱敏收件信息 } from '../全渠道订单/类型'
import { 共享订单, 当前版本, 记录操作, type 命令结果 } from './演示会话'
import { 仓库执行结束阻断原因, 订单关联仓库执行, 零出库阻断原因 } from './操作功能模型'

export const 收货地址字段 = {
  fullName: '收件人',
  countryCode: '国家/地区',
  stateProvince: '省/州',
  city: '城市',
  district: '县/区',
  postalCode: '邮编',
  addressLine1: '地址行1',
  addressLine2: '地址行2',
  houseNumber: '门牌号',
} as const satisfies Partial<Record<keyof 脱敏收件信息, string>>

type 收货地址键 = keyof typeof 收货地址字段
const 地址键 = Object.keys(收货地址字段) as 收货地址键[]

export function 校验收货地址(地址: 脱敏收件信息): string {
  if (!地址.fullName?.trim()) return '请填写收件人'
  if (!/^[A-Za-z]{2}$/.test(地址.countryCode?.trim() ?? '')) return '请填写两位字母的国家/地区代码'
  if (!地址.addressLine1?.trim()) return '请填写地址行1'
  return ''
}

export function 修改收货地址阻断原因(订单: 全渠道订单): string[] {
  if (订单.processingStatus !== '待审核' || 订单.fulfillmentMode !== '自配送') return ['仅待审核的自配送订单可以修改收货地址']
  if (订单.manualShippingPlan?.kind === '合并发货' || 共享订单.value.some(单 => 单.systemOrderNo !== 订单.systemOrderNo && 单.manualShippingPlan?.orderNos.includes(订单.systemOrderNo))) {
    return ['已有合并发货安排，请先撤销合并安排，再修改本单收货地址']
  }
  if (订单.fulfillmentOrders.some(单 => 单.isActive)) return ['已有有效履约单，请先核实原履约执行']
  if (订单关联仓库执行(订单).some(执行 => 执行.出库事实 && (执行.出库事实.shipped !== 0 || 执行.出库事实.shippedAt))) return ['原仓库存在出库事实或数量待核实，请先核查']
  return [...零出库阻断原因(订单), ...仓库执行结束阻断原因(订单)]
}

export function 执行演示修改收货地址(订单号: string, 期望版本: number, 草稿: 脱敏收件信息): 命令结果 {
  const 订单 = 共享订单.value.find(单 => 单.systemOrderNo === 订单号)
  if (!订单 || 期望版本 !== 当前版本(订单号)) return { 成功: false, 信息: '订单已变化，请重新打开修改收货地址' }
  const 阻断 = 修改收货地址阻断原因(订单)
  if (阻断.length) return { 成功: false, 信息: 阻断.join('；') }
  const 错误 = 校验收货地址(草稿)
  if (错误) return { 成功: false, 信息: 错误 }

  const 新地址 = { ...订单.address, countryCode: 草稿.countryCode.trim().toUpperCase() }
  const 修改字段: string[] = []
  for (const 键 of 地址键) {
    const 输入 = 草稿[键]?.trim() ?? ''
    const 原值 = 订单.address[键]?.trim() ?? ''
    const 值 = 键 === 'countryCode' ? 输入.toUpperCase() : 输入
    if (值 === (键 === 'countryCode' ? 原值.toUpperCase() : 原值)) continue
    if (值) 新地址[键] = 值
    else delete 新地址[键]
    修改字段.push(收货地址字段[键])
  }
  if (!修改字段.length) return { 成功: false, 信息: '收货地址未变化' }

  const 历史 = 订单.addressHistory?.length ? 订单.addressHistory : [{ version: 1, address: { ...订单.address } }]
  const 版本 = 历史[历史.length - 1]!.version + 1
  订单.addressHistory = [...历史, { version: 版本, address: { ...新地址 } }]
  订单.address = 新地址
  记录操作(订单, '修改收货地址', `已更新${修改字段.join('、')}，收货地址版本 V${版本}`)
  return { 成功: true, 信息: '收货地址已更新，订单保持待审核', 对象号: 订单号 }
}
