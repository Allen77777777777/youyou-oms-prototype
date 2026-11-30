import type { 全渠道订单, 履约单摘要 } from '../全渠道订单/类型'
import { 渠道会话 } from '../仓配管理/渠道状态'
import { 共享规则 } from '../订单规则/演示会话'
import { 判定包裹投保, type 投保判断快照 } from '../订单规则/投保规则判定'
import type { 订单规则 } from '../订单规则/规则逻辑'

export function 读取包裹投保(履约: 履约单摘要, 来源: 全渠道订单[], 时间: string, 规则 = 当前投保规则()) {
  return 判定包裹投保({ ...履约, sourceOrderNos: 来源.map(单 => 单.systemOrderNo) }, 来源, 规则, 渠道会话.value, 时间)
}

function 当前投保规则() {
  return 共享规则.value.filter(规则 => 规则.type === '投保规则' && 规则.enabled)
}

export function 保存包裹投保(履约: 履约单摘要, 来源: 全渠道订单[], 时间: string): 投保判断快照 {
  const 规则: 订单规则[] = 履约.insurancePendingRules ?? 当前投保规则()
  const 判断 = 读取包裹投保(履约, 来源, 时间, 规则)
  // 资料不全时保留本次规则，补齐来源资料后仍按原门槛作决定。
  const 待核规则 = 判断.required === null ? JSON.parse(JSON.stringify(规则)) as 订单规则[] : undefined
  for (const 单 of 来源) {
    const 包 = 单.fulfillmentOrders.find(项 => 项.fulfillmentOrderNo === 履约.fulfillmentOrderNo)
    if (!包) continue
    包.insuranceRequired = 判断.required
    包.insuranceDecision = 判断
    包.insurancePendingRules = 待核规则
  }
  return 判断
}

export function 投保副本一致(来源: 全渠道订单[], 包: 履约单摘要) {
  return 来源.every(单 => {
    const 副本 = 单.fulfillmentOrders.find(项 => 项.fulfillmentOrderNo === 包.fulfillmentOrderNo)
    return 副本 && 副本.insuranceRequired === 副本.insuranceDecision?.required &&
      副本.insuranceRequired === 包.insuranceRequired && JSON.stringify(副本.insuranceDecision) === JSON.stringify(包.insuranceDecision) &&
      JSON.stringify(副本.insurancePendingRules) === JSON.stringify(包.insurancePendingRules)
  })
}

export function 投保显示值(包: 履约单摘要) {
  if (!包.insuranceDecision) return '未记录'
  return 包.insuranceRequired === true ? '是' : 包.insuranceRequired === false ? '否' : '待核实'
}
