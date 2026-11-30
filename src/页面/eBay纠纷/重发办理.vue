<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { ElButton, ElForm, ElFormItem, ElInputNumber, ElMessage } from 'element-plus'
import { createCustomerServiceLog } from '@/组件/客服日志/日志工具'
import { activeAfterSaleActor, createAfterSale, inquiryReshipBlockReason, priorInquiryReshipRecords,
  resolveInquiryAfterSaleContext } from '../售后单管理/会话'
import SaleFields from '../售后单管理/售后单联填字段.vue'
import { handlingView } from './办理会话'
import { inquiryAfterSaleInput, inquiryAfterSaleScope } from './售后联动'
import { disputeAnnotations } from './标注'
import type { DisputeRecord } from './类型'

const props = defineProps<{ record: DisputeRecord }>()
const emit = defineEmits<{ close: []; submitted: [no: string] }>()
const context = computed(() => resolveInquiryAfterSaleContext(props.record))
const saleItems = computed(() => context.value?.lines.map(line => ({ ...line, quantity: line.maxQuantity })) ?? [])
const onlySaleItem = computed(() => saleItems.value.length === 1 ? saleItems.value[0] : undefined)
const scope = computed(() => inquiryAfterSaleScope(props.record))
const prior = computed(() => priorInquiryReshipRecords(props.record))
const view = handlingView(props.record)
function newDraft(prefillSingle: boolean) {
  const lines = context.value?.lines ?? []
  view.reshipDraft = {
    requestId: crypto.randomUUID(), scope: scope.value, operatorId: activeAfterSaleActor.value.id, reason: '', note: '',
    quantities: Object.fromEntries(lines.map(line => [line.lineId, prefillSingle && lines.length === 1 ? line.maxQuantity : 0])),
  }
  return view.reshipDraft
}
const draft = shallowRef(view.reshipDraft ?? newDraft(true))
const blocked = computed(() => inquiryReshipBlockReason(props.record))
const stale = computed(() => draft.value.scope !== scope.value || draft.value.operatorId !== activeAfterSaleActor.value.id)
const error = ref('')
const submitted = ref(false)

function reviewGoods() {
  if (blocked.value) return
  draft.value = newDraft(false)
  error.value = ''
}

function submit() {
  if (submitted.value || stale.value) return
  error.value = blocked.value || ''
  if (error.value) return
  const { requestId, reason, quantities, note } = draft.value
  const input = inquiryAfterSaleInput(props.record, requestId, '重发', reason, quantities, note.trim())
  if (!input?.items.length) { error.value = '请填写至少一条商品的有效重发数量。'; return }
  const result = createAfterSale(input)
  if (!result.ok || !result.record) { error.value = result.message; return }
  if (!result.reused) {
    ;(props.record.operationLogs ??= []).push(createCustomerServiceLog(result.record.createdBy, '创建重发售后单',
      `关联售后单 ${result.record.no}；${input.items.length} 条商品；待审核`, '已创建，待审核'))
  }
  submitted.value = true
  ElMessage.success('重发售后单已提交审核')
  emit('submitted', result.record.no)
}
</script>

<template>
  <section v-prototype="disputeAnnotations.reship" class="reship-form" aria-label="重发售后单">
    <h3>重发</h3>
    <p class="form-help">提交到售后单管理，审核通过后生成手工订单。</p>
    <p v-if="blocked" class="error" role="alert">{{ blocked }}</p>
    <div v-else-if="stale" class="review-goods">
      <p role="alert">原订单商品或数量已变化，请重新核对后填写。</p>
      <ElButton size="small" @click="reviewGoods">重新核对商品</ElButton>
    </div>
    <ElForm v-else-if="context" label-position="top" @submit.prevent="submit" @input="error = ''">
      <SaleFields kind="重发" :items="saleItems" :original-order="context.order.systemOrderNo" :has-error="!!error"
        v-model:reason="draft.reason" v-model:note="draft.note" @update:reason="error = ''" @update:note="error = ''">
        <template v-if="prior.length" #context>
          <p class="prior">原订单相关商品已有重发售后单 {{ prior.map(sale => sale.no).join('、') }}，请核对已登记数量及履约结果。</p>
        </template>
        <template v-if="onlySaleItem" #quantity>
          <ElFormItem label="本次数量" required>
            <ElInputNumber v-model="draft.quantities[onlySaleItem.lineId]" :aria-label="`${onlySaleItem.title} 重发数量`" :min="0"
              :max="onlySaleItem.quantity" :precision="0" controls-position="right" @change="error = ''" />
          </ElFormItem>
        </template>
        <template v-if="!onlySaleItem" #item-meta="{ item }"><span>请求 {{ item.quantity }} 件</span></template>
        <template v-if="!onlySaleItem" #item-quantity="{ item }">
          <span class="reship-quantity-label">重发数量</span>
          <ElInputNumber v-model="draft.quantities[item.lineId]" :aria-label="`${item.title} 重发数量`" :min="0"
            :max="item.quantity" :precision="0" controls-position="right" @change="error = ''" />
        </template>
      </SaleFields>
    </ElForm>
    <p v-if="error && !blocked" class="error" role="alert">{{ error }}</p>
    <footer>
      <ElButton @click="emit('close')">取消</ElButton>
      <ElButton v-if="!blocked && !stale && context" type="primary" :disabled="submitted" @click="submit">提交售后单</ElButton>
    </footer>
  </section>
</template>

<style scoped>
.reship-form{margin-top:12px;padding:16px;border:1px solid #e8ebef;border-radius:5px;background:#fff;font-size:12px;min-width:0;line-height:1.6}
h3{margin:0;font-size:14px;color:var(--yy-text-heading)}.form-help{margin:4px 0 0;color:#778495}
footer{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}footer :deep(.el-button){margin:0}
.error{color:#bd4e43;overflow-wrap:anywhere}.prior{margin:10px 0 0;color:#845b10;overflow-wrap:anywhere}
.review-goods{margin-top:12px}.review-goods p{margin:0 0 8px;color:#647387}
.reship-quantity-label{display:block;margin-bottom:4px;color:#546170;font-size:11px}
</style>
