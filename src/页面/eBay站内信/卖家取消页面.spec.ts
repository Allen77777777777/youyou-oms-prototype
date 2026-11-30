import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import MailPage from './eBay站内信页面.vue'
import { mailSession, resetMailSession } from './会话'
import { cancellationSession } from '../eBay取消订单申请/会话'
import { createCancellations } from '../eBay取消订单申请/模型'
import { currentHandlerId } from '@/组件/客服处理人/处理人'

const mailPath = '/oms/ebay-service/messages'
const cancelPath = '/oms/ebay-service/cancellations'
let wrapper: VueWrapper | undefined

async function openBuyerMessage(conversationIndex: number) {
  const conversation = mailSession.conversations.find(item => item.id === `conv-${conversationIndex}`)!
  const message = conversation.messages[0]!
  const order = mailSession.orders.find(item => item.id === conversation.relatedOrderIds[0])!
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: mailPath, component: MailPage },
    { path: cancelPath, name: 'oms-ebay-cancellations', component: { template: '<main>取消订单申请</main>' } },
  ] })
  await router.push({ path: mailPath, query: { shopId: conversation.shopId, conversationId: conversation.id, messageId: message.id } })
  const dialog = { props: ['modelValue', 'title'], template: '<section v-if="modelValue" role="dialog" :aria-label="title"><slot /><slot name="footer" /></section>' }
  wrapper = mount({ template: '<RouterView />' }, { attachTo: document.body, global: {
    plugins: [router], directives: { prototype: {} }, stubs: { ElDialog: dialog },
  } })
  await flushPromises()
  return { router, conversation, message, order }
}

async function clickCancelOrder() {
  await wrapper!.get('[aria-label="当前信件更多操作"]').trigger('click')
  await flushPromises()
  const entry = [...document.querySelectorAll<HTMLElement>('.el-dropdown-menu__item')].find(item => item.textContent?.trim() === '取消订单')
  expect(entry).toBeDefined()
  entry!.click()
  await flushPromises()
}

const confirmDialog = '[role="dialog"][aria-label="确认取消订单"]'

function confirmButton(dialog: Pick<DOMWrapper<Element>, 'findAll'>) {
  const button = dialog.findAll('button').find(item => item.text() === '确认取消订单')
  if (!button) throw new Error('核对弹窗缺少确认取消订单按钮')
  return button
}

function outboundRow(dialog: Pick<DOMWrapper<Element>, 'findAll'>, outboundNo: string) {
  const row = dialog.findAll('tbody tr').find(item => item.text().includes(outboundNo))
  if (!row) throw new Error(`核对弹窗缺少出库单 ${outboundNo}`)
  return row
}

beforeEach(() => {
  currentHandlerId.value = 'staff-01'
  resetMailSession()
  cancellationSession.records = createCancellations()
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
  cancellationSession.records = createCancellations()
})

