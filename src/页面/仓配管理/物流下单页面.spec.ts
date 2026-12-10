import { flushPromises, mount, type DOMWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { ElSelect } from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { 共享订单, 订单版本 } from '../订单处理/演示会话'
import Page from './物流下单页面.vue'
import { 渠道会话 } from './渠道状态'
import { 更新渠道面单设置 } from './物流渠道配置'
import { Temu仓配分离试点 } from './Temu仓配分离配置'
import { platformServiceRows } from './平台物流服务目录'

const 弹层 = {
  props: ['modelValue', 'title'],
  template: '<section v-if="modelValue" :data-title="title"><slot /><footer><slot name="footer" /></footer></section>',
}
const 样例快照 = new Map(共享订单.value.filter(order => order.systemOrderNo.startsWith('OMS-DEMO-TEMU-LABEL-'))
  .map(order => [order.systemOrderNo, JSON.stringify(order)]))
const 初始订单版本 = { ...订单版本.value }

beforeEach(async () => {
  共享订单.value.forEach((order, index) => {
    const snapshot = 样例快照.get(order.systemOrderNo)
    if (snapshot) 共享订单.value[index] = JSON.parse(snapshot)
  })
  订单版本.value = { ...初始订单版本 }
  await nextTick()
})

function 订单(尾号: string) {
  return 共享订单.value.find(order => order.systemOrderNo === 'OMS-DEMO-TEMU-LABEL-' + 尾号)!
}
function 按钮(root: { findAll(selector: string): DOMWrapper<Element>[] }, caption: string) {
  const found = root.findAll('button').find(button => button.text() === caption)
  if (!found) throw new Error('找不到按钮 ' + caption)
  return found
}
function 表格行(root: { findAll(selector: string): DOMWrapper<Element>[] }, suffix: string) {
  const row = root.findAll('.仓配表格 tbody tr.el-table__row').find(item => item.text().includes('OMS-DEMO-TEMU-LABEL-' + suffix))
  if (!row) throw new Error('找不到物流单 ' + suffix)
  return row
}
async function 勾选(root: { findAll(selector: string): DOMWrapper<Element>[] }, ...suffixes: string[]) {
  for (const suffix of suffixes) await 表格行(root, suffix).get('input[type="checkbox"]').setValue(true)
  await nextTick()
}
async function 切换页签(root: { findAll(selector: string): DOMWrapper<Element>[] }, status: string) {
  const tab = root.findAll('[aria-label="物流单状态"] button').find(button => button.text().startsWith(status))
  if (!tab) throw new Error('找不到状态页签 ' + status)
  await tab.trigger('click')
}
async function 打开工作台(query: Record<string, string> = {}) {
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/logistics', component: Page },
    { path: '/processing', name: 'oms-order-processing', component: { template: '<div />' } },
    { path: '/channels', name: 'oms-logistics-channels', component: { template: '<div />' } },
    { path: '/outbound', name: 'oms-outbound-orders', component: { template: '<div />' } },
  ] })
  await router.push({ path: '/logistics', query })
  const wrapper = mount(Page, { global: {
    plugins: [router], directives: { prototype: {} },
    stubs: { ElDrawer: 弹层, ElDialog: 弹层, ElTooltip: { template: '<span><slot /></span>' } },
  } })
  await flushPromises()
  return wrapper
}

