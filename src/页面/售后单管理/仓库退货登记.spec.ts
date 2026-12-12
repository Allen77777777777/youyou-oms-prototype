import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { resetReturnSession, returnSession } from '../eBay退换货申请/数据'
import { createReturnAddressMappings, returnAddressMappings } from '../退货地址映射/模型'
import { afterSaleActors, activeAfterSaleActor, afterSaleRecords } from './会话'
import { initializeReturnRegistrationHistory } from './演示数据'
import Registration from './仓库退货登记.vue'

let wrapper: VueWrapper
const order = (id: string) => afterSaleRecords.value.find(record => record.returnId === 'DEMO-RT-WH-' + id)!
const button = (text: string) => wrapper.findAll('button').find(node => node.text() === text)
const click = async (text: string) => {
  const target = button(text)
  expect(target, '应有操作 ' + text).toBeDefined()
  await target!.trigger('click')
  await flushPromises()
}
const fillTracking = async (number: string) => {
  await click('补录已核实运单')
  await wrapper.get('input[aria-label="退货跟踪号"]').setValue(number)
  await wrapper.get('input[aria-label="承运商"]').setValue('USPS')
  await wrapper.get('input[aria-label="凭证来源"]').setValue('买家回传面单')
}
async function open(id: string) {
  const record = order(id)
  const source = returnSession.records.find(row => row.id === record.returnId && row.shopId === record.shopId)!
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }] })
  await router.push({ path: '/', query: { documentNo: record.no } })
  await router.isReady()
  wrapper = mount(Registration, { props: { record, source, active: true }, global: { plugins: [router], directives: { prototype: {} } } })
  await flushPromises()
  return { record, source, router }
}

beforeEach(() => {
  activeAfterSaleActor.value = afterSaleActors[0]!
  afterSaleRecords.value = []
  returnAddressMappings.value = createReturnAddressMappings()
  resetReturnSession()
  initializeReturnRegistrationHistory()
})
afterEach(() => wrapper?.unmount())

