<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElButton, ElInput, ElTable, ElTableColumn, ElTag } from 'element-plus'
import NumberCopy from '@/组件/单号复制.vue'
import type { ReturnRecord } from '../eBay退换货申请/模型'
import { 格式化北京时间 } from '../订单处理/时间展示工具'
import type { AfterSaleRecord } from './会话'
import { addVerifiedReturnTracking, linkExistingReturnWarehouse, refreshReturnWarehouse, registrationDemoWarehouseNumber, retryReturnRegistration, returnRegistrationView, syncReturnRegistration } from './退货登记'
import { afterSaleAnnotation as annotation } from './标注'

const props = defineProps<{ record: AfterSaleRecord; source?: ReturnRecord; active: boolean }>()
const route = useRoute()
const router = useRouter()
const section = ref<HTMLElement>()
const feedback = ref('')
const edit = ref<'tracking' | 'link'>()
const trackingNumber = ref('')
const carrier = ref('')
const evidence = ref('')
const warehouseNumber = ref('')
const view = computed(() => returnRegistrationView(props.record, props.source))
const request = computed(() => view.value.attempt?.request)
const warehouse = computed(() => request.value?.warehouse ?? view.value.check?.warehouse)
const goods = computed(() => request.value?.goods ?? view.value.check?.goods)
const warehouseStatus = computed(() => view.value.attempt?.state ?? '—')
const manualNumber = computed(() => registrationDemoWarehouseNumber(props.record))
const canSupplement = computed(() => view.value.ready && !view.value.attempt && view.value.issues.includes('缺少退货跟踪号'))

watch(() => [props.record.no, props.active], () => { edit.value = undefined; feedback.value = '' })
watch(() => [route.query.section, props.active, props.record.no], async () => {
  if (props.active && route.query.section === 'return-registration') {
    await nextTick()
    section.value?.scrollIntoView?.({ block: 'nearest' })
  }
}, { immediate: true })

function lookup() {
  if (!props.active) return
  feedback.value = refreshReturnWarehouse(props.record) || '已读取模拟仓库回执。'
}
function validate() {
  if (!props.active || !props.source) return
  syncReturnRegistration(props.record, props.source)
  feedback.value = view.value.issues[0] || (view.value.status === '已创建' ? '已取得模拟仓库创建回执。' : '已重新校验，等待确认本次寄回。')
}
function retry() {
  if (!props.active || !props.source) return
  feedback.value = retryReturnRegistration(props.record, props.source) || '已取得模拟仓库创建回执。'
}
function submitSupplement() {
  if (!props.active || !props.source) return
  const error = addVerifiedReturnTracking(props.record, props.source, { trackingNumber: trackingNumber.value, carrier: carrier.value, evidence: evidence.value })
  feedback.value = error || '已保存本次登记的退货运单。'
  if (!error) edit.value = undefined
}
function submitLink() {
  if (!props.active || !props.source) return
  const error = linkExistingReturnWarehouse(props.record, props.source, warehouseNumber.value)
  feedback.value = error || '已关联仓库原退货单。'
  if (!error) edit.value = undefined
}
function openMapping() {
  if (!props.active || !props.source) return
  void router.push({ name: 'oms-ebay-return-address-mappings', query: { shopId: props.record.shopId, site: props.source.marketplaceId, back: route.fullPath } })
}
</script>

