<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Download, Search } from '@element-plus/icons-vue'
import { ElAlert, ElButton, ElDescriptions, ElDescriptionsItem, ElDialog, ElDrawer, ElEmpty, ElIcon, ElInput, ElMessage, ElOption, ElPagination, ElSelect, ElTable, ElTableColumn, ElTag, ElTimeline, ElTimelineItem, ElTooltip } from 'element-plus'
import FieldSearch from '@/组件/筛选/字段搜索.vue'
import MultiSelectFilter from '@/组件/筛选/多选筛选.vue'
import TimeRange from '@/组件/筛选/时间范围.vue'
import ListSort from '@/组件/筛选/列表排序.vue'
import type { 原型标注 } from '@/类型/标注'
import { Temu物流动作名称, Temu物流作废原因上限, 校验人工面单资料, type 人工面单资料, type Temu物流动作 } from '../订单处理/Temu仓配分离'
import ChannelFieldHelp from './渠道字段说明.vue'
import ManualLabelUpload from './人工面单上传.vue'
import { 面单渠道说明 } from './面单渠道目录'
import { 物流状态, type 关联物流单据 } from './仓配模型'
import { 读取物流可用渠道, 读取物流推仓拦截, 取得平台物流作业版本, 执行物流作业, 执行物流批量作业, 物流会话单据, 物流操作拦截, type 物流批量办理动作 } from './仓配会话'
import { 仓配搜索字段, 默认仓配筛选, 排序仓配单据, 校验仓配筛选, 命中仓配筛选 } from './仓配筛选'

const route = useRoute()
const router = useRouter()
const 筛选 = reactive(默认仓配筛选())
const 已应用 = ref(默认仓配筛选())
const 当前状态 = ref('全部')
const 下单失败页签 = computed(() => 当前状态.value === '下单失败')
const 批量下单动作 = computed(() => 下单失败页签.value ? '重新下单' : 当前状态.value === '待下单' ? '申请面单' : undefined)
const 当前页 = ref(1)
const 每页 = ref(10)
const 表格 = ref<{ clearSelection: () => void }>()
const 已勾选 = ref<关联物流单据[]>([])
const 排序 = ref<{ field: string; direction: 'asc' | 'desc' }>({ field: '', direction: 'desc' })
const 状态页签 = ['全部', ...物流状态]
const 编号字段 = 仓配搜索字段.filter(item => item.value !== 'externalNo')
  .map(item => item.value === 'no' ? { ...item, label: '物流单号' } : item)
const 仓储服务商选项 = computed(() => [...new Set(物流会话单据.value.map(row => row.provider))].map(value => ({ value, label: value })))
const 处理关注 = [
  { value: '待核查', label: '下单结果待核查' },
  { value: '已确认未生效', label: '下单确认未生效' },
  { value: '待取面单', label: '待获取面单' },
  { value: '待推仓', label: '面单已获取，未推仓' },
]
const 排序字段 = [{ value: 'createdAt', label: '创建时间', kind: 'time' as const }, { value: 'updatedAt', label: '最近更新时间', kind: 'time' as const }]
const 已筛选 = computed(() => 物流会话单据.value.filter(row => 命中仓配筛选(row, 已应用.value)))
const 状态计数 = (status: string) => status === '全部' ? 已筛选.value.length : 已筛选.value.filter(row => row.status === status).length
const 可见单据 = computed(() => 排序仓配单据(已筛选.value.filter(row => 当前状态.value === '全部' || row.status === 当前状态.value), 排序.value))
const 分页数据 = computed(() => 可见单据.value.slice((当前页.value - 1) * 每页.value, 当前页.value * 每页.value))

