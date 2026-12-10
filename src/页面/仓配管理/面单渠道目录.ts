import { platformServiceRows } from './平台物流服务目录'

export interface 面单渠道 {
  id: string
  name: string
  type: '平台物流' | 'API 对接物流' | '自定义物流'
  siteCode?: string
}

export const 面单渠道说明 = '本包裹用于获取或登记面单的物流渠道。平台物流和 API 对接物流在线取单，自定义物流由操作员上传面单。推仓仍使用所选仓库的物流渠道。'

const 演示外部面单渠道: readonly 面单渠道[] = [
  { id: 'DEMO-LABEL-API-US', name: '美国标准配送（演示）', type: 'API 对接物流', siteCode: 'US' },
  { id: 'DEMO-LABEL-MANUAL-US', name: '美国线下配送（演示）', type: '自定义物流', siteCode: 'US' },
]

export function 系统面单渠道目录(): 面单渠道[] {
  return [
    ...platformServiceRows.value.map((service): 面单渠道 => ({
      id: service.id,
      name: `Temu · ${service.siteLabel}（${service.siteCode}） · ${service.shippingCompanyName} · ${service.shipLogisticsType}`,
      type: '平台物流',
      siteCode: service.siteCode,
    })),
    ...演示外部面单渠道,
  ]
}

export function 面单渠道选项名称(渠道: 面单渠道): string {
  return `${渠道.type} · ${渠道.name}`
}
