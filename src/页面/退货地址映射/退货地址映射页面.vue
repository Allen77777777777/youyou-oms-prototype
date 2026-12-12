<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ElButton, ElDialog, ElForm, ElFormItem, ElInput, ElMessage, ElSwitch, ElTable, ElTableColumn,
} from 'element-plus'
import { Plus } from '@element-plus/icons-vue'
import MultiFilter from '@/组件/筛选/多选筛选.vue'
import { 命中多选 } from '@/组件/筛选/筛选工具'
import type { 原型标注 } from '@/类型/标注'
import { returnShops } from '../eBay退换货申请/数据'
import { activeAfterSaleActor, canViewAfterSale } from '../售后单管理/权限'
import {
  emptyReturnAddressMapping, formatReturnWarehouseAddress, returnAddressMappings, returnMappingSiteId, returnMappingSites,
  returnWarehouseTargets, saveReturnAddressMapping, type ReturnAddressMapping, type ReturnAddressMappingDraft,
} from './模型'

const route = useRoute()
const router = useRouter()
const availableShops = computed(() => returnShops.filter(shop => canViewAfterSale({ shopId: shop.value })))
const emptyFilters = () => ({ shops: [] as string[], sites: [] as string[], keyword: '', states: [] as string[] })
const filters = ref(emptyFilters())
const appliedFilters = ref(emptyFilters())
const siteOptions = [...returnMappingSites]
const stateOptions = [{ value: 'enabled', label: '启用' }, { value: 'disabled', label: '停用' }]
const editing = ref<Pick<ReturnAddressMapping, 'id' | 'version'>>()
const draft = ref<ReturnAddressMappingDraft>(emptyReturnAddressMapping())
const editorOpen = ref(false)
const error = ref('')

function scopeFromQuery() {
  const { shopId, site } = route.query
  filters.value.shops = typeof shopId === 'string' && availableShops.value.some(shop => shop.value === shopId) ? [shopId] : []
  const requestedSite = typeof site === 'string' ? returnMappingSiteId(site) : ''
  filters.value.sites = returnMappingSites.some(item => item.value === requestedSite) ? [requestedSite] : []
  applyFilters()
}

watch(() => [route.query.shopId, route.query.site], scopeFromQuery, { immediate: true })
watch(availableShops, shops => {
  const available = new Set(shops.map(shop => shop.value))
  filters.value.shops = filters.value.shops.filter(shop => available.has(shop))
  appliedFilters.value.shops = appliedFilters.value.shops.filter(shop => available.has(shop))
  if (editorOpen.value && draft.value.shopId && !shops.some(shop => shop.value === draft.value.shopId)) editorOpen.value = false
})

const targets = computed(() => new Map(returnWarehouseTargets.value.map(target => [target.key, target])))
const targetOptions = computed(() => returnWarehouseTargets.value.map(target => ({
  value: target.key, label: `${target.provider} / ${target.account} / ${target.warehouse}`,
})))
const knownShops = new Map(returnShops.map(shop => [shop.value, shop.label]))
const siteNames = new Map<string, string>(returnMappingSites.map(site => [site.value, site.label]))
const selectedTarget = computed(() => targets.value.get(draft.value.targetKey))
const filteredMappings = computed(() => {
  const { shops, sites, keyword, states } = appliedFilters.value
  const query = keyword.trim().toLowerCase()
  return returnAddressMappings.value.filter(row => {
    if (!canViewAfterSale(row) || !命中多选(shops, row.shopId) || !命中多选(sites, row.site) || !命中多选(states, row.enabled ? 'enabled' : 'disabled')) return false
    const target = targets.value.get(row.targetKey)
    return !query || [row.alias, row.address.addressId, formatReturnWarehouseAddress(row.address), target?.provider, target?.account, target?.warehouse, target?.warehouseCode]
      .some(value => value?.toLowerCase().includes(query))
  })
})

