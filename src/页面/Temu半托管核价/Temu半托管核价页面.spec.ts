import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { ElMessage } from 'element-plus'
import { nextTick } from 'vue'
import type { 核价动作, 核价单 } from './沙盒核价数据'

const 可重报单号 = '900000001208'
const 仅接受单号 = '900000001206'
const 浮层容器 = {
  props: ['modelValue'],
  template: '<section v-if="modelValue"><slot /><footer><slot name="footer" /></footer></section>',
}

let wrapper: VueWrapper
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
})

async function mountPage(fetcher: (input: string, init?: RequestInit) => Promise<Response> = vi.fn(async () => json({ mode: 'demo' }))) {
  vi.stubGlobal('fetch', fetcher)
  const { default: Page } = await import('./Temu半托管核价页面.vue')
  wrapper = mount(Page, { global: {
    directives: { prototype: {} },
    stubs: { ElDrawer: 浮层容器, ElDialog: 浮层容器 },
  } })
  await flushPromises()
}

beforeEach(async () => {
  vi.resetModules()
  vi.spyOn(ElMessage, 'success').mockImplementation(() => ({ close: vi.fn() }))
})
afterEach(() => {
  wrapper?.unmount()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function 按钮(label: string) {
  const button = wrapper.findAll('button').find(item => item.text().trim() === label)
  if (!button) throw new Error(`找不到「${label}」按钮`)
  return button
}

function 页签(label: string) {
  const tab = wrapper.findAll('[role="tab"]').find(item => item.text().startsWith(label))
  if (!tab) throw new Error(`找不到「${label}」页签`)
  return tab
}

function 计数(label: string) {
  return Number(页签(label).get('.status-tab-count').text())
}

function 核价行(orderId: string) {
  const row = wrapper.findAll('[data-testid="temu-price-review-list"] tbody tr')
    .find(item => item.text().includes(orderId))
  if (!row) throw new Error(`找不到核价单 ${orderId}`)
  return row
}

function 提交弹窗() {
  return wrapper.getComponent({ name: '核价提交弹窗' })
}

async function 勾选(orderId: string) {
  await 核价行(orderId).get('input[type="checkbox"]').setValue(true)
  await nextTick()
}

async function 提交(items: { order: 核价单; action: 核价动作 }[]) {
  提交弹窗().vm.$emit('submit', items)
  await nextTick()
}

describe('Temu 半托管提交核价', () => {
  beforeEach(async () => { await mountPage() }, 25_000)

  it('单笔入口只携带原单，查询和切换页签清空批量选择', async () => {
    await 核价行(可重报单号).get(`[aria-label="提交核价单 ${可重报单号}"]`).trigger('click')
    expect(提交弹窗().props()).toMatchObject({ open: true, batch: false, orders: [{ orderId: 可重报单号 }] })
    提交弹窗().vm.$emit('update:open', false)
    await nextTick()

    await 勾选(可重报单号)
    expect(按钮('批量核价').attributes('disabled')).toBeUndefined()
    await 按钮('查询').trigger('click')
    expect(按钮('批量核价').attributes('disabled')).toBeDefined()
    expect(核价行(可重报单号).get('input[type="checkbox"]').element).toHaveProperty('checked', false)

    await 勾选(可重报单号)
    await 页签('全部').trigger('click')
    expect(wrapper.findAll('button').some(item => item.text().trim() === '批量核价')).toBe(false)
    expect(核价行('900000001204').find('[aria-label^="提交核价单"]').exists()).toBe(false)
    await 页签('待供应商确认').trigger('click')
    expect(按钮('批量核价').attributes('disabled')).toBeDefined()
  })

  it('混合批量校验所有核价单后分别更新状态及日志', async () => {
    const 待确认 = 计数('待供应商确认')
    const 待核价 = 计数('待核价')
    const 同步中 = 计数('价格同步中')
    const 全部 = 计数('全部')
    await 勾选(仅接受单号)
    await 勾选(可重报单号)
    await 按钮('批量核价').trigger('click')
    expect(提交弹窗().props()).toMatchObject({ open: true, batch: true })
    const orders = 提交弹窗().props('orders') as 核价单[]
    expect(orders.map(order => order.orderId)).toEqual(expect.arrayContaining([仅接受单号, 可重报单号]))
    const 接受单 = orders.find(order => order.orderId === 仅接受单号)!
    const 重报单 = orders.find(order => order.orderId === 可重报单号)!
    const 接受: 核价动作 = { type: 'confirm' }
    const 重报: 核价动作 = {
      type: 'requote',
      reason: '包装成本调整',
      prices: 重报单.skuLines.map((line, index) => ({ goodsSkuId: line.goodsSkuId, amountMinor: 1300 + index })),
    }

    await 提交([{ order: 接受单, action: 接受 }, { order: 重报单, action: { ...重报, prices: [] } }])
    expect(提交弹窗().props('open')).toBe(true)
    expect(提交弹窗().props('error')).toContain('请为每个货品 SKU')
    expect(计数('待供应商确认')).toBe(待确认)

    const 确认卡 = wrapper.get(`section[aria-label="核价单 ${仅接受单号}"]`)
    expect(确认卡.get('input[value="confirm"]').element).toHaveProperty('checked', true)
    expect(确认卡.get('input[value="requote"]').element).toHaveProperty('disabled', true)
    const 重报卡 = wrapper.get(`section[aria-label="核价单 ${可重报单号}"]`)
    await 重报卡.get('input[value="requote"]').setValue(true)
    await 按钮('确认提交').trigger('click')
    expect(重报卡.get('[role="alert"]').text()).toContain('新申报价')
    expect(计数('待供应商确认')).toBe(待确认)

    for (const { goodsSkuId, amountMinor } of 重报.prices) {
      await 重报卡.get(`input[aria-label="新申报价 ${goodsSkuId}"]`).setValue((amountMinor / 100).toFixed(2))
    }
    await 重报卡.get('textarea[aria-label="重新报价原因"]').setValue(重报.reason)
    await 按钮('确认提交').trigger('click')
    expect(提交弹窗().props('open')).toBe(false)
    expect(计数('待供应商确认')).toBe(待确认 - 2)
    expect(计数('待核价')).toBe(待核价 + 1)
    expect(计数('价格同步中')).toBe(同步中 + 1)
    expect(计数('全部')).toBe(全部)

    await 页签('待核价').trigger('click')
    await 核价行(可重报单号).get(`[aria-label="查看核价单 ${可重报单号}"]`).trigger('click')
    expect(wrapper.get('.service-operation-logs').text()).toContain('包装成本调整')
    expect(wrapper.get('.service-operation-logs').text()).toContain('USD 13.00')
    await 页签('价格同步中').trigger('click')
    await 核价行(仅接受单号).get(`[aria-label="查看核价单 ${仅接受单号}"]`).trigger('click')
    expect(wrapper.get('.service-operation-logs').text()).toContain('接受 CAD 10.50')
    expect(wrapper.get('.service-operation-logs').text()).not.toContain('包装成本调整')
  })
})

describe('真实核价工作台', () => {
  it('批量按原店和版本提交，结果待核查的单独立回查', async () => {
    const shopA = { shopId: '1000088', shopName: '美区测试', orderId: '9007199254740993', version: 'v1' }
    const shopB = { shopId: '1000089', shopName: '加区测试', orderId: '9007199254740994', version: 'v2' }
    const reviewedAt = '2026-12-10T04:00:00Z'
    const defaults = {
      siteIds: [100], siteNameList: ['美国'], status: 1, canBargain: true,
      originalAmountMinor: 1299, originalCurrency: 'USD', suggestedAmountMinor: 1149, suggestedCurrency: 'USD',
      skuLines: [{ goodsSkuId: '9007199254740995' }], updatedAt: reviewedAt,
      allowConfirm: true, allowRequote: true,
    }
    const orderA = { ...defaults, ...shopA }
    const orderB = { ...defaults, ...shopB }
    const accept: 核价动作 = { type: 'confirm' }
    const requote: 核价动作 = {
      type: 'requote', prices: [{ goodsSkuId: '9007199254740995', amountMinor: 1399 }], reason: '规格调整',
    }
    const pending = {
      id: 'a', ...shopA, action: accept, order: orderA, status: 'pending',
      submittedAt: reviewedAt, checkedAt: reviewedAt, message: 'Temu 已受理，等待回查确认。',
    }
    const priced = {
      id: 'b', ...shopB, action: requote, order: { ...orderB, version: 'v3', status: 0 },
      status: 'confirmed', submittedAt: reviewedAt, checkedAt: reviewedAt, message: 'Temu 已受理，已回查核价单最新状态。',
    }
    const fetcher = vi.fn(async (input: string, options?: RequestInit) => {
      if (input.endsWith('/config')) return json({ mode: 'live' })
      if (input.endsWith('/orders')) return json({ orders: [orderA, orderB], attempts: [], warnings: [] })
      if (input.endsWith('/submit')) return json({ attempts: [pending, priced] })
      if (input.endsWith('/recheck')) return json({ attempts: [{
        ...pending, status: 'confirmed', order: { ...orderA, version: 'v4', status: 5 }, message: '已回查。',
      }] })
      throw new Error('意外的请求 ' + input + String(options?.method ?? ''))
    })
    await mountPage(fetcher)
    expect(计数('待供应商确认')).toBe(2)
    await 勾选(shopA.orderId)
    await 勾选(shopB.orderId)
    await 按钮('批量核价').trigger('click')
    const orders = 提交弹窗().props('orders') as 核价单[]
    await 提交(orders.map(order => ({ order, action: order.shopId === shopA.shopId ? accept : requote })))
    await flushPromises()

    const submitted = fetcher.mock.calls.find(([path]) => path.endsWith('/submit'))
    expect(JSON.parse(String(submitted?.[1]?.body))).toEqual({ items: [
      { shopId: shopA.shopId, orderId: shopA.orderId, version: 'v1', action: accept },
      { shopId: shopB.shopId, orderId: shopB.orderId, version: 'v2', action: requote },
    ] })
    expect(计数('待核价')).toBe(1)
    expect(计数('待供应商确认')).toBe(1)
    expect(核价行(shopA.orderId).find('[aria-label^="提交核价单"]').exists()).toBe(false)
    await 核价行(shopA.orderId).get(`[aria-label="回查核价单 ${shopA.orderId}"]`).trigger('click')
    await flushPromises()
    const rechecked = fetcher.mock.calls.find(([path]) => path.endsWith('/recheck'))
    expect(JSON.parse(String(rechecked?.[1]?.body))).toEqual({ shopId: shopA.shopId, orderId: shopA.orderId })
    expect(计数('价格同步中')).toBe(1)
    expect(计数('待供应商确认')).toBe(0)
  })

  it('服务端配置错误不会退回到样例核价单', async () => {
    await mountPage(vi.fn(async () => json({ error: 'Temu 核价配置无法加载。' }, 503)))
    expect(wrapper.text()).toContain('Temu 核价配置无法加载。')
    expect(计数('全部')).toBe(0)
    expect(wrapper.find('[aria-label^="提交核价单"]').exists()).toBe(false)
  })
})