const 详情编号 = ref('')
const 详情打开 = ref(false)
const 详情页签 = ref('业务详情')
const 详情 = computed(() => 物流会话单据.value.find(row => row.no === 详情编号.value))
const 面单编号 = ref('')
const 预览打开 = ref(false)
const 面单 = computed(() => 物流会话单据.value.find(row => row.no === 面单编号.value)?.platformLogistics)
type 确认动作 = '申请面单' | '重新下单' | '作废'
const 确认目标 = ref<{ no: string; version: number; action: 确认动作 }>()
const 确认打开 = ref(false)
const 选中服务 = ref('')
const 人工面单 = ref<人工面单资料>()
const 作废原因 = ref('')
const 确认单 = computed(() => 物流会话单据.value.find(row => row.no === 确认目标.value?.no))
const 渠道候选 = computed(() => 确认单.value && 确认目标.value?.action !== '作废' ? 读取物流可用渠道(确认单.value) : [])
const 人工上传 = computed(() => 渠道候选.value.find(项 => 项.serviceId === 选中服务.value)?.channelType === '自定义物流')
const 上传错误 = computed(() => 人工上传.value ? 校验人工面单资料(人工面单.value) : '')
const 确认拦截 = computed(() => {
  const target = 确认目标.value
  if (!确认单.value || !target) return '原物流单已变化，请重新搜索并选择'
  if (target.action === '作废' && !下单失败页签.value) return '请在下单失败页签办理作废'
  return 物流操作拦截(确认单.value, target.action, 选中服务.value || undefined)
})
const 原因有效 = computed(() => Boolean(作废原因.value.trim()) && 作废原因.value.trim().length <= Temu物流作废原因上限)
const 正在办理 = ref(false)
type 批量对象 = { no: string; version: number | undefined; serviceId?: string }
const 批量目标 = ref<{ action: 物流批量办理动作; items: 批量对象[] }>()
const 批量确认打开 = ref(false)
const 批量结果打开 = ref(false)
const 批量结果 = ref<ReturnType<typeof 执行物流批量作业>>([])
const 批量作废原因 = ref('')
const 批量预检 = computed(() => {
  const batch = 批量目标.value
  if (!batch) return []
  return batch.items.map(item => {
    const row = 物流会话单据.value.find(candidate => candidate.no === item.no)
    const optionList = row && 需选渠道(batch.action) ? 读取物流可用渠道(row) : []
    const 选中 = optionList.find(option => option.serviceId === item.serviceId)
    const 需单笔上传 = 选中?.channelType === '自定义物流' || (optionList.length > 0 && optionList.every(option => option.channelType === '自定义物流'))
    const blocker = !row || item.version === undefined || 取得平台物流作业版本(row) !== item.version
      ? '物流单已变化，请重新选择'
      : 需单笔上传 ? '请逐单上传面单并登记跟踪号' : 物流操作拦截(row, batch.action, optionList[0]?.serviceId)
    const needsService = !blocker && 需选渠道(batch.action) && !optionList.some(option => option.serviceId === item.serviceId)
    return { item, row, optionList, blocker, needsService }
  })
})
const 批量可执行 = computed(() => 批量预检.value.filter(item => !item.blocker && !item.needsService).length)
const 批量待选渠 = computed(() => 批量预检.value.filter(item => item.needsService).length)
const 批量确认可用 = computed(() => Boolean(批量可执行.value && !批量待选渠.value && (批量目标.value?.action !== '作废' ||
  (批量作废原因.value.trim() && 批量作废原因.value.trim().length <= Temu物流作废原因上限))))

