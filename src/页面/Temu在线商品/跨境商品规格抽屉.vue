<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElButton, ElDrawer, ElEmpty, ElTable, ElTableColumn, ElTag } from 'element-plus'
import { productScopeLabel, semiSourceSites, type SemiProductGroup } from './在线商品模型'
import { productAnnotation } from './标注'

const props = defineProps<{
  modelValue: boolean
  group?: SemiProductGroup
  initialSkcId?: string
  shopName: string
}>()

const emit = defineEmits<{
  'update:modelValue': [open: boolean]
  pair: [key: string]
  remove: [key: string]
}>()

const activeSkcKey = ref('')
const activeSkc = computed(() => props.group?.skcs.find(skc => skc.key === activeSkcKey.value))

watch(
  [() => props.modelValue, () => props.group?.key, () => props.group?.skcs],
  ([open, groupKey, skcs], [wasOpen, previousGroupKey]) => {
    if (!open) return
    if (!wasOpen || groupKey !== previousGroupKey || !skcs?.some(skc => skc.key === activeSkcKey.value)) {
      activeSkcKey.value = (skcs?.find(skc => skc.skcId === props.initialSkcId) ?? skcs?.[0])?.key ?? ''
    }
  },
  { immediate: true },
)
</script>

<template>
  <ElDrawer
    :model-value="modelValue"
    title="商品规格"
    size="min(980px, 85vw)"
    append-to-body
    class="temu-spec-drawer"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-if="group" v-prototype="productAnnotation.detail" class="spec-content">
      <header class="spec-product">
        <div>
          <h2>{{ group.title }}</h2>
          <dl class="spec-meta">
            <div><dt>SPU ID</dt><dd>{{ group.spuId }}</dd></div>
            <div><dt>店铺</dt><dd>{{ shopName }}</dd></div>
          </dl>
        </div>
        <span class="spec-progress">已配对 <strong>{{ group.pairedCount }}</strong> / {{ group.skuCount }}</span>
      </header>

      <section class="spec-section" aria-labelledby="temu-skc-heading">
        <h3 id="temu-skc-heading">SKC 规格组</h3>
        <div class="skc-options">
          <button
            v-for="skc in group.skcs"
            :key="skc.key"
            type="button"
            class="skc-option"
            :aria-pressed="activeSkcKey === skc.key"
            @click="activeSkcKey = skc.key"
          >
            <strong>{{ skc.skcCode || skc.skcId }}</strong>
            <small>{{ skc.skcCode ? `SKC ID ${skc.skcId}` : 'SKC ID' }} · {{ skc.variants.length }} 个 SKU</small>
          </button>
        </div>
        <div v-if="activeSkc" class="skc-details">
          <dl class="spec-meta">
            <div><dt>SKC ID</dt><dd>{{ activeSkc.skcId }}</dd></div>
            <div><dt>SKC 货号</dt><dd>{{ activeSkc.skcCode || '—' }}</dd></div>
          </dl>
          <table class="skc-sources">
            <caption>SKC 状态按同步区域展示，各站点的上架状态待单独核对。</caption>
            <thead><tr><th scope="col">同步区域</th><th scope="col">绑定站点</th><th scope="col">SKC 原始状态</th></tr></thead>
            <tbody>
              <tr v-for="source in activeSkc.sources" :key="JSON.stringify([source.scope, source.siteNames, source.status])">
                <td>{{ productScopeLabel(undefined, source.scope) }}</td>
                <td>{{ semiSourceSites(source).map(site => site.label).join('、') || '—' }}</td>
                <td>{{ source.status || '未返回' }}</td>
              </tr>
              <tr v-if="!activeSkc.sources.length"><td colspan="3">未返回</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="activeSkc" class="spec-section sku-section" aria-labelledby="temu-sku-heading">
        <h3 id="temu-sku-heading">货品 SKU <small>{{ activeSkc.variants.length }} 条</small></h3>
        <ElTable :data="activeSkc.variants" row-key="key" size="small" class="sku-table">
          <ElTableColumn label="规格" min-width="130">
            <template #default="{ row }"><span class="table-value">{{ row.specification || '—' }}</span></template>
          </ElTableColumn>
          <ElTableColumn label="SKU 货号" min-width="120">
            <template #default="{ row }"><span class="table-value">{{ row.merchantSku || '—' }}</span></template>
          </ElTableColumn>
          <ElTableColumn label="货品 SKU ID" min-width="135">
            <template #default="{ row }"><span class="table-value">{{ row.skuId }}</span></template>
          </ElTableColumn>
          <ElTableColumn label="系统 SKU" min-width="100">
            <template #default="{ row }">
              <span v-if="row.systemSku" class="table-value">{{ row.systemSku }}</span>
              <ElTag v-else type="info" effect="plain" size="small">未配对</ElTag>
            </template>
          </ElTableColumn>
          <ElTableColumn label="操作" width="145">
            <template #default="{ row }">
              <div class="sku-actions">
                <ElButton link type="primary" @click="emit('pair', row.key)">{{ row.systemSku ? '更换配对' : '配对' }}</ElButton>
                <ElButton v-if="row.systemSku" link type="danger" @click="emit('remove', row.key)">解除配对</ElButton>
              </div>
            </template>
          </ElTableColumn>
        </ElTable>
      </section>
    </div>
    <ElEmpty v-else description="当前筛选下没有匹配的货品 SKU" :image-size="80" />
  </ElDrawer>
