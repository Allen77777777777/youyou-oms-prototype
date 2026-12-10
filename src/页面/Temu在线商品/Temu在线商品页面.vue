<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { Refresh, Search } from '@element-plus/icons-vue'
import {
  ElButton, ElDialog, ElEmpty, ElForm, ElFormItem, ElInput, ElMessage,
  ElOption, ElPagination, ElSelect, ElTable, ElTableColumn, ElTag,
} from 'element-plus'
import FieldSearch from '@/组件/筛选/字段搜索.vue'
import MultiFilter from '@/组件/筛选/多选筛选.vue'
import NumberCopy from '@/组件/单号复制.vue'
import { 命中多选, 命中字段搜索, 校验字段搜索, type 搜索字段, type 搜索模式 } from '@/组件/筛选/筛选工具'
import { 格式化北京时间 } from '@/页面/订单处理/时间展示工具'
import { authorizedStores } from '@/页面/Temu店铺授权/授权模型'
import { getSalesSite } from '@/页面/Temu店铺授权/销售站点'
import {
  getSemiSources, groupSemiProducts, lastProductSync as lastSync, localProducts, productRows, productScopeLabel,
  productScopes, semiSourceSites, setProductPairing, synchronizeProducts, type ProductRow, type ProductScope, type SemiSkcGroup,
} from './在线商品模型'
import SemiProductDrawer from './跨境商品规格抽屉.vue'
import SemiSkuList from './跨境货品列表.vue'
import BatchPairingDialog from './批量商品配对弹窗.vue'
import StockEditDialog from './修改虚拟库存弹窗.vue'
import ProductThumbnail from './在线货品缩略图.vue'
import { productAnnotation } from './标注'

