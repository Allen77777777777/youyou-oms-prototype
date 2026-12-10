<script setup lang="ts">
import { computed } from 'vue'
import { ElButton, ElCheckbox, ElEmpty, ElPopover, ElTable, ElTableColumn, ElTag } from 'element-plus'
import NumberCopy from '@/组件/单号复制.vue'
import { 格式化北京时间 } from '@/页面/订单处理/时间展示工具'
import { getSemiSources, productScopeLabel, semiSourceSites, type ProductMeasurement, type ProductRow } from './在线商品模型'
import { getSkuWarehouseInventory } from './平台虚拟库存模型'
import ProductThumbnail from './在线货品缩略图.vue'

const props = defineProps<{
  rows: ProductRow[]
  selected: readonly string[]
  shopNames: ReadonlyMap<string, string>
  localNames: ReadonlyMap<string, string>
  hasProducts: boolean
}>()
const emit = defineEmits<{
  'update:selected': [keys: string[]]
  details: [row: ProductRow]
  inventory: [row: ProductRow]
  pair: [key: string]
  remove: [key: string]
}>()

const selectedKeys = computed(() => new Set(props.selected))
const pageSelected = computed(() => props.rows.filter(row => selectedKeys.value.has(row.key)).length)
const inventoryBySku = computed(() => new Map(props.rows.map(row => [row.key, getSkuWarehouseInventory(row)])))
function selectRow(key: string, value: boolean) {
  const next = new Set(props.selected)
  if (value) next.add(key)
  else next.delete(key)
  emit('update:selected', [...next])
}
function selectPage(value: boolean) {
  const next = new Set(props.selected)
  for (const row of props.rows) {
    if (value) next.add(row.key)
    else next.delete(row.key)
  }
  emit('update:selected', [...next])
}

const idFields = [
  { field: 'skuId', label: 'SKU ID' },
  { field: 'skcId', label: 'SKC ID' },
  { field: 'goodsId', label: 'SPU ID' },
  { field: 'merchantSku', label: 'SKU 货号' },
] as const
const shipModes: Record<number, string> = { 1: '卖家自发货', 2: '认证仓发货' }
const shippingLabel = (mode?: number) => mode === undefined ? '—' : shipModes[mode] ?? ('平台值 ' + mode)
const siteLabels = (row: ProductRow) =>
  [...new Map(getSemiSources(row).flatMap(semiSourceSites).map(site => [site.value, site.label])).values()].join('、')
const priceSiteLabel = (row: ProductRow, siteId: string) =>
  getSemiSources(row).flatMap(semiSourceSites).find(site => site.siteId === siteId)?.label ?? `站点 ${siteId}`
function sourceSummary(row: ProductRow) {
  const sources = getSemiSources(row)
  if (sources.length > 1) return `${sources.length} 条来源记录`
  return `SKC 状态 ${sources[0]?.status ?? '未返回'}`
}
const snapshotTitle = (row: ProductRow) => `${productScopeLabel(undefined, row.scope)} · ${格式化北京时间(row.syncedAt)} 北京时间`
const dims = (measurement?: ProductMeasurement) => {
  const d = measurement?.dimensions
  return d ? `${d.length} × ${d.width} × ${d.height} ${d.unit}` : ''
}
const mass = (measurement?: ProductMeasurement) => measurement?.weight
  ? `${measurement.weight.value} ${measurement.weight.unit}` : ''
const measurementLabels = [
  { field: 'sellerMeasurement', label: '卖家自测' },
  { field: 'platformMeasurement', label: '平台测量' },
] as const
</script>

