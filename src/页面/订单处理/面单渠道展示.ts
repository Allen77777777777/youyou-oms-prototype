import { computed } from 'vue'
import type { 履约单摘要, 订单路由 } from '../全渠道订单/类型'
import { 系统面单渠道目录, 面单渠道选项名称 } from '../仓配管理/面单渠道目录'

const 面单渠道名称 = computed(() => new Map(系统面单渠道目录().map(渠道 => [渠道.id, 面单渠道选项名称(渠道)])))

export function 获取面单渠道展示(路由?: 订单路由, 物流单?: 履约单摘要['temuLogistics']) {
  if (路由?.labelMode === '仓配一体') {
    return { value: '仓库提供', note: '当前物流渠道由仓库提供面单。' }
  }
  if (路由?.labelMode !== '仓配分离') return { value: '—', note: '' }
  if (物流单?.requestRef && 物流单.binding.serviceName?.trim()) {
    return { value: 物流单.binding.serviceName, note: '本物流单最近一次提交所选的渠道。' }
  }
  if (路由.labelChannelId) {
    const 名称 = 面单渠道名称.value.get(路由.labelChannelId)
    return 名称 ? { value: `预选 · ${名称}`, note: '下单时将重新核验渠道。' } : { value: '原选渠道已失效', note: '下单时选择当前可用的渠道。' }
  }
  return { value: '下单时选择', note: '下单时从本包裹可用的面单渠道中选择。' }
}
