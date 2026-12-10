import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it, vi } from 'vitest'
import Page from './物流渠道管理页面.vue'
import { 渠道会话, 渠道会话审计 } from './渠道状态'
import { 复制渠道, 更新渠道面单设置 } from './物流渠道配置'
import { Temu仓配分离试点 } from './Temu仓配分离配置'

const 路径 = '/oms/warehouse-delivery/logistics-channels'
const 弹窗 = {
  props: ['modelValue', 'title'],
  template: '<section v-if="modelValue" :data-title="title"><slot /><footer><slot name="footer" /></footer></section>',
}

describe('物流渠道的面单模式', () => {
  it('单选仓配分离后搜索并保存不同类型的面单渠道，切回一体后保留关联', async () => {
    const 原渠道 = 复制渠道(渠道会话.value), 原日志 = 复制渠道(渠道会话审计.value)
    const 试点 = Temu仓配分离试点
    const 渠道 = 渠道会话.value.find(row => row.id === 试点.channelId)!
    更新渠道面单设置(渠道, false, [], [])
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: 路径, component: Page }] })
    await router.push({ path: 路径, query: { channelId: 渠道.id } })
    const page = mount(Page, { attachTo: document.body, global: {
      plugins: [router], directives: { prototype: {} }, stubs: { ElDialog: 弹窗 },
    } })
    const 配置区 = () => page.get('.渠道面单设置')
    const 单选 = () => 配置区().findAll<HTMLInputElement>('input[type="radio"]')
    const 点击 = async (名称: string) => {
      const button = page.findAll('button').find(item => item.text() === 名称)
      expect(button).toBeDefined()
      await button!.trigger('click')
      await flushPromises()
    }
    const 选择模式 = async (序号: number) => {
      单选()[序号]!.element.closest('label')!.click()
      await flushPromises()
    }
    try {
      await flushPromises()
      expect(配置区().text()).toContain('仓配一体')
      expect(配置区().text()).toContain('仓配分离')
      expect(单选().map(item => [item.element.checked, item.element.disabled])).toEqual([[true, true], [false, true]])
      await 点击('编辑配置')
      expect(单选().map(item => item.element.disabled)).toEqual([false, false])
      expect(配置区().find('.平台渠道选择').exists()).toBe(false)
      await 选择模式(1)
      expect(单选().map(item => item.element.checked)).toEqual([false, true])
      await 点击('保存')
      expect(page.text()).toContain('请至少选择一个面单渠道')
      expect(渠道.labelMode).toBe('仓库回传')
      expect(配置区().find('button[aria-label="关联面单渠道说明"]').exists()).toBe(true)

      const 下拉 = 配置区().get('.平台渠道选择 .el-select')
      await 下拉.get('.el-select__wrapper').trigger('click')
      const 搜索 = 下拉.get<HTMLInputElement>('input[aria-label="关联面单渠道"]')
      const 搜索并选中 = async (关键字: string, 名称: string) => {
        await 搜索.setValue(关键字)
        const 找选项 = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(item => item.textContent?.trim() === 名称 && item.style.display !== 'none')
        await vi.waitFor(() => expect(找选项()).toBeDefined())
        await new DOMWrapper(找选项()!).trigger('click')
        await flushPromises()
      }
      await 搜索并选中('Ground Advantage', '平台物流 · Temu · 美国（US） · USPS · Ground Advantage')
      await 搜索并选中('API 对接物流', 'API 对接物流 · 美国标准配送（演示）')
      await 搜索并选中('自定义物流', '自定义物流 · 美国线下配送（演示）')
      await 点击('保存')

      const 期望关联 = [
        { siteCode: 'US', serviceId: 试点.serviceId },
      ]
      expect(渠道.labelMode).toBe('仓配分离')
      expect(渠道.temuServiceBindings).toEqual(期望关联)
      expect(渠道.externalLabelChannelIds).toEqual(['DEMO-LABEL-API-US', 'DEMO-LABEL-MANUAL-US'])
      await page.get('button.渠道名称链接').trigger('click')
      expect(单选().map(item => [item.element.checked, item.element.disabled])).toEqual([[false, true], [true, true]])
      expect(配置区().get('.已选平台渠道').findAll('li').map(item => item.text())).toEqual([
        '平台物流 · Temu · 美国（US） · USPS · Ground Advantage', 'API 对接物流 · 美国标准配送（演示）', '自定义物流 · 美国线下配送（演示）',
      ])
      await 点击('编辑配置')
      await 选择模式(0)
      expect(配置区().find('.平台渠道选择').exists()).toBe(false)
      await 点击('保存')
      expect(渠道.labelMode).toBe('仓库回传')
      expect(渠道.temuServiceBindings).toEqual(期望关联)
      expect(渠道.externalLabelChannelIds).toEqual(['DEMO-LABEL-API-US', 'DEMO-LABEL-MANUAL-US'])
    } finally {
      page.unmount()
      渠道会话.value = 原渠道
      渠道会话审计.value = 原日志
    }
  }, 15_000)
})
