<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { CircleCheck, Plus, QuestionFilled } from '@element-plus/icons-vue'
import {
  ElButton, ElDialog, ElDrawer, ElEmpty, ElForm, ElFormItem, ElIcon, ElInput, ElMessage,
  ElOption, ElPagination, ElRadioButton, ElRadioGroup, ElSelect, ElTable, ElTableColumn, ElTag,
} from 'element-plus'

import FieldSearch from '@/组件/筛选/字段搜索.vue'
import MultiFilter from '@/组件/筛选/多选筛选.vue'
import DateRange from '@/组件/筛选/时间范围.vue'
import { 校验字段搜索, 命中字段搜索, type 搜索字段, type 搜索模式 } from '@/组件/筛选/筛选工具'
import { 格式化北京时间 } from '@/页面/订单处理/时间展示工具'
import { temuAuthAnnotation } from './标注'
import {
  authorizationRegions, authStatusLabels, authorizedStores, categoryLabels, currencyLabels, getAuthorizationStatus, getCredentialLabel,
  getLocalDemoCodes, getProductInventoryStatus, getRegionStatus, getSalesSite,
  previewOrderAuthorization, productInventoryStatusLabels, productInventoryTokenLabel, regionLabels, salesSites,
  saveAuthorization, setStoreEnabled, storeNameMaxLength, storeTypeLabels, updateStoreName,
  type AuthorizationCategory, type AuthorizationInput, type AuthorizationPeriod, type AuthorizedStore, type AuthStatus,
  type Currency, type Region, type SalesSiteCode, type StoreType,
} from './授权模型'

const toOptions = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }))
const authorizationOptions = toOptions(authStatusLabels)
const storeStatusOptions = [{ value: 'enabled', label: '已启用' }, { value: 'disabled', label: '已停用' }]
const regionOptions = authorizationRegions.map(value => ({ value, label: value }))
const siteOptions = [
  ...salesSites.map(site => ({ value: site.code, label: localSiteLabel(site.code) })),
  { value: 'pending', label: '站点待核验' },
]
const typeOptions = toOptions(storeTypeLabels)
const categoryOptions = toOptions(categoryLabels)
const currencyOptions = toOptions(currencyLabels)
const fields: 搜索字段[] = [
  { value: 'name', label: '店铺名称', kind: 'text' },
  { value: 'id', label: '店铺 ID', kind: 'identifier' },
]

function defaultFilters() {
  return {
    query: '', field: 'name', mode: 'contains' as 搜索模式, categories: [] as string[], types: [] as string[],
    regions: [] as string[], sites: [] as string[], authorization: [] as string[], storeStatus: [] as string[],
    date: null as string[] | null,
  }
}

const filters = reactive(defaultFilters())
const applied = ref(defaultFilters())
const page = ref(1)
const pageSize = ref(20)

function search() {
  const kind = filters.field === 'id' ? 'identifier' : 'text'
  const error = 校验字段搜索(filters.query, filters.mode, kind)
  if (error) return void ElMessage.warning(error)
  applied.value = { ...filters }
  page.value = 1
}

function reset() {
  Object.assign(filters, defaultFilters())
  search()
}

interface AuthorizationEntry extends AuthorizationPeriod {
  key: string
  region?: Region
  salesSite?: SalesSiteCode
}

function authorizationEntries(store: AuthorizedStore): AuthorizationEntry[] {
  if (store.category === 'full-managed') return [{ ...store.authorization, key: 'shop' }]
  return store.regions.map((entry, index) => ({
    ...entry,
    key: entry.orderSourceId ?? `legacy-${entry.region}-${index}`,
    salesSite: store.type === 'local' ? store.salesSite : entry.salesSite,
  }))
}

function localSiteLabel(code?: string) {
  const site = getSalesSite(code)
  if (!site) return '站点待核验'
  return site.label === site.code ? site.code : `${site.label}（${site.code}）`
}

function entrySiteLabel(entry: AuthorizationEntry) {
  return entry.region ? localSiteLabel(entry.salesSite) : '—'
}

