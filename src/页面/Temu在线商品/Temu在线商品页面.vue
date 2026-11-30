<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { Refresh, Search } from '@element-plus/icons-vue'
import {
  ElButton, ElDialog, ElEmpty, ElForm, ElFormItem, ElInput, ElMessage,
  ElOption, ElPagination, ElSelect, ElTable, ElTableColumn, ElTag,
} from 'element-plus'
import FieldSearch from '@/组件/筛选/字段搜索.vue'
import MultiFilter from '@/组件/筛选/多选筛选.vue'
import { 命中多选, 命中字段搜索, 校验字段搜索, type 搜索字段, type 搜索模式 } from '@/组件/筛选/筛选工具'
import { 格式化北京时间 } from '@/页面/订单处理/时间展示工具'
import { authorizedStores, regionLabels } from '@/页面/Temu店铺授权/授权模型'
import { lastProductSync as lastSync, localProducts, productRows, productScopes, setProductPairing, synchronizeProducts, type ProductRow, type ProductScope } from './在线商品模型'
import { productAnnotation } from './标注'

type SearchableProductField = 'merchantSku' | 'skuId' | 'goodsId' | 'title' | 'systemSku'
const searchFields = [
  { value: 'merchantSku', label: '卖家 MSKU', kind: 'identifier' },
  { value: 'skuId', label: '平台 MSKU ID', kind: 'identifier' },
  { value: 'goodsId', label: '平台商品 ID', kind: 'identifier' },
  { value: 'title', label: '商品名称', kind: 'text' },
  { value: 'systemSku', label: '系统 SKU', kind: 'identifier' },
] satisfies (搜索字段 & { value: SearchableProductField })[]
const statusOptions = [{ value: 'active', label: '上架' }, { value: 'inactive', label: '下架' }]
const pairingOptions = [{ value: 'paired', label: '已配对' }, { value: 'unpaired', label: '未配对' }]
const storeOptions = computed(() => authorizedStores.value.map(shop => ({ value: shop.id, label: shop.name })))
const shops = computed(() => new Map(authorizedStores.value.map(shop => [shop.id, shop])))
const localBySku = new Map(localProducts.map(product => [product.systemSku, product]))
const shopName = (id: string) => shops.value.get(id)?.name ?? id
const scopeLabel = (scope: ProductScope) => scope === 'STORE' ? '全托管' : regionLabels[scope]

function emptyFilters() {
  return {
    field: 'merchantSku', mode: 'contains' as 搜索模式, query: '',
    shops: [] as string[], status: [] as string[], pairing: [] as string[],
  }
}

const filters = reactive(emptyFilters())
const applied = ref(emptyFilters())
const page = ref(1)
const pageSize = ref(20)

function applyFilters() {
  const kind = searchFields.find(field => field.value === filters.field)?.kind ?? 'identifier'
  const error = 校验字段搜索(filters.query, filters.mode, kind)
  if (error) return void ElMessage.warning(error)
  applied.value = { ...filters }
  page.value = 1
}

function resetFilters() {
  Object.assign(filters, emptyFilters())
  applyFilters()
}

