<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ArrowRight, Refresh } from '@element-plus/icons-vue'
import {
  ElAlert, ElButton, ElDialog, ElForm, ElFormItem,
  ElIcon, ElMessage, ElOption, ElPagination, ElSelect, ElTable, ElTableColumn, ElTag, ElTooltip,
} from 'element-plus'
import FieldSearch from '@/组件/筛选/字段搜索.vue'
import MultiFilter from '@/组件/筛选/多选筛选.vue'
import { 命中多选, 命中字段搜索, 校验字段搜索, type 搜索字段, type 搜索模式 } from '@/组件/筛选/筛选工具'
import type { 原型标注 } from '@/类型/标注'
import ChannelFieldHelp from './渠道字段说明.vue'
import {
  platformScopes, platformWarehouses, saveWarehouseMapping, syncPlatformWarehouses, systemWarehouses,
  type PlatformScope, type PlatformWarehouse,
} from './平台物流模型'

defineSlots<{
  'channel-query'?: (props: { warehouses: PlatformWarehouse[]; scope: PlatformScope | undefined }) => unknown
}>()

const shops = computed(() => Array.from(new Map(platformScopes.value.map(scope => [scope.shopId, scope])).values()))
const firstScope = platformScopes.value.find(scope => !scope.unavailableReason) ?? platformScopes.value[0]
const shopId = ref(firstScope?.shopId ?? '')
const scopeKey = ref(firstScope?.key ?? '')
const shopKeyword = ref('')
const shopScopes = computed(() => platformScopes.value.filter(scope => scope.shopId === shopId.value))
const activeScope = computed(() => shopScopes.value.find(scope => scope.key === scopeKey.value))
const scopeWarehouses = computed(() => platformWarehouses.value.filter(row => row.scopeKey === activeScope.value?.key))

const visibleShops = computed(() => {
  const keyword = shopKeyword.value.trim().toLocaleLowerCase()
  return shops.value.filter(shop => `${shop.shopName} ${shop.shopId} ${shop.shopType}`.toLocaleLowerCase().includes(keyword))
})

const searchFields: 搜索字段[] = [
  { value: 'all', label: '仓库名称 / ID', kind: 'text' },
  { value: 'warehouseName', label: '仓库名称', kind: 'text' },
  { value: 'warehouseId', label: '仓库 ID', kind: 'identifier' },
]
const eligibleOptions = [
  { value: 'eligible', label: '支持购单' },
  { value: 'ineligible', label: '不支持购单' },
  { value: 'unknown', label: '购单能力待核验' },
]
interface WarehouseFilters { keyword: string; field: string; mode: 搜索模式; eligibility: string[] }
const defaultFilters = (): WarehouseFilters => ({ keyword: '', field: 'all', mode: 'contains', eligibility: [] })
const filters = reactive(defaultFilters())
const applied = ref(defaultFilters())
const queryError = ref('')
const currentPage = ref(1)
const pageSize = ref(20)
const warehouseOptions = systemWarehouses.map(warehouse => {
  const providerPrefix = `${warehouse.provider} · `
  const accountLabel = warehouse.account.startsWith(providerPrefix)
    ? warehouse.account.slice(providerPrefix.length)
    : warehouse.account
  return { ...warehouse, accountLabel, accountScope: `${providerPrefix}${accountLabel}` }
})
const warehouseById = new Map(warehouseOptions.map(warehouse => [warehouse.id, warehouse]))

const records = computed(() => scopeWarehouses.value.filter(row => {
  const { keyword, field, mode, eligibility } = applied.value
  const values = field === 'warehouseName' ? row.warehouseName
    : field === 'warehouseId' ? row.warehouseId : [row.warehouseName, row.warehouseId]
  return 命中字段搜索(values, keyword, mode, field === 'warehouseId' ? 'identifier' : 'text')
    && 命中多选(eligibility, eligibilityKey(row.enableBuyShippingLabel))
}))
const pageRecords = computed(() => records.value.slice((currentPage.value - 1) * pageSize.value, currentPage.value * pageSize.value))