<template>
  <section ref="section" v-prototype="annotation('returnRegistration')" class="registration detail-section" aria-label="仓库退货登记">
    <div class="registration-title">
      <h3>仓库退货登记</h3>
      <ElTag size="small" :type="view.status === '已创建' ? 'success' : 'info'">{{ view.status }}</ElTag>
      <ElTag v-if="view.issues.length" size="small" type="warning">异常</ElTag>
    </div>
    <ul v-if="view.issues.length" class="registration-issues" aria-label="登记异常"><li v-for="issue in view.issues" :key="issue">{{ issue }}</li></ul>
    <p v-else-if="source && !view.attempt && !view.ready" class="registration-feedback">等待 eBay 确认买家需要寄回。</p>
    <dl v-if="view.check || view.attempt" class="registration-facts">
      <dt>退货仓</dt><dd>{{ warehouse ? `${warehouse.provider} · ${warehouse.warehouse}` : '—' }}</dd>
      <dt>仓库账号</dt><dd>{{ warehouse?.account || '—' }}</dd>
      <dt>退货跟踪号</dt><dd><NumberCopy v-if="request?.trackingNumber || view.check?.trackingNumber" :value="request?.trackingNumber || view.check?.trackingNumber || ''" label="退货跟踪号" /><span v-else>—</span></dd>
      <dt>原出库编号</dt><dd>{{ request?.originalNo ?? view.check?.originalNo ?? '—' }}</dd>
      <dt>退货地址</dt><dd class="registration-address">{{ request?.addressText ?? view.check?.addressText ?? '—' }}</dd>
      <dt>仓库退货单号</dt><dd><NumberCopy v-if="view.attempt?.number" :value="view.attempt.number" label="仓库退货单号" /><span v-else>{{ view.status === '已创建' ? '待回查' : '—' }}</span></dd>
      <dt v-if="view.attempt?.rma">仓方 RMA</dt><dd v-if="view.attempt?.rma"><NumberCopy :value="view.attempt.rma" label="仓方 RMA" /></dd>
      <dt>海外仓状态</dt><dd>{{ warehouseStatus }}</dd>
      <dt>最近成功同步</dt><dd>{{ view.attempt?.lookupAt ? 格式化北京时间(view.attempt.lookupAt) : '—' }}</dd>
    </dl>
    <ElTable v-if="goods?.length" :data="goods" size="small" border aria-label="本次登记商品">
      <ElTableColumn label="商品" prop="title" min-width="135" />
      <ElTableColumn label="仓库 SKU" prop="warehouseSku" min-width="135" />
      <ElTableColumn label="退货数量" prop="quantity" width="96" align="right" />
    </ElTable>
    <div class="registration-actions">
      <ElButton v-if="view.attempt?.phase === 'failed'" size="small" :disabled="!active || !view.ready" @click="retry">重试登记</ElButton>
      <ElButton v-else-if="view.attempt" size="small" :disabled="!active" @click="lookup">{{ view.attempt.phase === 'unknown' ? '查询创建结果' : '刷新仓库状态' }}</ElButton>
      <template v-else-if="source">
        <ElButton size="small" :disabled="!active || !view.ready || !!manualNumber" @click="validate">重新校验</ElButton>
        <ElButton v-if="canSupplement" size="small" :disabled="!active" @click="edit = 'tracking'">补录已核实运单</ElButton>
        <ElButton v-if="manualNumber" size="small" :disabled="!active" @click="edit = 'link'">关联已有仓单</ElButton>
        <ElButton v-if="!warehouse && view.check?.addressText" size="small" :disabled="!active" @click="openMapping">核对地址映射</ElButton>
      </template>
    </div>
    <div v-if="edit === 'tracking'" class="registration-form">
      <label>退货跟踪号<ElInput v-model="trackingNumber" maxlength="50" /></label>
      <label>承运商<ElInput v-model="carrier" maxlength="60" /></label>
      <label>凭证来源<ElInput v-model="evidence" maxlength="120" placeholder="例如买家回传面单" /></label>
      <ElButton type="primary" size="small" :disabled="!active" @click="submitSupplement">确认补录</ElButton>
      <ElButton size="small" @click="edit = undefined">取消</ElButton>
    </div>
    <div v-else-if="edit === 'link'" class="registration-form">
      <label>仓库退货单号<ElInput v-model="warehouseNumber" :placeholder="manualNumber" maxlength="100" /></label>
      <ElButton type="primary" size="small" :disabled="!active" @click="submitLink">确认关联</ElButton>
      <ElButton size="small" @click="edit = undefined">取消</ElButton>
    </div>
    <p v-if="feedback" class="registration-feedback" role="status">{{ feedback }}</p>
  </section>
</template>

<style scoped>
.registration { display: grid; gap: 10px; border: 1px solid #e5e9ef; border-radius: 5px; padding: 12px; }
.registration-title, .registration-actions, .registration-form { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.registration-title h3 { margin: 0; font-size: 14px; }
.registration-issues { margin: 0; padding: 5px 8px 5px 25px; color: #a35508; background: #fff8e9; }
.registration-facts { display: grid; grid-template-columns: minmax(92px, max-content) minmax(0, 1fr) minmax(92px, max-content) minmax(0, 1fr); gap: 7px 8px; margin: 0; }
.registration-facts dt { color: #687586; }
.registration-facts dd { margin: 0; overflow-wrap: anywhere; }
.registration-address { grid-column: span 3; }
.registration-actions :deep(.el-button), .registration-form :deep(.el-button) { margin: 0; }
.registration-form label { flex: 1 1 165px; }
.registration-form :deep(.el-input) { margin-top: 4px; }
.registration-feedback { margin: 0; color: #526274; }
@media (max-width: 640px) {
  .registration-facts { grid-template-columns: 100px minmax(0, 1fr); }
  .registration-address { grid-column: auto; }
}
</style>
