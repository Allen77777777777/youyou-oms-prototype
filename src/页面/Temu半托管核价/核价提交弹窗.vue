<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { ElButton, ElDialog, ElInput, ElRadio, ElRadioGroup, ElTable, ElTableColumn } from 'element-plus'
import { 格式化核价金额, 核价操作限制, 核价币种小数位, 解析核价金额, type 核价单, type 核价动作 } from './沙盒核价数据'
import { priceReviewAnnotation } from './标注'

const props = defineProps<{
  open: boolean
  orders: 核价单[]
  batch: boolean
  error: string
  busy?: boolean
}>()
type 提交项目 = { order: 核价单; action: 核价动作 }
const emit = defineEmits<{
  'update:open': [open: boolean]
  submit: [items: 提交项目[]]
}>()

interface 核价草稿 {
  key: string
  order: 核价单
  products: string[]
  type: 核价动作['type'] | null
  confirmRestriction: string | null
  requoteRestriction: string | null
  prices: Record<string, string>
  reason: string
  error: string
}

const drafts = ref<核价草稿[]>([])
const ordersList = useTemplateRef('ordersList')
const submitAnnotation = computed(() => {
  if (props.batch) return priceReviewAnnotation.batch
  return drafts.value[0]?.type === 'requote' ? priceReviewAnnotation.requote : priceReviewAnnotation.accept
})

watch(() => props.open, open => {
  if (!open) return
  drafts.value = props.orders.map(order => {
    const confirmRestriction = 核价操作限制(order, 'confirm')
    const requoteRestriction = 核价操作限制(order, 'requote')
    const productNames = order.skuLines.map(line => line.catalogProduct?.title ?? '').filter(Boolean)
    return {
      key: JSON.stringify([order.shopId, order.siteCode, order.orderId]),
      order,
      products: [...new Set(productNames.length ? productNames : [order.productName || '商品资料待匹配'])],
      type: !confirmRestriction ? 'confirm' : !requoteRestriction ? 'requote' : null,
      confirmRestriction,
      requoteRestriction,
      prices: Object.fromEntries(order.skuLines.map(line => [line.goodsSkuId, ''])),
      reason: '',
      error: '',
    }
  })
}, { immediate: true })

function validateDraft(draft: 核价草稿): 提交项目 | undefined {
  const { order, type } = draft
  const restriction = type ? 核价操作限制(order, type) : '本单当前无法提交。'
  draft.error = restriction ?? ''
  if (restriction) return
  if (type === 'confirm') return { order, action: { type } }

  const prices: { goodsSkuId: string; amountMinor: number }[] = []
  for (const { goodsSkuId } of order.skuLines) {
    const amountMinor = 解析核价金额(draft.prices[goodsSkuId] ?? '', order.originalCurrency)
    if (amountMinor === null) {
      const precision = 核价币种小数位(order.originalCurrency)
      const amountRule = precision === 0 ? '只可填写整数' : `最多 ${precision ?? 2} 位小数`
      draft.error = `请检查货品 SKU ${goodsSkuId} 的新申报价，金额须大于 0，${amountRule}。`
      return
    }
    prices.push({ goodsSkuId, amountMinor })
  }
  const reason = draft.reason.trim()
  if (!reason) {
    draft.error = '请填写重新报价原因。'
    return
  }
  return { order, action: { type: 'requote', prices, reason } }
}

async function submit() {
  if (props.busy) return
  const items = drafts.value.map(validateDraft).filter(item => item !== undefined)
  if (items.length === drafts.value.length) {
    if (items.length) emit('submit', items)
    return
  }
  await nextTick()
  ordersList.value?.querySelector<HTMLElement>('.submit-order-invalid')?.focus()
}
</script>