<template>
  <ElTable :data="rows" row-key="key" height="100%" class="semi-table" aria-label="跨境半托管货品 SKU 列表">
    <ElTableColumn width="38" align="center">
      <template #header>
        <ElCheckbox aria-label="选择本页货品 SKU" :disabled="!rows.length" :model-value="rows.length > 0 && pageSelected === rows.length"
          :indeterminate="pageSelected > 0 && pageSelected < rows.length" @change="selectPage($event === true)" />
      </template>
      <template #default="{ row }">
        <ElCheckbox :aria-label="'选择货品 SKU ' + row.skuId" :model-value="selectedKeys.has(row.key)"
          @change="selectRow(row.key, $event === true)" />
      </template>
    </ElTableColumn>
    <ElTableColumn label="货品信息" min-width="177">
      <template #default="{ row }">
        <div class="goods-cell">
          <ProductThumbnail :row="row as ProductRow" />
          <div class="goods-copy">
            <button type="button" class="goods-name" :title="row.title" @click="emit('details', row as ProductRow)">{{ row.title }}</button>
            <span class="dimmed">{{ row.categoryName || '—' }}</span>
            <span v-if="row.specification" class="sku-spec" :title="row.specification">{{ row.specification }}</span>
          </div>
        </div>
      </template>
    </ElTableColumn>
    <ElTableColumn label="货品标识" min-width="185">
      <template #default="{ row }">
        <div class="goods-ids">
          <div v-for="id in idFields" :key="id.field" class="goods-id" :title="row[id.field] || '—'">
            <span>{{ id.label }}</span><NumberCopy :value="row[id.field]" :label="id.label" />
          </div>
        </div>
      </template>
    </ElTableColumn>
    <ElTableColumn label="店铺 / 绑定站点" min-width="121">
      <template #default="{ row }">
        <div class="goods-stack">
          <strong class="shop" :title="shopNames.get(row.shopId)">{{ shopNames.get(row.shopId) || row.shopId }}</strong>
          <button v-if="siteLabels(row as ProductRow)" type="button" class="site-link"
            :aria-label="'查看绑定站点 ' + row.skuId" @click="emit('details', row as ProductRow)">{{ siteLabels(row as ProductRow) }}</button>
          <span v-else>—</span>
          <span class="source-state">{{ sourceSummary(row as ProductRow) }}</span>
        </div>
      </template>
    </ElTableColumn>
    <ElTableColumn label="供货价" min-width="84">
      <template #default="{ row }">
        <div v-if="row.skuSupplierPrice || row.supplierPrices?.length" class="goods-stack">
          <template v-if="row.supplierPrices?.length === 1">
            <span class="supply-amount">{{ row.supplierPrices[0].currency }} {{ row.supplierPrices[0].amount }}</span>
            <span class="source-state">{{ priceSiteLabel(row as ProductRow, row.supplierPrices[0].siteId) }}</span>
          </template>
          <template v-else-if="!row.supplierPrices?.length">
            <span class="supply-amount">{{ row.skuSupplierPrice.currency }} {{ row.skuSupplierPrice.amount }}</span>
            <span class="source-state">SKU 供货价</span>
          </template>
          <ElPopover v-if="(row.supplierPrices?.length ?? 0) > 1 || (row.supplierPrices?.length && row.skuSupplierPrice)"
            trigger="click" placement="bottom-start" :width="228">
            <template #reference>
              <button type="button" class="site-link" :aria-label="'查看供货价 ' + row.skuId">
                {{ row.supplierPrices.length > 1 ? `${row.supplierPrices.length} 个站点` : '查看供货价' }}
              </button>
            </template>
            <table class="supply-breakdown" aria-label="供货价明细">
              <thead><tr><th scope="col">范围</th><th scope="col">供货价</th></tr></thead>
              <tbody>
                <tr v-if="row.skuSupplierPrice">
                  <th scope="row">SKU 供货价</th>
                  <td>{{ row.skuSupplierPrice.currency }} {{ row.skuSupplierPrice.amount }}</td>
                </tr>
                <tr v-for="price in row.supplierPrices" :key="price.siteId">
                  <th scope="row">{{ priceSiteLabel(row as ProductRow, price.siteId) }}</th>
                  <td>{{ price.currency }} {{ price.amount }}</td>
                </tr>
              </tbody>
            </table>
          </ElPopover>
        </div>
        <span v-else class="dimmed">—</span>
      </template>
    </ElTableColumn>
    <ElTableColumn label="发货 / 平台库存" min-width="112">
      <template #default="{ row }">
        <div class="goods-stack">
          <span>{{ shippingLabel(row.shippingMode) }}</span>
          <template v-if="inventoryBySku.get(row.key)?.length">
            <span v-for="warehouse in inventoryBySku.get(row.key)" :key="warehouse.warehouseId" class="dimmed warehouse-stock">
              {{ warehouse.warehouseName }} <strong class="neutral-number">{{ warehouse.quantity === null ? '—' : warehouse.quantity + ' 件' }}</strong>
            </span>
          </template>
          <template v-else>
            <span class="dimmed" :title="row.virtualStock === undefined ? undefined : snapshotTitle(row as ProductRow)">
              虚拟库存 <strong class="neutral-number">{{ row.virtualStock ?? '—' }}</strong>
            </span>
            <span v-if="row.virtualStock !== undefined && getSemiSources(row as ProductRow).length > 1"
              class="source-state" :title="snapshotTitle(row as ProductRow)">{{ row.scope === 'GLOBAL' ? '全球其他地区' : productScopeLabel(undefined, row.scope) }}</span>
          </template>
        </div>
      </template>
    </ElTableColumn>
    <ElTableColumn label="本地产品配对" min-width="145">
      <template #default="{ row }">
        <div v-if="row.systemSku" class="goods-stack">
          <span class="paired-sku" :title="row.systemSku">{{ row.systemSku }}</span>
          <span class="dimmed" :title="localNames.get(row.systemSku)">{{ localNames.get(row.systemSku) || '—' }}</span>
        </div>
        <ElTag v-else type="info" effect="plain" size="small">未配对</ElTag>
      </template>
    </ElTableColumn>
    <ElTableColumn label="规格测量" min-width="184">
      <template #default="{ row }">
        <div class="measurements">
          <div v-for="item in measurementLabels" :key="item.field" class="measurement">
            <span class="dimmed">{{ item.label }}</span>
            <div>
              <span v-if="dims(row[item.field])">{{ dims(row[item.field]) }}</span>
              <span v-if="mass(row[item.field])">{{ mass(row[item.field]) }}</span>
              <span v-if="!row[item.field]?.dimensions && !row[item.field]?.weight" class="dimmed">—</span>
            </div>
          </div>
        </div>
      </template>
    </ElTableColumn>
    <ElTableColumn label="操作" width="96">
      <template #default="{ row }">
        <div class="goods-actions">
          <ElButton v-if="inventoryBySku.get(row.key)?.some(warehouse => warehouse.quantity !== null)" link type="primary"
            :aria-label="'修改库存 ' + row.skuId" @click="emit('inventory', row as ProductRow)">修改库存</ElButton>
          <ElButton link type="primary" @click="emit('pair', row.key)">{{ row.systemSku ? '更换配对' : '配对' }}</ElButton>
          <ElButton link type="primary" :aria-label="'查看同款 ' + row.skuId" @click="emit('details', row as ProductRow)">查看同款</ElButton>
          <ElButton v-if="row.systemSku" link type="danger" @click="emit('remove', row.key)">解除配对</ElButton>
        </div>
      </template>
    </ElTableColumn>
    <template #empty>
      <ElEmpty :image-size="76" :description="hasProducts ? '没有符合条件的货品 SKU' : '暂无在线商品，请先同步商品'" />
    </template>
  </ElTable>
