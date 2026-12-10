<script lang="ts">
import { shallowRef } from 'vue'
import { 创建沙盒核价单 } from './沙盒核价数据'
import type { CustomerServiceLog } from '@/组件/客服日志/日志工具'

// 同一原型会话内保留办理结果，切换页面后仍可回查。
const reviewOrders = shallowRef(创建沙盒核价单())
const operationLogs = shallowRef<Record<string, CustomerServiceLog[]>>({})
</script>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Picture } from '@element-plus/icons-vue'
import { ElAlert, ElButton, ElDialog, ElDrawer, ElEmpty, ElIcon, ElMessage,
  ElPagination, ElTable, ElTableColumn, ElTabPane, ElTabs, ElTag } from 'element-plus'
import FieldSearch from '@/组件/筛选/字段搜索.vue'
import MultiFilter from '@/组件/筛选/多选筛选.vue'
import { 命中多选, 命中字段搜索, 校验字段搜索, type 搜索字段, type 搜索模式 } from '@/组件/筛选/筛选工具'
import CopyNumber from '@/组件/单号复制.vue'
import OperationLog from '@/组件/客服日志/日志列表.vue'
import { createCustomerServiceLog, formatCustomerServiceLogTime } from '@/组件/客服日志/日志工具'
import ProductThumbnail from '@/页面/Temu在线商品/在线货品缩略图.vue'
import type { ProductRow } from '@/页面/Temu在线商品/在线商品模型'
import { 关联核价商品资料, 格式化核价金额, 核价操作限制, 核价状态标签, 模拟提交核价,
  type 核价单, type 核价动作, type 核价状态 } from './沙盒核价数据'
import { priceReviewAnnotation } from './标注'
import PriceReviewSubmissionDialog from './核价提交弹窗.vue'
import { 使用平台核价会话 } from './平台核价会话'
import { 平台核价单键, 平台核价请求错误, 提交结果名称, type 核价提交回执 } from './平台核价服务'

type StatusFilter = 核价状态 | 'all'
const states = [0, 1, 2, 3, 4, 5] as const satisfies readonly 核价状态[]
const statusTones = { 0: 'info', 1: 'warning', 2: 'success', 3: 'danger', 4: 'info', 5: 'primary' } as const
const nextStepByStatus: Record<Exclude<核价状态, 1>, string> = {
  0: '等待 Temu 返回核价结果。',
  2: '核价已通过，可核对平台结果及对应货品。',
  3: '可到 Temu 卖家中心核对驳回原因。',
  4: '本单已结束，可回查操作记录。',
  5: '等待 Temu 同步价格，再核对是否生效。',
}
const searchFields = [
  { value: 'orderId', label: '核价单号', kind: 'identifier' },
  { value: 'productName', label: '商品名称', kind: 'text' },
  { value: 'productId', label: 'SPU ID', kind: 'identifier' },
  { value: 'skcId', label: 'SKC ID', kind: 'identifier' },
  { value: 'skcCode', label: 'SKC 货号', kind: 'identifier' },
  { value: 'goodsSkuId', label: '货品 SKU ID', kind: 'identifier' },
  { value: 'platformSku', label: 'SKU 货号', kind: 'identifier' },
  { value: 'systemSku', label: '系统 SKU', kind: 'identifier' },
] satisfies 搜索字段[]
const statusOptions = [{ value: 'all' as const, label: '全部' }, ...states.map(value => ({ value, label: 核价状态标签[value] }))]
const platform = 使用平台核价会话()
const { mode, warning, refreshing, submitting } = platform
const live = computed(() => mode.value === 'live')
const currentOrders = computed(() => mode.value === 'demo' ? reviewOrders.value : platform.orders.value)
onMounted(platform.refresh)

const catalogOrders = computed(() => 关联核价商品资料(currentOrders.value).map(order => {
  const products = new Map<string, ProductRow>()
  let missingSkuCount = 0
  for (const line of order.skuLines) {
    const product = line.catalogProduct
    if (!product) missingSkuCount++
    else if (!products.has(product.goodsId)) products.set(product.goodsId, product)
  }
  return { ...order, products: [...products.values()], missingSkuCount }
}))
const shopOptions = computed(() => [...new Map(currentOrders.value.map(order => [order.shopId, order.shopName]))]
  .map(([value, label]) => ({ value, label })))
const siteOptions = computed(() => [...new Map(currentOrders.value.map(order => [order.siteCode, order.siteName]))]
  .map(([value, label]) => ({ value, label })))

const defaultStatus = 1
const activeStatus = ref<StatusFilter>(defaultStatus)
const defaultFilters = () => ({ field: 'orderId', mode: 'contains' as 搜索模式, query: '', shops: [] as string[], sites: [] as string[] })
const filters = reactive(defaultFilters())
const applied = ref(defaultFilters())
const page = ref(1)
const pageSize = ref(20)

