import { ref } from 'vue'
import { 创建渠道配置样例, 创建标发联动渠道样例, 创建Temu仓配分离渠道样例, 更新渠道面单设置, type 渠道配置, type 渠道操作记录 } from './物流渠道配置'
import { Temu仓配分离试点 } from './Temu仓配分离配置'

const 评审面单渠道 = 创建Temu仓配分离渠道样例()
更新渠道面单设置(评审面单渠道, true, [{ siteCode: Temu仓配分离试点.siteCode, serviceId: Temu仓配分离试点.serviceId }],
  ['DEMO-LABEL-API-US', 'DEMO-LABEL-MANUAL-US'])

/** 与订单执行初始化解耦；所有页面与审核复用同一份渠道资料。 */
export const 渠道会话 = ref<渠道配置[]>([...创建渠道配置样例(), ...创建标发联动渠道样例(), 评审面单渠道])
export const 渠道会话审计 = ref<渠道操作记录[]>([])