type SearchableProductField = 'merchantSku' | 'skuId' | 'skcId' | 'skcCode' | 'goodsId' | 'goodsCode' | 'title' | 'systemSku'
type ProductView = 'SEMI' | 'LOCAL'
const views = [
  { value: 'SEMI', label: '跨境半托管' },
  { value: 'LOCAL', label: '本土半托管' },
] as const
const view = ref<ProductView>('SEMI')
const semiLayout = ref<'sku' | 'spu'>('sku')
const isGrouped = computed(() => view.value === 'SEMI' && semiLayout.value === 'spu')
const isSemiSku = computed(() => view.value === 'SEMI' && !isGrouped.value)
const showFieldSearch = ref(false)
const selectedKeys = ref<string[]>([])
const batchOpen = ref(false)
const batchRows = ref<ProductRow[]>([])
const semiQuickIds = [
  { field: 'skuId', label: '货品 SKU ID', placeholder: 'SKU ID' },
  { field: 'skcId', label: 'SKC ID', placeholder: 'SKC ID' },
  { field: 'goodsId', label: 'SPU ID', placeholder: 'SPU ID' },
] as const
const localQuickIds = [
  { field: 'skuId', label: '销售 SKU ID', placeholder: '销售 SKU ID' },
  { field: 'goodsId', label: '商品 ID', placeholder: '商品 ID' },
] as const
const quickIds = computed(() => view.value === 'SEMI' ? semiQuickIds : localQuickIds)
const localIdentifiers = {
  sku: [{ field: 'skuId', label: '销售 SKU ID' }, { field: 'merchantSku', label: 'SKU 货号' }],
  goods: [{ field: 'goodsId', label: '商品 ID' }, { field: 'goodsCode', label: '商品货号' }],
} as const
const baseSearchFields = [
  { value: 'title', label: '商品名称', kind: 'text' },
  { value: 'merchantSku', label: 'SKU 货号', kind: 'identifier' },
  { value: 'skuId', label: '平台 SKU ID', kind: 'identifier' },
  { value: 'goodsId', label: '平台商品 ID', kind: 'identifier' },
  { value: 'systemSku', label: '系统 SKU', kind: 'identifier' },
] satisfies (搜索字段 & { value: SearchableProductField })[]
const searchFields = computed<(搜索字段 & { value: SearchableProductField })[]>(() => {
  return [
    ...baseSearchFields.map(field => field.value === 'goodsId' ? { ...field, label: view.value === 'LOCAL' ? '商品 ID' : 'SPU ID' }
      : field.value === 'skuId' ? { ...field, label: view.value === 'LOCAL' ? '销售 SKU ID' : '货品 SKU ID' } : field),
    ...(view.value === 'LOCAL' ? [{ value: 'goodsCode', label: '商品货号', kind: 'identifier' }] as const
      : [{ value: 'skcId', label: 'SKC ID', kind: 'identifier' }, { value: 'skcCode', label: 'SKC 货号', kind: 'identifier' }] as const),
  ]
})
const localStatusLabels: Record<string, string> = { ACTIVE: '有效', INACTIVE: '失效', DELETED: '已删除', DRAFT: '草稿', INCOMPLETE: '未完成' }
function localStatusKey(status: string) {
  const normalized = status.toUpperCase()
  return localStatusLabels[normalized] ? normalized : status
}
function statusLabel(status: string) {
  return localStatusLabels[status.toUpperCase()] ?? status
}
const viewRows = computed(() => productRows.value.filter(row => row.source === view.value))
const viewSources = computed(() => viewRows.value.flatMap(row => getSemiSources(row)))
const siteOptions = computed(() => {
  if (view.value === 'SEMI') {
    const sites = new Map(viewSources.value.flatMap(semiSourceSites).map(site => [site.value, site] as const))
    const nameCounts = new Map<string, number>()
    for (const site of sites.values()) nameCounts.set(site.label, (nameCounts.get(site.label) ?? 0) + 1)
    return [...sites.values()].map(site => ({
      value: site.value,
      label: (nameCounts.get(site.label) ?? 0) > 1 ? `${site.label}（${site.siteId ?? '站点 ID 未返回'}）` : site.label,
    }))
  }
  const sites = new Map(viewRows.value.flatMap(row => row.salesSite
    ? [[row.salesSite, getSalesSite(row.salesSite)?.label ?? row.salesSite] as const] : []))
  return [...sites].map(([value, label]) => ({ value, label }))
})
const statusOptions = computed(() => {
  const statuses = view.value === 'SEMI' ? viewSources.value.map(source => source.status) : viewRows.value.map(row => localStatusKey(row.status))
  return [...new Set(statuses)].map(value => ({ value, label: statusLabel(value) }))
})
const pairingOptions = [{ value: 'paired', label: '已配对' }, { value: 'unpaired', label: '未配对' }]
const viewStores = computed(() => authorizedStores.value.filter(shop => {
  return shop.category === 'half-managed' && view.value === (shop.type === 'local' ? 'LOCAL' : 'SEMI')
}))
const storeOptions = computed(() => viewStores.value.map(shop => ({ value: shop.id, label: shop.name })))
const shops = computed(() => new Map(authorizedStores.value.map(shop => [shop.id, shop])))
const shopNames = computed(() => new Map(authorizedStores.value.map(shop => [shop.id, shop.name])))
const localBySku = new Map(localProducts.map(product => [product.systemSku, product]))
const localNames = new Map(localProducts.map(product => [product.systemSku, product.systemItemName]))
const shopName = (id: string) => shops.value.get(id)?.name ?? id
const scopeLabel = (shopId: string, scope: ProductScope) => productScopeLabel(shops.value.get(shopId), scope)
const salesSiteLabel = (row: ProductRow) => getSalesSite(row.salesSite)?.label ?? scopeLabel(row.shopId, row.scope)
const skuIdLabel = (row: ProductRow) => row.source === 'LOCAL' ? '销售 SKU ID' : '货品 SKU ID'

function emptyFilters() {
  return {
    field: view.value === 'SEMI' ? 'title' : 'merchantSku', mode: 'contains' as 搜索模式, query: '',
    keyword: '', skuId: '', skcId: '', goodsId: '',
    shops: [] as string[], sites: [] as string[], status: [] as string[], pairing: [] as string[],
  }
}

const filters = reactive(emptyFilters())
const applied = ref(emptyFilters())
const page = ref(1)
const pageSize = ref(20)