const results = computed(() => {
  const { query, field, mode, categories, types, regions, sites, authorization, storeStatus, date } = applied.value
  return authorizedStores.value.filter(store => {
    if (categories.length && !categories.includes(store.category)) return false
    if (types.length && (store.category !== 'half-managed' || !types.includes(store.type))) return false
    if (authorization.length && !authorization.includes(getAuthorizationStatus(store))) return false
    if (storeStatus.length && !storeStatus.includes(store.enabled ? 'enabled' : 'disabled')) return false
    if (!authorizationEntries(store).some(item => {
      const authorizedDate = 格式化北京时间(item.authorizedAt).slice(0, 10)
      return (!regions.length || (item.region !== undefined && regions.includes(item.region)))
        && (!sites.length || (item.region !== undefined && sites.includes(item.salesSite ?? 'pending')))
        && (!date || (authorizedDate >= date[0]! && authorizedDate <= date[1]!))
    })) return false
    return field === 'id'
      ? 命中字段搜索(store.id, query, mode, 'identifier')
      : 命中字段搜索(store.name, query, mode, 'text')
  })
})
const rows = computed(() => results.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
watch(() => results.value.length, total => {
  page.value = Math.min(page.value, Math.max(1, Math.ceil(total / pageSize.value)))
})

const statusTag: Record<AuthStatus, 'success' | 'warning' | 'danger'> = {
  authorized: 'success', expiring: 'warning', expired: 'danger', partial: 'warning',
}
const statusOf = (store: AuthorizedStore) => getAuthorizationStatus(store)
const productStateTags = { ...statusTag, missing: 'info' } as const
const productStates = computed(() => new Map(authorizedStores.value.map(store => [store.id, getProductInventoryStatus(store)])))

const helpOpen = ref(false)
const detailId = ref('')
const detail = computed(() => authorizedStores.value.find(store => store.id === detailId.value))
const detailOpen = computed({ get: () => Boolean(detail.value), set: open => { if (!open) detailId.value = '' } })
const detailProductState = computed(() => productStates.value.get(detailId.value))
const detailProductPeriod = computed(() => detail.value?.category === 'half-managed' ? detail.value.productInventoryAuthorization : undefined)

const authOpen = ref(false)
const authError = ref('')
const authPreview = ref<AuthorizedStore>()
const authCheckTime = ref(new Date())
const renewId = ref('')
const renewStore = computed(() => authorizedStores.value.find(store => store.id === renewId.value))
const draft = reactive({
  name: '', type: 'cross-border' as StoreType,
  region: 'US' as Region, currency: '' as Currency | '',
  salesSite: undefined as SalesSiteCode | undefined,
  orderToken: '', accessToken: '', productInventoryToken: '',
})
const isCrossBorder = computed(() => draft.type === 'cross-border')
const isLocal = computed(() => draft.type === 'local')
const selectedSite = computed(() => getSalesSite(draft.salesSite))
const renewingLocal = computed(() => {
  const store = renewStore.value
  return store?.category === 'half-managed' && store.type === 'local' ? store : undefined
})
const localSiteOptions = computed(() => {
  const current = renewingLocal.value
  if (!current) return salesSites
  return salesSites.filter(site => current.regions.some(item => item.region === site.gateway))
})
const tokenExample = computed(() => {
  const examples = getLocalDemoCodes(draft.salesSite, renewId.value || undefined)
  return examples.find(item => renewId.value || !authorizedStores.value.some(store => store.id === item.storeId))
})
const orderTokenLabel = computed(() => getCredentialLabel(draft.region, 'cross-border'))
const previewEntries = computed(() => authPreview.value ? authorizationEntries(authPreview.value) : [])
const reusableProductPeriod = computed(() => {
  const store = renewStore.value
  if (!isCrossBorder.value || store?.category !== 'half-managed') return undefined
  const status = getProductInventoryStatus(store, authCheckTime.value)
  if (status === 'authorized' || status === 'expiring') return store.productInventoryAuthorization
})

function openAuthorization(store?: AuthorizedStore) {
  if (store?.category === 'full-managed') return
  detailId.value = ''
  renewId.value = store?.id ?? ''
  authCheckTime.value = new Date()
  const regions = store?.regions ?? []
  Object.assign(draft, {
    name: store?.name ?? '', type: store?.type ?? 'cross-border',
    region: regions[0]?.region ?? 'US', currency: store?.currency ?? '',
    salesSite: store?.category === 'half-managed' && store.type === 'local' ? store.salesSite : undefined,
  })
  clearCredentials()
  authOpen.value = true
}

function clearPreview() {
  authPreview.value = undefined
  authError.value = ''
}

function clearRegionCredentials() {
  draft.orderToken = ''
  clearPreview()
}

function clearCredentials() {
  draft.accessToken = ''
  draft.productInventoryToken = ''
  clearRegionCredentials()
}

function updateType(value: string | number | boolean | undefined) {
  if (value !== 'local' && value !== 'cross-border') return
  draft.type = value
  draft.salesSite = undefined
  clearCredentials()
}

function getAuthorizationInput(): AuthorizationInput {
  const { name, type, region, currency, orderToken, accessToken, productInventoryToken, salesSite } = draft
  const identity = { category: 'half-managed' as const, name, currency, storeId: renewId.value || undefined }
  if (type === 'local') return { ...identity, type, salesSite, accessToken }
  return { ...identity, type, region, codes: { [region]: orderToken }, productInventoryToken }
}

function submitAuthorization() {
  if (isCrossBorder.value) {
    confirmAuthorization()
    return
  }
  const result = previewOrderAuthorization(getAuthorizationInput())
  if (!result.ok) { authError.value = result.message; return }
  clearPreview()
  authPreview.value = result.store
}

function confirmAuthorization() {
  authCheckTime.value = new Date()
  const result = saveAuthorization(getAuthorizationInput())
  if (!result.ok) {
    authError.value = result.message
    return
  }
  if (!renewId.value) reset()
  if (result.unchanged) ElMessage.info('该凭证已登记，授权记录无变化。')
  else ElMessage.success(renewId.value ? '授权已更新' : '店铺授权成功')
  authOpen.value = false
  detailId.value = result.store.id
  clearCredentials()
}

const editOpen = ref(false)
const editId = ref('')
const editName = ref('')
const editError = ref('')

function openEdit(store: AuthorizedStore) {
  editId.value = store.id
  editName.value = store.name
  editError.value = ''
  editOpen.value = true
}

function saveName() {
  const result = updateStoreName(editId.value, editName.value)
  if (!result.ok) { editError.value = result.message; return }
  editOpen.value = false
  ElMessage.success('店铺名称已保存')
}

const toggleOpen = ref(false)
const toggleTarget = ref<{ id: string; name: string; category: AuthorizationCategory; enabled: boolean }>()

function openToggle(store: AuthorizedStore) {
  toggleTarget.value = { id: store.id, name: store.name, category: store.category, enabled: !store.enabled }
  toggleOpen.value = true
}

function confirmToggle() {
  const target = toggleTarget.value
  if (!target) return
  const result = setStoreEnabled(target.id, target.enabled)
  if (!result.ok) return void ElMessage.warning(result.message)
  toggleOpen.value = false
  ElMessage.success(target.enabled ? '店铺已启用' : '店铺已停用')
}
</script>

<template>
  <section class="auth-workbench" aria-labelledby="temu-auth-title">
    <header class="auth-header">
      <h1 id="temu-auth-title">Temu店铺授权</h1>
      <ElButton link type="primary" :icon="QuestionFilled" @click="helpOpen = true">授权说明</ElButton>
    </header>

    <div class="auth-filters" v-prototype="temuAuthAnnotation.filters" aria-label="店铺授权筛选">
      <FieldSearch v-model="filters.query" v-model:field="filters.field" v-model:mode="filters.mode"
        :fields="fields" :width="340" aria-prefix="Temu店铺" @search="search" />
      <MultiFilter v-model="filters.categories" :options="categoryOptions" placeholder="托管类型" :width="90" />
      <MultiFilter v-model="filters.types" :options="typeOptions" placeholder="店铺类型" :width="90" />
      <MultiFilter v-model="filters.regions" :options="regionOptions" placeholder="区域" :width="82" />
      <MultiFilter v-model="filters.sites" :options="siteOptions" placeholder="站点" :width="90" />
      <MultiFilter v-model="filters.authorization" :options="authorizationOptions" placeholder="授权状态" :width="96" />
      <MultiFilter v-model="filters.storeStatus" :options="storeStatusOptions" placeholder="店铺状态" :width="96" />
      <div class="filter-tail">
        <DateRange v-model="filters.date" :width="205" precision="date" aria-prefix="授权时间" hint="按北京时间筛选符合条件的授权日期" />
        <div class="filter-buttons">
          <ElButton type="primary" @click="search">查询</ElButton>
          <ElButton @click="reset">重置</ElButton>
        </div>
      </div>
    </div>

    <div class="auth-toolbar">
      <span v-prototype="temuAuthAnnotation.add"><ElButton type="primary" :icon="Plus" @click="openAuthorization()">授权店铺</ElButton></span>
      <span class="time-note">授权时间与到期时间均为北京时间</span>
    </div>

    <div class="auth-table" v-prototype="temuAuthAnnotation.list">
      <ElTable :data="rows" row-key="id" height="100%" highlight-current-row>
        <ElTableColumn label="店铺名称" min-width="139" show-overflow-tooltip>
          <template #default="{ row }"><ElButton link type="primary" class="store-link" @click="detailId = row.id">{{ row.name }}</ElButton></template>
        </ElTableColumn>
        <ElTableColumn prop="id" label="Temu 店铺 ID" min-width="114" show-overflow-tooltip />
        <ElTableColumn label="托管类型" min-width="94">
          <template #default="{ row }">
            <div>{{ categoryLabels[row.category as AuthorizationCategory] }}</div>
            <div v-if="row.category === 'half-managed'" class="store-subtype">{{ storeTypeLabels[row.type as StoreType] }}</div>
            <div v-else class="store-subtype">暂不对接</div>
          </template>
        </ElTableColumn>
        <ElTableColumn prop="currency" label="店铺币种" min-width="73" />
        <ElTableColumn label="区域" min-width="78">
          <template #default="{ row }">
            <div v-for="item in authorizationEntries(row as AuthorizedStore)" :key="item.key" class="region-line">{{ item.region ?? '—' }}</div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="站点" min-width="114">
          <template #default="{ row }">
            <div v-for="item in authorizationEntries(row as AuthorizedStore)" :key="item.key" class="region-line" :title="entrySiteLabel(item)">
              <span class="site-cell">{{ entrySiteLabel(item) }}</span>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="授权状态" min-width="82">
          <template #default="{ row }">
            <div v-for="item in authorizationEntries(row as AuthorizedStore)" :key="item.key" class="region-line">
              <ElTag :type="statusTag[getRegionStatus(item.expiresAt)]" effect="light" size="small">{{ authStatusLabels[getRegionStatus(item.expiresAt)] }}</ElTag>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="授权时间" min-width="134">
          <template #default="{ row }">
            <div v-for="item in authorizationEntries(row as AuthorizedStore)" :key="item.key" class="region-line time-value">{{ 格式化北京时间(item.authorizedAt) }}</div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="到期时间" min-width="134">
          <template #default="{ row }">
            <div v-for="item in authorizationEntries(row as AuthorizedStore)" :key="item.key" class="region-line time-value" :class="getRegionStatus(item.expiresAt)">{{ 格式化北京时间(item.expiresAt) }}</div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="整店产品库存授权" min-width="122">
          <template #default="{ row }">
            <ElTag v-if="productStates.get(row.id)" :type="productStateTags[productStates.get(row.id)!]" effect="light" size="small">
              {{ productInventoryStatusLabels[productStates.get(row.id)!] }}
            </ElTag>
            <span v-else>—</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="店铺状态" min-width="74">
          <template #default="{ row }"><span class="enabled-status" :class="{ enabled: row.enabled }">{{ row.enabled ? '已启用' : '已停用' }}</span></template>
        </ElTableColumn>
        <ElTableColumn label="操作" width="154">
          <template #default="{ row }">
            <div class="row-actions" v-prototype="temuAuthAnnotation.actions">
              <ElButton v-if="row.category === 'full-managed'" link type="primary" @click="detailId = row.id">查看</ElButton>
              <template v-else>
                <ElButton link type="primary" @click="openAuthorization(row as AuthorizedStore)">更新授权</ElButton>
                <ElButton link type="primary" @click="openEdit(row as AuthorizedStore)">编辑</ElButton>
                <ElButton link :type="row.enabled ? 'danger' : 'primary'" @click="openToggle(row as AuthorizedStore)">{{ row.enabled ? '停用' : '启用' }}</ElButton>
              </template>
            </div>
          </template>
        </ElTableColumn>
        <template #empty><ElEmpty description="暂无匹配的店铺授权" :image-size="80" /></template>
      </ElTable>
    </div>

    <footer class="auth-pagination">
      <ElPagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="[20, 50, 100]"
        :total="results.length" layout="total, sizes, prev, pager, next" background @size-change="page = 1" />
    </footer>
  </section>

  <ElDialog v-model="authOpen" :title="renewId ? '更新授权' : '授权店铺'" width="min(620px, 94vw)"
    append-to-body align-center destroy-on-close :close-on-click-modal="false" @close="clearCredentials">
    <div v-prototype="temuAuthAnnotation.form" class="authorization-form">
      <ol v-if="!isCrossBorder" class="auth-steps" aria-label="授权步骤">
        <li :class="{ current: !authPreview, complete: authPreview }" :aria-current="!authPreview ? 'step' : undefined"><span>1</span>填写授权信息</li>
        <li :class="{ current: authPreview }" :aria-current="authPreview ? 'step' : undefined"><span>2</span>确认店铺</li>
      </ol>

      <ElForm v-if="!authPreview" id="temu-authorization-form" label-position="top" autocomplete="off" @submit.prevent="submitAuthorization">
        <ElFormItem label="托管类型" required>
          <ElRadioGroup model-value="half-managed" :disabled="!!renewId" aria-label="托管类型">
            <ElRadioButton label="半托管" value="half-managed" />
            <ElRadioButton label="全托管（暂不支持）" value="full-managed" disabled />
          </ElRadioGroup>
        </ElFormItem>
        <div class="form-columns shop-form-columns">
          <ElFormItem label="店铺名称" required>
            <ElInput v-model="draft.name" :maxlength="storeNameMaxLength" :disabled="!!renewId" placeholder="输入中台使用的店铺名称" aria-label="店铺名称" @input="clearPreview" />
          </ElFormItem>
          <ElFormItem label="店铺币种" required>
            <ElSelect v-model="draft.currency" :disabled="!!renewId" aria-label="店铺币种" placeholder="请选择店铺币种" @change="clearPreview">
              <ElOption v-for="item in currencyOptions" :key="item.value" :value="item.value" :label="item.label" />
            </ElSelect>
          </ElFormItem>
        </div>
        <div class="form-columns">
          <ElFormItem label="店铺类型" required>
            <ElRadioGroup :model-value="draft.type" :disabled="!!renewId" aria-label="店铺类型" @change="updateType">
              <ElRadioButton label="跨境" value="cross-border" />
              <ElRadioButton label="本土" value="local" />
            </ElRadioGroup>
          </ElFormItem>
          <ElFormItem v-if="isLocal" label="销售国家／站点" required>
            <ElSelect v-model="draft.salesSite" filterable :disabled="!!renewingLocal?.salesSite" aria-label="销售国家／站点"
              placeholder="搜索国家或站点代码" no-match-text="未找到匹配站点" @change="clearCredentials">
              <ElOption v-for="site in localSiteOptions" :key="site.code" :value="site.code" :label="localSiteLabel(site.code)" />
            </ElSelect>
            <span v-if="selectedSite" class="field-hint">API 网关 · {{ selectedSite.gateway }}</span>
            <span v-else-if="renewingLocal" class="field-hint">原授权仅记录网关，请选择该店铺的实际站点。</span>
          </ElFormItem>
          <ElFormItem v-else label="订单授权区域" required>
            <ElSelect v-model="draft.region" aria-label="订单授权区域" @change="clearRegionCredentials">
              <ElOption v-for="region in authorizationRegions" :key="region" :value="region"
                :label="region === 'GLOBAL' ? '全球其他地区（美国、欧区除外）' : regionLabels[region]" />
            </ElSelect>
          </ElFormItem>
        </div>
        <div v-if="isCrossBorder" class="credential-fields">
          <ElFormItem :label="orderTokenLabel" required class="order-token-field">
            <ElInput v-model="draft.orderToken" :aria-label="orderTokenLabel" type="password"
              autocomplete="off" :spellcheck="false" :placeholder="`请粘贴 ${orderTokenLabel}`" @input="clearPreview" />
          </ElFormItem>
          <div class="token-instructions">
            <p class="form-hint">本次填写所选区域的一份订单凭证。可在该店「更新授权」中补录其他凭证。</p>
            <ElButton link type="primary" :icon="QuestionFilled" @click="helpOpen = true">授权说明</ElButton>
          </div>
          <section v-prototype="temuAuthAnnotation.product" class="product-authorization" aria-label="产品库存授权">
            <div v-if="reusableProductPeriod" class="shared-product-authorization">
              <h3>复用本店铺的产品库存授权</h3>
              <p class="form-hint">各区域共用，到期时间为 {{ 格式化北京时间(reusableProductPeriod.expiresAt) }}（北京时间）。</p>
            </div>
            <template v-else>
              <ElFormItem :label="productInventoryTokenLabel" required>
                <ElInput v-model="draft.productInventoryToken" :aria-label="productInventoryTokenLabel" type="password"
                  aria-describedby="temu-product-token-hint" autocomplete="off" :spellcheck="false"
                  placeholder="请粘贴该店铺的产品库存 Token" @input="clearPreview" />
              </ElFormItem>
              <p id="temu-product-token-hint" class="form-hint">在 Temu 卖家中心的「授权管理（商品）」获取。同一店铺的各区域共用一个 Token。</p>
            </template>
          </section>
        </div>
        <template v-else>
          <ElFormItem label="Access Token" required class="full-token-field">
            <ElInput v-model="draft.accessToken" aria-label="Access Token" type="password" aria-describedby="temu-access-token-hint"
              autocomplete="off" :spellcheck="false" placeholder="请粘贴该店铺的 Access Token" @input="clearPreview" />
          </ElFormItem>
          <div class="token-instructions">
            <p id="temu-access-token-hint" class="form-hint">在所选国家的本土店铺后台获取授权。</p>
            <ElButton link type="primary" :icon="QuestionFilled" @click="helpOpen = true">授权说明</ElButton>
          </div>
        </template>
      </ElForm>

      <div v-else class="auth-review">
        <p class="verified-note"><ElIcon><CircleCheck /></ElIcon>凭证校验通过，请核对店铺与授权信息。</p>
        <dl class="shop-fields">
          <div><dt>店铺名称</dt><dd>{{ authPreview.name }}</dd></div>
          <div><dt>Temu 店铺名称</dt><dd>{{ authPreview.platformName }}</dd></div>
          <div><dt>Temu 店铺 ID</dt><dd>{{ authPreview.id }}</dd></div>
          <div><dt>托管类型</dt><dd>{{ categoryLabels[authPreview.category] }}</dd></div>
          <div v-if="authPreview.category === 'half-managed'"><dt>店铺类型</dt><dd>{{ storeTypeLabels[authPreview.type] }}</dd></div>
          <div><dt>店铺币种</dt><dd>{{ authPreview.currency }}</dd></div>
          <template v-for="entry in previewEntries" :key="entry.key">
            <div><dt>区域</dt><dd>{{ entry.region ?? '—' }}</dd></div>
            <div><dt>站点</dt><dd>{{ entrySiteLabel(entry) }}</dd></div>
          </template>
        </dl>
        <dl class="review-regions">
          <div v-for="item in previewEntries" :key="item.key">
            <dt>预计到期（北京时间）</dt>
            <dd class="time-value">{{ 格式化北京时间(item.expiresAt) }}</dd>
          </div>
        </dl>
      </div>
      <p v-if="authError" class="form-error" role="alert">{{ authError }}</p>
    </div>
    <template #footer>
      <ElButton @click="authOpen = false">取消</ElButton>
      <ElButton v-if="authPreview" @click="clearPreview">上一步</ElButton>
      <ElButton v-if="authPreview" type="primary" @click="confirmAuthorization">{{ renewId ? '确认更新' : '确认授权' }}</ElButton>
      <ElButton v-else type="primary" native-type="submit" form="temu-authorization-form">
        {{ isCrossBorder ? (renewId ? '确认更新' : '确认授权') : '校验授权' }}
      </ElButton>
    </template>
  </ElDialog>

  <ElDrawer v-model="detailOpen" title="授权详情" size="min(800px, 96vw)" append-to-body destroy-on-close>
    <div v-if="detail" v-prototype="temuAuthAnnotation.detail" class="auth-detail">
      <div class="detail-header">
        <h2>{{ detail.name }}</h2>
        <ElTag :type="statusTag[statusOf(detail)]" effect="light">{{ authStatusLabels[statusOf(detail)] }}</ElTag>
      </div>
      <dl class="shop-fields">
        <div><dt>Temu 店铺 ID</dt><dd>{{ detail.id }}</dd></div>
        <div><dt>Temu 店铺名称</dt><dd>{{ detail.platformName }}</dd></div>
        <div><dt>托管类型</dt><dd>{{ categoryLabels[detail.category] }}{{ detail.category === 'full-managed' ? '（暂不对接）' : '' }}</dd></div>
        <div v-if="detail.category === 'half-managed'"><dt>店铺类型</dt><dd>{{ storeTypeLabels[detail.type] }}</dd></div>
        <div><dt>店铺币种</dt><dd>{{ detail.currency }}</dd></div>
        <div><dt>店铺状态</dt><dd>{{ detail.enabled ? '已启用' : '已停用' }}</dd></div>
      </dl>
      <h3>{{ detail.category === 'full-managed' ? '整店授权记录' : detail.type === 'cross-border' ? '订单授权记录' : '店铺授权记录' }}</h3>
      <p class="time-note">北京时间</p>
      <ElTable :data="authorizationEntries(detail)" row-key="key">
        <ElTableColumn label="区域" min-width="78">
          <template #default="{ row }">{{ row.region ?? '—' }}</template>
        </ElTableColumn>
        <ElTableColumn label="站点" min-width="111" show-overflow-tooltip>
          <template #default="{ row }">{{ entrySiteLabel(row as AuthorizationEntry) }}</template>
        </ElTableColumn>
        <ElTableColumn label="授权状态" min-width="95">
          <template #default="{ row }">
            <ElTag :type="statusTag[getRegionStatus(row.expiresAt)]" effect="light" size="small">{{ authStatusLabels[getRegionStatus(row.expiresAt)] }}</ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="授权时间" min-width="149"><template #default="{ row }"><span class="time-value">{{ 格式化北京时间(row.authorizedAt) }}</span></template></ElTableColumn>
        <ElTableColumn label="到期时间" min-width="149"><template #default="{ row }"><span class="time-value">{{ 格式化北京时间(row.expiresAt) }}</span></template></ElTableColumn>
      </ElTable>
      <section v-if="detailProductState" class="product-detail" aria-label="产品库存授权">
        <div class="product-detail-heading">
          <h3>整店产品库存授权</h3>
          <ElTag :type="productStateTags[detailProductState]" effect="light" size="small">{{ productInventoryStatusLabels[detailProductState] }}</ElTag>
        </div>
        <p class="time-note">同一 Temu 店铺的各区域共用此授权。</p>
        <dl v-if="detailProductPeriod" class="review-regions">
          <div><dt>授权时间（北京时间）</dt><dd class="time-value">{{ 格式化北京时间(detailProductPeriod.authorizedAt) }}</dd></div>
          <div><dt>到期时间（北京时间）</dt><dd class="time-value">{{ 格式化北京时间(detailProductPeriod.expiresAt) }}</dd></div>
        </dl>
      </section>
    </div>
    <template #footer>
      <ElButton @click="detailOpen = false">关闭</ElButton>
      <ElButton v-if="detail?.category === 'half-managed'" type="primary" @click="openAuthorization(detail)">更新授权</ElButton>
    </template>
  </ElDrawer>

  <ElDialog v-model="editOpen" title="编辑店铺名称" width="min(440px, 94vw)" append-to-body align-center destroy-on-close>
    <ElForm label-position="top" @submit.prevent="saveName">
      <ElFormItem label="店铺名称" required>
        <ElInput v-model="editName" :maxlength="storeNameMaxLength" show-word-limit aria-label="店铺名称" @input="editError = ''" />
      </ElFormItem>
      <p v-if="editError" class="form-error" role="alert">{{ editError }}</p>
    </ElForm>
    <template #footer><ElButton @click="editOpen = false">取消</ElButton><ElButton type="primary" @click="saveName">保存</ElButton></template>
  </ElDialog>

  <ElDialog v-model="toggleOpen" :title="toggleTarget?.enabled ? '启用店铺' : '停用店铺'" width="min(440px, 94vw)" append-to-body align-center destroy-on-close>
    <div v-if="toggleTarget" v-prototype="temuAuthAnnotation.confirm" class="toggle-confirm">
      <p>确认{{ toggleTarget.enabled ? '启用' : '停用' }}「{{ toggleTarget.name }}」？</p>
      <p v-if="toggleTarget.category === 'half-managed'" class="form-hint">{{ toggleTarget.enabled ? '启用后，仍需有效的订单凭证才能接入订单。' : '停用后将暂停该店铺的订单接入，已有订单可继续查看。' }}</p>
    </div>
    <template #footer>
      <ElButton @click="toggleOpen = false">取消</ElButton>
      <ElButton :type="toggleTarget?.enabled ? 'primary' : 'danger'" @click="confirmToggle">{{ toggleTarget?.enabled ? '确认启用' : '确认停用' }}</ElButton>
    </template>
  </ElDialog>

  <ElDialog v-model="helpOpen" title="授权说明" width="min(550px, 94vw)" append-to-body align-center>
    <div class="help-content">
      <dl>
        <div><dt>半托管 · 跨境</dt><dd>每次从美国、欧区、全球其他地区（美国、欧区除外）中选择一个区域，填写该区域的一份订单发货 Token。开通多个区域的店铺可通过「更新授权」逐次补录。各区域共用整店的产品库存 Token。</dd></div>
        <div><dt>半托管 · 本土</dt><dd>选择实际销售站点，粘贴该站点店铺的 Access Token。以德国和法国为例，两者均通过 EU 网关查询，授权时分别核对各自的 Temu 店铺 ID。</dd></div>
        <div><dt>全托管</dt><dd>暂不对接，可查看已有授权资料。</dd></div>
        <div><dt>更新授权</dt><dd>同一区域可登记多份属于同一店铺的订单授权来源。原授权换发凭证时更新该条记录，重复提交同一凭证会保留原记录及其到期时间。</dd></div>
        <div><dt>本地演示</dt>
          <dd v-if="authOpen && isLocal && selectedSite">{{ localSiteLabel(selectedSite.code) }}<template v-if="tokenExample">的样例 Token 为 <code>{{ tokenExample.code }}</code>。</template><template v-else>暂无本次可用的样例 Token。</template></dd>
          <dd v-else>
            <ol v-if="!authOpen || isCrossBorder" class="help-steps" aria-label="同店欧区两份订单授权示例">
              <li>新增跨境店，选「欧区」，填写德国订单凭证 <code>DEMO-800109-DE-ORDER</code> 和商品凭证 <code>DEMO-800109-PRODUCT</code>，确认后可见 EU、德国。</li>
              <li>在同店「更新授权」中选「欧区」，填写法国订单凭证 <code>DEMO-800109-FR-ORDER</code>。保留有效商品授权，确认后可见两笔 EU 记录，分别对应德国、法国。</li>
            </ol>
            <p v-if="!authOpen || isLocal" class="local-demo-note">新增德国本土店可用 <code>DEMO-800106-DE</code>，新增法国本土店可用 <code>DEMO-800107-FR</code>。</p>
          </dd>
        </div>
      </dl>
    </div>
    <template #footer><ElButton @click="helpOpen = false">关闭</ElButton></template>
  </ElDialog>
</template>

<style scoped>
.auth-workbench {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  min-height: 0;
  background: #fff;
  border: 1px solid #e5eaf1;
  border-radius: 4px;
  color: #455469;
  font-size: 13px;
}
.auth-header, .auth-filters, .auth-toolbar, .auth-pagination { flex: none; }
.auth-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid #edf0f5;
}
.auth-header h1 { margin: 0; color: var(--yy-text-heading); font-size: 16px; font-weight: 600; }
.auth-filters { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 14px 16px 12px; }
.filter-buttons, .filter-tail { display: flex; align-items: center; gap: 8px; }
.filter-tail { flex-wrap: wrap; max-width: 100%; }
.filter-buttons .el-button, .auth-toolbar .el-button, .row-actions .el-button { margin: 0; font-size: 12px; }
.auth-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0 16px 12px; }
.time-note { color: #657386; font-size: 12px; }
.auth-table { flex: 1; min-height: 0; min-width: 0; padding: 0 15px; }
.auth-table :deep(.el-table), .auth-detail :deep(.el-table) { color: #455469; font-size: 12px; }
.auth-table :deep(.el-table th), .auth-detail :deep(.el-table th) { background: #f5f7fa; color: var(--yy-text-heading); }
.auth-table :deep(.el-table__cell) { padding: 9px 0; }
.auth-table :deep(.el-table th .cell), .row-actions, .time-value { white-space: nowrap; }
.region-line { display: flex; align-items: center; min-height: 27px; }
.site-cell { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.store-link { display: inline-block; max-width: 100%; overflow: hidden; font-size: 12px; text-overflow: ellipsis; vertical-align: middle; }
.store-link :deep(span) { display: inline; }
.store-subtype { color: #657386; font-size: 12px; line-height: 1.35; }
.time-value { font-variant-numeric: tabular-nums; }
.time-value.expiring { color: #996213; }
.time-value.expired { color: #b54343; }
.enabled-status { display: inline-flex; align-items: center; white-space: nowrap; gap: 6px; color: #657386; }
.enabled-status::before { width: 6px; height: 6px; border-radius: 50%; background: #8a96a5; content: ''; }
.enabled-status.enabled::before { background: #4a9e60; }
.row-actions { display: flex; align-items: center; gap: 9px; }
.auth-pagination { display: flex; justify-content: flex-end; padding: 11px 16px; border-top: 1px solid #edf0f5; }
.auth-steps {
  display: grid;
  grid-template-columns: 1fr 1fr;
  margin: 0 0 20px;
  padding: 10px 12px;
  border: 1px solid #e4eaf2;
  border-radius: 4px;
  background: #f7f9fc;
  list-style: none;
}
.auth-steps li { display: flex; align-items: center; gap: 8px; color: #657386; font-size: 13px; }
.auth-steps li.current { color: var(--yy-text-heading); font-weight: 600; }
.auth-steps li span { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; background: #e5ebf3; font-size: 12px; }
.auth-steps .current span { background: var(--el-color-primary); color: #fff; }
.auth-steps .complete span { background: #e5f4ed; color: #34855e; }
.form-columns { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.shop-form-columns { grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); }
.authorization-form :deep(.el-form-item__label) { color: var(--yy-text-heading); }
.authorization-form :deep(.el-select) { width: 100%; }
.order-token-field { margin-bottom: 8px; }
.full-token-field { margin-bottom: 8px; }
.form-hint, .form-error { margin: 8px 0 0; font-size: 12px; line-height: 1.6; }
.form-hint { color: #657386; }
.field-hint { display: block; margin-top: 4px; color: #657386; font-size: 12px; line-height: 1.5; }
.token-instructions { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 4px 12px; }
.token-instructions .form-hint { margin-top: 0; }
.form-error { color: #b54343; }
.verified-note { display: flex; align-items: center; gap: 7px; margin: 0 0 14px; color: #31744d; }
.shop-fields, .review-regions { margin: 0; }
.shop-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 18px; padding: 14px; border: 1px solid #e5eaf1; border-radius: 4px; }
.shop-fields div { min-width: 0; }
.shop-fields dt, .review-regions dt { margin-bottom: 4px; color: #657386; font-size: 12px; }
.shop-fields dd, .review-regions dd { margin: 0; color: var(--yy-text-heading); overflow-wrap: anywhere; }
.review-regions { display: flex; flex-wrap: wrap; gap: 12px 22px; margin-top: 14px; }
.product-authorization { margin-top: 14px; border-top: 1px solid #e5eaf1; padding-top: 12px; }
.product-authorization :deep(.el-form-item) { margin-bottom: 0; }
.shared-product-authorization { padding: 11px 13px; background: #f5f8fc; border: 1px solid #e4eaf2; border-radius: 4px; }
.shared-product-authorization h3 { margin: 0; color: var(--yy-text-heading); font-size: 13px; font-weight: 600; }
.shared-product-authorization .form-hint { margin-top: 4px; }
.detail-header { display: flex; align-items: center; gap: 10px; margin: 0 0 14px; }
.detail-header h2 { margin: 0; color: var(--yy-text-heading); font-size: 16px; overflow-wrap: anywhere; }
.auth-detail h3 { margin: 22px 0 3px; color: var(--yy-text-heading); font-size: 14px; }
.auth-detail .time-note { margin: 0 0 9px; }
.product-detail-heading { display: flex; align-items: center; gap: 8px; margin: 20px 0 5px; }
.product-detail-heading h3 { margin: 0; }
.product-detail .review-regions { margin-top: 4px; }
.toggle-confirm p { overflow-wrap: anywhere; }
.toggle-confirm p:first-child, .help-content p { margin-top: 0; }
.help-content dl { display: grid; gap: 12px; margin: 0; }
.help-content dt { margin-bottom: 4px; color: var(--yy-text-heading); font-weight: 600; }
.help-content dd { margin: 0; line-height: 1.6; }
.help-steps { margin: 0; padding-left: 1.4em; }
.help-steps li + li, .help-content .local-demo-note { margin: 5px 0 0; }
</style>