function applyFilters() {
  const field = searchFields.find(item => item.value === filters.field)
  const error = 校验字段搜索(filters.query, filters.mode, field?.kind ?? 'identifier')
  if (error) return void ElMessage.warning(error)
  applied.value = { ...filters }
  page.value = 1
}

function resetFilters() {
  Object.assign(filters, defaultFilters())
  activeStatus.value = defaultStatus
  applyFilters()
}

function matchesSearch(order: 核价单) {
  const { field, query, mode } = applied.value
  if (!query.trim()) return true
  const kind = searchFields.find(item => item.value === field)?.kind
  if (field === 'goodsSkuId' || field === 'platformSku' || field === 'systemSku' || field === 'skcId' || field === 'skcCode') {
    return order.skuLines.some(line => 命中字段搜索(line[field], query, mode, kind))
  }
  if (field === 'productName' || field === 'productId') {
    const property = field === 'productName' ? 'title' : 'goodsId'
    return order.skuLines.some(line => 命中字段搜索(line.catalogProduct?.[property], query, mode, kind))
  }
  return field === 'orderId' && 命中字段搜索(order.orderId, query, mode, kind)
}

const queriedOrders = computed(() => catalogOrders.value.filter(order =>
  命中多选(applied.value.shops, order.shopId) && 命中多选(applied.value.sites, order.siteCode) && matchesSearch(order)))
const statusTabs = computed(() => {
  const orders = queriedOrders.value
  const counts = new Map<核价状态, number>()
  for (const order of orders) counts.set(order.status, (counts.get(order.status) ?? 0) + 1)
  return statusOptions.map(option => ({
    ...option,
    count: option.value === 'all' ? orders.length : (counts.get(option.value) ?? 0),
  }))
})
const resultOrders = computed(() => activeStatus.value === 'all'
  ? queriedOrders.value
  : queriedOrders.value.filter(order => order.status === activeStatus.value))