const 页面标注: 原型标注 = {
  id: 'oms.logistics.overview', 标题: '物流下单与订单履约联动',
  说明: '工作台处理已关联履约的物流单。首次提交和原申请确认未生效后的再次提交都从物流下单进入，作废在下单失败页签办理。',
  分类: '页面', 事实等级: '合理假设', 版本: '2026-12-09', 状态: '待评审',
  prd引用: ['PRD/物流下单功能PRD.md', 'PRD/Temu半托管平台物流接口对接PRD.md'],
  验收要点: ['工作台和订单处理读取同一张物流单。', '混合勾选时逐单核对资格、渠道及版本，展示跳过原因。', '普通下单由系统同步结果并获取面单，超时或面单取件异常可人工办理原单。', '面单带有原型水印，未连接真实购单 API。'],
}
const 状态色 = (status: string) => status === '下单成功' ? 'success' : status === '下单失败' ? 'danger' : status === '下单中' ? 'warning' : 'info'
const 物流进度: Record<string, string> = {
  待下单: '待物流下单', 待查询: '下单结果待同步', 待取面单: '面单待获取', 可推仓: '面单已获取', 待核查: '下单结果待核查',
  已确认未生效: '下单确认未生效', 已作废: '已作废',
}
function 进度(row: 关联物流单据) {
  const { outbound, progress, automaticPending } = row.platformLogistics
  if (outbound) return outbound.awaitingCheck ? '仓单待核查' : '仓单' + outbound.status
  if (automaticPending && progress === '待查询') return '系统同步下单结果中'
  if (automaticPending && progress === '待取面单') return '系统获取面单中'
  return 物流进度[progress] || progress
}
function 需选渠道(action: Temu物流动作): action is '申请面单' | '重新下单' {
  return action === '申请面单' || action === '重新下单'
}
function 默认面单渠道(row: 关联物流单据, action: Temu物流动作) {
  if (!需选渠道(action)) return undefined
  const options = 读取物流可用渠道(row)
  const preferred = action === '重新下单' ? row.platformLogistics.lastServiceId : row.platformLogistics.preferredServiceId
  if (preferred) return options.find(option => option.serviceId === preferred)?.serviceId
  return options.length === 1 ? options[0]?.serviceId : undefined
}
function 面单渠道状态(row: 关联物流单据): string {
  const { service, requestRef, preferredServiceId, progress } = row.platformLogistics
  if (!service) return ''
  if (requestRef) {
    if (progress === '已确认未生效') return '上次提交'
    return progress === '可推仓' ? '实际渠道' : '已提交'
  }
  return preferredServiceId ? '预选' : '待确认'
}
function 物流动作(row: 关联物流单据): Temu物流动作[] {
  switch (row.platformLogistics.progress) {
    case '待下单': return ['申请面单']
    case '待核查': return ['查询购单']
    case '待查询': return row.platformLogistics.automaticPending ? [] : ['查询购单']
    case '待取面单': return row.platformLogistics.automaticPending ? [] : ['取面单']
    case '已确认未生效': return 下单失败页签.value ? ['重新下单', '作废'] : ['重新下单']
    default: return []
  }
}
function 行操作拦截(row: 关联物流单据, action: Temu物流动作) {
  return 物流操作拦截(row, action, 需选渠道(action) ? 读取物流可用渠道(row)[0]?.serviceId : undefined)
}
function 行办理选项(row: 关联物流单据) {
  return 物流动作(row).map(action => ({ action, label: Temu物流动作名称(action), blocker: 需选渠道(action) ? '' : 行操作拦截(row, action) }))
}
function 处理说明(row: 关联物流单据) {
  if (row.reason) return row.reason
  if (row.platformLogistics.progress === '可推仓' && !row.platformLogistics.outbound) return 读取物流推仓拦截(row)
  return 物流动作(row).map(action => 行操作拦截(row, action)).find(Boolean) || ''
}
function 清除勾选() {
  已勾选.value = []
  表格.value?.clearSelection()
}
function 准备批量(operation: '物流下单' | '作废') {
  const action = operation === '物流下单' ? 批量下单动作.value : 下单失败页签.value ? '作废' : undefined
  if (!action || !已勾选.value.length || 正在办理.value) return
  const items = [...new Map(已勾选.value.map(row => [row.no, row])).values()].map(row => {
    return { no: row.no, version: 取得平台物流作业版本(row), serviceId: 默认面单渠道(row, action) }
  })
  批量目标.value = { action, items }
  批量作废原因.value = ''
  批量确认打开.value = true
}
function 确认批量() {
  const batch = 批量目标.value
  if (!batch || !批量确认可用.value || 正在办理.value) return
  正在办理.value = true
  try {
    批量结果.value = 执行物流批量作业(batch.action, batch.items, 批量作废原因.value.trim() || undefined)
    批量确认打开.value = false
    批量结果打开.value = true
    清除勾选()
  } finally {
    正在办理.value = false
  }
}
function 查询() {
  const error = 校验仓配筛选(筛选)
  if (error) return void ElMessage.warning(error)
  已应用.value = { ...筛选, provider: [...筛选.provider], review: [...筛选.review], dates: 筛选.dates ? [...筛选.dates] : null }
  当前页.value = 1
  清除勾选()
}
function 重置() {
  Object.assign(筛选, 默认仓配筛选())
  当前状态.value = '全部'
  排序.value = { field: '', direction: 'desc' }
  查询()
}
function 详情查看(row: 关联物流单据) {
  详情编号.value = row.no
  详情页签.value = '业务详情'
  详情打开.value = true
}
function 打开订单(row: 关联物流单据) {
  详情打开.value = false
  void router.push({ name: 'oms-order-processing', query: { systemOrderNo: row.order } })
}
function 打开仓单(row: 关联物流单据) {
  const outbound = row.platformLogistics.outbound
  if (!outbound) return
  详情打开.value = false
  void router.push({ name: 'oms-outbound-orders', query: { outboundId: outbound.id, fulfillmentOrderNo: row.fulfillment } })
}
function 预览(row: 关联物流单据) {
  if (!row.platformLogistics.labelUri) return
  面单编号.value = row.no
  预览打开.value = true
}
function 办理(row: 关联物流单据, action: Temu物流动作) {
  if (正在办理.value || (action === '作废' && !下单失败页签.value)) return
  const version = 取得平台物流作业版本(row)
  if (version === undefined) return void ElMessage.warning('原物流单已变化，请重新搜索并选择')
  const blocker = 行操作拦截(row, action)
  if (blocker && !需选渠道(action)) return void ElMessage.warning(blocker)
  if (需选渠道(action) || action === '作废') {
    确认目标.value = { no: row.no, version, action }
    选中服务.value = 默认面单渠道(row, action) ?? ''
    人工面单.value = undefined
    作废原因.value = ''
    确认打开.value = true
    return
  }
  执行(row, action, version)
}
function 打开渠道管理() {
  确认打开.value = false
  详情打开.value = false
  void router.push({ name: 'oms-logistics-channels' })
}
function 执行(row: 关联物流单据, action: Temu物流动作, version: number, serviceId?: string, reason?: string, label?: 人工面单资料) {
  if (正在办理.value) return
  正在办理.value = true
  try {
    const originalRequest = row.platformLogistics.requestRef
    const result = 执行物流作业(row, action, version, serviceId, reason, label)
    if (result.success || (需选渠道(action) && row.platformLogistics.requestRef !== originalRequest)) 确认打开.value = false
    if (result.success) ElMessage.success(result.reason)
    else ElMessage.warning(result.reason)
  } finally {
    正在办理.value = false
  }
}
function 确认办理() {
  const target = 确认目标.value
  if (!target || !确认单.value || 确认拦截.value || 上传错误.value || (target.action === '作废' && !原因有效.value)) return
  执行(确认单.value, target.action, target.version, 选中服务.value || undefined, 作废原因.value.trim() || undefined, 人工上传.value ? 人工面单.value : undefined)
}

