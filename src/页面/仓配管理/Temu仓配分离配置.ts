import type { SalesSiteCode } from '../Temu店铺授权/销售站点'

export interface Temu服务绑定 {
  siteCode: SalesSiteCode
  serviceId: string
}

export const Temu仓配分离试点 = {
  channelId: 'DEMO-TEMU-LABEL-4PX-US',
  channelCode: 'DEMO_4PX_TEMU_US',
  channelName: 'Temu 面单自提',
  warehouseProvider: '4PX',
  warehouseProviderId: 'DEMO-PROVIDER-3',
  warehouseAccount: '演示账号 01',
  accountId: 'DEMO-ACCOUNT-3-1',
  warehouse: '美西演示仓',
  warehouseId: 'DEMO-WAREHOUSE-3-1',
  shopId: 'DEMO-800001',
  siteCode: 'US',
  serviceId: JSON.stringify(['211', '960246690', 'Ground Advantage']),
  scopeKey: JSON.stringify(['DEMO-800001', 'US', 'US', 'OS-1101']),
  temuWarehouseId: 'DEMO-TEMU-US-4PX',
} as const