const results = computed(() => {
  const filter = applied.value
  const field = searchFields.find(item => item.value === filter.field)
  return productRows.value.filter(row =>
    命中多选(filter.shops, row.shopId) &&
    命中多选(filter.status, row.status) &&
    命中多选(filter.pairing, row.systemSku ? 'paired' : 'unpaired') &&
    命中字段搜索(field ? row[field.value] : undefined, filter.query, filter.mode, field?.kind),
  )
})
const visibleRows = computed(() => results.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
watch([() => results.value.length, pageSize], ([total, size]) => {
  page.value = Math.min(page.value, Math.max(1, Math.ceil(total / size)))
})

const syncOpen = ref(false)
const syncShop = ref('')
const syncScope = ref<ProductScope>()
const syncError = ref('')
const syncShops = computed(() => authorizedStores.value.map(shop => {
  const available = shop.enabled && productScopes(shop).some(scope => !scope.disabled)
  const hint = !shop.enabled ? ' · 已停用' : available ? '' : ' · 授权已失效'
  return { value: shop.id, label: shop.name + hint, disabled: !available }
}))
const scopeOptions = computed(() => {
  const shop = shops.value.get(syncShop.value)
  return shop ? productScopes(shop).map(scope => ({
    ...scope,
    label: scope.disabled ? scope.label + ' · 授权已失效' : scope.label,
  })) : []
})

function chooseSyncShop() {
  syncError.value = ''
  const available = scopeOptions.value.filter(scope => !scope.disabled)
  syncScope.value = available.length === 1 ? available[0]?.value : undefined
}

function openSync() {
  const shopId = applied.value.shops.length === 1 ? applied.value.shops[0] : undefined
  syncShop.value = syncShops.value.find(shop => shop.value === shopId && !shop.disabled)?.value ?? ''
  chooseSyncShop()
  syncOpen.value = true
}

function confirmSync() {
  if (!syncShop.value || !syncScope.value) return
  const result = synchronizeProducts(syncShop.value, syncScope.value)
  if (!result.ok) {
    syncError.value = result.message
    return
  }
  syncOpen.value = false
}

const pairingOpen = ref(false)
const removeOpen = ref(false)
const target = ref<ProductRow>()
const localQuery = ref('')
const localPage = ref(1)
const selectedSku = ref('')
const pairingError = ref('')
const localPageSize = 6
const localResults = computed(() => {
  const query = localQuery.value.trim().toLocaleLowerCase()
  return localProducts.filter(product => [product.systemSku, product.systemItemName]
    .some(value => value.toLocaleLowerCase().includes(query)))
})
const localRows = computed(() => localResults.value.slice((localPage.value - 1) * localPageSize, localPage.value * localPageSize))
watch(localQuery, () => { localPage.value = 1 })

function openPairing(key: string, mode: 'pair' | 'remove' = 'pair') {
  const row = productRows.value.find(product => product.key === key)
  if (!row) return
  target.value = row
  pairingError.value = ''
  if (mode === 'remove') {
    removeOpen.value = true
    return
  }
  localQuery.value = ''
  localPage.value = 1
  selectedSku.value = row.systemSku ?? ''
  pairingOpen.value = true
}

function savePairing(nextSku?: string) {
  const row = target.value
  if (!row) return
  const result = setProductPairing(row.key, row.systemSku, nextSku)
  if (!result.ok) {
    pairingError.value = result.message
    return
  }
  pairingOpen.value = false
  removeOpen.value = false
  ElMessage.success(nextSku ? row.systemSku ? '已更换配对' : '配对成功' : '已解除配对')
}
</script>

<template>
  <section class="product-workbench" aria-labelledby="temu-products-title">
    <header class="product-header">
      <h1 id="temu-products-title">Temu在线商品</h1>
    </header>

    <div v-prototype="productAnnotation.filters" class="product-filters" aria-label="在线商品筛选">
      <FieldSearch v-model="filters.query" v-model:field="filters.field" v-model:mode="filters.mode"
        :fields="searchFields" :width="375" aria-prefix="Temu在线商品" @search="applyFilters" />
      <MultiFilter v-model="filters.shops" :options="storeOptions" placeholder="店铺" :width="114" />
      <MultiFilter v-model="filters.status" :options="statusOptions" placeholder="商品状态" :width="108" />
      <MultiFilter v-model="filters.pairing" :options="pairingOptions" placeholder="配对状态" :width="108" />
      <div class="filter-buttons">
        <ElButton type="primary" @click="applyFilters">查询</ElButton>
        <ElButton @click="resetFilters">重置</ElButton>
      </div>
    </div>

    <div class="product-toolbar">
      <span v-prototype="productAnnotation.sync">
        <ElButton type="primary" :icon="Refresh" @click="openSync">同步商品</ElButton>
      </span>
      <p v-if="lastSync" class="sync-summary" role="status">
        {{ shopName(lastSync.shopId) }} · {{ scopeLabel(lastSync.scope) }}同步完成，
        新增 {{ lastSync.added }}、更新 {{ lastSync.updated }}、无变化 {{ lastSync.unchanged }}
        <time :datetime="lastSync.syncedAt">{{ 格式化北京时间(lastSync.syncedAt) }}</time>
      </p>
    </div>

    <div v-prototype="productAnnotation.list" class="product-table">
      <ElTable :data="visibleRows" row-key="key" height="100%" aria-label="Temu在线商品列表">
        <ElTableColumn label="在线商品" min-width="208">
          <template #default="{ row }">
            <div class="cell-stack">
              <strong class="cell-primary" :title="row.title">{{ row.title }}</strong>
              <span v-if="row.specification" class="cell-muted" :title="row.specification">{{ row.specification }}</span>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="店铺" min-width="142">
          <template #default="{ row }">
            <div class="cell-stack">
              <span :title="shopName(row.shopId)">{{ shopName(row.shopId) }}</span>
              <span class="cell-muted">{{ scopeLabel(row.scope) }}</span>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="卖家 MSKU" min-width="139" show-overflow-tooltip>
          <template #default="{ row }">{{ row.merchantSku || '—' }}</template>
        </ElTableColumn>
        <ElTableColumn label="平台 MSKU ID / 商品 ID" min-width="164">
          <template #default="{ row }">
            <div class="cell-stack">
              <span :title="'平台 MSKU ID ' + row.skuId">{{ row.skuId }}</span>
              <span class="cell-muted" :title="'平台商品 ID ' + row.goodsId">商品 ID {{ row.goodsId }}</span>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="商品状态" width="83">
          <template #default="{ row }">
            <span class="product-state" :class="{ active: row.status === 'active' }">
              {{ row.status === 'active' ? '上架' : '下架' }}
            </span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="系统 SKU" min-width="152">
          <template #default="{ row }">
            <div v-if="row.systemSku" class="cell-stack pairing-value">
              <span :title="'已配对：' + row.systemSku"><span class="paired-dot" aria-hidden="true"></span>{{ row.systemSku }}</span>
              <span v-if="localBySku.has(row.systemSku)" class="cell-muted" :title="localBySku.get(row.systemSku)?.systemItemName">
                {{ localBySku.get(row.systemSku)?.systemItemName }}
              </span>
            </div>
            <ElTag v-else type="info" effect="plain" size="small">未配对</ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="最近同步时间" width="146">
          <template #default="{ row }">
            <time class="clock-value" :datetime="row.syncedAt" :title="格式化北京时间(row.syncedAt) + ' 北京时间'">
              {{ 格式化北京时间(row.syncedAt) }}
            </time>
          </template>
        </ElTableColumn>
        <ElTableColumn label="操作" width="127" fixed="right">
          <template #default="{ row }">
            <div class="row-actions">
              <ElButton link type="primary" @click="openPairing(row.key)">{{ row.systemSku ? '更换配对' : '配对' }}</ElButton>
              <ElButton v-if="row.systemSku" link type="danger" @click="openPairing(row.key, 'remove')">解除配对</ElButton>
            </div>
          </template>
        </ElTableColumn>
        <template #empty>
          <ElEmpty :image-size="76" :description="productRows.length ? '没有符合条件的在线商品' : '暂无在线商品，请先同步商品'" />
        </template>
      </ElTable>
    </div>

    <footer class="product-footer">
      <ElPagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="[20, 50, 100]"
        :total="results.length" layout="total, sizes, prev, pager, next, jumper" />
    </footer>
  </section>

  <ElDialog v-model="syncOpen" title="同步Temu商品" width="480px" append-to-body destroy-on-close>
    <ElForm class="sync-form" label-width="76px" @submit.prevent="confirmSync">
      <ElFormItem label="店铺" required>
        <ElSelect v-model="syncShop" filterable placeholder="请选择店铺" aria-label="同步店铺" @change="chooseSyncShop">
          <ElOption v-for="shop in syncShops" :key="shop.value" v-bind="shop" />
        </ElSelect>
      </ElFormItem>
      <ElFormItem v-if="scopeOptions.some(scope => scope.value !== 'STORE')" label="授权区域" required>
        <ElSelect v-model="syncScope" placeholder="请选择授权区域" aria-label="同步授权区域" @change="syncError = ''">
          <ElOption v-for="scope in scopeOptions" :key="scope.value" v-bind="scope" />
        </ElSelect>
      </ElFormItem>
      <p v-if="syncError" class="dialog-error" role="alert">{{ syncError }}</p>
      <p v-else-if="!syncShops.some(shop => !shop.disabled)" class="dialog-error" role="alert">暂无可同步店铺，请到「Temu店铺授权」处理后重试。</p>
    </ElForm>
    <template #footer>
      <ElButton @click="syncOpen = false">取消</ElButton>
      <ElButton type="primary" :disabled="!syncShop || !syncScope" @click="confirmSync">开始同步</ElButton>
    </template>
  </ElDialog>

  <ElDialog v-model="pairingOpen" :title="target?.systemSku ? '更换配对' : '配对系统 SKU'" width="680px" append-to-body destroy-on-close>
    <div v-if="target" v-prototype="productAnnotation.pair">
      <div class="pair-context">
        <strong>{{ target.title }}<template v-if="target.specification"> · {{ target.specification }}</template></strong>
        <span>{{ shopName(target.shopId) }} · 平台 MSKU ID {{ target.skuId }}<template v-if="target.merchantSku"> · 卖家 MSKU {{ target.merchantSku }}</template></span>
        <span v-if="target.systemSku">当前系统 SKU {{ target.systemSku }}</span>
      </div>
      <ElInput v-model="localQuery" :prefix-icon="Search" clearable class="pair-search"
        placeholder="输入系统 SKU 或品名" aria-label="查找系统 SKU 或品名" />
      <ElTable :data="localRows" row-key="systemSku" empty-text="没有符合条件的系统商品" aria-label="系统商品候选">
        <ElTableColumn prop="systemSku" label="系统 SKU" min-width="155" show-overflow-tooltip />
        <ElTableColumn prop="systemItemName" label="品名" min-width="220" show-overflow-tooltip />
        <ElTableColumn label="操作" width="82">
          <template #default="{ row }">
            <ElButton link type="primary" :disabled="selectedSku === row.systemSku" @click="selectedSku = row.systemSku">
              {{ selectedSku === row.systemSku ? '已选' : '选择' }}
            </ElButton>
          </template>
        </ElTableColumn>
      </ElTable>
      <div class="pair-pagination">
        <ElPagination v-if="localResults.length > localPageSize" v-model:current-page="localPage" small
          :page-size="localPageSize" :total="localResults.length" layout="total, prev, pager, next" />
      </div>
      <p v-if="pairingError" class="dialog-error" role="alert">{{ pairingError }}</p>
    </div>
    <template #footer>
      <div class="pair-footer">
        <p class="pair-selection" aria-live="polite">{{ selectedSku ? '已选系统 SKU　' + selectedSku : '请选择一个系统 SKU' }}</p>
        <ElButton @click="pairingOpen = false">取消</ElButton>
        <ElButton type="primary" :disabled="!selectedSku || selectedSku === target?.systemSku" @click="savePairing(selectedSku)">确认配对</ElButton>
      </div>
    </template>
  </ElDialog>

  <ElDialog v-model="removeOpen" title="解除配对" width="450px" append-to-body destroy-on-close>
    <div v-if="target" v-prototype="productAnnotation.remove">
      <p class="remove-message">
        确认解除「{{ shopName(target.shopId) }}」平台 MSKU ID <strong>{{ target.skuId }}</strong>
        与系统 SKU <strong>{{ target.systemSku }}</strong> 的配对？
      </p>
      <p v-if="pairingError" class="dialog-error" role="alert">{{ pairingError }}</p>
    </div>
    <template #footer>
      <ElButton @click="removeOpen = false">取消</ElButton>
      <ElButton type="danger" @click="savePairing()">确认解除</ElButton>
    </template>
  </ElDialog>
</template>

<style scoped>
.product-workbench {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  min-height: 0;
  background: #fff;
  border: 1px solid #e5eaf1;
  border-radius: 4px;
  color: #44536a;
  font-size: 13px;
}
.product-header { padding: 14px 16px; border-bottom: 1px solid #edf0f5; }
.product-header h1 { margin: 0; color: var(--yy-text-heading); font-size: 16px; font-weight: 600; }
.product-header, .product-filters, .product-toolbar, .product-footer { flex: none; }
.product-filters, .product-toolbar, .filter-buttons, .row-actions { display: flex; align-items: center; gap: 8px; }
.product-filters { flex-wrap: wrap; padding: 14px 16px 12px; }
.product-toolbar { flex-wrap: wrap; gap: 8px 16px; padding: 0 16px 12px; }
.product-toolbar .el-button, .filter-buttons .el-button, .row-actions .el-button { margin: 0; font-size: 12px; }
.sync-summary { min-width: 0; margin: 0; color: #51657c; font-size: 12px; }
.sync-summary time { margin-left: 8px; color: #657386; white-space: nowrap; font-variant-numeric: tabular-nums; }
.product-table { flex: 1; min-width: 0; min-height: 0; padding: 0 15px; }
.product-table :deep(.el-table) { font-size: 12px; color: #44536a; }
.product-table :deep(th.el-table__cell) { background: #f5f7fa; color: var(--yy-text-heading); }
.product-table :deep(td.el-table__cell) { padding: 9px 0; }
.product-table :deep(th .cell) { white-space: nowrap; }
.cell-stack { display: grid; min-width: 0; gap: 2px; line-height: 18px; }
.cell-stack > * { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cell-primary { font-size: 13px; font-weight: 600; color: var(--yy-text-heading); }
.cell-muted { color: #657386; }
.pairing-value > :first-child { color: #24466a; font-weight: 600; }
.paired-dot { display: inline-block; width: 6px; height: 6px; margin-right: 6px; border-radius: 50%; background: #349366; vertical-align: 1px; }
.product-state { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; color: #647186; }
.product-state::before { content: ''; flex: none; width: 6px; height: 6px; border-radius: 50%; background: #8794a4; }
.product-state.active::before { background: #349366; }
.clock-value { white-space: nowrap; font-variant-numeric: tabular-nums; }
.row-actions { gap: 7px; white-space: nowrap; }
.product-footer { display: flex; justify-content: flex-end; padding: 11px 16px; border-top: 1px solid #edf0f5; }
.sync-form :deep(.el-select) { width: 100%; }
.sync-form :deep(.el-form-item:last-of-type) { margin-bottom: 0; }
.dialog-error { margin: 10px 0 0; color: #a33131; line-height: 1.6; }
.pair-context {
  display: grid;
  gap: 5px;
  margin-bottom: 14px;
  padding: 10px 12px;
  background: #f5f8fc;
  border: 1px solid #e5ecf4;
  border-radius: 4px;
  overflow-wrap: anywhere;
}
.pair-context strong { color: var(--yy-text-heading); font-weight: 600; }
.pair-context span { color: #536784; font-size: 12px; }
.pair-search { width: 300px; max-width: 100%; margin-bottom: 12px; }
.pair-pagination { display: flex; justify-content: flex-end; margin-top: 8px; }
.pair-footer { display: flex; align-items: center; gap: 8px; text-align: left; }
.pair-footer .el-button { margin: 0; }
.pair-selection { flex: 1; margin: 0; min-width: 0; color: #44536a; font-size: 13px; overflow-wrap: anywhere; }
.remove-message { margin: 0; line-height: 1.7; overflow-wrap: anywhere; }
</style>