watch([当前状态, 每页], () => { 当前页.value = 1; 清除勾选() })
watch(选中服务, () => { 人工面单.value = undefined })
watch(当前状态, () => { 批量确认打开.value = false })
watch(当前页, 清除勾选)
watch(可见单据, rows => { 当前页.value = Math.min(当前页.value, Math.max(1, Math.ceil(rows.length / 每页.value))) })
watch(() => [route.query.logisticsOrderNo, route.query.fulfillmentOrderNo, route.query.systemOrderNo], ([logistics, fulfillment, order]) => {
  const exactNo = typeof logistics === 'string' ? logistics : ''
  const exactFulfillment = typeof fulfillment === 'string' ? fulfillment : ''
  const keyword = exactNo || exactFulfillment || (typeof order === 'string' ? order : '')
  if (!keyword) return
  重置()
  筛选.searchType = exactNo ? 'no' : exactFulfillment ? 'fulfillment' : 'order'
  筛选.searchMatch = 'exact'
  筛选.keyword = keyword
  查询()
  if (!exactNo) return
  const matches = 物流会话单据.value.filter(row => row.no === exactNo && (!exactFulfillment || row.fulfillment === exactFulfillment))
  if (matches.length === 1) 详情查看(matches[0]!)
}, { immediate: true })
</script>