function applyFilters() {
  const kind = searchFields.value.find(field => field.value === filters.field)?.kind ?? 'identifier'
  const error = 校验字段搜索(filters.query, filters.mode, kind) ?? quickIds.value
    .map(item => 校验字段搜索(filters[item.field], 'exact', 'identifier')).find(Boolean)
  if (error) return void ElMessage.warning(error)
  applied.value = { ...filters }
  page.value = 1
  selectedKeys.value = []
}

function resetFilters() {
  Object.assign(filters, emptyFilters())
  applyFilters()
}

const results = computed(() => {
  const filter = applied.value
  const field = searchFields.value.find(item => item.value === filter.field)
  return viewRows.value.filter(row =>
    命中多选(filter.shops, row.shopId) &&
    (row.source === 'SEMI' ? getSemiSources(row).some(source =>
      (!filter.sites.length || semiSourceSites(source).some(site => filter.sites.includes(site.value))) &&
      命中多选(filter.status, source.status)) : 命中多选(filter.sites, row.salesSite) && 命中多选(filter.status, localStatusKey(row.status))) &&
    命中多选(filter.pairing, row.systemSku ? 'paired' : 'unpaired') &&
    命中字段搜索([row.title, row.merchantSku, row.goodsCode ?? ''], filter.keyword, 'contains') &&
    quickIds.value.every(item => 命中字段搜索(row[item.field], filter[item.field], 'exact', 'identifier')) &&
    命中字段搜索(field ? row[field.value] : undefined, filter.query, filter.mode, field?.kind),
  )
})
watch(results, rows => {
  if (!selectedKeys.value.length) return
  const keys = new Set(rows.map(row => row.key))
  selectedKeys.value = selectedKeys.value.filter(key => keys.has(key))
})
const visibleRows = computed(() => results.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
const groupSites = (skcs: SemiSkcGroup[]) =>
  [...new Map(skcs.flatMap(skc => skc.sources.flatMap(semiSourceSites)).map(site => [site.value, site.label])).values()].join('、')
const allGroups = computed(() => new Map(groupSemiProducts(viewRows.value).map(group => [group.key, group])))
const groups = computed(() => groupSemiProducts(results.value))
const groupRows = computed(() => groups.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value).map(group => {
  const all = allGroups.value.get(group.key) ?? group
  return {
    ...group, siteNames: groupSites(all.skcs), allSkcCount: all.skcs.length, allSkuCount: all.skuCount,
    allPairedCount: all.pairedCount, syncedAt: all.syncedAt,
  }
}))
const resultSkcs = computed(() => groups.value.reduce((total, group) => total + group.skcs.length, 0))
const totalRows = computed(() => isGrouped.value ? groups.value.length : results.value.length)
watch([totalRows, pageSize], ([total, size]) => {
  page.value = Math.min(page.value, Math.max(1, Math.ceil(total / size)))
})
const drawerOpen = ref(false)
const drawerKey = ref('')
const drawerSkcId = ref<string>()
const drawerGroup = computed(() => isGrouped.value
  ? groups.value.find(group => group.key === drawerKey.value)
  : allGroups.value.get(drawerKey.value))
watch(drawerGroup, group => { if (!group) drawerOpen.value = false })

function openDetails(key: string, skcId?: string) {
  drawerKey.value = key
  drawerSkcId.value = skcId
  drawerOpen.value = true
}

function openSkuDetails(row: ProductRow) {
  openDetails(JSON.stringify([row.shopId, row.goodsId]), row.skcId)
}

function selectSemiLayout(next: 'sku' | 'spu') {
  if (next === semiLayout.value) return
  semiLayout.value = next
  selectedKeys.value = []
  page.value = 1
  drawerOpen.value = false
}

function selectView(next: ProductView) {
  if (next === view.value) return
  view.value = next
  showFieldSearch.value = false
  drawerOpen.value = false
  resetFilters()
}

function openBatch() {
  const keys = new Set(selectedKeys.value)
  batchRows.value = results.value.filter(row => keys.has(row.key))
  if (batchRows.value.length) batchOpen.value = true
}