const allowedBack = new Set(['oms-ebay-returns', 'oms-ebay-return-detail', 'oms-ebay-after-sale-orders'])
const returnPath = computed(() => {
  const back = route.query.back
  if (typeof back !== 'string' || !back.startsWith('/oms/ebay-service/') || back.includes('\\')) return ''
  const resolved = router.resolve(back)
  return typeof resolved.name === 'string' && allowedBack.has(resolved.name) ? resolved.fullPath : ''
})

function applyFilters() {
  const { shops, sites, keyword, states } = filters.value
  appliedFilters.value = { shops: [...shops], sites: [...sites], keyword, states: [...states] }
}

function resetFilters() { filters.value = emptyFilters(); applyFilters() }

function showEditor(row?: ReturnAddressMapping) {
  if (row && !canViewAfterSale(row)) return
  editing.value = row ? { id: row.id, version: row.version } : undefined
  const { shops, sites } = appliedFilters.value
  draft.value = row ? { alias: row.alias, address: { ...row.address }, shopId: row.shopId, site: row.site, targetKey: row.targetKey, enabled: row.enabled } : emptyReturnAddressMapping(shops.length === 1 ? shops[0] : '', sites.length === 1 ? sites[0] : '')
  error.value = ''
  editorOpen.value = true
}

function save() {
  const candidate = draft.value
  if (candidate.shopId && !availableShops.value.some(shop => shop.value === candidate.shopId)) {
    error.value = '当前人员没有该店铺的配置权限'
    return
  }
  const outcome = saveReturnAddressMapping(candidate, activeAfterSaleActor.value, editing.value)
  if (!outcome.ok) {
    error.value = outcome.error
    return
  }
  editorOpen.value = false
  ElMessage.success('已保存退货地址映射')
}

function changeEnabled(row: ReturnAddressMapping, enabled: boolean) {
  const actor = activeAfterSaleActor.value
  if (!canViewAfterSale(row, actor) || row.enabled === enabled) return
  const outcome = saveReturnAddressMapping({ ...row, enabled }, actor, row)
  if (!outcome.ok) ElMessage.error(outcome.error)
  else ElMessage.success(enabled ? '已启用退货地址映射' : '已停用退货地址映射')
}

const dateFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium' })
const annotationBase = {
  路由: '/oms/ebay-service/return-address-mappings', 版本: '0.1 / 2026-12-11', 状态: '待评审', 事实等级: '合理假设',
  prd引用: ['PRD/海外仓退货登记功能PRD.md#3-退货地址映射'],
} as const
const listAnnotation: 原型标注 = {
  ...annotationBase, prd引用: [...annotationBase.prd引用], id: 'oms.return-address-mappings.list', 锚点: 'oms.return-address-mappings.list',
  标题: '退货地址映射', 分类: '页面', 说明: '按店铺和 eBay 站点核对本次实际寄回地址。仅有卖家默认地址时不推送。映射修改后，未发包裹须复验，已发记录保留原仓且不再创建。',
  交互规则: ['店铺、站点、启停及关键词点击查询后应用。筛选下方左侧可新增映射，列表状态开关校验成功后即时保存。由办理页进入时预填授权范围内的店铺、站点，并可返回原办理。'],
  数据来源: ['现有物流渠道中的演示服务商、授权账号与仓点。仓方代码、地址及店铺均为本地虚构资料。'],
}
const editorAnnotation: 原型标注 = {
  ...annotationBase, prd引用: [...annotationBase.prd引用], id: 'oms.return-address-mappings.edit', 锚点: 'oms.return-address-mappings.edit',
  标题: '维护退货地址映射', 分类: '交互', 说明: '用当前退货地址确定唯一服务商、仓账号与仓点。',
  交互规则: ['同店同站的同地址不得启用多条配置。保留收件识别名称、套间号、街道以及客户识别码。配置保存后影响后续匹配。'],
  权限与审计: ['原型按既有售后店铺范围读写，保存当前身份、时间和版本。正式配置权限和持久审计待接入。'],
}
</script>

