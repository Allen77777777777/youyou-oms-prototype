<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElButton, ElDialog, ElOption, ElSelect, ElTable, ElTableColumn } from 'element-plus'
import { localProducts, setProductPairings, type ProductRow } from './在线商品模型'
import { productAnnotation } from './标注'

const props = defineProps<{
  modelValue: boolean
  rows: readonly ProductRow[]
  shopNames: ReadonlyMap<string, string>
}>()
const emit = defineEmits<{
  'update:modelValue': [open: boolean]
  saved: [count: number]
}>()

type PairingDraft = ProductRow & { nextSku?: string }
const drafts = ref<PairingDraft[]>([])
const error = ref('')
const shopName = (shopId: string) => props.shopNames.get(shopId) ?? shopId

watch(() => props.modelValue, open => {
  if (!open) return
  drafts.value = props.rows.map(row => ({ ...row, nextSku: row.systemSku }))
  error.value = ''
}, { immediate: true })

const changes = computed(() => drafts.value.flatMap(row => {
  if (!row.nextSku || row.nextSku === row.systemSku) return []
  return { key: row.key, expectedSku: row.systemSku, nextSku: row.nextSku }
}))

function confirmPairings() {
  const submitted = changes.value
  if (!submitted.length) return

  const result = setProductPairings(submitted)
  if (!result.ok) {
    error.value = result.message
    return
  }
  emit('update:modelValue', false)
  emit('saved', submitted.length)
}
</script>

<template>
  <ElDialog :model-value="modelValue" title="批量配对" width="min(940px, 94vw)" append-to-body destroy-on-close
    :close-on-click-modal="false" @update:model-value="emit('update:modelValue', $event)">
    <div v-prototype="productAnnotation.batch" class="batch-pairings">
      <ElTable :data="drafts" row-key="key" max-height="min(55vh, 480px)" aria-label="待批量配对货品">
        <ElTableColumn label="货品 / 平台 SKU ID" min-width="225">
          <template #default="{ row }">
            <div class="pairing-product">
              <strong :title="row.title">{{ row.title }}</strong>
              <span v-if="row.specification" :title="row.specification">{{ row.specification }}</span>
              <span :title="row.merchantSku ? `${row.skuId} · ${row.merchantSku}` : row.skuId">
                {{ row.skuId }}<template v-if="row.merchantSku"> · {{ row.merchantSku }}</template>
              </span>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="店铺" min-width="135">
          <template #default="{ row }">
            <div class="pairing-product">
              <span :title="shopName(row.shopId)">{{ shopName(row.shopId) }}</span>
              <span v-if="row.salesSite">{{ row.salesSite }}</span>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="当前配对" min-width="134">
          <template #default="{ row }">
            <span :class="{ unpaired: !row.systemSku }">{{ row.systemSku || '未配对' }}</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="目标系统 SKU" min-width="242">
          <template #default="{ row }">
            <ElSelect v-model="row.nextSku" filterable clearable placeholder="按系统 SKU 或品名搜索"
              :aria-label="[shopName(row.shopId), row.salesSite, row.skuId, '目标系统 SKU'].filter(Boolean).join(' ')"
              @change="error = ''">
              <ElOption v-for="product in localProducts" :key="product.systemSku" :value="product.systemSku"
                :label="`${product.systemSku} · ${product.systemItemName}`" />
            </ElSelect>
          </template>
        </ElTableColumn>
      </ElTable>
      <p v-if="error" class="batch-error" role="alert">{{ error }}</p>
    </div>
    <template #footer>
      <div class="batch-footer">
        <p aria-live="polite">已选 {{ drafts.length }} 条货品，待保存 {{ changes.length }} 项</p>
        <ElButton @click="emit('update:modelValue', false)">取消</ElButton>
        <ElButton type="primary" :disabled="!changes.length" @click="confirmPairings">保存配对</ElButton>
      </div>
    </template>
  </ElDialog>
</template>

<style scoped>
.batch-pairings :deep(.el-table) { font-size: 12px; }
.batch-pairings :deep(th.el-table__cell) { background: #f5f7fa; color: var(--yy-text-heading); }
.pairing-product { display: grid; min-width: 0; gap: 2px; line-height: 18px; }
.pairing-product > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pairing-product strong { color: var(--yy-text-heading); font-weight: 600; }
.pairing-product > span, .unpaired { color: #657386; }
.batch-pairings :deep(.el-select) { width: 100%; }
.batch-error { margin: 12px 0 0; color: #a33131; line-height: 1.6; }
.batch-footer { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
.batch-footer p { margin: 0 auto 0 0; color: #44536a; text-align: left; }
.batch-footer .el-button { margin: 0; }
</style>