describe('物流下单工作台', () => {
  it('结果待核查时同步原单，系统取得面单后可预览下载', async () => {
    const logistics = 订单('02').fulfillmentOrders[0]!.temuLogistics!
    const wrapper = await 打开工作台({ logisticsOrderNo: logistics.no })
    vi.useFakeTimers()
    try {
      const drawer = wrapper.get('[data-title="物流下单详情"]')
      const click = async (caption: string) => {
        await 按钮(drawer, caption).trigger('click')
        await nextTick()
      }
      expect(drawer.text()).toContain(logistics.no)
      expect(drawer.text()).toContain('下单结果待核查')
      expect(wrapper.find('.仓配表格').text()).not.toContain('OMS-DEMO-TEMU-LABEL-03')
      expect(drawer.findAll('button').map(item => item.text())).not.toContain('物流下单')
      expect(drawer.findAll('button').map(item => item.text())).not.toContain('作废')
      await click('同步下单结果')
      expect(logistics.phase).toBe('待取面单')
      expect(drawer.text()).toContain(logistics.packageSn)
      expect(drawer.text()).toContain('系统获取面单中')
      expect(drawer.findAll('button').map(item => item.text())).not.toContain('获取面单')
      await vi.advanceTimersByTimeAsync(800)
      await nextTick()
      expect(logistics.phase).toBe('可推仓')
      expect(drawer.get('a[download]').attributes('download')).toEqual(logistics.label?.ref)
      await click('预览面单')
      expect(wrapper.get('[data-title="面单预览"] img').attributes('src')).toEqual(logistics.label?.uri)
      expect(drawer.findAll('button').some(button => button.text() === '办理推仓' && !button.attributes('disabled'))).toBe(true)
    } finally { wrapper.unmount(); vi.useRealTimers() }
  }, 15_000)

  it('状态页签在筛选上方，待下单行能办理并在仓渠道缺配置时拦截确认', async () => {
    const logistics = 订单('04').fulfillmentOrders[0]!.temuLogistics!
    const channel = 渠道会话.value.find(item => item.id === Temu仓配分离试点.channelId)!
    const originalChannel = { ...channel }
    更新渠道面单设置(channel, false, [])
    const wrapper = await 打开工作台()
    try {
      const tabs = wrapper.get('[aria-label="物流单状态"]')
      expect(tabs.element.nextElementSibling?.classList.contains('物流筛选')).toBe(true)
      expect(wrapper.find('.仓配页头').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('刷新列表')
      expect(表格行(wrapper, '04').text()).toContain('物流下单')
      expect(表格行(wrapper, '05').get('.行操作').findAll('button').map(button => button.text())).toEqual(['详情', '物流下单'])
      expect(表格行(wrapper, '02').get('.行操作').findAll('button').map(button => button.text())).toEqual(['详情', '同步下单结果'])
      for (const status of ['全部', '下单中', '下单成功', '已作废']) {
        await 切换页签(wrapper, status)
        expect(wrapper.find('.批量工具栏').exists()).toBe(false)
        expect(wrapper.find('.仓配表格 input[type="checkbox"]').exists()).toBe(false)
      }
      await 切换页签(wrapper, '待下单')
      const toolbar = wrapper.get('.批量工具栏')
      expect(toolbar.findAll('button').map(button => button.text())).toEqual(['批量物流下单'])
      expect(按钮(toolbar, '批量物流下单').attributes('disabled')).toBeDefined()
      expect(wrapper.find('.仓配表格 input[type="checkbox"]').exists()).toBe(true)
      expect(wrapper.get('.仓配表格').text()).toContain(logistics.no)
      expect(wrapper.get('.仓配表格').text()).not.toContain('OMS-DEMO-TEMU-LABEL-05')
      await 按钮(wrapper.get('.仓配表格'), '物流下单').trigger('click')
      const dialog = wrapper.get('[data-title="物流下单"]')
      expect(按钮(dialog, '确认下单').attributes('disabled')).toBeDefined()
      expect(dialog.text()).toContain('前往物流渠道管理')
      await 按钮(dialog, '取消').trigger('click')
      expect(logistics.phase).toBe('待下单')
    } finally {
      wrapper.unmount()
      Object.assign(channel, originalChannel)
    }
  }, 15_000)

  it('待下单页批量下单逐单选择服务，取件异常可手工获取原面单', async () => {
    const first = 订单('04').fulfillmentOrders[0]!.temuLogistics!
    const secondOrder = 订单('06')
    const second = secondOrder.fulfillmentOrders[0]!.temuLogistics!
    const channel = 渠道会话.value.find(item => item.id === Temu仓配分离试点.channelId)!
    const originalChannel = { ...channel }
    const firstService = Temu仓配分离试点.serviceId
    const secondService = platformServiceRows.value.find(item => item.siteCode === Temu仓配分离试点.siteCode && item.id !== firstService)!.id
    const originalReplay = secondOrder.temuShippingDemo!.result
    secondOrder.temuShippingDemo!.result = '首次取件失败'
    更新渠道面单设置(channel, true, [firstService, secondService].map(serviceId => ({ siteCode: Temu仓配分离试点.siteCode, serviceId })))
    const wrapper = await 打开工作台()
    vi.useFakeTimers()
    try {
      await 切换页签(wrapper, '待下单')
      await 勾选(wrapper, '04', '06')
      await 按钮(wrapper, '批量物流下单').trigger('click')
      const dialog = wrapper.get('[data-title="批量物流下单"]')
      expect(dialog.text()).toContain('将跳过')
      expect(按钮(dialog, '确认批量下单').attributes('disabled')).toBeDefined()
      const selectors = wrapper.findAllComponents(ElSelect)
      const 选择服务 = async (no: string, service: string) => {
        const selector = selectors.find(item => item.props('ariaLabel') === no + '面单渠道')
        expect(selector).toBeDefined()
        selector!.vm.$emit('update:modelValue', service)
        await nextTick()
      }
      await 选择服务(first.no, firstService)
      expect(按钮(dialog, '确认批量下单').attributes('disabled')).toBeDefined()
      await 选择服务(second.no, secondService)
      await 按钮(dialog, '确认批量下单').trigger('click')
      const result = wrapper.get('[data-title="批量处理结果"]')
      expect(result.get('.批量摘要').text()).toMatch(/成功\s*2\s*单.*失败\s*0\s*单.*跳过\s*0\s*单/)
      expect(first.binding?.serviceId).toBe(firstService)
      expect(second.binding?.serviceId).toBe(secondService)
      await 按钮(result, '关闭').trigger('click')
      await 切换页签(wrapper, '下单中')
      expect(表格行(wrapper, '06').text()).toContain('系统同步下单结果中')
      expect(表格行(wrapper, '06').text()).not.toContain('获取面单')
      await vi.advanceTimersByTimeAsync(800)
      await nextTick()
      expect(first.phase).toBe('可推仓')
      expect(second.phase).toBe('待取面单')
      expect(second.automaticPending).toBeFalsy()
      await 按钮(表格行(wrapper, '06'), '获取面单').trigger('click')
      expect(second.phase).toBe('可推仓')
    } finally {
      wrapper.unmount()
      vi.useRealTimers()
      Object.assign(channel, originalChannel)
      secondOrder.temuShippingDemo!.result = originalReplay
    }
  }, 15_000)

  it('下单失败页使用统一的物流下单入口，跳过待核查单并保留重试原请求', async () => {
    const logistics = 订单('07').fulfillmentOrders[0]!.temuLogistics!
    const original = logistics.requestRef
    const channel = 渠道会话.value.find(item => item.id === Temu仓配分离试点.channelId)!
    const originalChannel = { ...channel }
    更新渠道面单设置(channel, true, [{ siteCode: Temu仓配分离试点.siteCode, serviceId: Temu仓配分离试点.serviceId }])
    const wrapper = await 打开工作台()
    vi.useFakeTimers()
    try {
      await 按钮(表格行(wrapper, '07'), '详情').trigger('click')
      const drawer = wrapper.get('[data-title="物流下单详情"]')
      expect(drawer.findAll('footer button').map(button => button.text())).toEqual(['关闭', '物流下单'])
      await 按钮(drawer.get('footer'), '物流下单').trigger('click')
      const single = wrapper.get('[data-title="物流下单"]')
      expect(single.text()).toContain(original)
      await 按钮(single, '取消').trigger('click')
      await 按钮(drawer.get('footer'), '关闭').trigger('click')
      await 切换页签(wrapper, '下单失败')
      expect(wrapper.get('.批量工具栏').findAll('button').map(button => button.text())).toEqual(['批量物流下单', '批量作废'])
      expect(表格行(wrapper, '07').get('.行操作').findAll('button').map(button => button.text())).toEqual(['详情', '物流下单', '作废'])
      await 勾选(wrapper, '07', '02')
      await 按钮(wrapper, '批量物流下单').trigger('click')
      const dialog = wrapper.get('[data-title="批量物流下单"]')
      expect(按钮(dialog, '确认批量下单').attributes('disabled')).toBeUndefined()
      await 按钮(dialog, '确认批量下单').trigger('click')
      expect(wrapper.get('[data-title="批量处理结果"]').get('.批量摘要').text()).toMatch(/成功\s*1\s*单.*失败\s*0\s*单.*跳过\s*1\s*单/)
      expect(logistics.requestRef).not.toEqual(original)
      expect(logistics.events.some(item => item.requestRef === original)).toBe(true)
      await vi.advanceTimersByTimeAsync(800)
      expect(logistics.phase).toBe('可推仓')
    } finally {
      wrapper.unmount()
      vi.useRealTimers()
      Object.assign(channel, originalChannel)
    }
  }, 15_000)

  it('批量作废共用原因，只作废可执行单并保留原单', async () => {
    const source = 订单('05')
    const logistics = source.fulfillmentOrders[0]!.temuLogistics!
    const originalRequest = logistics.requestRef
    const wrapper = await 打开工作台()
    try {
      const previous = 订单('02').fulfillmentOrders[0]!.temuLogistics!.phase
      await 切换页签(wrapper, '下单失败')
      await 按钮(表格行(wrapper, '05'), '详情').trigger('click')
      const drawer = wrapper.get('[data-title="物流下单详情"]')
      expect(drawer.findAll('footer button').map(button => button.text())).toEqual(['关闭', '物流下单', '作废'])
      await 按钮(drawer.get('footer'), '关闭').trigger('click')
      await 勾选(wrapper, '05', '02')
      await 按钮(wrapper, '批量作废').trigger('click')
      const cancel = wrapper.get('[data-title="批量作废"]')
      expect(按钮(cancel, '确认批量作废').attributes('disabled')).toBeDefined()
      await cancel.get('textarea').setValue('已确认原购单未生效，结束本次操作')
      await 按钮(cancel, '确认批量作废').trigger('click')
      expect(wrapper.get('[data-title="批量处理结果"]').get('.批量摘要').text()).toMatch(/成功\s*1\s*单.*失败\s*0\s*单.*跳过\s*1\s*单/)
      expect(logistics.phase).toBe('已作废')
      expect(logistics.requestRef).toBe(originalRequest)
      expect(source.processingStatus).toBe('待推单')
      expect(订单('02').fulfillmentOrders[0]!.temuLogistics!.phase).toBe(previous)
      await 按钮(wrapper.get('[data-title="批量处理结果"]'), '关闭').trigger('click')
      await 切换页签(wrapper, '已作废')
      expect(表格行(wrapper, '05').findAll('button').map(item => item.text())).not.toContain('办理推仓')
    } finally { wrapper.unmount() }
  }, 15_000)
})