const visibleOrders = computed(() => resultOrders.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
const reviewTable = ref<{ clearSelection: () => void }>()
const checkedOrders = shallowRef<核价单[]>([])
const batchAvailable = computed(() => activeStatus.value === defaultStatus)

function clearReviewSelection() {
  checkedOrders.value = []
  reviewTable.value?.clearSelection()
}

watch(activeStatus, () => { page.value = 1 })
watch([activeStatus, applied, page, pageSize], clearReviewSelection)
watch([resultOrders, pageSize], ([orders, size]) => {
  page.value = Math.min(page.value, Math.max(1, Math.ceil(orders.length / size)))
})

const drawerOpen = ref(false)
const selectedKey = ref('')
const reviewKey = (order: 核价单) => order.version
  ? 平台核价单键(order.shopId, order.orderId) : JSON.stringify([order.shopId, order.siteCode, order.orderId])
const selectedOrder = computed(() => catalogOrders.value.find(order => reviewKey(order) === selectedKey.value))
const selectedLogs = computed(() => live.value
  ? platform.attempts.value.filter(attempt => 平台核价单键(attempt.shopId, attempt.orderId) === selectedKey.value).map(liveSubmissionLog)
  : operationLogs.value[selectedKey.value] ?? [])
const confirmRestriction = computed(() => selectedOrder.value && 核价操作限制(selectedOrder.value, 'confirm'))
const requoteRestriction = computed(() => selectedOrder.value && 核价操作限制(selectedOrder.value, 'requote'))
const nextStep = computed(() => {
  const order = selectedOrder.value
  if (!order) return ''
  if (live.value && platform.locked(order)) return '请先回查原提交结果。'
  if (order.status !== 1) return nextStepByStatus[order.status]
  const actions = [
    !confirmRestriction.value ? '接受建议价后等待价格同步。' : '',
    !requoteRestriction.value ? '重新报价后等待 Temu 再次核价。' : '',
  ]
  return actions.join('') || '请核对核价单的报价资料与当前操作条件。'
})

function openDetails(order: 核价单) {
  selectedKey.value = reviewKey(order)
  drawerOpen.value = true
}

type Submission = { order: 核价单; action: 核价动作 }
const submissionOpen = ref(false)
const batchSubmission = ref(false)
const requestedOrders = shallowRef<核价单[]>([])
const actionTitles = { confirm: '接受建议价', requote: '重新报价' } as const
const operatorName = '运营专员'
const actionError = ref('')
const resultDialogOpen = ref(false)
const resultRows = shallowRef<核价提交回执[]>([])
const resultError = ref('')
const resultTones = { sent: 'info', pending: 'warning', confirmed: 'success', rejected: 'danger', not_sent: 'info' } as const

const formatOriginal = (order: 核价单) => 格式化核价金额(order.originalAmountMinor, order.originalCurrency)
const formatSuggestion = (order: 核价单) => 格式化核价金额(order.suggestedAmountMinor, order.suggestedCurrency)

function canSubmit(order: 核价单): boolean {
  if (mode.value !== 'demo' && (!live.value || !platform.loaded.value || refreshing.value ||
      submitting.value || !order.version || platform.locked(order))) return false
  return !核价操作限制(order, 'confirm') || !核价操作限制(order, 'requote')
}

function openSubmission(orders: 核价单[], batch = false) {
  if (!orders.length || orders.some(order => !canSubmit(order))) return
  requestedOrders.value = orders.slice()
  batchSubmission.value = batch
  actionError.value = ''
  submissionOpen.value = true
}

function openBatchSubmission() {
  if (!batchAvailable.value) return
  const checked = new Set(checkedOrders.value.map(reviewKey))
  openSubmission(visibleOrders.value.filter(order => checked.has(reviewKey(order))), true)
}

function submissionLog(current: 核价单, action: 核价动作, submittedAt: string) {
  const summary = [`原申报价 ${formatOriginal(current)} · 平台建议价 ${formatSuggestion(current)}`]
  if (action.type === 'confirm') {
    summary.push(`接受 ${formatSuggestion(current)} · 涉及 ${current.skuLines.length} 个货品 SKU`)
  } else {
    summary.push(...action.prices.map(line =>
      `货品 SKU ${line.goodsSkuId}　新申报价 ${格式化核价金额(line.amountMinor, current.originalCurrency)}`))
    summary.push(`重报原因 ${action.reason}`)
  }
  return createCustomerServiceLog(operatorName, actionTitles[action.type], summary.join('\n'), '已提交', submittedAt)
}

function liveSubmissionLog(attempt: 核价提交回执): CustomerServiceLog {
  const lines = [attempt.message]
  const quote = attempt.submittedQuote
  if (quote) {
    lines.push(`原申报价 ${格式化核价金额(quote.originalAmountMinor, quote.originalCurrency)} · 平台建议价 ${格式化核价金额(quote.suggestedAmountMinor, quote.suggestedCurrency)}`)
  }
  if (attempt.action.type === 'requote') {
    lines.push(...attempt.action.prices.map(line =>
      `货品 SKU ${line.goodsSkuId}　新申报价 ${格式化核价金额(line.amountMinor, quote?.originalCurrency ?? attempt.order?.originalCurrency ?? null)}`))
    lines.push(`重报原因 ${attempt.action.reason}`)
  }
  if (attempt.requestId) lines.push(`Temu 请求号 ${attempt.requestId}`)
  return { id: attempt.id, at: attempt.submittedAt, action: actionTitles[attempt.action.type],
    content: lines.join('\n'), result: 提交结果名称[attempt.status] }
}

function liveReceipt(order: 核价单) {
  return platform.latest.value.get(reviewKey(order))
}

function canRecheck(shopId: string, orderId: string) {
  const key = 平台核价单键(shopId, orderId)
  return live.value && (platform.latest.value.has(key) || platform.unacknowledged.value.has(key))
}

function checkingOrder(shopId: string, orderId: string) {
  return platform.checking.value.has(平台核价单键(shopId, orderId))
}

async function recheckOrder(shopId: string, orderId: string) {
  resultError.value = ''
  try {
    const attempts = await platform.recheck(shopId, orderId)
    if (!attempts) return
    const [receipt] = attempts
    if (!receipt) {
      ElMessage.info('未找到本次提交记录。')
      return
    }
    resultRows.value = resultRows.value.map(row => row.shopId === shopId && row.orderId === orderId ? receipt : row)
    if (!resultDialogOpen.value) ElMessage.info(receipt.message)
  } catch (error) {
    const message = error instanceof 平台核价请求错误 ? error.message : '回查失败，请稍后回查原单。'
    if (resultDialogOpen.value) resultError.value = message
    else ElMessage.error(message)
  }
}

function refreshLiveOrders() {
  clearReviewSelection()
  void platform.refresh()
}

async function submitLiveOrders(submissions: Submission[]) {
  const items = submissions.map(({ order, action }) => ({
    shopId: order.shopId, orderId: order.orderId, version: order.version ?? '', action,
  }))
  try {
    resultRows.value = await platform.submit(items)
    clearReviewSelection()
    submissionOpen.value = false
    resultError.value = ''
    resultDialogOpen.value = true
  } catch (error) {
    const pending = items.some(item => canRecheck(item.shopId, item.orderId) &&
      platform.unacknowledged.value.has(平台核价单键(item.shopId, item.orderId)))
    if (pending) {
      actionError.value = '未收到提交结果。请关闭窗口，回查每张原核价单后再办理。'
      clearReviewSelection()
      return
    }
    actionError.value = error instanceof 平台核价请求错误 ? error.message : '提交失败，请核对核价服务。'
  }
}

function submitOrders(submissions: Submission[]) {
  if (!submissionOpen.value || submitting.value) return
  if (live.value) {
    if (requestedOrders.value.some(order => !canSubmit(order))) {
      actionError.value = '本次核价单暂不可提交，请回查原单并重新打开。'
      return
    }
    void submitLiveOrders(submissions)
    return
  }
  if (mode.value === 'demo') submitDemoOrders(submissions)
}

function submitDemoOrders(submissions: Submission[]) {
  if (!submissionOpen.value) return
  const actions = new Map(submissions.map(({ order, action }) => [reviewKey(order), action]))
  if (actions.size !== submissions.length || actions.size !== requestedOrders.value.length) {
    actionError.value = '本次提交的核价单不完整，请重新打开窗口。'
    return
  }

  const currentOrders = new Map(reviewOrders.value.map(order => [reviewKey(order), order]))
  const updated = new Map<string, 核价单>()
  const logs = { ...operationLogs.value }
  const submittedAt = new Date().toISOString()
  for (const previous of requestedOrders.value) {
    const key = reviewKey(previous)
    const current = currentOrders.get(key)
    const action = actions.get(key)
    if (!action || !current || current.status !== previous.status || current.updatedAt !== previous.updatedAt) {
      actionError.value = `核价单 ${previous.orderId} 已更新，请关闭窗口并重新查看。`
      return
    }

    const response = 模拟提交核价(current, action, submittedAt)
    if (!response.ok) {
      actionError.value = `核价单 ${current.orderId}：${response.message}`
      return
    }
    updated.set(key, response.order)
    logs[key] = [submissionLog(current, action, submittedAt), ...(logs[key] ?? [])]
  }

  operationLogs.value = logs
  reviewOrders.value = reviewOrders.value.map(order => updated.get(reviewKey(order)) ?? order)
  clearReviewSelection()
  submissionOpen.value = false
  if (batchSubmission.value) {
    ElMessage.success(`已提交 ${updated.size} 张核价单`)
    return
  }
  const [submitted] = updated.values()
  ElMessage.success(submitted?.status === 5 ? '已提交建议价，等待价格同步' : '已提交新的申报价，等待平台核价')
}
</script>

<template>
  <section class="review-workbench" aria-label="Temu半托管核价">
    <div v-prototype="priceReviewAnnotation.statusTabs" class="review-status-tabs">
      <ElTabs v-model="activeStatus" aria-label="核价状态">
        <ElTabPane v-for="option in statusTabs" :key="option.value" :name="option.value">
          <template #label>
            <span class="status-tab-label" :title="option.value === 'all' ? undefined : `平台状态码 ${option.value}`">
              <span>{{ option.label }}</span>
              <span class="status-tab-count">{{ option.count }}</span>
            </span>
          </template>
        </ElTabPane>
      </ElTabs>
    </div>

    <div v-prototype="priceReviewAnnotation.filters" class="review-filters" aria-label="核价单筛选">
      <FieldSearch v-model="filters.query" v-model:field="filters.field" v-model:mode="filters.mode"
        :fields="searchFields" :width="370" aria-prefix="Temu核价" @search="applyFilters" />
      <MultiFilter v-model="filters.shops" :options="shopOptions" placeholder="店铺" :width="144" />
      <MultiFilter v-model="filters.sites" :options="siteOptions" placeholder="经营站点" :width="112" />
      <div class="review-actions">
        <ElButton type="primary" @click="applyFilters">查询</ElButton>
        <ElButton @click="resetFilters">重置</ElButton>
        <ElButton v-if="live || mode === 'unavailable'" :loading="refreshing" :disabled="submitting || platform.checking.value.size > 0"
          @click="refreshLiveOrders">同步核价单</ElButton>
        <ElTag v-if="mode === 'demo'" type="info" effect="plain" size="small">演示模式</ElTag>
      </div>
    </div>

    <div v-if="warning" class="review-service-notice">
      <ElAlert :title="warning" type="warning" show-icon :closable="false" />
    </div>

    <div v-if="batchAvailable" v-prototype="priceReviewAnnotation.batch" class="review-batch">
      <ElButton type="primary" :disabled="!checkedOrders.length" @click="openBatchSubmission">批量核价</ElButton>
      <span v-if="checkedOrders.length" class="secondary" aria-live="polite">已选 {{ checkedOrders.length }} 张核价单</span>
    </div>

    <div v-prototype="priceReviewAnnotation.list" class="review-table" data-testid="temu-price-review-list">
      <ElTable ref="reviewTable" :data="visibleOrders" :row-key="reviewKey" height="100%" aria-label="Temu半托管核价单列表"
        @selection-change="checkedOrders = $event">
        <ElTableColumn v-if="batchAvailable" type="selection" :selectable="canSubmit" width="44" />
        <ElTableColumn label="商品" min-width="226">
          <template #default="{ row }">
            <div class="review-products">
              <div v-for="product in row.products" :key="product.goodsId" class="product-identity">
                <ProductThumbnail :row="product" />
                <div class="cell-stack product-identifiers">
                  <ElButton class="review-link" link type="primary" :title="product.title"
                    @click="openDetails(row as 核价单)">{{ product.title }}</ElButton>
                  <span class="secondary numeric">SPU ID {{ product.goodsId }}</span>
                </div>
              </div>
              <div v-if="!row.products.length" class="product-identity">
                <span class="thumbnail-placeholder" aria-hidden="true"><ElIcon><Picture /></ElIcon></span>
                <div class="cell-stack product-identifiers"><span class="secondary">商品资料待匹配</span><span class="secondary">SPU ID —</span></div>
              </div>
              <span v-else-if="row.missingSkuCount" class="secondary product-footnote">{{ row.missingSkuCount }} 个 SKU 的商品资料待匹配</span>
              <CopyNumber class="order-number numeric product-footnote" :value="row.orderId" label="核价单号">核价单号 {{ row.orderId }}</CopyNumber>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="店铺 / 经营站点" min-width="143">
          <template #default="{ row }">
            <div class="cell-stack"><span :title="row.shopName">{{ row.shopName }}</span><span class="secondary">{{ row.siteName }}</span></div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="核价货品" min-width="296">
          <template #default="{ row }">
            <ul v-if="row.skuLines.length" class="review-variants">
              <li v-for="line in row.skuLines" :key="line.goodsSkuId" class="variant-line">
                <div class="cell-stack">
                  <span class="numeric">货品 SKU ID {{ line.goodsSkuId }}</span>
                  <span class="secondary" :title="line.platformSku">SKU 货号 {{ line.platformSku || '—' }}</span>
                  <span v-if="line.specification" class="secondary" :title="line.specification">{{ line.specification }}</span>
                </div>
                <div class="cell-stack">
                  <span class="numeric">SKC ID {{ line.skcId || '—' }}</span>
                  <span class="secondary" :title="line.skcCode">SKC 货号 {{ line.skcCode || '—' }}</span>
                </div>
              </li>
            </ul>
            <span v-else class="secondary">—</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="申报价" min-width="100" align="right">
          <template #default="{ row }">
            <span class="numeric">{{ formatOriginal(row as 核价单) }}</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="平台建议价" min-width="104" align="right">
          <template #default="{ row }">
            <span class="numeric suggestion">{{ formatSuggestion(row as 核价单) }}</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="核价状态" width="125">
          <template #default="{ row }">
            <div class="review-status-stack">
              <ElTag :type="statusTones[row.status as 核价状态]" effect="plain" size="small"
                :title="`平台状态码 ${row.status}`">{{ 核价状态标签[row.status as 核价状态] }}</ElTag>
              <span v-if="liveReceipt(row as 核价单)" class="secondary" :title="liveReceipt(row as 核价单)?.message">
                {{ 提交结果名称[liveReceipt(row as 核价单)!.status] }}
              </span>
              <span v-else-if="platform.unacknowledged.value.has(reviewKey(row as 核价单))" class="secondary">待核查</span>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="操作" :width="live ? 174 : 136" fixed="right">
          <template #default="{ row }">
            <div class="review-actions">
              <ElButton link type="primary" :aria-label="'查看核价单 ' + row.orderId" @click="openDetails(row as 核价单)">查看</ElButton>
              <ElButton v-if="canSubmit(row as 核价单)" link type="primary" :aria-label="'提交核价单 ' + row.orderId"
                @click="openSubmission([row as 核价单])">提交核价</ElButton>
              <ElButton v-if="canRecheck(row.shopId, row.orderId)" link type="primary"
                :loading="checkingOrder(row.shopId, row.orderId)" :disabled="submitting || refreshing"
                :aria-label="'回查核价单 ' + row.orderId" @click="recheckOrder(row.shopId, row.orderId)">回查结果</ElButton>
            </div>
          </template>
        </ElTableColumn>
        <template #empty>
          <ElEmpty :image-size="76" :description="refreshing ? '正在读取核价单' : '暂无符合条件的核价单'" />
        </template>
      </ElTable>
    </div>

    <footer class="review-footer">
      <ElPagination v-model:current-page="page" v-model:page-size="pageSize" :total="resultOrders.length"
        :page-sizes="[20, 50, 100]" layout="total, sizes, prev, pager, next" background size="small" />
    </footer>
  </section>

  <ElDrawer v-model="drawerOpen" title="核价单详情" size="min(960px, 95vw)" append-to-body destroy-on-close class="price-review-drawer">
    <div v-if="selectedOrder" v-prototype="priceReviewAnnotation.detail" data-testid="temu-price-review-detail">
      <header class="review-context">
        <div class="product-identity drawer-product">
          <ProductThumbnail v-if="selectedOrder.catalogProduct" :row="selectedOrder.catalogProduct" />
          <span v-else class="thumbnail-placeholder" aria-hidden="true"><ElIcon><Picture /></ElIcon></span>
          <div>
            <h2>{{ selectedOrder.productName || (selectedOrder.products.length ? '核价商品' : '商品资料待匹配') }}</h2>
            <CopyNumber class="order-number numeric" :value="selectedOrder.orderId" label="核价单号">核价单号 {{ selectedOrder.orderId }}</CopyNumber>
          </div>
        </div>
      </header>
      <dl class="review-meta">
        <div><dt>店铺</dt><dd>{{ selectedOrder.shopName }}</dd></div>
        <div><dt>经营站点</dt><dd>{{ selectedOrder.siteName }}</dd></div>
        <div v-if="selectedOrder.siteIds?.length"><dt>站点 ID</dt><dd>{{ selectedOrder.siteIds.join('、') }}</dd></div>
        <div><dt>SPU ID</dt><dd>{{ selectedOrder.productId || '—' }}</dd></div>
      </dl>

      <div class="review-facts" aria-label="核价单价格与状态">
        <div class="review-fact"><span>申报价</span><strong class="numeric">{{ formatOriginal(selectedOrder) }}</strong></div>
        <div class="review-fact"><span>平台建议价</span><strong class="numeric suggestion">{{ formatSuggestion(selectedOrder) }}</strong></div>
        <div class="review-fact review-next-step">
          <div class="state-line">
            <ElTag :type="statusTones[selectedOrder.status]" effect="plain" size="small">{{ 核价状态标签[selectedOrder.status] }}</ElTag>
            <span class="secondary">平台状态码 {{ selectedOrder.status }}</span>
          </div>
          <p>{{ nextStep }}</p>
          <p v-if="liveReceipt(selectedOrder)" class="secondary">{{ liveReceipt(selectedOrder)?.message }}</p>
        </div>
      </div>

      <section class="review-detail-section">
        <h3>核价货品 <span>{{ selectedOrder.skuLines.length }} 个 SKU</span></h3>
        <ElTable :data="selectedOrder.skuLines" row-key="goodsSkuId" size="small" aria-label="核价货品 SKU 明细">
          <ElTableColumn label="商品 / SPU ID" min-width="155">
            <template #default="{ row }">
              <div class="product-identity sku-product">
                <ProductThumbnail v-if="row.catalogProduct" :row="row.catalogProduct" />
                <span v-else class="thumbnail-placeholder" aria-hidden="true"><ElIcon><Picture /></ElIcon></span>
                <div class="cell-stack">
                  <span :title="row.catalogProduct?.title">{{ row.catalogProduct?.title || '待匹配' }}</span>
                  <span class="secondary numeric">{{ row.catalogProduct?.goodsId || '—' }}</span>
                </div>
              </div>
            </template>
          </ElTableColumn>
          <ElTableColumn prop="goodsSkuId" label="货品 SKU ID" min-width="116" show-overflow-tooltip />
          <ElTableColumn label="SKU 货号" min-width="133" show-overflow-tooltip>
            <template #default="{ row }">{{ row.platformSku || '—' }}</template>
          </ElTableColumn>
          <ElTableColumn label="规格" min-width="111" show-overflow-tooltip>
            <template #default="{ row }">{{ row.specification || '—' }}</template>
          </ElTableColumn>
          <ElTableColumn label="SKC ID / 货号" min-width="136">
            <template #default="{ row }">
              <div class="cell-stack">
                <span class="numeric" :title="row.skcId">{{ row.skcId || '—' }}</span>
                <span class="secondary" :title="row.skcCode">{{ row.skcCode || '—' }}</span>
              </div>
            </template>
          </ElTableColumn>
          <ElTableColumn label="系统 SKU" min-width="125">
            <template #default="{ row }"><span :title="row.systemSku">{{ row.systemSku || '—' }}</span></template>
          </ElTableColumn>
        </ElTable>
      </section>

      <OperationLog :key="selectedKey" :entries="selectedLogs" :collapsed="false" />
    </div>
    <template v-if="selectedOrder && (selectedOrder.status === 1 || canRecheck(selectedOrder.shopId, selectedOrder.orderId))" #footer>
      <div class="drawer-actions">
        <ElButton v-if="canRecheck(selectedOrder.shopId, selectedOrder.orderId)"
          :loading="checkingOrder(selectedOrder.shopId, selectedOrder.orderId)" :disabled="submitting || refreshing"
          @click="recheckOrder(selectedOrder.shopId, selectedOrder.orderId)">回查结果</ElButton>
        <ElButton v-if="canSubmit(selectedOrder)" type="primary" @click="openSubmission([selectedOrder])">提交核价</ElButton>
        <span v-else-if="selectedOrder.status === 1 && !platform.locked(selectedOrder)" class="secondary">{{ confirmRestriction || requoteRestriction }}</span>
      </div>
    </template>
  </ElDrawer>

  <PriceReviewSubmissionDialog v-model:open="submissionOpen" :orders="requestedOrders" :batch="batchSubmission" :error="actionError"
    :busy="submitting" @submit="submitOrders" />

  <ElDialog v-model="resultDialogOpen" title="核价提交结果" width="min(960px, 94vw)" append-to-body destroy-on-close>
    <ElAlert v-if="resultError" :title="resultError" type="warning" :closable="false" />
    <ElTable :data="resultRows" row-key="id" max-height="65vh" aria-label="逐单核价提交结果">
      <ElTableColumn label="核价单" min-width="152">
        <template #default="{ row }">
          <div class="cell-stack">
            <span class="numeric">{{ row.orderId }}</span>
            <span class="secondary">{{ row.order?.shopName ?? shopOptions.find(shop => shop.value === row.shopId)?.label ?? row.shopId }}</span>
          </div>
        </template>
      </ElTableColumn>
      <ElTableColumn label="操作" width="112">
        <template #default="{ row }">{{ actionTitles[row.action.type as 核价动作['type']] }}</template>
      </ElTableColumn>
      <ElTableColumn label="提交结果" min-width="230">
        <template #default="{ row }">
          <ElTag :type="resultTones[row.status as 核价提交回执['status']]" effect="plain" size="small">
            {{ 提交结果名称[row.status as 核价提交回执['status']] }}
          </ElTag>
          <div class="receipt-message">{{ row.message }}</div>
        </template>
      </ElTableColumn>
      <ElTableColumn label="最近回查" width="160">
        <template #default="{ row }">{{ row.checkedAt ? formatCustomerServiceLogTime(row.checkedAt) : '—' }}</template>
      </ElTableColumn>
      <ElTableColumn label="平台状态" width="108">
        <template #default="{ row }">{{ row.order && row.checkedAt ? 核价状态标签[row.order.status as 核价状态] : '—' }}</template>
      </ElTableColumn>
      <ElTableColumn label="回查" width="90">
        <template #default="{ row }">
          <ElButton v-if="canRecheck(row.shopId, row.orderId)" link type="primary" :loading="checkingOrder(row.shopId, row.orderId)"
            @click="recheckOrder(row.shopId, row.orderId)">回查结果</ElButton>
          <span v-else>—</span>
        </template>
      </ElTableColumn>
    </ElTable>
    <template #footer><ElButton @click="resultDialogOpen = false">关闭</ElButton></template>
  </ElDialog>
</template>

<style scoped>
.review-workbench {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  min-height: 0;
  box-sizing: border-box;
  border: 1px solid #e5eaf1;
  border-radius: 4px;
  background: #fff;
  font-size: 13px;
  color: var(--yy-text-regular);
}

.review-status-tabs, .review-filters, .review-service-notice, .review-batch, .review-footer { flex: none; }
.review-status-tabs { min-width: 0; padding: 0 16px; border-bottom: 1px solid var(--yy-border-light); }
.review-status-tabs :deep(.el-tabs__header) { margin: 0; }
.review-status-tabs :deep(.el-tabs__nav-wrap::after), .review-status-tabs :deep(.el-tabs__content) { display: none; }
.review-status-tabs :deep(.el-tabs__item) { height: 40px; font-size: 13px; }
.review-status-tabs :deep(.el-tabs__item.is-active) { font-weight: 600; }
.status-tab-label { display: inline-flex; align-items: center; gap: 6px; }
.status-tab-count {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px;
  color: var(--yy-text-secondary); background: #f0f2f5;
  font-size: 11px; font-weight: 500; font-variant-numeric: tabular-nums;
}
.review-status-tabs :deep(.el-tabs__item.is-active .status-tab-count) {
  color: var(--el-color-primary); background: var(--el-color-primary-light-9);
}
.review-filters, .review-actions, .review-batch, .drawer-actions { display: flex; gap: 8px; align-items: center; }
.review-filters { flex-wrap: wrap; padding: 14px 16px 12px; }
.review-service-notice { padding: 0 16px 10px; }
.review-batch { padding: 0 16px 10px; }
.review-actions .el-button, .drawer-actions .el-button { margin: 0; }
.review-table { flex: 1; min-width: 0; min-height: 0; padding: 0 15px; }
.review-table :deep(.el-table), .review-detail-section :deep(.el-table) { font-size: 12px; }
:deep(th.el-table__cell) { background: #f5f7fa; color: var(--yy-text-heading); }
:deep(th .cell) { white-space: nowrap; }
.review-table :deep(td.el-table__cell) { padding: 10px 0; }
.cell-stack { display: grid; min-width: 0; gap: 3px; line-height: 18px; }
.cell-stack > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.numeric { white-space: nowrap; font-variant-numeric: tabular-nums; }
.review-products { display: grid; min-width: 0; gap: 4px; }
.product-footnote { justify-self: start; margin-left: 52px; }
.product-identity { display: flex; align-items: center; gap: 10px; min-width: 0; }
.product-identifiers { gap: 2px; }
.thumbnail-placeholder {
  display: grid;
  place-items: center;
  flex: 0 0 42px;
  width: 42px;
  height: 42px;
  border-radius: 4px;
  background: #f2f5f9;
  color: #a1adbd;
  font-size: 17px;
}
.review-link.el-button { justify-self: start; min-width: 0; max-width: 100%; height: auto; padding: 0; line-height: 18px; font-size: 13px; font-weight: 600; }
.review-link :deep(span) { display: block; overflow: hidden; text-overflow: ellipsis; }
.order-number { color: var(--yy-text-secondary); font-size: 12px; }
.order-number :deep(.number-copy-button) { width: 20px; height: 20px; padding: 3px; font-size: 12px; }
.review-variants { margin: 0; padding: 0; list-style: none; }
.variant-line { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 10px; padding: 5px 0; }
.variant-line:first-child { padding-top: 0; }
.variant-line:last-child { padding-bottom: 0; }
.variant-line + .variant-line { border-top: 1px solid var(--yy-border-light); }
.variant-line .cell-stack { gap: 1px; line-height: 17px; }
.suggestion { font-weight: 600; color: var(--yy-text-heading); }
.review-footer { display: flex; justify-content: flex-end; padding: 11px 16px; border-top: 1px solid var(--yy-border-light); }
.drawer-product :deep(.goods-image), .drawer-product .thumbnail-placeholder { flex-basis: 56px; width: 56px; height: 56px; }
.sku-product { gap: 6px; }
.sku-product :deep(.goods-image), .sku-product .thumbnail-placeholder { flex-basis: 30px; width: 30px; height: 30px; }
.review-context h2 { margin: 0 0 6px; color: var(--yy-text-heading); font-size: 16px; overflow-wrap: anywhere; }
.secondary { color: var(--yy-text-secondary); font-size: 12px; }
.review-meta { display: flex; flex-wrap: wrap; gap: 9px 22px; margin: 15px 0 0; font-size: 12px; }
.review-meta div { display: flex; align-items: baseline; gap: 6px; }
.review-meta dt { color: var(--yy-text-secondary); }
.review-meta dd { margin: 0; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.review-facts {
  display: grid;
  grid-template-columns: minmax(110px, 1fr) minmax(110px, 1fr) minmax(218px, 2.2fr);
  margin-top: 16px;
  border: 1px solid var(--yy-border-light);
  border-radius: 4px;
  background: #f7f9fc;
}
.review-fact { display: grid; align-content: start; gap: 6px; padding: 12px 14px; color: var(--yy-text-regular); font-size: 12px; }
.review-fact + .review-fact { border-left: 1px solid var(--yy-border-light); }
.review-fact strong { color: var(--yy-text-heading); font-size: 16px; font-weight: 600; }
.state-line { display: flex; flex-wrap: wrap; gap: 5px 8px; align-items: center; }
.review-next-step p { margin: 0; color: var(--yy-text-regular); line-height: 1.5; }
.review-detail-section { margin-top: 20px; }
.review-detail-section h3 { margin: 0 0 10px; color: var(--yy-text-heading); font-size: 14px; }
.review-detail-section h3 span { margin-left: 7px; color: var(--yy-text-secondary); font-size: 12px; font-weight: 400; }
.drawer-actions { justify-content: flex-end; }
.drawer-actions .secondary { margin-right: auto; text-align: left; }
.review-status-stack { display: grid; justify-items: start; gap: 4px; }
.receipt-message { margin-top: 4px; overflow-wrap: anywhere; }

@media (max-width: 540px) {
  .review-facts { grid-template-columns: 1fr 1fr; }
  .review-fact.review-next-step { grid-column: 1 / -1; border-top: 1px solid var(--yy-border-light); border-left: 0; }
}
</style>