function applyFilters() {
  queryError.value = 校验字段搜索(filters.keyword, filters.mode, filters.field === 'warehouseId' ? 'identifier' : 'text') ?? ''
  if (queryError.value) return
  applied.value = { ...filters, eligibility: [...filters.eligibility] }
  currentPage.value = 1
}

function resetFilters() {
  Object.assign(filters, defaultFilters())
  applyFilters()
}

function eligibilityKey(supportsLabels: PlatformWarehouse['enableBuyShippingLabel']) {
  if (supportsLabels === true) return 'eligible'
  if (supportsLabels === false) return 'ineligible'
  return 'unknown'
}

const eligibilityView = {
  eligible: { label: '支持', type: 'success' },
  ineligible: { label: '不支持', type: 'info' },
  unknown: { label: '待核验', type: 'warning' },
} as const

const sourceStatusView = {
  current: { label: '平台已返回', type: 'success' },
  missing: { label: '平台未返回', type: 'warning' },
} as const
const sourceStatusHelp = '以最近一次成功取得的 Temu 发货仓清单为准。平台未返回时保留历史绑定供核对，核实前暂缓用于新购单。'
function warehouseSourceStatus(row: PlatformWarehouse) {
  if (row.isLocalTrial) return { label: '本地试点样例', type: 'info' } as const
  return sourceStatusView[row.sourceState]
}

const warehouseTypeLabels: Record<number, string> = { 0: '合作仓', 1: '自建仓', 2: '家庭仓', 3: '其他' }

function warehouseTypeLabel(value: PlatformWarehouse['warehouseManagementType']) {
  return value == null ? '—' : warehouseTypeLabels[value] ?? `类型 ${value}`
}

const syncError = ref('')
const dialog = ref<'details' | 'mapping' | ''>('')
const dialogRowId = ref('')
const dialogRow = computed(() => scopeWarehouses.value.find(warehouse => warehouse.id === dialogRowId.value))
const mappingDraft = ref('')
const mappingWarehouse = computed(() => warehouseById.get(mappingDraft.value))
const mappingError = ref('')

watch(shops, nextShops => {
  if (!nextShops.some(shop => shop.shopId === shopId.value)) shopId.value = nextShops[0]?.shopId ?? ''
})
watch(shopScopes, nextScopes => {
  if (nextScopes.some(scope => scope.key === scopeKey.value)) return
  scopeKey.value = (nextScopes.find(scope => !scope.unavailableReason) ?? nextScopes[0])?.key ?? ''
}, { flush: 'sync' })
watch(scopeKey, () => {
  syncError.value = ''
  dialog.value = ''
  resetFilters()
})

function sync() {
  if (!activeScope.value) return
  const result = syncPlatformWarehouses(activeScope.value.key)
  syncError.value = result.ok ? '' : result.message
  if (!result.ok) return
  currentPage.value = 1
  ElMessage.success(`仓库清单已载入，共 ${result.count} 个发货仓`)
}

function openDialog(rowId: string, mode: 'details' | 'mapping') {
  dialogRowId.value = rowId
  mappingDraft.value = dialogRow.value?.mappingId ?? ''
  mappingError.value = ''
  dialog.value = mode
}

function saveMapping() {
  if (!dialogRow.value) return
  const result = saveWarehouseMapping(dialogRow.value.id, mappingDraft.value)
  if (!result.ok) {
    mappingError.value = result.message
    return
  }
  ElMessage.success(mappingDraft.value ? '发货仓映射已保存' : '发货仓映射已解除')
  dialog.value = ''
}