describe('一张退货售后单一个包裹的仓库登记操作', () => {
  it('补录前提示目标和推送影响，确认后只能查仓，无凭证的数量和差异均留空', async () => {
    const { record } = await open('WAIT')
    await fillTracking('DEMO-VERIFIED-TRACK')
    expect(wrapper.get('.registration-form').text()).toContain('谷仓')
    expect(record.returnRegistration?.attempt).toBeUndefined()
    await click('确认补录并推仓')
    const attempt = record.returnRegistration?.attempt
    expect(attempt?.request.trackingNumber).toBe('DEMO-VERIFIED-TRACK')
    expect(wrapper.text()).toContain('系统推送')
    expect(wrapper.text()).toContain('推送时间')
    expect(button('补录已核实运单')).toBeUndefined()
    expect(button('校验并推仓')).toBeUndefined()
    expect(wrapper.findAll('.el-table__row td').slice(-2).map(node => node.text())).toEqual(['—', '—'])
    await click('刷新仓库状态')
    expect(record.returnRegistration?.attempt).toBe(attempt)
  })
  it('跨申请运单冲突只保存待核查资料，可以定位已占用的售后单', async () => {
    const { record, router } = await open('WAIT')
    const existing = order('CHECK')
    await fillTracking('DEMO-RT-CHECK-01')
    expect(button('确认补录并推仓')).toBeUndefined()
    await click('确认补录')
    expect(record.returnRegistration?.attempt).toBeUndefined()
    await click(existing.no)
    expect(router.currentRoute.value.query).toMatchObject({ documentNo: existing.no, section: 'return-registration' })
  })
  it('暂停期间不推送，可取消恢复操作', async () => {
    const { record } = await open('WAIT')
    await click('暂停自动推送')
    await click('确认暂停')
    expect(wrapper.text()).toContain('已暂停自动推送')
    await fillTracking('DEMO-PAUSED-TRACK')
    await click('确认补录')
    expect(record.returnRegistration?.attempt).toBeUndefined()
    await click('恢复自动推送')
    expect(button('确认恢复并推仓')).toBeDefined()
    await click('取消')
    expect(button('恢复自动推送')).toBeDefined()
    expect(record.returnRegistration?.attempt).toBeUndefined()
    await click('恢复自动推送')
    await click('确认恢复并推仓')
    expect(record.returnRegistration?.attempt?.request.trackingNumber).toBe('DEMO-PAUSED-TRACK')
    expect(button('恢复自动推送')).toBeUndefined()
  })
  it('已送达包裹仍可核对并关联原仓单，关联时间与推送时间分开', async () => {
    await open('MANUAL')
    await click('关联已有仓单')
    await wrapper.get('input[aria-label="仓库退货单号"]').setValue('WRONG')
    await click('确认关联')
    expect(wrapper.find('.registration-form').exists()).toBe(true)
    await wrapper.get('input[aria-label="仓库退货单号"]').setValue('RT-DEMO-RETURN-MANUAL-01')
    await click('确认关联')
    expect(wrapper.text()).toContain('人工关联')
    expect(wrapper.text()).toContain('关联时间')
    expect(wrapper.text()).not.toContain('推送时间')
    expect(button('刷新仓库状态')).toBeDefined()
    expect(button('恢复自动推送')).toBeUndefined()
  })
  it('仓库明确拒绝后没有重推、补录或恢复自动推送入口', async () => {
    const { record } = await open('RETRY')
    expect(record.returnRegistration?.attempt?.phase).toBe('failed')
    expect(wrapper.text()).toContain('异常')
    for (const label of ['重试登记', '校验并推仓', '补录已核实运单', '恢复自动推送']) expect(button(label)).toBeUndefined()
  })
  it('超时先查原登记，查空仍维持锁定，核实成功后只允许刷新仓库状态', async () => {
    const { record } = await open('CHECK')
    const attempt = record.returnRegistration?.attempt
    await click('查询创建结果')
    expect(wrapper.text()).toContain('尚未查到唯一匹配的仓单')
    expect(button('校验并推仓')).toBeUndefined()
    await click('查询创建结果')
    expect(button('查询创建结果')).toBeUndefined()
    expect(button('刷新仓库状态')).toBeDefined()
    expect(record.returnRegistration?.attempt).toBe(attempt)
  })
  it('推仓后换号并列展示原号、当前号码，来源商品受限时遮盖历史标题', async () => {
    const { source } = await open('CHANGE')
    expect(wrapper.text()).toContain('推送时跟踪号DEMO-RT-CHANGE-01')
    expect(wrapper.text()).toContain('当前跟踪号DEMO-RT-CHANGE-02')
    expect(wrapper.text()).toContain(source.title)
    source.detail!.itemOnHold = true
    await nextTick()
    expect(wrapper.text()).not.toContain(source.title)
    expect(wrapper.text()).toContain('平台已隐藏商品内容')
    source.detail!.contentOnHold = true
    await nextTick()
    expect(wrapper.text()).not.toContain('DEMO-RT-CHANGE-01')
  })
  it('实收 1 件少于登记 2 件，展示负差异', async () => {
    await open('SHORT')
    expect(wrapper.findAll('.el-table__row td').slice(-3).map(node => node.text())).toEqual(['2', '1', '-1'])
    expect(wrapper.text()).toContain('异常')
  })
  it('万邑通拍照暂存跟进不随建单结束，保留负责人和期限', async () => {
    await open('DUE')
    for (const label of ['拍照暂存', '最迟处理时间', '跟进负责人', '待处理事项']) expect(wrapper.text()).toContain(label)
    await click('刷新仓库状态')
    expect(wrapper.text()).toContain('仓方已确认后续上架')
    expect(wrapper.text()).not.toContain('待处理事项')
  })
  it('出口易首次回查展示同包多条仓流水，始终只有刷新入口', async () => {
    const { record } = await open('CK1')
    const attempt = record.returnRegistration?.attempt
    expect(wrapper.text()).toContain('待回查')
    await click('刷新仓库状态')
    expect(wrapper.findAll('dt').filter(node => node.text() === '仓库流水号')).toHaveLength(2)
    expect(record.returnRegistration?.attempt).toBe(attempt)
    expect(button('校验并推仓')).toBeUndefined()
  })
  it('切换操作身份或收回查看权限后不再沿用已填写的补录表单', async () => {
    const { record } = await open('WAIT')
    await fillTracking('DEMO-ACTOR-TRACK')
    activeAfterSaleActor.value = afterSaleActors[1]!
    await nextTick()
    expect(wrapper.find('.registration-form').exists()).toBe(false)
    await click('补录已核实运单')
    expect(wrapper.get<HTMLInputElement>('input[aria-label="退货跟踪号"]').element.value).toBe('')
    activeAfterSaleActor.value = { ...afterSaleActors[1]!, shopIds: [] }
    await nextTick()
    expect(wrapper.text()).toBe('')
    expect(record.returnRegistration?.attempt).toBeUndefined()
  })
})