describe('站内信卖家取消订单', { timeout: 20000 }, () => {
  it('买家已有开放申请时直接打开原 Cancel ID', async () => {
    const { router, order } = await openBuyerMessage(43)
    const existing = cancellationSession.records.find(record => record.shopId === order.shopId && record.orderId === order.orderNo)!
    const count = cancellationSession.records.length
    await clickCancelOrder()
    expect(wrapper!.find(confirmDialog).exists()).toBe(false)
    expect(router.currentRoute.value).toMatchObject({ path: cancelPath, query: { shopId: existing.shopId, cancelId: existing.cancelId } })
    expect(cancellationSession.records).toHaveLength(count)
  })

  it('确认整单取消后记录卖家发起并打开新 Cancel ID', async () => {
    const { router, conversation, order } = await openBuyerMessage(44)
    const count = cancellationSession.records.length
    const messageCount = conversation.messages.length
    await clickCancelOrder()
    const dialog = wrapper!.get(confirmDialog)
    expect(dialog.text()).toContain(order.orderNo)
    expect(dialog.text()).toContain('买家要求取消')
    expect(dialog.text()).toContain('整单取消')
    expect(dialog.text()).toContain('OMS 订单处理状态')
    expect(dialog.text()).toContain(order.omsStatus)
    expect(dialog.text()).toMatch(/实际发货数量\s*0(?:\s*件)?/)
    expect(dialog.text()).toContain('包裹出库明细')
    expect(confirmButton(dialog).element.disabled).toBe(false)
    expect(cancellationSession.records).toHaveLength(count)
    await confirmButton(dialog).trigger('click')
    await flushPromises()
    const created = cancellationSession.records.find(record => record.orderId === order.orderNo)!
    expect(created).toMatchObject({ shopId: order.shopId, requestor: 'SELLER', reasonCode: 'BUYER_ASKED_CANCEL' })
    expect(created.cancelId).toBeTruthy()
    expect(router.currentRoute.value).toMatchObject({ path: cancelPath, query: { shopId: created.shopId, cancelId: created.cancelId } })
    expect(cancellationSession.records).toHaveLength(count + 1)
    expect(conversation.messages).toHaveLength(messageCount)
  })

  it('未结束的仓库执行在核对弹窗展示出库状态并禁用确认', async () => {
    const { router } = await openBuyerMessage(45)
    const count = cancellationSession.records.length
    await clickCancelOrder()
    const dialog = wrapper!.get(confirmDialog)
    expect(dialog.text()).toContain('未结束的仓库执行')
    expect(dialog.text()).toContain('待发货')
    expect(dialog.text()).toMatch(/实际发货数量\s*0(?:\s*件)?/)
    const row = outboundRow(dialog, 'CK-DEMO-MAIL-CXL-003')
    expect(row.text()).toContain('待出库')
    expect(row.text()).toContain('谷仓 · 美国西仓')
    expect(confirmButton(dialog).element.disabled).toBe(true)
    await confirmButton(dialog).trigger('click')
    expect(router.currentRoute.value.path).toBe(mailPath)
    expect(cancellationSession.records).toHaveLength(count)
  })

  it('部分发货即使 OMS 仍待发货也禁用确认并逐包展示实际出库状态', async () => {
    const { router } = await openBuyerMessage(46)
    const count = cancellationSession.records.length
    await clickCancelOrder()
    const dialog = wrapper!.get(confirmDialog)
    expect(dialog.text()).toContain('待发货')
    expect(dialog.text()).toMatch(/实际发货数量\s*1(?:\s*件)?/)
    expect(dialog.text()).toContain('已有实际发货记录')
    const shipped = outboundRow(dialog, 'CK-DEMO-MAIL-CXL-004-A')
    expect(shipped.text()).toContain('已出库')
    expect(shipped.text()).toContain('DEMO-TRACK-CXL-004-A')
    const pending = outboundRow(dialog, 'CK-DEMO-MAIL-CXL-004-B')
    expect(pending.text()).toContain('待出库')
    expect(pending.text()).not.toContain('DEMO-TRACK-CXL-004-A')
    expect(confirmButton(dialog).element.disabled).toBe(true)
    expect(router.currentRoute.value.path).toBe(mailPath)
    expect(cancellationSession.records).toHaveLength(count)
  })

  it('无法核实包裹出库资料时打开核对弹窗并展示原因', async () => {
    const { order, router } = await openBuyerMessage(44)
    order.sellerCancellation!.outbounds = null
    await clickCancelOrder()
    const dialog = wrapper!.get(confirmDialog)
    expect(dialog.text()).toContain('包裹出库状态待核实')
    expect(confirmButton(dialog).element.disabled).toBe(true)
    expect(router.currentRoute.value.path).toBe(mailPath)
  })

  it('确认期间新包裹进入仓库执行时更新原因并禁止提交', async () => {
    const { order } = await openBuyerMessage(44)
    const count = cancellationSession.records.length
    await clickCancelOrder()
    const dialog = wrapper!.get(confirmDialog)
    const button = confirmButton(dialog)
    expect(button.element.disabled).toBe(false)
    order.sellerCancellation!.outbounds = [{
      packageId: 'PKG-CXL-LATE', outboundNo: 'CK-CXL-LATE',
      warehouse: '谷仓 · 美国西仓', status: '待出库',
    }]
    await button.trigger('click')
    await flushPromises()
    expect(dialog.text()).toContain('未结束的仓库执行')
    expect(outboundRow(dialog, 'CK-CXL-LATE').text()).toContain('待出库')
    expect(confirmButton(dialog).element.disabled).toBe(true)
    expect(cancellationSession.records).toHaveLength(count)
  })

  it('确认期间同步到买家申请时切换到原记录', async () => {
    const { router, order } = await openBuyerMessage(44)
    await clickCancelOrder()
    const dialog = wrapper!.get(confirmDialog)
    const buyerApplication = cancellationSession.records.find(record => record.cancelId === 'DEMO-CXL-MAIL-001')!
    const existing = { ...buyerApplication, cancelId: 'DEMO-CXL-MAIL-LATE', orderId: order.orderNo, buyer: order.buyerId }
    cancellationSession.records.push(existing)
    const count = cancellationSession.records.length
    await confirmButton(dialog).trigger('click')
    await flushPromises()
    expect(router.currentRoute.value).toMatchObject({ path: cancelPath, query: { shopId: existing.shopId, cancelId: existing.cancelId } })
    expect(cancellationSession.records).toHaveLength(count)
  })
})