function afterBatch(count: number) {
  selectedKeys.value = []
  ElMessage.success(`已保存 ${count} 个货品 SKU 的配对`)
}

const stockOpen = ref(false)
const stockKey = ref('')
const stockTarget = computed(() => productRows.value.find(row => row.key === stockKey.value))
function openStock(row: ProductRow) {
  stockKey.value = row.key
  stockOpen.value = true
}
function afterStockEdit() {
  ElMessage.success('已修改虚拟库存')
}

const syncOpen = ref(false)
const syncShop = ref('')
const syncScope = ref<ProductScope>()
const syncError = ref('')
const selectedShop = computed(() => shops.value.get(syncShop.value))
const syncShops = computed(() => viewStores.value.map(shop => {
  const scopes = productScopes(shop)
  const available = scopes.some(scope => !scope.disabled)
  const hint = available ? '' : ` · ${scopes[0]?.reason ?? '暂无可同步区域'}`
  return { value: shop.id, label: shop.name + hint, disabled: !available }
}))
const visibleSync = computed(() => lastSync.value && viewStores.value.some(shop => shop.id === lastSync.value?.shopId) ? lastSync.value : undefined)
const syncStatusLabels = { completed: '同步完成', partial: '同步部分完成', failed: '同步失败' }
const scopeOptions = computed(() => {
  const shop = selectedShop.value
  return shop ? productScopes(shop).map(scope => ({
    ...scope,
    label: scope.reason ? scope.label + ' · ' + scope.reason : scope.label,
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
  if (!row || row.source !== view.value) return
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
  <section class="product-workbench" aria-label="Temu在线商品">
    <nav class="product-views" aria-label="店铺类型">
      <button v-for="item in views" :key="item.value" type="button" :aria-pressed="view === item.value"
        @click="selectView(item.value)">{{ item.label }}</button>
    </nav>

    <form v-prototype="productAnnotation.filters" class="product-filters" aria-label="在线商品筛选" @submit.prevent="applyFilters">
      <MultiFilter v-model="filters.shops" :options="storeOptions" placeholder="店铺" :width="104" />
      <MultiFilter v-model="filters.sites" :options="siteOptions" :placeholder="view === 'SEMI' ? '绑定站点' : '销售站点'" :width="108" />
      <MultiFilter v-model="filters.status" :options="statusOptions" :placeholder="view === 'SEMI' ? 'SKC 状态' : '平台状态'" :width="108" />
      <MultiFilter v-model="filters.pairing" :options="pairingOptions" placeholder="配对状态" :width="94" />
      <ElInput v-model="filters.keyword" class="quick-name" clearable :prefix-icon="Search"
        :placeholder="view === 'SEMI' ? '货品名称 / SKU 货号' : '商品名称 / 货号'"
        :aria-label="view === 'SEMI' ? '货品名称或 SKU 货号' : '商品名称或货号'" />
      <ElInput v-for="item in quickIds" :key="item.field" v-model="filters[item.field]" class="quick-id"
        :class="{ 'local-sku-filter': view === 'LOCAL' && item.field === 'skuId' }"
        clearable :placeholder="item.placeholder" :aria-label="item.label" />
      <div class="filter-actions">
        <div class="filter-buttons">
          <ElButton type="primary" native-type="submit">查询</ElButton>
          <ElButton @click="resetFilters">重置</ElButton>
          <ElButton text :aria-expanded="showFieldSearch" @click="showFieldSearch = !showFieldSearch">
            字段查询<template v-if="applied.query.trim()"> · 已筛选</template>
          </ElButton>
        </div>
        <div v-if="view === 'SEMI'" class="layout-switch" role="group" aria-label="商品列表视图">
          <button type="button" :aria-pressed="!isGrouped" @click="selectSemiLayout('sku')">SKU 列表</button>
          <button type="button" :aria-pressed="isGrouped" @click="selectSemiLayout('spu')">SPU 分组</button>
        </div>
      </div>
      <div v-if="showFieldSearch" class="advanced-search">
        <FieldSearch v-model="filters.query" v-model:field="filters.field" v-model:mode="filters.mode"
          :fields="searchFields" :width="370" aria-prefix="Temu在线商品" @search="applyFilters" />
      </div>
    </form>

    <div class="product-toolbar">
      <ElButton v-if="isSemiSku" type="primary" :disabled="!selectedKeys.length" @click="openBatch">批量配对</ElButton>
      <span v-prototype="productAnnotation.sync">
        <ElButton :type="isSemiSku ? 'default' : 'primary'" :icon="Refresh" @click="openSync">同步商品</ElButton>
      </span>
      <span v-if="isSemiSku && selectedKeys.length" class="selection-summary">
        已选 {{ selectedKeys.length }} 个货品 SKU
        <ElButton link type="primary" @click="selectedKeys = []">清空</ElButton>
      </span>
      <div v-if="visibleSync" class="sync-summary">
        <p role="status">
          {{ shopName(visibleSync.shopId) }} · {{ scopeLabel(visibleSync.shopId, visibleSync.scope) }} {{ syncStatusLabels[visibleSync.status] }}
          <span>新增 {{ visibleSync.added }}、更新 {{ visibleSync.updated }}、无变化 {{ visibleSync.unchanged }} 个 SKU</span>
          <time :datetime="visibleSync.syncedAt">{{ 格式化北京时间(visibleSync.syncedAt) }}</time>
          <span v-if="visibleSync.status !== 'completed'">
            上次完整同步 <time v-if="visibleSync.lastCompleteAt" :datetime="visibleSync.lastCompleteAt">{{ 格式化北京时间(visibleSync.lastCompleteAt) }}</time>
            <template v-else>暂无</template>
          </span>
        </p>
        <details v-if="visibleSync.rejected.length">
          <summary>查看待核对记录（{{ visibleSync.rejected.length }} 条）</summary>
          <ul>
            <li v-for="(reason, index) in visibleSync.rejected" :key="index">{{ reason }}</li>
          </ul>
        </details>
      </div>
      <p v-if="view === 'SEMI'" class="result-summary" role="status">
        {{ groups.length }} 个 SPU<span aria-hidden="true"> · </span>{{ resultSkcs }} 个 SKC<span aria-hidden="true"> · </span>{{ results.length }} 个 SKU
      </p>
    </div>

    <div v-prototype="productAnnotation.list" class="product-table">
      <SemiSkuList v-if="isSemiSku" :rows="visibleRows" v-model:selected="selectedKeys" :shop-names="shopNames"
        :local-names="localNames" :has-products="viewRows.length > 0"
        @details="openSkuDetails" @inventory="openStock" @pair="openPairing" @remove="openPairing($event, 'remove')" />
      <ElTable v-else-if="isGrouped" key="semi-grouped" :data="groupRows" row-key="key" height="100%" aria-label="跨境半托管 SPU 分组">
        <ElTableColumn label="商品 / SPU ID" min-width="232">
          <template #default="{ row }">
            <div class="cell-stack">
              <ElButton link type="primary" class="product-link" :title="row.title" @click="openDetails(row.key)">{{ row.title }}</ElButton>
              <span class="cell-muted product-id" :title="'SPU ID ' + row.spuId">{{ row.spuId }}</span>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="店铺" min-width="148" show-overflow-tooltip>
          <template #default="{ row }">{{ shopName(row.shopId) }}</template>
        </ElTableColumn>
        <ElTableColumn prop="siteNames" label="整款绑定站点" min-width="122" show-overflow-tooltip>
          <template #default="{ row }">{{ row.siteNames || '—' }}</template>
        </ElTableColumn>
        <ElTableColumn label="商品规格" min-width="154">
          <template #default="{ row }">
            <div class="cell-stack">
              <span>{{ row.allSkcCount }} 个 SKC · {{ row.allSkuCount }} 个 SKU</span>
              <span v-if="row.skuCount < row.allSkuCount" class="cell-muted">匹配 {{ row.skcs.length }} 个 SKC · {{ row.skuCount }} 个 SKU</span>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="SKU 配对进度" min-width="142">
          <template #default="{ row }">
            <div class="pair-progress">
              <span>{{ row.allPairedCount }} / {{ row.allSkuCount }} 已配对</span>
              <span class="progress-track" aria-hidden="true">
                <span :style="{ width: (row.allPairedCount / row.allSkuCount * 100) + '%' }"></span>
              </span>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="最近同步时间" width="146">
          <template #default="{ row }">
            <time class="clock-value" :datetime="row.syncedAt" :title="格式化北京时间(row.syncedAt) + ' 北京时间'">{{ 格式化北京时间(row.syncedAt) }}</time>
          </template>
        </ElTableColumn>
        <ElTableColumn label="操作" width="96">
          <template #default="{ row }">
            <ElButton link type="primary" :aria-label="'查看规格 ' + row.title" @click="openDetails(row.key)">查看规格</ElButton>
          </template>
        </ElTableColumn>
        <template #empty>
          <ElEmpty :image-size="76" :description="viewRows.length ? '没有符合条件的在线商品' : '暂无在线商品，请先同步商品'" />
        </template>
      </ElTable>
      <ElTable v-else key="local" class="local-product-table" :data="visibleRows" row-key="key" height="100%" aria-label="本土半托管销售 SKU 列表">
        <ElTableColumn label="商品信息" min-width="165">
          <template #default="{ row }">
            <div class="local-goods">
              <ProductThumbnail :row="row as ProductRow" />
              <div class="cell-stack">
                <strong class="cell-primary" :title="row.title">{{ row.title }}</strong>
                <span v-if="row.specification" class="cell-muted" :title="row.specification">{{ row.specification }}</span>
              </div>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="销售 SKU" min-width="182">
          <template #default="{ row }">
            <div v-for="id in localIdentifiers.sku" :key="id.field" class="local-id" :title="row[id.field] || '—'">
              <span>{{ id.label }}</span><NumberCopy :value="row[id.field]" :label="id.label" />
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="平台商品" min-width="170">
          <template #default="{ row }">
            <div v-for="id in localIdentifiers.goods" :key="id.field" class="local-id local-goods-id" :title="row[id.field] || '—'">
              <span>{{ id.label }}</span><NumberCopy :value="row[id.field]" :label="id.label" />
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="店铺 / 销售站点" min-width="121">
          <template #default="{ row }">
            <div class="cell-stack">
              <strong class="local-shop" :title="shopName(row.shopId)">{{ shopName(row.shopId) }}</strong>
              <span>{{ salesSiteLabel(row as ProductRow) }}</span>
              <span class="product-state" :title="row.status" :class="{ active: row.status.toUpperCase() === 'ACTIVE' }">
                {{ statusLabel(row.status) }}
              </span>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="平台库存" min-width="80">
          <template #default="{ row }">
            <span class="local-number">{{ row.stock ?? '—' }}</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="线上零售价" min-width="96">
          <template #default="{ row }">
            <span class="local-number">{{ row.retailPrice ?? '—' }}</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="本地产品配对" min-width="128">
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
        <ElTableColumn label="最近同步时间" width="135">
          <template #default="{ row }">
            <time class="clock-value" :datetime="row.syncedAt" :title="格式化北京时间(row.syncedAt) + ' 北京时间'">
              {{ 格式化北京时间(row.syncedAt) }}
            </time>
          </template>
        </ElTableColumn>
        <ElTableColumn label="操作" width="90">
          <template #default="{ row }">
            <div class="row-actions local-actions">
              <ElButton link type="primary" @click="openPairing(row.key)">{{ row.systemSku ? '更换配对' : '配对' }}</ElButton>
              <ElButton v-if="row.systemSku" link type="danger" @click="openPairing(row.key, 'remove')">解除配对</ElButton>
            </div>
          </template>
        </ElTableColumn>
        <template #empty>
          <ElEmpty :image-size="76" :description="viewRows.length ? '没有符合条件的销售 SKU' : '暂无在线商品，请先同步商品'" />
        </template>
      </ElTable>
    </div>

    <footer class="product-footer">
      <ElPagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="[20, 50, 100]"
        :total="totalRows" :layout="view === 'SEMI' ? 'sizes, prev, pager, next, jumper' : 'total, sizes, prev, pager, next, jumper'" />
    </footer>
  </section>

  <SemiProductDrawer v-model="drawerOpen" :group="drawerGroup" :initial-skc-id="drawerSkcId" :shop-name="drawerGroup ? shopName(drawerGroup.shopId) : ''"
    @pair="openPairing" @remove="openPairing($event, 'remove')" />
  <BatchPairingDialog v-model="batchOpen" :rows="batchRows" :shop-names="shopNames" @saved="afterBatch" />
  <StockEditDialog v-model="stockOpen" :row="stockTarget" :shop-name="stockTarget ? shopName(stockTarget.shopId) : ''" @saved="afterStockEdit" />

  <ElDialog v-model="syncOpen" title="同步Temu商品" width="480px" append-to-body destroy-on-close>
    <ElForm class="sync-form" label-width="76px" @submit.prevent="confirmSync">
      <ElFormItem label="店铺" required>
        <ElSelect v-model="syncShop" filterable placeholder="请选择店铺" aria-label="同步店铺" @change="chooseSyncShop">
          <ElOption v-for="shop in syncShops" :key="shop.value" v-bind="shop" />
        </ElSelect>
      </ElFormItem>
      <ElFormItem v-if="selectedShop?.category === 'half-managed' && selectedShop.type === 'local'" label="销售站点">
        <span>{{ scopeOptions[0]?.label }}</span>
      </ElFormItem>
      <ElFormItem v-else-if="scopeOptions.some(scope => scope.value !== 'STORE')" label="同步区域" required>
        <ElSelect v-model="syncScope" placeholder="请选择同步区域" aria-label="同步区域" @change="syncError = ''">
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
        <span>{{ shopName(target.shopId) }}<template v-if="target.source === 'LOCAL'"> · {{ salesSiteLabel(target) }}</template> · {{ skuIdLabel(target) }} {{ target.skuId }}<template v-if="target.merchantSku"> · SKU 货号 {{ target.merchantSku }}</template></span>
        <span v-if="target.skcId">SPU {{ target.goodsId }} · SKC {{ target.skcId }}<template v-if="target.skcCode"> · SKC 货号 {{ target.skcCode }}</template></span>
        <span v-if="target.source === 'LOCAL'">商品 ID {{ target.goodsId }}<template v-if="target.goodsCode"> · 商品货号 {{ target.goodsCode }}</template></span>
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
      <div class="pair-context">
        <strong>{{ target.title }}<template v-if="target.specification"> · {{ target.specification }}</template></strong>
        <span>{{ shopName(target.shopId) }}<template v-if="target.source === 'LOCAL'"> · {{ salesSiteLabel(target) }}</template></span>
        <span>{{ skuIdLabel(target) }} {{ target.skuId }}<template v-if="target.merchantSku"> · SKU 货号 {{ target.merchantSku }}</template></span>
        <span>当前系统 SKU {{ target.systemSku }}</span>
      </div>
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
.product-views, .product-filters, .product-toolbar, .product-footer { flex: none; }
.product-views { display: flex; align-items: stretch; gap: 22px; padding-inline: 16px; border-bottom: 1px solid #edf0f5; }
.product-views button {
  padding: 9px 2px 8px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: #526279;
  font: inherit;
  cursor: pointer;
}
.product-views button:hover, .product-views button[aria-pressed='true'] { color: var(--el-color-primary); }
.product-views button[aria-pressed='true'] { border-bottom-color: var(--el-color-primary); font-weight: 600; }
.layout-switch { display: flex; flex: none; margin-inline-start: auto; padding: 2px; gap: 2px; background: #f2f5f9; border: 1px solid #e6edf4; border-radius: 5px; }
.layout-switch button { padding: 4px 11px; border: 1px solid transparent; border-radius: 3px; background: transparent; color: #53657c; font: inherit; font-size: 12px; white-space: nowrap; cursor: pointer; }
.layout-switch button[aria-pressed='true'] { border-color: #dae9fb; background: #fff; color: #236ab1; font-weight: 600; }
.product-filters, .product-toolbar, .filter-actions, .filter-buttons, .row-actions { display: flex; align-items: center; gap: 8px; }
.product-filters { flex-wrap: wrap; padding: 11px 16px 10px; }
.filter-actions { flex: 1 1 auto; flex-wrap: wrap; min-width: 0; }
.product-filters .quick-name { width: 181px; }
.product-filters .quick-id { width: 103px; }
.product-filters .local-sku-filter { width: 124px; }
.product-filters :deep(.el-input__inner) { font-size: 12px; }
.product-filters .filter-buttons .el-button.is-text { padding: 0 6px; }
.advanced-search { display: flex; flex-basis: 100%; }
.product-toolbar { flex-wrap: wrap; gap: 8px 16px; padding: 0 16px 12px; }
.selection-summary { color: #51657c; white-space: nowrap; font-size: 12px; }
.selection-summary .el-button { margin-left: 5px; }
.product-toolbar .el-button, .filter-buttons .el-button, .row-actions .el-button { margin: 0; font-size: 12px; }
.sync-summary { min-width: 0; margin: 0; color: #51657c; font-size: 12px; }
.sync-summary p { margin: 0; }
.sync-summary span { margin-left: 8px; }
.sync-summary time { margin-left: 8px; color: #657386; white-space: nowrap; font-variant-numeric: tabular-nums; }
.sync-summary span time { margin-left: 0; }
.sync-summary details { margin-top: 4px; }
.sync-summary summary { cursor: pointer; color: #236ab1; }
.sync-summary ul { margin: 4px 0 0; padding-left: 20px; }
.result-summary { margin: 0 0 0 auto; color: #51657c; white-space: nowrap; font-size: 12px; }
.result-summary span { margin: 0 3px; color: #8794a4; }
.product-table { flex: 1; min-width: 0; min-height: 0; padding: 0 15px; }
.product-table :deep(.el-table) { font-size: 12px; color: #44536a; }
.product-table :deep(th.el-table__cell) { background: #f5f7fa; color: var(--yy-text-heading); }
.product-table :deep(td.el-table__cell) { padding: 9px 0; }
.product-table :deep(.semi-table td.el-table__cell) { padding: 7px 0; }
.local-product-table :deep(.cell) { padding: 0 9px; }
.local-goods { display: flex; align-items: center; gap: 8px; }
.local-goods .cell-stack > * { white-space: normal; overflow-wrap: anywhere; }
.local-id { display: grid; grid-template-columns: 67px minmax(0, 1fr); align-items: start; line-height: 18px; font-variant-numeric: tabular-nums; }
.local-goods-id { grid-template-columns: 49px minmax(0, 1fr); }
.local-id > span:first-child { color: #5e6f86; white-space: nowrap; }
.local-id :deep(.number-copy) { align-items: start; gap: 2px; }
.local-id :deep(.number-copy-button) { width: 17px; height: 18px; padding: 1px; font-size: 12px; }
.local-shop { color: var(--yy-text-heading); }
.local-number { font-variant-numeric: tabular-nums; white-space: nowrap; }
.local-actions { display: grid; justify-items: start; gap: 0; }
.local-actions .el-button { padding: 0; height: 20px; }
.product-table :deep(th .cell) { white-space: nowrap; }
.cell-stack { display: grid; min-width: 0; gap: 2px; line-height: 18px; }
.cell-stack > * { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cell-primary { font-size: 13px; font-weight: 600; color: var(--yy-text-heading); }
.cell-muted { color: #657386; }
.product-link.el-button { display: block; justify-self: start; max-width: 100%; height: auto; padding: 0; font-size: 13px; font-weight: 600; line-height: 18px; }
.product-link :deep(span) { display: block; overflow: hidden; text-overflow: ellipsis; }
.product-id { font-variant-numeric: tabular-nums; }
.pair-progress { display: grid; max-width: 118px; gap: 5px; font-variant-numeric: tabular-nums; }
.progress-track { height: 4px; overflow: hidden; border-radius: 2px; background: #e8edf3; }
.progress-track > span { display: block; height: 100%; border-radius: inherit; background: #349366; }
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
</style>