</template>

<style scoped>
.semi-table :deep(td.el-table__cell) { padding: 7px 0; }
.semi-table :deep(.cell) { padding: 0 9px; }
.semi-table :deep(.el-checkbox) { height: 24px; }
.goods-cell { display: flex; align-items: start; gap: 8px; }
.goods-copy, .goods-stack { display: grid; min-width: 0; gap: 2px; line-height: 17px; }
.goods-name {
  padding: 0; border: 0; background: none; text-align: left; font: inherit; font-weight: 600; line-height: 17px;
  color: var(--yy-text-heading); cursor: pointer; overflow-wrap: anywhere;
}
.goods-name:hover { color: var(--el-color-primary); }
.dimmed { color: #5e6f86; }
.sku-spec { color: #395570; overflow-wrap: anywhere; }
.goods-ids { display: grid; line-height: 17px; font-variant-numeric: tabular-nums; }
.goods-id { display: grid; grid-template-columns: 49px minmax(0, 1fr); gap: 2px; align-items: start; }
.goods-id > span:first-child { color: #5e6f86; white-space: nowrap; }
.goods-id :deep(.number-copy) { gap: 1px; align-items: start; }
.goods-id :deep(.number-copy-button) { width: 16px; height: 17px; padding: 1px; font-size: 12px; }
.goods-stack > * { overflow-wrap: anywhere; }
.shop, .neutral-number { font-weight: 600; color: var(--yy-text-heading); }
.warehouse-stock { font-size: 11px; }
.warehouse-stock .neutral-number { white-space: nowrap; }
.paired-sku { color: #167051; font-weight: 600; }
.source-state { color: #536985; font-size: 11px; }
.supply-amount { font-variant-numeric: tabular-nums; white-space: nowrap; }
.supply-breakdown { width: 100%; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; }
.supply-breakdown th, .supply-breakdown td { padding: 5px 6px; text-align: left; }
.supply-breakdown thead { color: #536985; border-bottom: 1px solid #e5ecf4; }
.supply-breakdown tbody th { font-weight: 500; }
.supply-breakdown td, .supply-breakdown th:last-child { text-align: right; white-space: nowrap; }
.site-link { justify-self: start; padding: 0; border: 0; background: none; color: #2566a5; font: inherit; text-align: left; cursor: pointer; }
.site-link:hover, .site-link:focus-visible { text-decoration: underline; }
.measurements { display: grid; gap: 4px; font-variant-numeric: tabular-nums; }
.measurement { display: grid; grid-template-columns: 49px minmax(0, 1fr); gap: 4px; line-height: 15px; }
.measurement > div { display: flex; flex-wrap: wrap; gap: 0 7px; }
.measurement > div > span { white-space: nowrap; }
.goods-actions { display: grid; justify-items: start; gap: 0; }
.goods-actions .el-button { height: 20px; padding: 0; margin: 0; font-size: 12px; }
</style>
