<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import {
  ElButton, ElDialog, ElMessage,
  ElPagination, ElTable, ElTableColumn, ElTag, ElTooltip,
} from 'element-plus'
import FieldSearch from '@/组件/筛选/字段搜索.vue'
import MultiFilter from '@/组件/筛选/多选筛选.vue'
import { 命中多选, 命中字段搜索, 校验字段搜索, type 搜索字段, type 搜索模式 } from '@/组件/筛选/筛选工具'
import type { 原型标注 } from '@/类型/标注'
import ChannelFieldHelp from './渠道字段说明.vue'
import { platformServiceRows, platformServiceSites, syncPlatformServiceRows } from './平台物流服务目录'

const siteOptions = platformServiceSites.map(site => ({ value: site.code, label: site.label }))
type ServiceSearchField = 'shipLogisticsType' | 'shippingCompanyName' | 'shipCompanyId'
const searchFields: (搜索字段 & { value: ServiceSearchField })[] = [
  { value: 'shipLogisticsType', label: '渠道名称', kind: 'text' },
  { value: 'shippingCompanyName', label: '承运商', kind: 'text' },
  { value: 'shipCompanyId', label: '承运商 ID', kind: 'identifier' },
]

interface ServiceFilters {
  sites: string[]
  keyword: string
  field: ServiceSearchField
  mode: 搜索模式
}

const defaultFilters = (): ServiceFilters => ({ sites: [], keyword: '', field: 'shipLogisticsType', mode: 'contains' })
const filters = reactive(defaultFilters())
const applied = ref(defaultFilters())
const queryError = ref('')
const page = ref(1)
const pageSize = ref(20)
const detailsOpen = ref(false)
const detailsId = ref('')
const details = computed(() => platformServiceRows.value.find(row => row.id === detailsId.value))

const records = computed(() => {
  const { sites, field, keyword, mode } = applied.value
  return platformServiceRows.value.filter(row =>
    命中多选(sites, row.siteCode) && 命中字段搜索(row[field], keyword, mode, field === 'shipCompanyId' ? 'identifier' : 'text'))
})

const pageRecords = computed(() => records.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))

function applyFilters() {
  queryError.value = 校验字段搜索(filters.keyword, filters.mode, filters.field === 'shipCompanyId' ? 'identifier' : 'text') ?? ''
  if (queryError.value) return
  applied.value = { ...filters, sites: [...filters.sites] }
  page.value = 1
}

function resetFilters() {
  Object.assign(filters, defaultFilters())
  applyFilters()
}

function chooseSearchField(value: string) {
  const field = searchFields.find(item => item.value === value)
  if (field) filters.field = field.value
}

function syncChannels() {
  const results = syncPlatformServiceRows()
  page.value = 1
  const succeeded = results.filter(result => result.ok)
  const failed = results.filter(result => !result.ok)
  const added = succeeded.reduce((total, result) => total + result.added, 0)
  const summary = succeeded.map(result => `${result.site.label} ${result.count} 条`).join('、')
  if (failed.length) {
    const issues = failed.map(result => `${result.site.label}（${result.reason}）`).join('、')
    ElMessage.warning(`${summary ? `已载入${summary}。` : ''}${issues}，保留上次成功的渠道及同步时间。`)
    return
  }
  ElMessage.success(`渠道清单已载入，${summary}。新增 ${added} 条。`)
}

function refreshList() {
  page.value = 1
  ElMessage.success('已按当前条件刷新列表')
}

function showDetails(id: string) {
  detailsId.value = id
  detailsOpen.value = true
}

const annotation: 原型标注 = {
  id: 'oms.channels.temu.service-types',
  分类: '页面',
  标题: 'Temu 物流渠道设置',
  说明: '按平台和销售站点查看共享物流渠道。发货仓绑定和包裹查渠按实际订单授权办理。',
  路由: '/oms/warehouse-delivery/logistics-channels',
  锚点: 'oms.channels.temu.service-types',
  版本: '2026-12-09',
  状态: '待评审',
  事实等级: '已确认',
  prd引用: [
    'PRD/物流渠道管理功能PRD.md#132-物流渠道设置',
    'PRD/Temu半托管平台物流接口对接PRD.md#8-沙盒实测',
  ],
  系统动作: [
    '以平台、销售站点、shipCompanyId 和 shipLogisticsType 识别一条物流服务。',
    '默认显示已接入站点的渠道并集。销售站点筛选只改变显示范围，无需选择店铺。',
    '手动同步覆盖全部已接入站点。服务端为各站点选用一个具备接口权限的店铺 Token。原型刷新时载入沙盒实查清单并保留读取时间。',
    '各站独立刷新。同步失败的站点保留上次成功的渠道与同步时间；同步后按当前条件刷新列表。',
    '实际包裹使用 bg.logistics.shippingservices.get 查询可用渠道、渠道 ID 和运费。',
  ],
  数据来源: ['四站 Temu 官方测试店的 temu.logistics.shiplogisticstype.get 实查清单，含站点 ID、承运商 ID、承运商名称、服务类型及标签。'],
}
</script>

