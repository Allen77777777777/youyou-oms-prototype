import type { 核价单, 核价动作 } from './沙盒核价数据'

type 平台核价单 = Omit<核价单, 'siteCode' | 'siteName' | 'productName'> & { version: string }

export interface 核价提交回执 {
  id: string
  shopId: string
  orderId: string
  action: 核价动作
  status: 'sent' | 'pending' | 'confirmed' | 'rejected' | 'not_sent'
  message: string
  submittedAt: string
  checkedAt?: string
  requestId?: string
  order?: 平台核价单
  submittedQuote?: Pick<核价单, 'originalAmountMinor' | 'originalCurrency' | 'suggestedAmountMinor' | 'suggestedCurrency'> & { skuCount: number }
}

export interface 平台核价提交 {
  shopId: string
  orderId: string
  version: string
  action: 核价动作
}

export const 提交结果名称: Record<核价提交回执['status'], string> = {
  sent: '提交中',
  pending: '待核查',
  confirmed: '已回查',
  rejected: '提交失败',
  not_sent: '未提交',
}

export function 核价提交待核查(receipt?: 核价提交回执) {
  return receipt?.status === 'pending' || receipt?.status === 'sent'
}

export function 平台核价单键(shopId: string, orderId: string) {
  return JSON.stringify([shopId, orderId])
}

export function 显示平台核价单(order: 平台核价单): 核价单 {
  const siteIds = [...new Set(order.siteIds ?? [])]
  const declaredNames = order.siteNameList?.filter(Boolean) ?? []
  return {
    ...order,
    siteCode: [...siteIds].sort((a, b) => a - b).join(',') || declaredNames.slice().sort().join(',') || 'unknown',
    siteName: declaredNames.join('、') || siteIds.join('、') || '—',
    productName: '',
  }
}

const api = '/api/temu-price-review'

export class 平台核价请求错误 extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

async function request<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(api + path, {
    cache: 'no-store',
    ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new 平台核价请求错误('Temu 核价服务未返回有效响应。', response.status)
  }
  const data = await response.json()
  if (!response.ok) {
    const message = typeof data?.error === 'string' ? data.error : 'Temu 核价服务请求失败。'
    throw new 平台核价请求错误(message, response.status)
  }
  return data as T
}

export async function 读取核价服务模式(): Promise<'live' | 'demo'> {
  try {
    const result = await request<{ mode: 'live' | 'demo' }>('/config')
    if (result.mode === 'live' || result.mode === 'demo') return result.mode
    throw new Error('核价服务返回的运行模式无效。')
  } catch (error) {
    // 静态原型没有 API 路由。JSON 错误响应由已安装的服务端返回，应原样提示。
    if (error instanceof 平台核价请求错误 && error.message === 'Temu 核价服务未返回有效响应。' &&
        (error.status === 200 || error.status === 404)) return 'demo'
    throw error
  }
}

export async function 查询平台核价单() {
  return request<{ orders: 平台核价单[]; attempts: 核价提交回执[]; warnings: string[] }>('/orders')
}

export async function 提交平台核价(items: 平台核价提交[]) {
  return request<{ attempts: 核价提交回执[] }>('/submit', { items })
}

export async function 回查平台核价(shopId: string, orderId: string) {
  return request<{ attempts: 核价提交回执[] }>('/recheck', { shopId, orderId })
}
