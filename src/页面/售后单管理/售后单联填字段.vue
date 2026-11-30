<script setup lang="ts">
import { computed } from 'vue'
import { ElFormItem, ElInput, ElOption, ElSelect } from 'element-plus'
import { afterSaleReasons } from './会话'

interface SaleFieldItem {
  lineId: string
  title: string
  sku?: string
  skuSourceNote?: string
  quantity?: number
}

const props = defineProps<{
  kind: string
  items: readonly SaleFieldItem[]
  originalOrder?: string
  reason?: string
  note?: string
  readOnly?: boolean
  hasError?: boolean
}>()

const emit = defineEmits<{ 'update:reason': [value: string]; 'update:note': [value: string] }>()
const slots = defineSlots<{
  context?: () => unknown
  empty?: () => unknown
  'item-meta'?: (props: { item: SaleFieldItem }) => unknown
  'item-quantity'?: (props: { item: SaleFieldItem }) => unknown
  'before-fields'?: () => unknown
  quantity?: () => unknown
}>()

const fixedQuantity = computed(() => props.items.length === 1 && !slots.quantity && !slots['item-quantity'] ? props.items[0]?.quantity : undefined)
</script>

<template>
  <section class="sale-fields" aria-label="售后单信息">
    <header class="sale-heading"><h4>售后单信息</h4><span class="sale-kind">{{ kind }}</span></header>
    <slot name="context" />
    <div v-for="(item, index) in items" :key="item.lineId" class="sale-item" :class="{ 'has-item-quantity': $slots['item-quantity'] || (item.quantity != null && fixedQuantity == null && !$slots.quantity) }">
      <div class="sale-product">
        <strong>{{ item.title }}</strong>
        <div class="sale-identity">
          <span>系统 SKU <b>{{ item.sku || '待核实' }}</b></span>
          <span v-if="originalOrder && index === 0">原订单 <b>{{ originalOrder }}</b></span>
          <slot name="item-meta" :item="item" />
        </div>
        <div v-if="item.skuSourceNote" class="sale-identity sku-source">{{ item.skuSourceNote }}</div>
      </div>
      <div v-if="$slots['item-quantity'] || (item.quantity != null && fixedQuantity == null && !$slots.quantity)" class="sale-item-quantity">
        <slot name="item-quantity" :item="item">
          <span class="sale-qty-label">本次数量</span>
          <span class="sale-fixed-item-qty" :aria-label="`${item.title} 本次数量`">{{ item.quantity }} 件</span>
        </slot>
      </div>
    </div>
    <slot v-if="!items.length" name="empty" />
    <div v-if="!readOnly || items.length || reason || note" class="sale-inputs" :class="{ 'with-quantity': $slots.quantity || fixedQuantity != null }">
      <div v-if="$slots['before-fields']" class="wide"><slot name="before-fields" /></div>
      <ElFormItem label="系统售后原因" :required="!readOnly" :class="{ 'is-error': !readOnly && hasError && !reason }">
        <div v-if="readOnly" class="sale-readonly" aria-label="系统售后原因">{{ reason || '—' }}</div>
        <ElSelect v-else :model-value="reason" aria-label="系统售后原因" aria-required="true" :aria-invalid="hasError && !reason" placeholder="请选择售后原因" filterable clearable
          @update:model-value="value => emit('update:reason', typeof value === 'string' ? value : '')">
          <ElOption v-for="option in afterSaleReasons" :key="option" :value="option" :label="option" />
        </ElSelect>
      </ElFormItem>
      <slot name="quantity">
        <ElFormItem v-if="fixedQuantity != null" label="本次数量">
          <div class="sale-fixed-qty" aria-label="售后本次数量">{{ fixedQuantity }} 件</div>
        </ElFormItem>
      </slot>
      <ElFormItem v-if="!readOnly || note" :label="readOnly ? '内部备注' : '内部备注（选填）'" class="wide">
        <div v-if="readOnly" class="sale-readonly" aria-label="售后单备注">{{ note }}</div>
        <ElInput v-else :model-value="note" type="textarea" :autosize="{ minRows: 1, maxRows: 4 }" resize="vertical" maxlength="500" aria-label="售后单备注" placeholder="仅在售后单中保存" @update:model-value="emit('update:note', $event)" />
      </ElFormItem>
    </div>
  </section>
</template>

<style scoped>
.sale-fields{min-width:0;margin:14px 0 0;padding:13px 14px;border:1px solid #dfe5ed;border-radius:6px;background:#fff;color:#303b49;font-size:12px}
.sale-heading,.sale-identity{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.sale-heading h4{margin:0;font-size:13px;font-weight:600;color:var(--yy-text-heading,#202936)}
.sale-kind{padding:2px 7px;border-radius:3px;color:#316dad;background:#edf4fc;font-size:11px;line-height:16px}
.sale-item{padding:10px 0;border-bottom:1px solid #edf0f4;overflow-wrap:anywhere}
.has-item-quantity{display:grid;grid-template-columns:minmax(0,1fr) minmax(78px,30%);align-items:center;gap:10px}
.sale-product{min-width:0}
.sale-product>strong{font-size:12px;font-weight:500;line-height:1.5}
.sale-identity{gap:2px 14px;margin-top:3px;color:#7a8696;font-size:11px;line-height:1.6}
.sale-identity b{margin-left:3px;font-weight:400;color:#515f71}
.sale-item-quantity :deep(.el-input-number){width:100%;min-width:0}
.sale-qty-label,.sale-fixed-item-qty{display:block;text-align:right;line-height:1.6}
.sale-qty-label{color:#546170;font-size:11px}
.sale-fixed-item-qty{color:#303b49;font-weight:500}
.sale-inputs{display:grid;grid-template-columns:minmax(0,1fr);gap:10px 12px;margin-top:11px}
.sale-inputs.with-quantity{grid-template-columns:minmax(0,1fr) minmax(90px,32%)}
.sale-inputs .wide{grid-column:1/-1}
.sale-fields .sale-inputs :deep(.el-form-item){display:block;min-width:0;margin:0}
.sale-fields .sale-inputs :deep(.el-form-item__label){display:block;height:auto;padding:0;margin:0 0 5px;color:#546170;font-size:12px;line-height:16px;text-align:left}
.sale-inputs :deep(.el-form-item__content){display:block;margin-left:0!important;min-width:0}
.sale-inputs :deep(.el-select),.sale-inputs :deep(.el-input-number){width:100%;min-width:0}
.sale-inputs :deep(.el-textarea__inner){font-size:12px}
.sale-inputs :deep(.sale-fixed-qty){box-sizing:border-box;min-height:32px;padding:0 10px;border:1px solid #e4e8ed;border-radius:4px;background:#f7f9fb;line-height:30px;color:#526275;font-size:13px}
.sale-readonly{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6}
</style>