const annotation: 原型标注 = {
  id: 'oms.channels.temu.warehouses',
  分类: '交互',
  标题: 'Temu 平台物流发货仓',
  说明: '在 Temu 平台物流右侧的仓库绑定页选择店铺和订单授权，查询发货仓并绑定实际中台发货仓。',
  路由: '/oms/warehouse-delivery/logistics-channels',
  锚点: 'oms.channels.temu.warehouses',
  版本: '2026-12-09',
  状态: '待评审',
  事实等级: '合理假设',
  prd引用: ['PRD/Temu半托管平台物流接口对接PRD.md#21-取得下单所需的仓库和渠道', 'PRD/Temu半托管平台物流接口对接PRD.md#22-发货仓映射与下单依赖'],
  系统动作: [
    '接入后按所选店铺订单发货授权调用 bg.logistics.warehouse.list.get，查询全部发货仓并读取平台购单能力。',
    '按平台店铺、授权区域及来源站点保存对应的实际中台仓身份。',
    '订单包裹通过 bg.logistics.shippingservices.get 查可用渠道和报价，购单后通过包裹号查结果和面单。',
  ],
  数据来源: ['发货仓列表载入 Temu 官方沙盒店铺的最近一次查询快照。中台仓及绑定用于本地设计评审。'],
}
</script>

