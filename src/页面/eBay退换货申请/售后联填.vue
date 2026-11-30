<script setup lang="ts">
import { computed, watch } from 'vue'
import { ElFormItem, ElInputNumber, ElOption, ElSelect } from 'element-plus'
import { afterSaleSourceItemDisplay } from '../售后单管理/商品展示'
import SaleFields from '../售后单管理/售后单联填字段.vue'
import { directRefundCoverage, returnSaleItem, type ReturnSaleDraft } from './售后联动'
import type { ReturnActionDraft } from './接口契约'
import type { ReturnRecord } from './模型'
import { returnAnnotation as annotation } from './标注'

const props = defineProps<{
  row: ReturnRecord
  draft: ReturnSaleDraft
  kind: string
  hasError?: boolean
  originalOrder?: string
  refundItems?: ReturnActionDraft['refundItems']
}>()
const item = computed(() => returnSaleItem(props.row))
const displayItem = computed(() => afterSaleSourceItemDisplay(props.row, item.value))
const coverage = computed(() => props.refundItems && directRefundCoverage(props.row, props.refundItems))
const kindLabel = computed(() => props.refundItems ? props.draft.refundScope || '退款' : props.kind)
watch(coverage, (value, oldValue) => {
  if (value) props.draft.refundScope = value
  else if (oldValue) props.draft.refundScope = ''
}, { immediate: true })
</script>
<template>
  <SaleFields v-prototype="annotation('after-sale-fields')" :kind="kindLabel" :items="[displayItem]" :original-order="originalOrder"
    v-model:reason="draft.reason" v-model:note="draft.note" :has-error="hasError">
    <template v-if="refundItems && !coverage" #before-fields>
      <ElFormItem label="退款类型" required>
        <ElSelect v-model="draft.refundScope" aria-label="退款类型" aria-required="true" placeholder="核实后选择">
          <ElOption label="全额退款" value="全额退款" /><ElOption label="部分退款" value="部分退款" />
        </ElSelect>
      </ElFormItem>
    </template>
    <template #quantity>
      <ElFormItem label="本次数量" required>
        <div v-if="kind === '退货' && !refundItems" class="sale-fixed-qty" aria-label="售后本次数量">{{ row.quantity == null ? '待核实' : row.quantity + ' 件' }}</div>
        <ElInputNumber v-else v-model="draft.quantity" :min="1" :max="row.quantity || undefined" :precision="0" controls-position="right" aria-label="售后本次数量" aria-required="true" />
      </ElFormItem>
    </template>
  </SaleFields>
</template>
