import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'
import { returnAddressMappings, saveReturnAddressMapping } from './模型'
import Page from './退货地址映射页面.vue'

const mappingPath = '/oms/ebay-service/return-address-mappings'
const returnPath = '/oms/ebay-service/returns/shop-us/DEMO-RT-001'
const EmptyPage = { template: '<div />' }

async function openMappings(query: Record<string, string>) {
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: mappingPath, name: 'oms-ebay-return-address-mappings', component: Page },
    { path: '/oms/ebay-service/returns/:shopId/:returnId', name: 'oms-ebay-return-detail', component: EmptyPage },
    { path: '/:pathMatch(.*)*', name: 'unexpected', component: EmptyPage },
  ] })
  await router.push({ path: mappingPath, query })
  const wrapper = mount(Page, { global: { plugins: [router], directives: { prototype: {} }, stubs: { teleport: true } } })
  await flushPromises()
  return { wrapper, router }
}

describe('eBay 退货地址映射页面', () => {
  it('从办理入口带入店铺和站点，查询关键词后可返回原申请', async () => {
    const { wrapper, router } = await openMappings({ shopId: 'shop-us', site: 'EBAY_US', back: returnPath })
    try {
      expect(wrapper.text()).toContain('演示店铺-US')
      expect(wrapper.text()).toContain('谷仓美东退货地址')
      await wrapper.get('input[aria-label="搜索地址、仓库或账号"]').setValue('出口易')
      expect(wrapper.text()).toContain('谷仓美东退货地址')
      await wrapper.findAll('button').find(button => button.text() === '查询')!.trigger('click')
      expect(wrapper.text()).not.toContain('谷仓美东退货地址')
      expect(wrapper.text()).toContain('出口易美东退货地址')
      await wrapper.findAll('button').find(button => button.text() === '返回原办理页面')!.trigger('click')
      await flushPromises()
      expect(router.currentRoute.value.path).toBe(returnPath)
    } finally { wrapper.unmount() }
  })

  it('编辑弹窗读取同条仓库代码，关闭不改变当前映射', async () => {
    const { wrapper } = await openMappings({ back: 'https://example.com' })
    try {
      expect(wrapper.text()).not.toContain('返回原办理页面')
      const row = returnAddressMappings.value.find(mapping => mapping.id === 'DEMO-RETURN-MAP-GC')!
      await wrapper.get(`button[aria-label="编辑 ${row.alias}"]`).trigger('click')
      await flushPromises()
      expect(wrapper.text()).toContain('编辑退货地址映射')
      expect(wrapper.findAll('input').some(input => input.element.value === 'DEMO-CF-WAREHOUSE-GC' && input.element.readOnly)).toBe(true)
      await wrapper.findAll('button').find(button => button.text() === '取消')!.trigger('click')
      expect(returnAddressMappings.value.find(mapping => mapping.id === row.id)?.version).toBe(row.version)
    } finally { wrapper.unmount() }
  })

  it('新增按钮位于筛选下方，列表开关直接保存且拦住重复启用', async () => {
    const before = returnAddressMappings.value
    const { wrapper } = await openMappings({})
    try {
      expect(wrapper.get('.toolbar').element.nextElementSibling).toBe(wrapper.get('.mapping-actions').element)
      expect(wrapper.get('.mapping-actions').text()).toContain('新增映射')
      const row = before.find(mapping => mapping.id === 'DEMO-RETURN-MAP-GC')!
      const stateSwitch = () => wrapper.get(`input[role="switch"][aria-label="${row.alias}启用状态"]`)
      const current = () => returnAddressMappings.value.find(mapping => mapping.id === row.id)
      expect(stateSwitch().attributes('aria-checked')).toBe('true')
      await stateSwitch().trigger('change')
      expect(current()).toMatchObject({ enabled: false, version: row.version + 1 })
      const duplicate = saveReturnAddressMapping({ ...row, alias: '同地址的另一个配置' }, { name: '测试' })
      expect(duplicate.ok).toBe(true)
      await flushPromises()
      await stateSwitch().trigger('change')
      expect(stateSwitch().attributes('aria-checked')).toBe('false')
      expect(current()).toMatchObject({ enabled: false, version: row.version + 1 })
    } finally {
      wrapper.unmount()
      returnAddressMappings.value = before
    }
  })
})