<template>
  <section v-prototype="listAnnotation" class="return-mapping-page" aria-label="退货地址映射">
    <div class="toolbar">
      <div v-if="returnPath" class="back-action"><ElButton link type="primary" @click="router.push(returnPath)">返回原办理页面</ElButton></div>
      <MultiFilter v-model="filters.shops" :options="availableShops" placeholder="店铺" :width="166" />
      <MultiFilter v-model="filters.sites" :options="siteOptions" placeholder="站点" :width="110" />
      <MultiFilter v-model="filters.states" :options="stateOptions" placeholder="状态" :width="110" />
      <ElInput v-model="filters.keyword" clearable placeholder="搜索地址、仓库或账号" aria-label="搜索地址、仓库或账号" class="filter-keyword" @keyup.enter="applyFilters" />
      <ElButton type="primary" @click="applyFilters">查询</ElButton>
      <ElButton @click="resetFilters">重置</ElButton>
    </div>
    <div class="mapping-actions">
      <ElButton type="primary" :icon="Plus" :disabled="!availableShops.length" @click="showEditor()">新增映射</ElButton>
    </div>

    <ElTable :data="filteredMappings" row-key="id" border class="mapping-table" aria-label="退货地址映射列表" empty-text="暂无符合条件的退货地址映射">
      <ElTableColumn label="地址别名 / eBay 地址 ID" min-width="190">
        <template #default="{ row }"><div class="table-title">{{ row.alias }}</div><div v-if="row.address.addressId" class="muted">{{ row.address.addressId }}</div></template>
      </ElTableColumn>
      <ElTableColumn label="店铺 / 站点" min-width="145">
        <template #default="{ row }"><div>{{ knownShops.get(row.shopId) ?? row.shopId }}</div><div class="muted">{{ siteNames.get(row.site) ?? row.site }}</div></template>
      </ElTableColumn>
      <ElTableColumn label="退货地址" min-width="245">
        <template #default="{ row }">{{ formatReturnWarehouseAddress(row.address) }}</template>
      </ElTableColumn>
      <ElTableColumn label="退货仓库 / 账号" min-width="205">
        <template #default="{ row }">
          <template v-if="targets.has(row.targetKey)">
            <div>{{ targets.get(row.targetKey)?.provider }} · {{ targets.get(row.targetKey)?.warehouse }}</div>
            <div class="muted">{{ targets.get(row.targetKey)?.account }} · {{ targets.get(row.targetKey)?.warehouseCode }}</div>
          </template>
          <span v-else>仓库资料待核对</span>
        </template>
      </ElTableColumn>
      <ElTableColumn label="状态" width="94">
        <template #default="{ row }">
          <ElSwitch :model-value="row.enabled" inline-prompt active-text="启用" inactive-text="停用" :width="54"
            :aria-label="`${row.alias}启用状态`" @update:model-value="changeEnabled(row as ReturnAddressMapping, $event === true)" />
        </template>
      </ElTableColumn>
      <ElTableColumn label="更新信息" min-width="166">
        <template #default="{ row }"><div>{{ dateFormatter.format(new Date(row.updatedAt)) }}</div><div class="muted">{{ row.updatedBy }}</div></template>
      </ElTableColumn>
      <ElTableColumn label="操作" width="76" fixed="right">
        <template #default="{ row }"><ElButton type="primary" link :aria-label="`编辑 ${row.alias}`" @click="showEditor(row as ReturnAddressMapping)">编辑</ElButton></template>
      </ElTableColumn>
    </ElTable>

    <ElDialog v-model="editorOpen" :title="editing ? '编辑退货地址映射' : '新增退货地址映射'" width="min(720px, calc(100vw - 32px))" append-to-body :close-on-click-modal="false">
      <ElForm v-prototype="editorAnnotation" class="mapping-editor" label-position="top" @submit.prevent="save">
        <div class="fields two-cols">
          <ElFormItem label="店铺" required>
            <select v-model="draft.shopId" class="mapping-select" aria-label="店铺">
              <option value="" disabled>选择店铺</option>
              <option v-for="shop in availableShops" :key="shop.value" :value="shop.value">{{ shop.label }}</option>
            </select>
          </ElFormItem>
          <ElFormItem label="eBay 站点" required>
            <select v-model="draft.site" class="mapping-select" aria-label="eBay 站点">
              <option value="" disabled>选择站点</option>
              <option v-for="site in siteOptions" :key="site.value" :value="site.value">{{ site.label }}</option>
            </select>
          </ElFormItem>
          <ElFormItem label="地址别名" required><ElInput v-model="draft.alias" maxlength="100" placeholder="便于辨识的名称" /></ElFormItem>
          <ElFormItem label="eBay 地址 ID"><ElInput v-model="draft.address.addressId" maxlength="128" placeholder="有稳定地址 ID 时填写" /></ElFormItem>
          <ElFormItem label="收件人或仓库识别名称" class="full-width"><ElInput v-model="draft.address.name" maxlength="180" /></ElFormItem>
          <ElFormItem label="街道和门牌号" required><ElInput v-model="draft.address.addressLine1" maxlength="180" /></ElFormItem>
          <ElFormItem label="套间号或客户识别码"><ElInput v-model="draft.address.addressLine2" maxlength="180" /></ElFormItem>
        </div>
        <div class="fields address-cols">
          <ElFormItem label="城市" required><ElInput v-model="draft.address.city" maxlength="100" /></ElFormItem>
          <ElFormItem label="州／省"><ElInput v-model="draft.address.stateOrProvince" maxlength="100" /></ElFormItem>
          <ElFormItem label="邮编" required><ElInput v-model="draft.address.postalCode" maxlength="32" /></ElFormItem>
          <ElFormItem label="国家／地区代码" required><ElInput v-model="draft.address.country" maxlength="2" placeholder="US" /></ElFormItem>
        </div>
        <div class="fields target-cols">
          <ElFormItem label="目标退货仓库" required>
            <select v-model="draft.targetKey" class="mapping-select" aria-label="目标退货仓库">
              <option value="" disabled>选择服务商、仓库账号和仓点</option>
              <option v-for="target in targetOptions" :key="target.value" :value="target.value">{{ target.label }}</option>
            </select>
          </ElFormItem>
          <ElFormItem label="仓库代码"><ElInput :model-value="selectedTarget?.warehouseCode ?? ''" readonly /></ElFormItem>
        </div>
        <ElFormItem label="启用映射" class="switch-row"><ElSwitch v-model="draft.enabled" /></ElFormItem>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
      </ElForm>
      <template #footer>
        <ElButton @click="editorOpen = false">取消</ElButton>
        <ElButton type="primary" @click="save">保存</ElButton>
      </template>
    </ElDialog>
  </section>
