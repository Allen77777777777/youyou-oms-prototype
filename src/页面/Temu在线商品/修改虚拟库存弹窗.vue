<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElButton, ElDialog, ElForm, ElFormItem, ElInput, ElOption, ElSelect } from 'element-plus'
import type { ProductRow } from './在线商品模型'
import { getSkuWarehouseInventory, setSkuWarehouseQuantity } from './平台虚拟库存模型'
import { productAnnotation } from './标注'

const props = defineProps<{ modelValue: boolean; row?: ProductRow; shopName: string }>()
const emit = defineEmits<{
  'update:modelValue': [open: boolean]
  saved: []
}>()

const warehouseId = ref('')
const expectedQuantity = ref<number | null>(null)
const quantityInput = ref('')
const error = ref('')
const warehouses = computed(() => props.row ? getSkuWarehouseInventory(props.row) : [])
const choice = computed(() => warehouses.value.find(warehouse => warehouse.warehouseId === warehouseId.value))

function chooseWarehouse() {
  expectedQuantity.value = choice.value?.quantity ?? null
  quantityInput.value = ''
  error.value = ''
}

watch([() => props.modelValue, () => props.row?.key], ([open]) => {
  if (!open) return
  const available = warehouses.value.filter(warehouse => warehouse.quantity !== null)
  warehouseId.value = available.length === 1 ? available[0]!.warehouseId : ''
  chooseWarehouse()
}, { immediate: true })

const nextQuantity = computed(() => {
  const value = quantityInput.value.trim()
  if (!/^\d+$/.test(value)) return undefined
  const quantity = Number(value)
  return Number.isSafeInteger(quantity) ? quantity : undefined
})
const inputError = computed(() => quantityInput.value.trim() && nextQuantity.value === undefined ? '请输入非负整数' : '')
const canSave = computed(() => !!choice.value && expectedQuantity.value !== null
  && nextQuantity.value !== undefined && nextQuantity.value !== expectedQuantity.value)

function save() {
  if (!props.row || !choice.value || expectedQuantity.value === null || nextQuantity.value === undefined || !canSave.value) return
  const result = setSkuWarehouseQuantity(props.row, choice.value.warehouseId, expectedQuantity.value, nextQuantity.value)
  if (!result.ok) {
    if (choice.value?.quantity !== expectedQuantity.value) chooseWarehouse()
    error.value = result.message
    return
  }
  emit('update:modelValue', false)
  emit('saved')
}
</script>

<template>
  <ElDialog :model-value="modelValue" title="修改虚拟库存" width="min(560px, 94vw)" append-to-body
    destroy-on-close :close-on-click-modal="false" @update:model-value="emit('update:modelValue', $event)">
    <div v-if="row" v-prototype="productAnnotation.inventory">
      <div class="stock-context">
        <strong>{{ row.title }}<template v-if="row.specification"> · {{ row.specification }}</template></strong>
        <span>{{ shopName }} · 货品 SKU ID {{ row.skuId }}<template v-if="row.merchantSku"> · {{ row.merchantSku }}</template></span>
      </div>
      <ElForm label-width="120px" @submit.prevent="save">
        <ElFormItem label="Temu 发货仓" required>
          <ElSelect v-model="warehouseId" aria-label="Temu 发货仓" placeholder="请选择发货仓" @change="chooseWarehouse">
            <ElOption v-for="warehouse in warehouses" :key="warehouse.warehouseId" :value="warehouse.warehouseId"
              :label="warehouse.warehouseName + ' · ' + (warehouse.quantity ?? '数量待查询')" :disabled="warehouse.quantity === null" />
          </ElSelect>
        </ElFormItem>
        <ElFormItem label="当前虚拟库存">
          <span class="stock-number">{{ expectedQuantity === null ? '—' : expectedQuantity + ' 件' }}</span>
        </ElFormItem>
        <ElFormItem label="目标虚拟库存" required>
          <div class="stock-input-field">
            <ElInput v-model="quantityInput" inputmode="numeric" aria-label="目标虚拟库存"
              placeholder="请输入调整后的总数量" :disabled="expectedQuantity === null" @input="error = ''">
              <template #append>件</template>
            </ElInput>
            <p v-if="inputError" class="stock-error" role="alert">{{ inputError }}</p>
          </div>
        </ElFormItem>
      </ElForm>
      <p v-if="canSave && choice" class="stock-change" aria-live="polite">
        {{ choice.warehouseName }}的虚拟库存将由 <strong>{{ expectedQuantity }}</strong> 件改为 <strong>{{ nextQuantity }}</strong> 件。
      </p>
      <p v-if="error" class="stock-error" role="alert">{{ error }}</p>
    </div>
    <template #footer>
      <ElButton @click="emit('update:modelValue', false)">取消</ElButton>
      <ElButton type="primary" :disabled="!canSave" @click="save">确认修改</ElButton>
    </template>
  </ElDialog>
</template>

<style scoped>
.stock-context {
  display: grid; gap: 4px; margin-bottom: 18px; padding: 10px 12px;
  border: 1px solid #e5ecf4; border-radius: 4px; background: #f5f8fc;
}
.stock-context strong { color: var(--yy-text-heading); overflow-wrap: anywhere; }
.stock-context span { color: #536784; font-size: 12px; overflow-wrap: anywhere; }
.el-form :deep(.el-form-item__label) { white-space: nowrap; }
.el-select, .stock-input-field { width: 100%; }
.stock-number, .stock-change strong { font-variant-numeric: tabular-nums; }
.stock-change { padding: 9px 12px; margin: 4px 0 0; color: #345577; background: #eef5ff; border-radius: 4px; }
.stock-error { margin: 4px 0 0; color: #a33131; font-size: 12px; line-height: 1.5; }
</style>