<template>
  <main v-prototype="页面标注" class="物流工作台">
    <section class="仓配卡片">
      <nav class="仓配状态栏" aria-label="物流单状态">
        <button v-for="status in 状态页签" :key="status" type="button" :class="{ active: 当前状态 === status }" :aria-pressed="当前状态 === status" @click="当前状态 = status">{{ status }}<span>{{ 状态计数(status) }}</span></button>
      </nav>
      <div class="物流筛选">
        <FieldSearch v-model="筛选.keyword" v-model:field="筛选.searchType" v-model:mode="筛选.searchMatch" :fields="编号字段" aria-prefix="物流下单" @search="查询" />
        <MultiSelectFilter v-model="筛选.provider" :options="仓储服务商选项" placeholder="仓储服务商" />
        <MultiSelectFilter v-model="筛选.review" :options="处理关注" placeholder="处理进度" />
        <TimeRange v-model="筛选.dates" aria-prefix="物流单创建" />
        <div class="筛选操作">
          <ElButton type="primary" :icon="Search" @click="查询">搜索</ElButton>
          <ElButton @click="重置">重置</ElButton>
          <ListSort v-model="排序" :fields="排序字段" aria-prefix="物流下单" @change="当前页 = 1; 清除勾选()" />
        </div>
      </div>
      <div v-if="批量下单动作" class="批量工具栏" :class="{ 已选: 已勾选.length }">
        <div class="批量按钮组">
          <ElButton type="primary" :disabled="!已勾选.length" @click="准备批量('物流下单')">批量物流下单</ElButton>
          <ElButton v-if="下单失败页签" :disabled="!已勾选.length" @click="准备批量('作废')">批量作废</ElButton>
          <span v-if="已勾选.length" class="已选文本">已选 <b>{{ 已勾选.length }}</b> 单 <button type="button" @click="清除勾选">清空</button></span>
        </div>
      </div>
      <div class="物流表格区">
        <ElTable ref="表格" :data="分页数据" row-key="id" height="100%" class="仓配表格" @selection-change="已勾选 = $event">
        <ElTableColumn v-if="批量下单动作" type="selection" width="42" fixed="left" />
        <ElTableColumn label="物流单 / 履约" min-width="194" fixed="left">
          <template #default="{ row }"><button class="单号按钮" type="button" @click="详情查看(row as 关联物流单据)">{{ row.no }}</button><span class="次行">{{ row.fulfillment }}</span></template>
        </ElTableColumn>
        <ElTableColumn label="来源订单 / 店铺" min-width="160">
          <template #default="{ row }"><button class="单号按钮 来源单号" type="button" @click="打开订单(row as 关联物流单据)">{{ row.order }}</button><span class="次行">{{ row.platformLogistics.shop }} · {{ row.platformLogistics.siteCode || '—' }}</span></template>
        </ElTableColumn>
        <ElTableColumn label="物流状态" min-width="143">
          <template #default="{ row }">
            <ElTag :type="状态色(row.status)" size="small" effect="light">{{ row.status }}</ElTag>
            <span v-if="进度(row as 关联物流单据) !== row.status" :class="row.awaitingCheck || row.platformLogistics.outbound?.awaitingCheck ? '核查提示' : '次行'">{{ 进度(row as 关联物流单据) }}</span>
            <span v-if="row.reason" class="原因摘要">{{ row.reason }}</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="仓库 / 仓侧渠道" min-width="156">
          <template #default="{ row }"><span>{{ row.provider }} · {{ row.warehouse }}</span><span class="次行">{{ row.channel }}</span></template>
        </ElTableColumn>
        <ElTableColumn label="面单渠道" min-width="156">
          <template #header><ChannelFieldHelp 标题="面单渠道" :内容="面单渠道说明" /></template>
          <template #default="{ row }">
            <span>{{ row.platformLogistics.service || '待选择' }}</span>
            <span v-if="面单渠道状态(row as 关联物流单据)" class="次行">{{ 面单渠道状态(row as 关联物流单据) }}</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="包裹号 / 跟踪号" min-width="166">
          <template #default="{ row }"><span class="数字文本">{{ row.platformLogistics.packageSn || '—' }}</span><span class="次行 数字文本">{{ row.tracking || '—' }}</span></template>
        </ElTableColumn>
        <ElTableColumn label="最近更新时间" min-width="152">
          <template #default="{ row }"><span class="时间文本">{{ row.updatedAt || '—' }}</span></template>
        </ElTableColumn>
        <ElTableColumn label="操作" width="190" fixed="right">
          <template #default="{ row }">
            <div class="行操作">
              <ElButton link type="primary" @click="详情查看(row as 关联物流单据)">详情</ElButton>
              <ElTooltip v-for="item in 行办理选项(row as 关联物流单据)" :key="item.action" :content="item.blocker" :disabled="!item.blocker" placement="top">
                <span><ElButton link :type="item.action === '作废' ? 'danger' : 'primary'" :disabled="!!item.blocker" @click="办理(row as 关联物流单据, item.action)">{{ item.label }}</ElButton></span>
              </ElTooltip>
              <ElButton v-if="row.platformLogistics.outbound" link type="primary" @click="打开仓单(row as 关联物流单据)">查看仓单</ElButton>
              <ElTooltip v-else-if="row.platformLogistics.progress === '可推仓'" :content="读取物流推仓拦截(row as 关联物流单据)" :disabled="!读取物流推仓拦截(row as 关联物流单据)" placement="top">
                <span><ElButton link type="primary" :disabled="!!读取物流推仓拦截(row as 关联物流单据)" @click="打开订单(row as 关联物流单据)">办理推仓</ElButton></span>
              </ElTooltip>
            </div>
          </template>
        </ElTableColumn>
        <template #empty>
          <ElEmpty v-if="!物流会话单据.length" description="暂无关联物流单。仓配分离订单审核通过后在此办理。">
            <ElButton type="primary" @click="router.push({ name: 'oms-order-processing' })">前往订单处理</ElButton>
          </ElEmpty>
          <ElEmpty v-else description="没有符合条件的物流单"><ElButton @click="重置">重置筛选</ElButton></ElEmpty>
        </template>
        </ElTable>
      </div>
      <footer class="仓配分页"><span>共 {{ 可见单据.length }} 单</span><ElPagination v-model:current-page="当前页" v-model:page-size="每页" :total="可见单据.length" :page-sizes="[10, 20, 50]" layout="sizes, prev, pager, next, jumper" /></footer>
    </section>

    <ElDrawer v-model="详情打开" title="物流下单详情" :size="'min(800px, calc(100vw - 32px))'">
      <template v-if="详情">
        <div class="仓配详情标题"><div><p>物流单号</p><h2>{{ 详情.no }}</h2></div><ElTag :type="状态色(详情.status)">{{ 详情.status }}</ElTag></div>
        <ElAlert v-if="处理说明(详情)" :title="处理说明(详情)" type="warning" :closable="false" show-icon />
        <nav class="仓配详情页签" aria-label="物流单详情">
          <button v-for="tab in ['业务详情', '操作记录', '接口尝试']" :key="tab" type="button" :class="{ active: 详情页签 === tab }" :aria-pressed="详情页签 === tab" @click="详情页签 = tab">{{ tab }}</button>
        </nav>
        <section v-if="详情页签 === '业务详情'" class="仓配详情内容">
          <h3>订单与发货资料</h3>
          <ElDescriptions :column="2" border>
            <ElDescriptionsItem label="履约单号">{{ 详情.fulfillment }}</ElDescriptionsItem>
            <ElDescriptionsItem label="系统订单"><ElButton link type="primary" @click="打开订单(详情)">{{ 详情.order }}</ElButton></ElDescriptionsItem>
            <ElDescriptionsItem label="平台订单号">{{ 详情.platformLogistics.platformOrderNo }}</ElDescriptionsItem>
            <ElDescriptionsItem label="店铺 / 站点">{{ 详情.platformLogistics.shop }} · {{ 详情.platformLogistics.siteCode || '—' }}</ElDescriptionsItem>
            <ElDescriptionsItem label="发货仓库">{{ 详情.provider }} · {{ 详情.warehouse }}</ElDescriptionsItem>
            <ElDescriptionsItem label="仓库账号">{{ 详情.account }}</ElDescriptionsItem>
            <ElDescriptionsItem label="仓侧渠道">{{ 详情.channel }}</ElDescriptionsItem>
            <ElDescriptionsItem v-if="详情.platformLogistics.warehouseId" label="Temu 发货仓 ID">{{ 详情.platformLogistics.warehouseId }}</ElDescriptionsItem>
            <ElDescriptionsItem label="目的地">{{ 详情.country || '—' }}</ElDescriptionsItem>
            <ElDescriptionsItem label="商品 / 件数">{{ 详情.goods }} · {{ 详情.planned }} 件</ElDescriptionsItem>
          </ElDescriptions>

          <h3>下单与面单</h3>
          <ElDescriptions :column="2" border>
            <ElDescriptionsItem label="办理进度">{{ 进度(详情) }}</ElDescriptionsItem>
            <ElDescriptionsItem label="面单渠道">
              <template #label><ChannelFieldHelp 标题="面单渠道" :内容="面单渠道说明" /></template>
              <span>{{ 详情.platformLogistics.service || '待选择' }}</span>
              <span v-if="面单渠道状态(详情)" class="次行">{{ 面单渠道状态(详情) }}</span>
            </ElDescriptionsItem>
            <ElDescriptionsItem label="下单请求号">{{ 详情.platformLogistics.requestRef || '—' }}</ElDescriptionsItem>
            <ElDescriptionsItem label="包裹号">{{ 详情.platformLogistics.packageSn || '—' }}</ElDescriptionsItem>
            <ElDescriptionsItem label="跟踪号">{{ 详情.tracking || '—' }}</ElDescriptionsItem>
            <ElDescriptionsItem label="面单">
              <template v-if="详情.platformLogistics.labelUri">
                <ElButton link type="primary" @click="预览(详情)">预览面单</ElButton>
                <a class="面单下载" :href="详情.platformLogistics.labelUri" :download="详情.platformLogistics.labelFileRef">下载面单</a>
              </template>
              <span v-else>尚未获取</span>
            </ElDescriptionsItem>
            <ElDescriptionsItem label="OMS 出库单号">
              <ElButton v-if="详情.platformLogistics.outbound" link type="primary" @click="打开仓单(详情)">{{ 详情.platformLogistics.outbound.no }}</ElButton>
              <span v-else>未推仓</span>
            </ElDescriptionsItem>
            <ElDescriptionsItem label="最近更新时间">{{ 详情.updatedAt }}</ElDescriptionsItem>
          </ElDescriptions>
        </section>
        <section v-else-if="详情页签 === '操作记录'" class="仓配详情内容">
          <ElTimeline v-if="详情.history.length"><ElTimelineItem v-for="(event, index) in 详情.history" :key="index" :timestamp="event.time" placement="top"><h4>{{ event.title }}</h4><p>{{ event.detail }}</p></ElTimelineItem></ElTimeline>
          <ElEmpty v-else description="暂无操作记录" />
        </section>
        <section v-else class="仓配详情内容">
          <ElTable :data="详情.attempts" border>
            <ElTableColumn label="动作" width="106"><template #default="{ row }">{{ Temu物流动作名称(row.action) }}</template></ElTableColumn>
            <ElTableColumn prop="result" label="结果" width="106" />
            <ElTableColumn label="下单请求号" min-width="166"><template #default="{ row }">{{ row.requestRef || '—' }}</template></ElTableColumn>
            <ElTableColumn prop="reason" label="处理结果" min-width="206" />
            <ElTableColumn prop="time" label="时间（北京时间）" width="165" />
            <template #empty><ElEmpty description="暂无接口尝试" /></template>
          </ElTable>
        </section>
      </template>
      <template #footer>
        <div v-if="详情" class="物流详情操作">
          <ElButton @click="详情打开 = false">关闭</ElButton>
          <ElButton v-for="item in 行办理选项(详情)" :key="item.action" :type="item.action === '作废' ? 'danger' : 'primary'" :plain="item.action === '作废'" :disabled="!!item.blocker" @click="办理(详情, item.action)">{{ item.label }}</ElButton>
          <ElButton v-if="详情.platformLogistics.outbound" type="primary" @click="打开仓单(详情)">查看仓单</ElButton>
          <ElButton v-else-if="详情.platformLogistics.progress === '可推仓'" type="primary" :disabled="!!读取物流推仓拦截(详情)" @click="打开订单(详情)">办理推仓</ElButton>
        </div>
      </template>
    </ElDrawer>

    <ElDialog v-model="确认打开" :title="确认目标 ? Temu物流动作名称(确认目标.action) : '物流操作'" width="min(560px, calc(100vw - 32px))" append-to-body>
      <ElDescriptions v-if="确认单" :column="2" border>
        <ElDescriptionsItem label="物流单号" :span="2">{{ 确认单.no }}</ElDescriptionsItem>
        <ElDescriptionsItem v-if="确认目标?.action !== '申请面单'" label="原下单请求号" :span="2">{{ 确认单.platformLogistics.requestRef || '—' }}</ElDescriptionsItem>
        <ElDescriptionsItem label="店铺">{{ 确认单.platformLogistics.shop }}</ElDescriptionsItem>
        <ElDescriptionsItem label="站点">{{ 确认单.platformLogistics.siteCode }}</ElDescriptionsItem>
        <ElDescriptionsItem label="发货仓库">{{ 确认单.provider }} · {{ 确认单.warehouse }}</ElDescriptionsItem>
        <ElDescriptionsItem label="发货数量">{{ 确认单.planned }} 件</ElDescriptionsItem>
        <ElDescriptionsItem v-if="确认目标?.action !== '作废'" label="面单渠道" :span="2">
          <template #label><ChannelFieldHelp 标题="面单渠道" :内容="面单渠道说明" /></template>
          <ElSelect v-model="选中服务" :disabled="!渠道候选.length" placeholder="选择面单渠道" aria-label="面单渠道">
            <ElOption v-for="item in 渠道候选" :key="item.serviceId" :label="`${item.channelType ?? '平台物流'} · ${item.serviceName}`" :value="item.serviceId" />
          </ElSelect>
        </ElDescriptionsItem>
      </ElDescriptions>
      <ManualLabelUpload v-if="确认打开 && 人工上传" :key="选中服务" v-model="人工面单" />
      <div v-if="确认目标?.action === '作废'" class="作废原因">
        <label for="logistics-void-reason">作废原因</label>
        <ElInput id="logistics-void-reason" v-model="作废原因" type="textarea" :rows="3" :maxlength="Temu物流作废原因上限" show-word-limit placeholder="填写作废原因" />
        <p>作废后，本物流单结束。需要继续发货时，请从订单处理退回待审核并重新确认履约方案。</p>
      </div>
      <ElAlert v-if="确认拦截" class="申请提示" :title="确认拦截" type="warning" :closable="false" show-icon />
      <ElButton v-if="确认目标?.action !== '作废' && !渠道候选.length" class="渠道设置入口" type="primary" link @click="打开渠道管理">前往物流渠道管理</ElButton>
      <template #footer>
        <ElButton @click="确认打开 = false">取消</ElButton>
        <ElButton :type="确认目标?.action === '作废' ? 'danger' : 'primary'" :disabled="!!确认拦截 || !!上传错误 || (确认目标?.action === '作废' && !原因有效)" :loading="正在办理" @click="确认办理">{{ 确认目标?.action === '作废' ? '确认作废' : 人工上传 ? '上传面单' : '确认下单' }}</ElButton>
      </template>
    </ElDialog>

    <ElDialog v-model="批量确认打开" :title="批量目标 ? '批量' + Temu物流动作名称(批量目标.action) : '批量办理'" width="min(960px, calc(100vw - 32px))" append-to-body>
      <div class="批量摘要">
        <span>选中 <b>{{ 批量预检.length }}</b> 单</span>
        <span>可执行 <b>{{ 批量可执行 }}</b> 单</span>
        <span v-if="批量待选渠">待选渠道 <b>{{ 批量待选渠 }}</b> 单</span>
        <span>将跳过 <b>{{ 批量预检.length - 批量可执行 - 批量待选渠 }}</b> 单</span>
      </div>
      <ElTable :data="批量预检" max-height="360" border class="批量明细" row-key="item.no">
        <ElTableColumn label="物流单 / 来源订单" min-width="226">
          <template #default="{ row }"><span>{{ row.item.no }}</span><span v-if="row.row" class="次行">{{ row.row.order }}</span></template>
        </ElTableColumn>
        <ElTableColumn label="当前状态" width="108"><template #default="{ row }">{{ row.row?.status || '—' }}</template></ElTableColumn>
        <ElTableColumn v-if="批量目标 && 需选渠道(批量目标.action)" label="面单渠道" min-width="222">
          <template #header><ChannelFieldHelp 标题="面单渠道" :内容="面单渠道说明" /></template>
          <template #default="{ row }">
            <ElSelect v-if="row.optionList.length" v-model="row.item.serviceId" :aria-label="row.item.no + '面单渠道'" placeholder="选择面单渠道">
              <ElOption v-for="option in row.optionList" :key="option.serviceId" :label="`${option.channelType ?? '平台物流'} · ${option.serviceName}`" :value="option.serviceId" />
            </ElSelect>
            <span v-else>—</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="执行预检" min-width="200">
          <template #default="{ row }">
            <span v-if="row.blocker" class="批量跳过">将跳过 · {{ row.blocker }}</span>
            <span v-else-if="row.needsService" class="批量跳过">请选择物流服务</span>
            <span v-else class="批量通过">可执行</span>
          </template>
        </ElTableColumn>
      </ElTable>
      <div v-if="批量目标?.action === '作废'" class="作废原因">
        <label for="batch-logistics-void-reason">批量作废原因</label>
        <ElInput id="batch-logistics-void-reason" v-model="批量作废原因" type="textarea" :rows="3" :maxlength="Temu物流作废原因上限" show-word-limit placeholder="填写本批符合条件物流单共用的作废原因" />
        <p>作废后，本批符合条件的物流单结束。需要继续发货时，请从订单处理退回待审核。</p>
      </div>
      <template #footer>
        <ElButton @click="批量确认打开 = false">取消</ElButton>
        <ElButton :type="批量目标?.action === '作废' ? 'danger' : 'primary'" :disabled="!批量确认可用" :loading="正在办理" @click="确认批量">{{ 批量目标?.action === '作废' ? '确认批量作废' : '确认批量下单' }}</ElButton>
      </template>
    </ElDialog>

    <ElDialog v-model="批量结果打开" title="批量处理结果" width="min(840px, calc(100vw - 32px))" append-to-body>
      <div class="批量摘要">
        <span>成功 <b>{{ 批量结果.filter(item => item.status === '成功').length }}</b> 单</span>
        <span>失败 <b>{{ 批量结果.filter(item => item.status === '失败').length }}</b> 单</span>
        <span>跳过 <b>{{ 批量结果.filter(item => item.status === '跳过').length }}</b> 单</span>
      </div>
      <p v-if="批量目标?.action !== '作废' && 批量结果.some(item => item.status === '成功')" class="批量结果说明">成功表示下单请求已受理，面单结果将在列表更新。</p>
      <ElTable :data="批量结果" max-height="400" border row-key="no" class="批量明细">
        <ElTableColumn prop="no" label="物流单号" min-width="220" />
        <ElTableColumn label="结果" width="100">
          <template #default="{ row }"><ElTag :type="row.status === '成功' ? 'success' : row.status === '失败' ? 'danger' : 'info'" size="small">{{ row.status }}</ElTag></template>
        </ElTableColumn>
        <ElTableColumn prop="reason" label="处理说明" min-width="240" />
      </ElTable>
      <template #footer><ElButton @click="批量结果打开 = false">关闭</ElButton></template>
    </ElDialog>

    <ElDialog v-model="预览打开" title="面单预览" width="min(486px, calc(100vw - 32px))" append-to-body>
      <p v-if="面单?.labelFormat === 'PDF'">PDF 面单可下载查看。</p>
      <img v-else-if="面单?.labelUri" class="模拟面单预览" :src="面单.labelUri" alt="本包裹物流面单" />
      <template #footer><a v-if="面单?.labelUri" class="el-button el-button--primary 面单下载" :href="面单.labelUri" :download="面单.labelFileRef"><ElIcon><Download /></ElIcon><span>下载面单</span></a></template>
    </ElDialog>
  </main>
