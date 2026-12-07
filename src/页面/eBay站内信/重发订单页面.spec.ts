import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { ElInputNumber, ElMessage, ElOptionGroup, ElSelect } from 'element-plus'
import MailPage from './eBay站内信页面.vue'
import ReplyEditor from './回复编辑器.vue'
import { mailSession, resetMailSession } from './会话'
import { afterSaleRecords } from '../售后单管理/会话'
import { currentHandlerId } from '@/组件/客服处理人/处理人'

const mailPath = '/oms/ebay-service/messages'
const afterSalesPath = '/oms/ebay-service/after-sale-orders'
const exampleId = 'conv-mail-reship'
const messageSales = () => afterSaleRecords.value.filter(row => row.sourceKind === 'BUYER_MESSAGE')
let wrapper: VueWrapper

async function openMessage(conversationId = exampleId, messageId?: string) {
  const conversation = mailSession.conversations.find(row => row.id === conversationId)!
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: mailPath, component: MailPage },
    { path: afterSalesPath, component: { template: '<main />' } },
  ] })
  await router.push({ path: mailPath, query: {
    shopId: conversation.shopId, conversationId, messageId: messageId ?? conversation.messages[0]!.id,
  } })
  wrapper = mount({ template: '<RouterView />' }, { attachTo: document.body, global: {
    plugins: [router], directives: { prototype: {} }, stubs: {
      ElDialog: { props: ['modelValue', 'title'], template: '<section v-if="modelValue" role="dialog" :aria-label="title"><slot/><slot name="footer"/></section>' },
    },
  } })
  await flushPromises()
  return { router, conversation }
}
async function openReship() {
  await wrapper.get('[aria-label="当前信件更多操作"]').trigger('click')
  await flushPromises()
  const action = [...document.querySelectorAll<HTMLElement>('.el-dropdown-menu__item')].find(element => element.textContent?.trim() === '重发订单')
  expect(action).toBeDefined()
  action!.click()
  await flushPromises()
  return wrapper.get('[role="dialog"][aria-label="重发订单"]')
}
function button(scope: Pick<DOMWrapper<Element>, 'findAll'>, label: string) {
  const result = scope.findAll('button').find(element => element.text() === label)
  if (!result) throw new Error(`找不到按钮 ${label}`)
  return result
}
beforeEach(() => {
  currentHandlerId.value = 'staff-01'
  resetMailSession()
  afterSaleRecords.value = []
})
afterEach(() => {
  wrapper?.unmount()
  ElMessage.closeAll()
  document.body.innerHTML = ''
})

