import type { Region } from './授权模型'

// 站点代码及网关来自《Temu 沙盒店铺接入与调试指南》1.1 节，沿用官方表中的 UK/GB、LVA 和 KAS。
export const salesSites = [
  { code: 'US', label: '美国', gateway: 'US' },
  { code: 'MX', label: '墨西哥', gateway: 'GLOBAL' },
  { code: 'KR', label: '韩国', gateway: 'GLOBAL' },
  { code: 'JP', label: '日本', gateway: 'GLOBAL' },
  { code: 'CA', label: '加拿大', gateway: 'GLOBAL' },
  { code: 'AU', label: '澳大利亚', gateway: 'GLOBAL' },
  { code: 'BR', label: '巴西', gateway: 'GLOBAL' },
  { code: 'DE', label: '德国', gateway: 'EU' },
  { code: 'FR', label: '法国', gateway: 'EU' },
  { code: 'IT', label: '意大利', gateway: 'EU' },
  { code: 'ES', label: '西班牙', gateway: 'EU' },
  { code: 'BE', label: '比利时', gateway: 'EU' },
  { code: 'AT', label: '奥地利', gateway: 'EU' },
  { code: 'RO', label: '罗马尼亚', gateway: 'EU' },
  { code: 'NL', label: '荷兰', gateway: 'EU' },
  { code: 'PL', label: '波兰', gateway: 'EU' },
  { code: 'PT', label: '葡萄牙', gateway: 'EU' },
  { code: 'HU', label: '匈牙利', gateway: 'EU' },
  { code: 'CZ', label: '捷克', gateway: 'EU' },
  { code: 'DK', label: '丹麦', gateway: 'EU' },
  { code: 'SE', label: '瑞典', gateway: 'EU' },
  { code: 'GR', label: '希腊', gateway: 'EU' },
  { code: 'SK', label: '斯洛伐克', gateway: 'EU' },
  { code: 'UK/GB', label: '英国', gateway: 'EU' },
  { code: 'FI', label: '芬兰', gateway: 'EU' },
  { code: 'TR', label: '土耳其', gateway: 'EU' },
  { code: 'SI', label: '斯洛文尼亚', gateway: 'EU' },
  { code: 'IE', label: '爱尔兰', gateway: 'EU' },
  { code: 'LT', label: '立陶宛', gateway: 'EU' },
  { code: 'HR', label: '克罗地亚', gateway: 'EU' },
  { code: 'EE', label: '爱沙尼亚', gateway: 'EU' },
  { code: 'CH', label: '瑞士', gateway: 'EU' },
  { code: 'AE', label: '阿联酋', gateway: 'EU' },
  { code: 'KAS', label: 'KAS', gateway: 'EU' },
  { code: 'LVA', label: '拉脱维亚', gateway: 'EU' },
  { code: 'CY', label: '塞浦路斯', gateway: 'EU' },
  { code: 'NO', label: '挪威', gateway: 'EU' },
  { code: 'BG', label: '保加利亚', gateway: 'EU' },
  { code: 'LU', label: '卢森堡', gateway: 'EU' },
  { code: 'IS', label: '冰岛', gateway: 'EU' },
] as const satisfies readonly { code: string; label: string; gateway: Region }[]

export type SalesSite = (typeof salesSites)[number]
export type SalesSiteCode = SalesSite['code']

export function getSalesSite(code?: string): SalesSite | undefined {
  return salesSites.find(site => site.code === code)
}