</template>

<style scoped src="./仓配样式.css"></style>
<style scoped>
.物流工作台{display:flex;flex-direction:column;height:100%;min-height:0;min-width:0;color:#354963}
.物流工作台 .仓配卡片{display:flex;flex-direction:column;flex:1;min-height:0;border-color:#e6ebf2;border-radius:4px}
.物流工作台 .仓配状态栏{flex-shrink:0;min-height:48px;padding:0 12px;gap:6px}
.物流工作台 .仓配状态栏 button{padding:14px 12px 12px}
.物流筛选{flex-shrink:0;display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid #e9edf2}
.筛选操作{display:flex;align-items:center;gap:8px}
.筛选操作 :deep(.el-button + .el-button){margin-left:0}
.批量工具栏{display:flex;align-items:center;flex-shrink:0;min-height:48px;padding:8px 14px;border-bottom:1px solid #e8edf3;box-sizing:border-box}
.批量工具栏.已选{background:#f0f7ff}
.批量按钮组{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.批量按钮组 :deep(.el-button){margin:0;font-size:12px;height:30px;padding:0 12px}
.批量摘要{display:flex;flex-wrap:wrap;gap:8px 18px;margin-bottom:12px;font-size:13px;color:#6f7e92}
.批量摘要 b{color:#354963}
.批量结果说明{margin:0 0 12px;color:var(--el-text-color-secondary);font-size:12px}
.批量明细{font-size:12px}
.批量跳过{color:#a4652c}
.批量通过{color:#277754}
.物流表格区{flex:1;min-height:180px;min-width:0;overflow:hidden}
.物流工作台 .仓配分页{flex-shrink:0;border-top:1px solid #e9edf2;padding:10px 14px}
.仓配表格 .原因摘要,.仓配表格 .核查提示{display:block}
.仓配表格 .单号按钮{white-space:normal;overflow-wrap:anywhere;line-height:1.45;text-align:left}
.仓配表格 .来源单号{font-weight:500}
.仓配表格 .数字文本,.仓配表格 .次行{overflow-wrap:anywhere}
.行操作{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.行操作 :deep(.el-button + .el-button){margin-left:0}
.物流详情操作{display:flex;justify-content:flex-end;gap:8px}
.物流详情操作 :deep(.el-button + .el-button){margin-left:0}
.申请提示{margin-top:12px}
.渠道设置入口{margin-top:8px}
.作废原因{margin-top:16px}
.作废原因 label{display:block;margin-bottom:8px}
.作废原因 p{margin:8px 0 0;color:var(--el-text-color-secondary);font-size:12px;line-height:1.6}
.模拟面单预览{display:block;width:100%;height:auto}
.面单下载{color:var(--el-color-primary);text-decoration:none;margin-left:12px}
.面单下载.el-button{color:white}
</style>
