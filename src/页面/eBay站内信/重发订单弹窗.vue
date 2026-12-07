<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElButton, ElDialog, ElForm, ElFormItem, ElInputNumber, ElOption, ElOptionGroup, ElSelect } from 'element-plus'
import SaleFields from '../售后单管理/售后单联填字段.vue'
import ConfirmationSummary from '../售后单管理/确认摘要.vue'
import { afterSaleResultPresentation } from '../售后单管理/办理结果'
import { afterSaleDisplayItems } from '../售后单管理/商品展示'
import { afterSaleSourceLabel } from '../售后单管理/来源关联'
import { getMailReshipContext, getMailReshipOrderOptions, getPriorMailReships, submitMailReship, type MailReshipTarget } from './重发办理'
import { mailAnnotation } from './站内信标注'
const props = defineProps<{ target: MailReshipTarget; buyer: string; shop: string }>()
const emit = defineEmits<{ close: []; submitted: [no: string] }>()
const choices = computed(() => getMailReshipOrderOptions(props.target))
const selected = ref({ orderId: props.target.orderId, orderSelection: 'current' as 'current' | 'history' })
const sourceTarget = computed(() => ({ ...props.target, ...selected.value }))
const context = computed(() => getMailReshipContext(sourceTarget.value))
const items = computed(() => context.value.lines.map(line => ({ ...line, quantity: line.remainingQuantity })))
const orderedQuantities = computed(() => new Map(context.value.lines.map(line => [line.lineId, line.maxQuantity])))
const allAllocated = computed(() => items.value.length > 0 && items.value.every(item => item.quantity === 0))
const singleItem = computed(() => items.value.length === 1 ? items.value[0] : undefined)
const selectedOrder = computed(() => [...choices.value.current, ...choices.value.history].find(order => order.id === selected.value.orderId))
const sourceLabel = computed(() => selected.value.orderSelection === 'history' ? '买家历史订单' : '当前来信关联订单')
const showOrderSelector = computed(() => choices.value.current.length > 0 || choices.value.history.length > 0)
const prior = computed(() => context.value.issue ? [] : getPriorMailReships(sourceTarget.value))
const scope = ref('')
const requestId = ref('')
const quantities = ref<Record<string, number | undefined>>({})
const reason = ref(''), note = ref(''), error = ref('')
const confirming = ref(false), submitted = ref(false)
const selectedItems = computed(() => items.value.flatMap(item => {
  const quantity = quantities.value[item.lineId] ?? 0
  return quantity > 0 ? [{ ...item, quantity }] : []
}))
const blocked = computed(() => {
  if (!selected.value.orderId) {
    if (choices.value.current.length > 1) return '这封来信关联了多笔订单，请选择本次补寄的原订单。'
    if (choices.value.history.length) return '请选择本次需要补寄的买家历史订单。'
    return '这封来信尚未确认关联订单，也未找到同店同买家的历史订单。'
  }
  return context.value.issue
})
const stale = computed(() => scope.value !== context.value.scope)

function resetDraft(prefillSingle: boolean) {
  scope.value = context.value.scope
  requestId.value = crypto.randomUUID()
  reason.value = ''
  note.value = ''
  quantities.value = Object.fromEntries(items.value.map(item => [item.lineId, prefillSingle && singleItem.value ? item.quantity : 0]))
  error.value = ''
  confirming.value = false
}
function selectOrder(id: string) {
  const orderSelection = choices.value.current.some(order => order.id === id) ? 'current' : 'history'
  if (!choices.value[orderSelection].some(order => order.id === id) ||
    (id === selected.value.orderId && orderSelection === selected.value.orderSelection)) return
  selected.value = { orderId: id, orderSelection }
}
watch(selected, () => resetDraft(true), { immediate: true })

function review() {
  if (blocked.value || stale.value || allAllocated.value) return
  if (!reason.value) { error.value = '请选择系统售后原因。'; return }
  if (!selectedItems.value.length) { error.value = '请至少为一项商品填写重发数量。'; return }
  if (items.value.some(item => {
    const quantity = quantities.value[item.lineId] ?? 0
    return !Number.isSafeInteger(quantity) || quantity < 0 || quantity > item.quantity
  })) { error.value = '每项重发数量须为整数，且在可重发范围内。'; return }
  error.value = ''
  confirming.value = true
}
function submit() {
  if (!confirming.value || submitted.value || blocked.value || stale.value || allAllocated.value) return
  const result = submitMailReship(sourceTarget.value, { requestId: requestId.value, scope: scope.value, reason: reason.value, note: note.value.trim(), quantities: quantities.value })
  if (!result.ok || !result.record) {
    confirming.value = false
    error.value = result.message
    return
  }
  submitted.value = true
  emit('submitted', result.record.no)
}
</script>