<template>
  <div class="渠道主体" v-prototype="annotation">
      <section class="平台仓绑定指引" aria-labelledby="temu-warehouse-binding-guide">
        <h3 id="temu-warehouse-binding-guide">绑定说明</h3>
        <ol>
          <li>在 Temu 卖家中心的仓库地址管理中维护发货地址，回到此页选择店铺和对应订单授权，再同步发货仓。</li>
          <li>跨境半托管店和本土店使用 Temu 平台购面单前，先将实际出库的中台仓绑定到对应的 Temu 发货仓。</li>
          <li>只需绑定实际用于发货的仓点。选择时核对仓储服务商、仓库账号和发货地址。同一店铺及订单授权下，每个中台仓只能对应一个 Temu 仓。</li>
        </ol>
      </section>
      <form class="渠道筛选" aria-label="Temu 发货仓筛选" @submit.prevent="applyFilters">
        <ElSelect
          v-model="shopId"
          class="平台仓店铺"
          aria-label="Temu 店铺"
          placeholder="Temu 店铺"
          filterable
          :filter-method="value => shopKeyword = value"
          @visible-change="visible => { if (!visible) shopKeyword = '' }"
        >
          <ElOption v-for="shop in visibleShops" :key="shop.shopId" :value="shop.shopId" :label="shop.shopName">
            <span>{{ shop.shopName }}</span><span class="平台选项补充">{{ shop.shopType }}</span>
          </ElOption>
        </ElSelect>
        <ElSelect v-model="scopeKey" class="平台仓授权" aria-label="订单授权" placeholder="订单授权" :disabled="!shopScopes.length">
          <ElOption v-for="scope in shopScopes" :key="scope.key" :value="scope.key" :label="`订单授权 · ${scope.siteLabel} / ${scope.region}`">
            <span>{{ scope.siteLabel }} · {{ scope.regionLabel }}网关</span><span v-if="scope.unavailableReason" class="平台选项补充">{{ scope.unavailableReason }}</span>
          </ElOption>
        </ElSelect>
        <MultiFilter v-model="filters.eligibility" :options="eligibleOptions" placeholder="购单能力" />
        <FieldSearch v-model="filters.keyword" v-model:field="filters.field" v-model:mode="filters.mode" :fields="searchFields" aria-prefix="发货仓" @search="applyFilters" />
        <div class="渠道查询动作"><ElButton type="primary" native-type="submit">查询</ElButton><ElButton @click="resetFilters">重置</ElButton></div>
        <p v-if="queryError" class="渠道查询错误" role="alert">{{ queryError }}</p>
      </form>

      <div class="渠道工具栏">
        <div class="渠道工具左">
          <ElButton type="primary" :icon="Refresh" :disabled="!activeScope || Boolean(activeScope.unavailableReason)" @click="sync">同步发货仓</ElButton>
          <slot name="channel-query" :warehouses="scopeWarehouses" :scope="activeScope" />
          <ChannelFieldHelp 标题="平台物流说明" 内容="Temu 按发货仓、订单行及包裹重量和尺寸返回适用渠道与报价。购单后按包裹号取得面单。" />
        </div>
        <ElTooltip content="刷新列表"><ElButton :icon="Refresh" circle aria-label="刷新列表" @click="applyFilters" /></ElTooltip>
      </div>

      <ElAlert v-if="activeScope?.unavailableReason" class="平台物流反馈" :title="activeScope.unavailableReason" type="warning" :closable="false" show-icon />
      <ElAlert v-else-if="syncError" class="平台物流反馈" :title="syncError" type="error" closable show-icon @close="syncError = ''" />

      <div class="渠道范围行" aria-live="polite">
        <span>Temu<ElIcon><ArrowRight /></ElIcon>{{ activeScope?.shopName ?? '发货仓' }}</span>
        <span>共 {{ records.length }} 个发货仓</span>
      </div>

      <div class="渠道表格容器">
      <ElTable :data="pageRecords" row-key="id" height="100%" class="渠道表格">
        <ElTableColumn label="Temu 发货仓 / 仓库 ID" min-width="205" fixed="left">
          <template #default="{ row }">
            <div class="平台仓名称行">
              <button class="渠道名称链接" type="button" @click="openDialog(row.id, 'details')">{{ row.warehouseName }}</button>
              <ElTag v-if="row.defaultWarehouse" size="small" effect="plain" type="info">默认仓</ElTag>
            </div>
            <div class="平台仓编号 平台仓列表编号">{{ row.warehouseId }}</div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="仓库类型 / 品牌" min-width="112">
          <template #default="{ row }">
            <span>{{ warehouseTypeLabel(row.warehouseManagementType) }}</span>
            <div v-if="row.warehouseBrand" class="渠道次行">{{ row.warehouseBrand }}</div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="平台购单" min-width="102">
          <template #header><ChannelFieldHelp 标题="平台购单" 内容="enableBuyShippingLabel 表示发货仓是否支持平台购单。每个包裹仍需查询实际可用渠道。" /></template>
          <template #default="{ row }"><ElTag size="small" :type="eligibilityView[eligibilityKey(row.enableBuyShippingLabel)].type">{{ eligibilityView[eligibilityKey(row.enableBuyShippingLabel)].label }}</ElTag></template>
        </ElTableColumn>
        <ElTableColumn label="映射的中台发货仓" min-width="173">
          <template #header><ChannelFieldHelp 标题="映射的中台发货仓" 内容="将实际发货的服务商、仓库账号和仓点与该订单授权范围下的 Temu 发货仓对应。" /></template>
          <template #default="{ row }">
            <template v-if="warehouseById.get(row.mappingId)">
              <span>{{ warehouseById.get(row.mappingId)?.name }}</span>
              <div class="渠道次行">{{ warehouseById.get(row.mappingId)?.accountScope }}</div>
            </template>
            <span v-else class="平台物流提示">{{ row.mappingId ? '中台仓待核查' : '未映射' }}</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="同步状态" min-width="117">
          <template #header><ChannelFieldHelp 标题="同步状态" :内容="sourceStatusHelp" /></template>
          <template #default="{ row }">
            <ElTag size="small" :type="warehouseSourceStatus(row as PlatformWarehouse).type" effect="plain">{{ warehouseSourceStatus(row as PlatformWarehouse).label }}</ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="最近同步（UTC+8）" min-width="152">
          <template #default="{ row }"><span class="渠道时间">{{ row.syncedAt || '—' }}</span></template>
        </ElTableColumn>
        <ElTableColumn label="操作" width="123" fixed="right">
          <template #default="{ row }">
            <ElButton link type="primary" @click="openDialog(row.id, 'details')">详情</ElButton>
            <ElButton link type="primary" @click="openDialog(row.id, 'mapping')">{{ row.mappingId ? '编辑映射' : '配置映射' }}</ElButton>
          </template>
        </ElTableColumn>
        <template #empty>
          <div class="渠道空态">
            <span v-if="!activeScope">请选择 Temu 店铺及订单授权</span>
            <span v-else-if="scopeWarehouses.length">没有符合筛选条件的发货仓</span>
            <span v-else>当前订单授权暂无发货仓</span>
            <ElButton v-if="scopeWarehouses.length" type="primary" link @click="resetFilters">重置查询条件</ElButton>
            <ElButton v-else-if="activeScope && !activeScope.unavailableReason" type="primary" link @click="sync">同步此授权下的发货仓</ElButton>
          </div>
        </template>
      </ElTable>
      </div>
      <footer class="渠道分页">
        <ElPagination v-model:current-page="currentPage" v-model:page-size="pageSize" :page-sizes="[10, 20, 50]" :total="records.length" layout="total, sizes, prev, pager, next, jumper" @size-change="currentPage = 1" />
      </footer>
    <ElDialog
      :model-value="Boolean(dialog)"
      :title="dialog === 'mapping' ? '配置 Temu 发货仓映射' : 'Temu 发货仓详情'"
      width="min(880px, calc(100vw - 40px))"
      top="7vh"
      style="--el-dialog-padding-primary: 24px"
      :close-on-click-modal="false"
      destroy-on-close
      @update:model-value="dialog = ''"
    >
      <div v-if="dialogRow && activeScope" class="平台仓配置正文">
        <section class="渠道表单分区" aria-label="Temu 发货仓信息">
          <h3>Temu 发货仓信息</h3>
          <dl class="渠道详情网格 渠道详情底板">
            <div><dt>店铺</dt><dd>{{ activeScope.shopName }}</dd></div>
            <div><dt>销售站点 / 授权网关</dt><dd>{{ activeScope.siteLabel }} · {{ activeScope.regionLabel }}网关</dd></div>
            <div><dt>Temu 发货仓名称</dt><dd>{{ dialogRow.warehouseName }}</dd></div>
            <div><dt>Temu 仓库 ID</dt><dd class="平台仓编号">{{ dialogRow.warehouseId }}</dd></div>
            <div v-if="dialogRow.warehouseBrand"><dt>仓库品牌</dt><dd>{{ dialogRow.warehouseBrand }}</dd></div>
            <div v-if="dialogRow.warehouseManagementType != null">
              <dt><ChannelFieldHelp 标题="仓库管理类型" 内容="按 Temu 返回的类型显示合作仓、自建仓、家庭仓或其他。" /></dt>
              <dd>{{ warehouseTypeLabel(dialogRow.warehouseManagementType) }}</dd>
            </div>
            <div v-if="dialogRow.defaultWarehouse != null"><dt>平台默认发货仓</dt><dd>{{ dialogRow.defaultWarehouse ? '是' : '否' }}</dd></div>
            <div v-if="dialogRow.regionId1 != null">
              <dt><ChannelFieldHelp 标题="仓库所在地地区 ID" 内容="Temu 返回的实际仓库所在地地区标识。订单范围以所选销售站点及授权为准。" /></dt>
              <dd>{{ dialogRow.regionId1 }}</dd>
            </div>
            <div v-if="dialogRow.cooperativeWarehouseAuthorizationStatus != null">
              <dt>合作仓授权</dt><dd>{{ dialogRow.cooperativeWarehouseAuthorizationStatus ? '已完成' : '未完成' }}</dd>
            </div>
            <div v-if="dialogRow.pushOrderToOpenPlatform != null">
              <dt>经 Temu 提交合作仓出库</dt><dd>{{ dialogRow.pushOrderToOpenPlatform ? '是' : '否' }}</dd>
            </div>
            <div v-if="dialogRow.supportsUspsGroundAdvantage != null">
              <dt>USPS Ground Advantage</dt><dd>{{ dialogRow.supportsUspsGroundAdvantage ? '支持' : '不支持' }}</dd>
            </div>
            <div>
              <dt>平台购单</dt>
              <dd><ElTag size="small" :type="eligibilityView[eligibilityKey(dialogRow.enableBuyShippingLabel)].type">{{ eligibilityView[eligibilityKey(dialogRow.enableBuyShippingLabel)].label }}</ElTag></dd>
            </div>
            <div>
              <dt><ChannelFieldHelp 标题="同步状态" :内容="sourceStatusHelp" /></dt>
              <dd><ElTag size="small" :type="warehouseSourceStatus(dialogRow).type" effect="plain">{{ warehouseSourceStatus(dialogRow).label }}</ElTag></dd>
            </div>
            <div><dt>最近同步（UTC+8）</dt><dd class="平台仓时间">{{ dialogRow.syncedAt || '—' }}</dd></div>
          </dl>
        </section>

        <section class="渠道表单分区 平台仓映射区" aria-label="中台发货仓绑定">
          <h3>中台发货仓绑定</h3>
          <ElForm v-if="dialog === 'mapping'" class="平台仓映射表单" label-position="top" @submit.prevent="saveMapping">
            <ElFormItem label="中台发货仓" :error="mappingError">
              <ElSelect v-model="mappingDraft" aria-label="中台发货仓" placeholder="选择实际发货的仓库" clearable filterable value-on-clear="" @change="mappingError = ''">
                <ElOption v-for="warehouse in warehouseOptions" :key="warehouse.id" :value="warehouse.id" :label="`${warehouse.name} · ${warehouse.accountScope}`" />
              </ElSelect>
              <p class="平台仓映射说明">按实际发货地址和仓库账号选择。清空并保存可解除已有映射。</p>
            </ElFormItem>
          </ElForm>
          <dl v-if="mappingWarehouse" class="渠道详情网格">
            <div><dt>仓储服务商</dt><dd>{{ mappingWarehouse.provider }}</dd></div>
            <div><dt>仓库账号</dt><dd>{{ mappingWarehouse.accountLabel }}</dd></div>
            <div><dt>仓点</dt><dd>{{ mappingWarehouse.name }}</dd></div>
          </dl>
          <p v-else-if="dialog === 'details'" class="平台仓映射说明">{{ dialogRow.mappingId ? '中台仓待核查' : '未绑定中台发货仓' }}</p>
        </section>
      </div>
      <template #footer>
        <ElButton @click="dialog = ''">{{ dialog === 'mapping' ? '取消' : '关闭' }}</ElButton>
        <ElButton v-if="dialogRow && dialog === 'details'" type="primary" @click="openDialog(dialogRow.id, 'mapping')">{{ dialogRow.mappingId ? '编辑映射' : '配置映射' }}</ElButton>
        <ElButton v-if="dialogRow && dialog === 'mapping'" type="primary" :disabled="mappingDraft === dialogRow.mappingId" @click="saveMapping">保存映射</ElButton>
      </template>
    </ElDialog>
  </div>