</template>

<style scoped>
.return-mapping-page { box-sizing: border-box; height: 100%; min-height: 360px; min-width: 0; padding: 14px 16px; background: #fff; }
.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 0 0 10px; }
.back-action { flex-basis: 100%; }
.filter-keyword { width: 220px; }
.mapping-actions { display: flex; margin-bottom: 10px; }
.mapping-table { width: 100%; }
.mapping-table :deep(th) { background: #f7f8fa; color: var(--yy-text-heading); }
.table-title { font-weight: 600; }
.muted { color: #697483; font-size: 12px; }
.fields { display: grid; gap: 0 12px; }
.two-cols { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.address-cols { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.target-cols { grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); }
.full-width { grid-column: 1 / -1; }
.mapping-editor :deep(.el-form-item) { margin-bottom: 12px; }
.mapping-editor :deep(.el-form-item__label) { margin-bottom: 4px; }
.mapping-select { width: 100%; height: 32px; padding: 0 10px; border: 1px solid var(--el-border-color); border-radius: var(--el-border-radius-base); background: var(--el-fill-color-blank); color: var(--el-text-color-regular); font: inherit; }
.mapping-select:focus { outline: 1px solid var(--el-color-primary); outline-offset: -1px; }
.mapping-editor .switch-row { margin-bottom: 0; }
.error { color: #b64437; margin: 0; font-size: 13px; }
@media (max-width: 650px) { .address-cols { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