<template>
  <ElDialog :model-value="open" :title="batch ? '批量核价' : '提交核价'" width="min(960px, 94vw)"
    top="4vh" append-to-body destroy-on-close :close-on-click-modal="false" :close-on-press-escape="!busy" :show-close="!busy"
    @update:model-value="emit('update:open', $event)">
    <div ref="ordersList" v-prototype="submitAnnotation" class="submit-orders" data-testid="temu-price-review-submit-dialog">
      <section v-for="draft in drafts" :key="draft.key" class="submit-order"
        :class="{ 'submit-order-invalid': draft.error }" :aria-label="'核价单 ' + draft.order.orderId" tabindex="-1">
        <div class="submit-context">
          <div class="order-context">
            <h3>核价单 {{ draft.order.orderId }}</h3>
            <span>{{ draft.products.join('、') }}</span>
            <span>{{ draft.order.shopName }} · {{ draft.order.siteName }}</span>
          </div>
          <dl class="submit-prices">
            <div><dt>原申报价</dt><dd>{{ 格式化核价金额(draft.order.originalAmountMinor, draft.order.originalCurrency) }}</dd></div>
            <div><dt>平台建议价</dt><dd>{{ 格式化核价金额(draft.order.suggestedAmountMinor, draft.order.suggestedCurrency) }}</dd></div>
          </dl>
          <div class="submit-choice">
            <ElRadioGroup v-if="draft.type" v-model="draft.type" :disabled="busy" :aria-label="'核价方式 ' + draft.order.orderId" @change="draft.error = ''">
              <ElRadio value="confirm" :disabled="Boolean(draft.confirmRestriction)">接受建议价</ElRadio>
              <ElRadio value="requote" :disabled="Boolean(draft.requoteRestriction)">重新报价</ElRadio>
            </ElRadioGroup>
            <span v-if="draft.confirmRestriction || draft.requoteRestriction" class="choice-restriction">
              {{ draft.confirmRestriction || draft.requoteRestriction }}
            </span>
          </div>
        </div>

        <div v-if="draft.type === 'requote'" class="requote-fields">
          <ElTable :data="draft.order.skuLines" row-key="goodsSkuId" size="small" aria-label="逐货品 SKU 报价">
            <ElTableColumn prop="goodsSkuId" label="货品 SKU ID" min-width="112" show-overflow-tooltip />
            <ElTableColumn label="SKU 货号 / 规格" min-width="156" show-overflow-tooltip>
              <template #default="{ row }">{{ [row.platformSku, row.specification].filter(Boolean).join(' / ') || '—' }}</template>
            </ElTableColumn>
            <ElTableColumn label="新申报价" min-width="170">
              <template #default="{ row }">
                <ElInput v-model="draft.prices[row.goodsSkuId]" :aria-label="'新申报价 ' + row.goodsSkuId"
                  inputmode="decimal" placeholder="输入金额" :disabled="busy" @input="draft.error = ''">
                  <template #prepend>{{ draft.order.originalCurrency }}</template>
                </ElInput>
              </template>
            </ElTableColumn>
          </ElTable>
          <label class="quote-reason">
            <span>重新报价原因 <span class="required" aria-hidden="true">*</span></span>
            <ElInput v-model="draft.reason" type="textarea" :rows="2" aria-label="重新报价原因"
              aria-required="true" :disabled="busy" @input="draft.error = ''" />
          </label>
        </div>
        <p v-else-if="draft.order.skuLines.length" class="sku-summary">
          货品 SKU ID {{ draft.order.skuLines.map(line => line.goodsSkuId).join('、') }}
        </p>
        <p v-if="draft.error" class="submit-error" role="alert">{{ draft.error }}</p>
      </section>
    </div>
    <template #footer>
      <p v-if="error" class="submit-error" role="alert">{{ error }}</p>
      <div class="submit-footer">
        <span v-if="batch" class="selection-count">共 {{ drafts.length }} 单</span>
        <ElButton :disabled="busy" @click="emit('update:open', false)">取消</ElButton>
        <ElButton type="primary" :loading="busy" :disabled="!drafts.length || drafts.some(draft => !draft.type)" @click="submit">确认提交</ElButton>
      </div>
    </template>
  </ElDialog>
</template>

<style scoped>
.submit-orders { display: grid; gap: 10px; max-height: 65vh; overflow: auto; }
.submit-order { border: 1px solid var(--yy-border-light); border-radius: 4px; }
.submit-context {
  display: grid;
  grid-template-columns: minmax(150px, 1fr) auto minmax(210px, auto);
  gap: 12px 22px;
  align-items: start;
  padding: 10px 12px;
  background: #f5f8fc;
  color: var(--yy-text-regular);
  font-size: 13px;
  overflow-wrap: anywhere;
}
.order-context { display: grid; gap: 4px; }
.order-context h3 { margin: 0; color: var(--yy-text-heading); font-size: 14px; font-variant-numeric: tabular-nums; }
.submit-prices { display: flex; flex-wrap: wrap; gap: 8px 16px; margin: 0; font-variant-numeric: tabular-nums; }
.submit-prices dt { margin-bottom: 5px; color: var(--yy-text-secondary); font-size: 12px; }
.submit-prices dd { margin: 0; color: var(--yy-text-heading); font-weight: 600; }
.submit-choice { display: grid; justify-items: start; }
.submit-choice :deep(.el-radio) { height: 24px; margin-right: 12px; }
.choice-restriction, .sku-summary, .selection-count { color: var(--yy-text-secondary); font-size: 12px; }
.sku-summary { margin: 0; padding: 8px 12px; overflow-wrap: anywhere; }
.requote-fields { display: grid; gap: 10px; padding: 10px 12px; }
.requote-fields :deep(th.el-table__cell) { background: #f5f7fa; color: var(--yy-text-heading); }
.quote-reason { display: grid; gap: 5px; color: var(--yy-text-regular); font-size: 13px; }
.required, .submit-error { color: var(--el-color-danger); }
.submit-error { margin: 0; padding: 8px 12px; text-align: left; }
.submit-footer { display: flex; gap: 8px; align-items: center; justify-content: flex-end; }
.submit-footer :deep(.el-button) { margin-left: 0; }
.selection-count { margin-right: auto; }

@media (max-width: 740px) {
  .submit-context { grid-template-columns: minmax(0, 1fr) auto; }
  .submit-choice { grid-column: 1 / -1; }
}

@media (max-width: 490px) {
  .submit-context { grid-template-columns: minmax(0, 1fr); }
}
</style>