</template>

<style scoped src="./物流渠道样式.css"></style>

<style scoped>
.平台仓店铺 { width:202px; }
.平台仓授权 { width:215px; }
.平台仓绑定指引 { flex-shrink:0; margin:10px 14px 0; padding:10px 12px; border:1px solid #deebfa; border-radius:4px; background:#f5f9ff; color:#405674; }
.平台仓绑定指引 h3 { margin:0 0 3px; color:var(--yy-text-heading); font-size:13px; line-height:20px; }
.平台仓绑定指引 ol { margin:0; padding-left:18px; font-size:12px; line-height:20px; }
.平台仓店铺 :deep(.el-select__selected-item), .平台仓授权 :deep(.el-select__selected-item) { font-size:12px; }
.平台选项补充 { float:right; margin-left:16px; color:#667387; font-size:12px; }
.平台物流提示 { color:#68778b; font-size:12px; }
.平台物流反馈 { flex-shrink:0; width:auto; margin:10px 14px 0; }
.渠道分页 { justify-content:flex-end; }
.平台仓配置正文 { max-height:70vh; overflow-y:auto; padding:2px; }
.平台仓编号 { font-family:Consolas,'Microsoft YaHei',monospace; font-size:13px; }
.平台仓名称行 { display:flex; flex-wrap:wrap; align-items:center; gap:2px 6px; }
.平台仓列表编号 { margin-top:3px; color:#40536c; line-height:20px; }
.平台仓时间 { font-variant-numeric:tabular-nums; }
.平台仓映射区 { margin-bottom:2px; }
.平台仓映射表单 :deep(.el-form-item) { margin-bottom:16px; }
.平台仓映射表单 :deep(.el-select) { width:100%; }
.平台仓映射说明 { margin:8px 0 0; color:#68778b; font-size:12px; line-height:20px; }
</style>