<template>
  <div class="渠道主体" v-prototype="annotation">
      <form class="渠道筛选" aria-label="平台物流渠道筛选" @submit.prevent="applyFilters">
        <MultiFilter v-model="filters.sites" :options="siteOptions" placeholder="销售站点" />
        <FieldSearch
          v-model="filters.keyword"
          :field="filters.field"
          v-model:mode="filters.mode"
          :fields="searchFields"
          aria-prefix="平台物流渠道"
          @update:field="chooseSearchField"
          @search="applyFilters"
        />
        <div class="渠道查询动作"><ElButton type="primary" native-type="submit">查询</ElButton><ElButton @click="resetFilters">重置</ElButton></div>
        <p v-if="queryError" class="渠道查询错误" role="alert">{{ queryError }}</p>
      </form>

      <div class="渠道工具栏">
        <div class="渠道工具左">
          <ElButton type="primary" :icon="Refresh" @click="syncChannels">同步渠道</ElButton>
          <ChannelFieldHelp 标题="渠道来源" 内容="同步渠道会刷新全部已接入站点。站点筛选只控制列表显示。实际可用渠道及运费随订单包裹查询。" />
        </div>
        <ElTooltip content="按当前条件刷新列表"><ElButton :icon="Refresh" circle aria-label="刷新列表" @click="refreshList" /></ElTooltip>
      </div>

      <div class="渠道表格容器">
        <ElTable :data="pageRecords" row-key="id" height="100%" class="渠道表格">
          <ElTableColumn label="渠道名称" min-width="187" fixed="left">
            <template #header><ChannelFieldHelp 标题="渠道名称" 内容="Temu 返回的配送服务类型（shipLogisticsType）。具体渠道 ID 由包裹查渠返回。" /></template>
            <template #default="{ row }">
              <button class="渠道名称链接" type="button" @click="showDetails(row.id)">{{ row.shipLogisticsType }}</button>
            </template>
          </ElTableColumn>
          <ElTableColumn label="承运商 / ID" min-width="175">
            <template #default="{ row }">
              {{ row.shippingCompanyName }}
              <div class="渠道次行 渠道代码">{{ row.shipCompanyId }}</div>
            </template>
          </ElTableColumn>
          <ElTableColumn prop="siteLabel" label="销售站点" min-width="98" />
          <ElTableColumn label="物流服务标签" min-width="175">
            <template #default="{ row }">
              <div v-if="row.logisticsProviderLabelList.length" class="平台渠道标签">
                <ElTag v-for="label in row.logisticsProviderLabelList" :key="label" size="small" effect="plain" type="info">{{ label }}</ElTag>
              </div>
              <span v-else class="渠道次行">—</span>
            </template>
          </ElTableColumn>
          <ElTableColumn label="同步时间（UTC+8）" min-width="140">
            <template #default="{ row }"><span class="渠道时间">{{ row.syncedAt || '—' }}</span></template>
          </ElTableColumn>
          <ElTableColumn label="操作" width="80" fixed="right">
            <template #default="{ row }"><ElButton type="primary" link @click="showDetails(row.id)">详情</ElButton></template>
          </ElTableColumn>
          <template #empty>
            <div class="渠道空态">
              <span v-if="platformServiceRows.length">暂无匹配的平台物流渠道</span>
              <span v-else>暂无平台物流渠道</span>
              <ElButton v-if="platformServiceRows.length" type="primary" link @click="resetFilters">重置查询条件</ElButton>
              <ElButton v-else type="primary" link @click="syncChannels">同步渠道</ElButton>
            </div>
          </template>
        </ElTable>
      </div>

      <footer class="渠道分页">
        <ElPagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="[10, 20, 50]" :total="records.length" layout="total, sizes, prev, pager, next, jumper" @size-change="page = 1" />
      </footer>
    <ElDialog
      v-model="detailsOpen"
      title="平台物流渠道详情"
      width="min(880px, calc(100vw - 40px))"
      top="7vh"
      style="--el-dialog-padding-primary: 24px"
      destroy-on-close
    >
      <dl v-if="details" class="渠道详情网格 渠道详情底板 平台渠道详情">
        <div><dt>渠道名称</dt><dd>{{ details.shipLogisticsType }}</dd></div>
        <div><dt>承运商</dt><dd>{{ details.shippingCompanyName }}</dd></div>
        <div><dt>承运商 ID</dt><dd class="平台渠道详情编号">{{ details.shipCompanyId }}</dd></div>
        <div><dt>销售站点</dt><dd>{{ details.siteLabel }}</dd></div>
        <div><dt>站点 ID</dt><dd class="平台渠道详情编号">{{ details.regionId }}</dd></div>
        <div><dt>同步时间（UTC+8）</dt><dd>{{ details.syncedAt || '—' }}</dd></div>
        <div class="平台渠道详情标签">
          <dt>物流服务标签</dt>
          <dd v-if="details.logisticsProviderLabelList.length" class="平台渠道标签">
            <ElTag v-for="label in details.logisticsProviderLabelList" :key="label" effect="plain" type="info">{{ label }}</ElTag>
          </dd>
          <dd v-else>—</dd>
        </div>
      </dl>
      <template #footer><ElButton @click="detailsOpen = false">关闭</ElButton></template>
    </ElDialog>
  </div>
</template>

<style scoped src="./物流渠道样式.css"></style>
<style scoped>
.渠道分页 { justify-content:flex-end; }
.平台渠道标签 { display:flex; flex-wrap:wrap; gap:4px; }
.平台渠道详情 dt { font-size:13px; }
.平台渠道详情编号 { font-family:Consolas,'Microsoft YaHei',monospace; }
.平台渠道详情标签 { grid-column:1 / -1; }
.平台渠道详情标签 :deep(.el-tag) { --el-tag-font-size:13px; }
</style>