</template>

<style scoped>
:global(.temu-spec-drawer .el-drawer__header) {
  margin-bottom: 0;
  padding: 16px 24px;
  border-bottom: 1px solid var(--yy-border);
}

:global(.temu-spec-drawer .el-drawer__body) {
  padding: 20px 24px 24px;
}

.spec-content {
  color: var(--yy-text-regular);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.spec-product {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 16px;
  background: #f7f9fc;
  border: 1px solid var(--yy-border-light);
  border-radius: var(--yy-radius);
}

.spec-product h2 {
  margin: 0 0 8px;
  font-size: 16px;
  overflow-wrap: anywhere;
}

.spec-progress {
  flex: none;
  margin-top: 2px;
  color: var(--yy-text-secondary);
}

.spec-progress strong {
  color: var(--yy-primary);
}

.spec-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 18px;
  margin: 0;
  font-size: 12px;
}

.spec-meta div {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.spec-meta dt {
  flex-shrink: 0;
  color: var(--yy-text-secondary);
}

.spec-meta dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.spec-section {
  margin-top: 20px;
}

.spec-section h3 {
  margin: 0 0 10px;
  font-size: 14px;
}

.spec-section h3 small {
  margin-left: 6px;
  color: var(--yy-text-secondary);
  font-size: 12px;
  font-weight: normal;
}

.skc-options {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 8px;
  max-height: 180px;
  overflow-y: auto;
  padding: 2px;
  margin: -2px -2px 10px;
}

.skc-option {
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--yy-border);
  border-radius: var(--yy-radius);
  background: #fff;
  color: var(--yy-text-regular);
  cursor: pointer;
  text-align: left;
  overflow-wrap: anywhere;
}

.skc-option[aria-pressed='true'] {
  border-color: var(--yy-primary);
  background: #eef6ff;
  color: #245e9f;
}

.skc-option:hover,
.skc-option:focus-visible {
  border-color: var(--yy-primary);
}

.skc-option strong {
  display: block;
  font-size: 13px;
  font-weight: 600;
}

.skc-option small {
  display: block;
  margin-top: 3px;
  color: var(--yy-text-secondary);
  font-size: 11px;
}

.skc-details {
  padding: 10px 12px 0;
  border: 1px solid var(--yy-border-light);
  border-radius: var(--yy-radius);
}

.skc-sources {
  width: 100%;
  margin-top: 6px;
  border-collapse: collapse;
  font-size: 12px;
  text-align: left;
  overflow-wrap: anywhere;
}

.skc-sources caption { padding: 5px 0; text-align: left; color: var(--yy-text-secondary); }

.skc-sources th {
  color: var(--yy-text-secondary);
  font-weight: 500;
}

.skc-sources :is(th, td) {
  padding: 6px 12px 6px 0;
  border-bottom: 1px solid var(--yy-border-light);
  vertical-align: top;
}

.skc-sources tbody tr:last-child td {
  border-bottom: 0;
}

.sku-table {
  width: 100%;
  font-size: 12px;
}

.sku-table :deep(th.el-table__cell) {
  background: #f7f9fc;
}

.table-value {
  overflow-wrap: anywhere;
}

.sku-actions {
  display: flex;
  gap: 10px;
  align-items: center;
}

.sku-actions :deep(.el-button) {
  margin: 0;
  font-size: 12px;
}
</style>