<template>
  <ElDialog :model-value="true" title="重发订单" width="min(640px, calc(100vw - 32px))" align-center
    :close-on-click-modal="false" @update:model-value="open => { if (!open) emit('close') }">
    <div v-prototype="mailAnnotation('reshipForm', '站内信重发售后单')" class="mail-reship-form">
      <dl class="reship-scope">
        <div><dt>店铺</dt><dd>{{ shop }}</dd></div>
        <div><dt>买家</dt><dd>{{ buyer }}</dd></div>
        <div class="order"><dt>补寄原订单</dt><dd>
          <ElSelect v-if="showOrderSelector && !confirming" :model-value="selected.orderId" aria-label="补寄原订单" filterable
            placeholder="输入平台订单号搜索或选择" no-match-text="未找到匹配的订单号" @update:model-value="selectOrder">
            <ElOptionGroup v-if="choices.current.length" label="当前来信关联订单">
              <ElOption v-for="order in choices.current" :key="order.id" :value="order.id" :label="order.orderNo" />
            </ElOptionGroup>
            <ElOptionGroup v-if="choices.history.length" label="买家历史订单">
              <ElOption v-for="order in choices.history" :key="order.id" :value="order.id" :label="order.orderNo" />
            </ElOptionGroup>
          </ElSelect>
          <template v-else>{{ selectedOrder?.orderNo || '待确认' }}</template>
          <span v-if="selectedOrder" class="order-source">{{ sourceLabel }}</span>
        </dd></div>
      </dl>
      <p v-if="blocked" class="reship-warning" role="alert">{{ blocked }}</p>
      <div v-else-if="stale" class="reship-warning" role="alert">
        <p>关联订单或商品资料已变化，请重新核对后填写。</p>
        <ElButton size="small" @click="resetDraft(false)">重新核对商品</ElButton>
      </div>
      <template v-else>
        <div v-if="prior.length" class="reship-warning">
          <strong>原订单相关商品已有重发记录</strong>
          <ul><li v-for="sale in prior" :key="sale.no">{{ afterSaleSourceLabel(sale) }} · {{ sale.no }} · {{ afterSaleResultPresentation(sale).text }}
            <span v-for="item in afterSaleDisplayItems(sale)" :key="item.lineId">{{ item.title }} × {{ item.quantity }}</span>
          </li></ul>
          <p v-if="prior.some(sale => sale.sourceKind !== 'BUYER_MESSAGE')" class="prior-help">可重发件数已扣除站内信登记数量，请同时核对其他来源的重发安排。</p>
        </div>
        <p v-if="allAllocated" class="reship-warning" role="alert">原单所有商品已登记站内信重发，可查看已有售后单的审核和履约进度。</p>
        <ConfirmationSummary v-else-if="confirming" title="请核对本次重发内容" kind="重发" :items="selectedItems"
          :original-order="`${selectedOrder?.orderNo} / ${context.order?.systemOrderNo}`" :reason="reason" :note="note.trim()" />
        <ElForm v-else label-position="top" @submit.prevent="review">
          <SaleFields v-model:reason="reason" v-model:note="note" kind="重发" :items="items" :original-order="context.order?.systemOrderNo"
            :has-error="!!error" @update:reason="error = ''" @update:note="error = ''">
            <template v-if="singleItem" #quantity>
              <ElFormItem label="本次数量" required>
                <ElInputNumber v-model="quantities[singleItem.lineId]" :aria-label="`${singleItem.title} 重发数量`" :min="0" :max="singleItem.quantity"
                  :precision="0" controls-position="right" @change="error = ''" />
              </ElFormItem>
            </template>
            <template #item-meta="{ item }"><span>原单订购 {{ orderedQuantities.get(item.lineId) }} 件 · 可重发 {{ item.quantity }} 件</span></template>
            <template v-if="!singleItem" #item-quantity="{ item }">
              <span class="qty-label">重发数量</span>
              <ElInputNumber v-model="quantities[item.lineId]" :aria-label="`${item.title} 重发数量`" :min="0" :max="item.quantity"
                :precision="0" :disabled="!item.quantity" controls-position="right" @change="error = ''" />
            </template>
          </SaleFields>
        </ElForm>
        <p v-if="error" class="reship-error" role="alert">{{ error }}</p>
        <p v-if="!allAllocated" class="flow-hint">售后单审核通过后生成补寄手工订单，交由 OMS 审单发货。</p>
      </template>
    </div>
    <template #footer>
      <ElButton v-if="confirming && !blocked && !stale" @click="confirming = false">返回修改</ElButton>
      <ElButton v-else @click="emit('close')">取消</ElButton>
      <ElButton v-if="confirming" type="primary" :disabled="!!blocked || stale || submitted || allAllocated" @click="submit">提交售后单</ElButton>
      <ElButton v-else type="primary" :disabled="!!blocked || stale || allAllocated" @click="review">核对重发内容</ElButton>
    </template>
  </ElDialog>
</template>

<style scoped>
.mail-reship-form { max-height: min(62vh, 640px); overflow-y: auto; padding: 1px; }
.reship-scope { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 18px; margin: 0; }
.reship-scope > div { display: flex; align-items: baseline; gap: 10px; }
.reship-scope .order { grid-column: 1 / -1; align-items: center; }
.reship-scope dt, .flow-hint, .qty-label { color: var(--el-text-color-secondary); font-size: 12px; }
.reship-scope dt { flex: none; }
.reship-scope dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.reship-scope .order dd { flex: 1; }
.reship-scope .order .el-select { width: min(100%, 300px); }
.order-source { display: inline-block; margin-left: 8px; font-size: 12px; color: var(--el-text-color-secondary); }
.qty-label { display: block; margin-bottom: 4px; }
.reship-warning { margin: 12px 0 0; padding: 10px 12px; border-radius: 4px; background: var(--el-color-warning-light-9); color: var(--el-color-warning-dark-2); font-size: 12px; }
.reship-warning p { margin: 0 0 8px; }
.reship-warning p.prior-help { margin: 6px 0 0; }
.reship-warning ul { margin: 6px 0 0; padding-left: 16px; }
.reship-warning li span { display: inline-block; margin-left: 8px; }
.flow-hint { margin: 10px 0 0; }
.reship-error { color: var(--el-color-danger-dark-2); font-size: 12px; }
</style>