describe('从站内信重发订单', { timeout: 20000 }, () => {
  it('核对选中商品后只提交一次，可以在原来信查看售后单', async () => {
    const { router, conversation } = await openMessage()
    const initial = { status: conversation.status, count: conversation.messages.length }
    const dialog = await openReship()
    const fields = dialog.get('[aria-label="售后单信息"]')
    expect(fields.findAll('input[role="spinbutton"]')).toHaveLength(2)
    await button(dialog, '核对重发内容').trigger('click')
    expect(dialog.get('[role="alert"]').text()).toContain('系统售后原因')
    fields.getComponent({ name: 'ElSelect' }).vm.$emit('update:modelValue', '未收到')
    await button(dialog, '核对重发内容').trigger('click')
    expect(dialog.get('[role="alert"]').text()).toContain('至少')
    fields.findAllComponents({ name: 'ElInputNumber' })[0]!.vm.$emit('update:modelValue', 1)
    await fields.get('textarea').setValue('买家已核对补寄商品')
    await button(dialog, '核对重发内容').trigger('click')
    const summary = dialog.get('[aria-label="售后单确认摘要"]')
    expect(summary.findAll('li')).toHaveLength(1)
    expect(summary.text()).toContain('买家已核对补寄商品')
    expect(messageSales()).toHaveLength(0)
    const submit = button(dialog, '提交售后单')
    await Promise.all([submit.trigger('click'), submit.trigger('click')])
    await flushPromises()
    expect(messageSales()).toHaveLength(1)
    const sale = messageSales()[0]!
    expect(sale).toMatchObject({ kind: '重发', approval: '待审核', conversationId: exampleId, items: [{ quantity: 1 }] })
    expect(sale.manualOrderNo).toBeFalsy()
    expect(conversation.messages).toHaveLength(initial.count)
    expect(conversation.status).toBe(initial.status)
    expect(mailSession.contextTab).toBe('afterSales')
    const linked = wrapper.get('[aria-label="本封来信的重发售后单"]')
    expect(linked.text()).toContain('等待重发审核')
    const reopened = await openReship()
    expect(reopened.text()).toContain('原单订购 2 件 · 可重发 1 件')
    expect(reopened.findAllComponents({ name: 'ElInputNumber' })[0]!.props('max')).toBe(1)
    expect(reopened.text()).toContain(sale.no)
    await button(reopened, '取消').trigger('click')
    await button(linked, sale.no).trigger('click')
    await flushPromises()
    expect(router.currentRoute.value).toMatchObject({ path: afterSalesPath, query: { documentNo: sale.no } })
  })
  it('全部商品已从站内信登记重发时显示原记录并停止建单', async () => {
    await openMessage()
    const dialog = await openReship()
    const fields = dialog.get('[aria-label="售后单信息"]')
    fields.getComponent({ name: 'ElSelect' }).vm.$emit('update:modelValue', '未收到')
    for (const input of fields.findAllComponents(ElInputNumber)) {
      input.vm.$emit('update:modelValue', input.props('max'))
    }
    await button(dialog, '核对重发内容').trigger('click')
    await button(dialog, '提交售后单').trigger('click')
    await flushPromises()
    const reopened = await openReship()
    expect(reopened.get('[role="alert"]').text()).toContain('所有商品已登记站内信重发')
    expect(reopened.text()).toContain(messageSales()[0]!.no)
    expect(button(reopened, '核对重发内容').element.disabled).toBe(true)
  })
  it('多订单须先选择，切换身份后收起表单', async () => {
    const conversation = mailSession.conversations.find(row => row.id === exampleId)!
    const original = mailSession.orders.find(row => row.id === 'order-mail-reship')!
    const other = { ...original, id: 'other-message-order', orderNo: 'OTHER-PLATFORM-ORDER' }
    mailSession.orders.push(other)
    conversation.messages[0]!.orderAssociation = { state: 'confirmed', orderIds: [original.id, other.id], source: '已核实的两笔交易' }
    await openMessage()
    const dialog = await openReship()
    expect(dialog.get('[role="alert"]').text()).toContain('多笔订单')
    expect(button(dialog, '核对重发内容').element.disabled).toBe(true)
    dialog.getComponent({ name: 'ElSelect' }).vm.$emit('update:modelValue', original.id)
    await flushPromises()
    expect(dialog.find('[aria-label="售后单信息"]').exists()).toBe(true)
    expect(mailSession.selectedOrderId).toBe('')
    currentHandlerId.value = 'staff-03'
    await flushPromises()
    expect(wrapper.find('[role="dialog"][aria-label="重发订单"]').exists()).toBe(false)
    expect(messageSales()).toHaveLength(0)
  })
  it('没有可选的本店订单时停止提交', async () => {
    await openMessage('conv-04')
    const dialog = await openReship()
    expect(dialog.get('[role="alert"]').text()).toContain('尚未确认关联订单')
    expect(dialog.find('[aria-label="售后单信息"]').exists()).toBe(false)
    expect(button(dialog, '核对重发内容').element.disabled).toBe(true)
  })
  it('从当前订单切到历史订单，重新填写并核对所选原单，原来信保留回复上下文', async () => {
    const { conversation } = await openMessage()
    const message = conversation.messages[0]!
    const initialAssociation = JSON.stringify(message.orderAssociation)
    const originalReply = wrapper.getComponent(ReplyEditor).props('templateContext')!
    const originalSelection = mailSession.selectedOrderId
    const dialog = await openReship()
    const orderSelect = dialog.getComponent(ElSelect)
    expect(orderSelect.props('filterable')).toBe(true)
    expect(orderSelect.findAllComponents(ElOptionGroup).map(group => group.props('label'))).toEqual(['当前来信关联订单', '买家历史订单'])
    const firstFields = dialog.get('[aria-label="售后单信息"]')
    firstFields.getComponent(ElSelect).vm.$emit('update:modelValue', '未收到')
    firstFields.findAllComponents(ElInputNumber)[0]!.vm.$emit('update:modelValue', 1)
    await firstFields.get('textarea').setValue('原来信订单的备注')
    await button(dialog, '核对重发内容').trigger('click')
    expect(dialog.get('[aria-label="售后单确认摘要"]').text()).toContain(originalReply.orderNo)
    await button(dialog, '返回修改').trigger('click')
    dialog.getComponent(ElSelect).vm.$emit('update:modelValue', 'order-mail-reship-history')
    await flushPromises()
    const historyFields = dialog.get('[aria-label="售后单信息"]')
    expect(historyFields.text()).toContain('OMS-DEMO-MAIL-HISTORY-1003')
    expect(historyFields.get('textarea').element.value).toBe('')
    await button(dialog, '核对重发内容').trigger('click')
    expect(dialog.get('[role="alert"]').text()).toContain('系统售后原因')
    historyFields.getComponent(ElSelect).vm.$emit('update:modelValue', '质量问题')
    historyFields.findAllComponents(ElInputNumber)[0]!.vm.$emit('update:modelValue', 1)
    await button(dialog, '核对重发内容').trigger('click')
    expect(dialog.get('[aria-label="售后单确认摘要"]').text()).toContain('DEMO-MAIL-HISTORY-1003 / OMS-DEMO-MAIL-HISTORY-1003')
    expect(dialog.get('.order-source').text()).toBe('买家历史订单')
    await button(dialog, '提交售后单').trigger('click')
    await flushPromises()
    const sale = messageSales()[0]!
    expect(sale).toMatchObject({ mailOrderSelection: 'history', mailOrderId: 'order-mail-reship-history', orderNo: 'DEMO-MAIL-HISTORY-1003',
      sourceId: message.id, conversationId: conversation.id, approval: '待审核' })
    expect(JSON.stringify(message.orderAssociation)).toBe(initialAssociation)
    expect(mailSession.selectedOrderId).toBe(originalSelection)
    expect(wrapper.getComponent(ReplyEditor).props('templateContext')).toEqual(originalReply)
    const linked = wrapper.get('[aria-label="本封来信的重发售后单"]')
    expect(linked.text()).toContain(sale.no)
    expect(linked.text()).toContain('补寄原订单 DEMO-MAIL-HISTORY-1003')
  })
  it('来信无关联订单也能主动选历史单，提交后在原来信查看售后记录', async () => {
    const conversation = mailSession.conversations.find(row => row.id === exampleId)!
    conversation.messages[0]!.orderAssociation = { state: 'none', orderIds: [], source: '售前来信' }
    await openMessage()
    const dialog = await openReship()
    expect(dialog.getComponent(ElSelect).props('modelValue')).toBe('')
    expect(dialog.get('[role="alert"]').text()).toContain('请选择本次需要补寄的买家历史订单')
    expect(button(dialog, '核对重发内容').element.disabled).toBe(true)
    dialog.getComponent(ElSelect).vm.$emit('update:modelValue', 'order-mail-reship-history')
    await flushPromises()
    const fields = dialog.get('[aria-label="售后单信息"]')
    fields.getComponent(ElSelect).vm.$emit('update:modelValue', '质量问题')
    fields.findAllComponents(ElInputNumber)[0]!.vm.$emit('update:modelValue', 1)
    await button(dialog, '核对重发内容').trigger('click')
    await button(dialog, '提交售后单').trigger('click')
    await flushPromises()
    expect(conversation.messages[0]!.orderAssociation?.state).toBe('none')
    expect(wrapper.getComponent(ReplyEditor).props('templateContext')?.orderNo).toBeUndefined()
    expect(wrapper.get('[aria-label="本封来信的重发售后单"]').text()).toContain(messageSales()[0]!.no)
  })
})
