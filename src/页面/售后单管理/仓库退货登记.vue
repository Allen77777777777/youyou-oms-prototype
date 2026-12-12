<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElButton, ElInput, ElTable, ElTableColumn, ElTag } from 'element-plus'
import NumberCopy from '@/组件/单号复制.vue'
import type { ReturnRecord } from '../eBay退换货申请/模型'
import { 格式化北京时间 } from '../订单处理/时间展示工具'
import FieldHelp from '../仓配管理/渠道字段说明.vue'
import { activeAfterSaleActor, canViewAfterSale, type AfterSaleRecord } from './会话'
import {
  addVerifiedReturnTracking, linkExistingReturnWarehouse, pauseReturnRegistration, previewVerifiedReturnTracking,
  refreshReturnWarehouse, registrationDemoWarehouseNumber, resumeReturnRegistration, returnRegistrationView, syncReturnRegistration,
} from './退货登记'
import { afterSaleAnnotation as annotation } from './标注'

const props = defineProps<{ record: AfterSaleRecord; source?: ReturnRecord; active: boolean }>()
const route = useRoute()
const router = useRouter()
const section = ref<HTMLElement>()
const feedback = ref('')
const edit = ref<'tracking' | 'link' | 'pause' | 'resume' | 'submit'>()
const tracking = reactive({ trackingNumber: '', carrier: '', evidence: '' })
const warehouseNumber = ref('')
const readable = computed(() => canViewAfterSale(props.record) && !!props.source && !props.source.detail?.contentOnHold &&
  props.source.shopId === props.record.shopId && props.source.id === props.record.returnId &&
  (!props.source.orderNo || props.source.orderNo === props.record.orderNo))
const enabled = computed(() => props.active && readable.value)
const view = computed(() => returnRegistrationView(props.record, props.source))
const request = computed(() => view.value.attempt?.request)
const warehouse = computed(() => request.value?.warehouse ?? view.value.check?.warehouse)
const warehouseName = computed(() => warehouse.value ? `${warehouse.value.provider} · ${warehouse.value.warehouse}` : '—')
const changedAddress = computed(() => request.value && view.value.check?.addressText &&
  request.value.addressText.toUpperCase() !== view.value.check.addressText.toUpperCase())
const changedTracking = computed(() => request.value && view.value.check?.trackingNumber &&
  (view.value.check.trackingNumber !== view.value.registrationTracking || view.value.check.carrier !== request.value.carrier))
const preview = computed(() => edit.value === 'tracking' && enabled.value && props.source && view.value.canSupplement
  ? previewVerifiedReturnTracking(props.record, props.source, tracking) : undefined)
const willSend = computed(() => edit.value === 'tracking' ? !!preview.value?.willSubmit :
  (edit.value === 'resume' || edit.value === 'submit') && view.value.willSubmit)
const confirmLabel = computed(() => {
  if (edit.value === 'tracking') return willSend.value ? '确认补录并推仓' : '确认补录'
  if (edit.value === 'pause') return '确认暂停'
  if (edit.value === 'resume') return willSend.value ? '确认恢复并推仓' : '确认恢复'
  if (edit.value === 'link') return '确认关联'
  return '确认推仓'
})

function resetEditor() {
  edit.value = undefined
  feedback.value = ''
  Object.assign(tracking, { trackingNumber: '', carrier: '', evidence: '' })
  warehouseNumber.value = ''
}
// 确认过程中身份、来源或待发资料变化时，关闭旧确认，避免沿用之前的运单或仓点。
watch([() => props.record.no, () => activeAfterSaleActor.value.id, enabled, () => props.source?.detail?.itemOnHold],
  resetEditor, { flush: 'sync' })
watch(() => JSON.stringify([view.value.attempt?.phase, view.value.check, view.value.paused, view.value.willSubmit, view.value.issues]),
  () => { if (edit.value) resetEditor() })
watch(() => [route.query.section, enabled.value, props.record.no], async () => {
  if (enabled.value && route.query.section === 'return-registration') {
    await nextTick()
    section.value?.scrollIntoView?.({ block: 'start' })
  }
}, { immediate: true })

function lookup() {
  if (!enabled.value || !view.value.canRefresh) return
  const error = refreshReturnWarehouse(props.record)
  feedback.value = error || (view.value.attempt?.phase === 'unknown' ? '尚未查到唯一匹配的仓单，请稍后继续查询。' : '已更新仓库回执。')
}
function validate() {
  if (!enabled.value || !view.value.canValidate) return
  if (!view.value.willSubmit) {
    feedback.value = view.value.issues[0] || view.value.notice || '已完成校验，尚未推送。'
    return
  }
  feedback.value = ''
  edit.value = 'submit'
}
function confirmAction() {
  const { record, source } = props
  if (!enabled.value || !source || !edit.value) return
  const current = view.value
  let error = '', message = ''
  if (edit.value === 'tracking' && current.canSupplement) {
    error = addVerifiedReturnTracking(record, source, { ...tracking })
    message = '已补录退货运单。'
  } else if (edit.value === 'pause' && current.canPause) {
    error = pauseReturnRegistration(record, source)
    message = '已暂停自动推送，请核对仓库是否已有登记。'
  } else if (edit.value === 'resume' && current.canResume) {
    error = resumeReturnRegistration(record, source)
    message = '已恢复自动推送。'
  } else if (edit.value === 'link' && current.canLink) {
    error = linkExistingReturnWarehouse(record, source, warehouseNumber.value)
    message = '已关联原仓单，后续只查询该仓单。'
  } else if (edit.value === 'submit' && current.canValidate && current.willSubmit) {
    syncReturnRegistration(record, source)
    message = '已重新校验。'
  } else {
    resetEditor()
    feedback.value = '登记资料已变化，请重新核对。'
    return
  }
  if (error) { feedback.value = error; return }
  resetEditor()
  feedback.value = view.value.attempt && view.value.method !== '人工关联'
    ? view.value.status === '已创建' ? '海外仓已确认创建。' : view.value.issues[0] || '已推送，等待仓库确认。'
    : message
}
function openConflict(no: string) {
  if (!enabled.value || !view.value.conflictNos.includes(no)) return
  void router.push({ path: route.path, query: { ...route.query, documentNo: no, section: 'return-registration' } })
}
function openMapping() {
  if (!enabled.value || !props.source) return
  void router.push({ name: 'oms-ebay-return-address-mappings', query: { shopId: props.record.shopId, site: props.source.marketplaceId, back: route.fullPath } })
}
function openSource() {
  if (!enabled.value) return
  void router.push({ name: 'oms-ebay-return-detail', params: { shopId: props.record.shopId, returnId: props.record.returnId } })
}
</script>

<template>
  <section v-if="readable" ref="section" v-prototype="annotation('returnRegistration')" class="registration detail-section" aria-label="仓库退货登记">
    <div class="registration-title">
      <h3>仓库退货登记</h3>
      <ElTag size="small" :type="view.status === '已创建' ? 'success' : 'info'">{{ view.status }}</ElTag>
      <ElTag v-if="view.issues.length" size="small" type="warning">异常</ElTag>
      <ElTag v-if="view.paused" size="small" type="info">已暂停自动推送</ElTag>
      <ElButton v-if="view.canRefresh" size="small" class="refresh" :disabled="!enabled" @click="lookup">{{ view.attempt?.phase === 'unknown' ? '查询创建结果' : '刷新仓库状态' }}</ElButton>
    </div>
    <div v-if="view.issues.length" class="registration-issues" aria-label="登记异常">
      <ul><li v-for="issue in view.issues" :key="issue">{{ issue }}</li></ul>
      <div v-if="view.conflictNos.length" class="conflicts">
        <span>占用运单的售后单</span>
        <ElButton v-for="no in view.conflictNos" :key="no" link type="primary" :disabled="!enabled" @click="openConflict(no)">{{ no }}</ElButton>
      </div>
    </div>
    <p v-if="view.notice" class="registration-feedback">{{ view.notice }}</p>
    <dl class="registration-facts">
      <dt>退货仓库</dt><dd>{{ warehouseName }}</dd>
      <dt>仓库账号</dt><dd>{{ warehouse?.account || '—' }}</dd>
      <dt>登记方式</dt><dd>{{ view.method }}</dd>
      <dt>{{ view.method === '人工关联' ? '关联时间' : '推送时间' }}</dt><dd>{{ view.attempt?.at ? 格式化北京时间(view.attempt.at) : '—' }}</dd>
      <dt>原出库编号</dt><dd><NumberCopy :value="request?.originalNo || view.check?.originalNo" label="原出库编号" /></dd>
      <dt>最近成功同步</dt><dd>{{ view.attempt?.lookupAt ? 格式化北京时间(view.attempt.lookupAt) : '—' }}</dd>
      <template v-if="view.flows.length <= 1">
        <dt>仓库退货单号</dt><dd><NumberCopy v-if="view.attempt?.number || view.flows[0]?.number" :value="view.attempt?.number || view.flows[0]?.number" label="仓库退货单号" /><span v-else>{{ view.status === '已创建' ? '待回查' : '—' }}</span></dd>
        <dt>海外仓状态</dt><dd>{{ view.flows[0]?.state ?? view.attempt?.state ?? '—' }}</dd>
      </template>
      <template v-else>
        <template v-for="flow in view.flows" :key="flow.number">
          <dt>仓库流水号</dt><dd><NumberCopy :value="flow.number" label="仓库流水号" /></dd>
          <dt>海外仓状态</dt><dd>{{ flow.state ?? '—' }}</dd>
        </template>
      </template>
      <template v-if="view.attempt?.rma">
        <dt>仓方 RMA</dt><dd class="wide"><NumberCopy :value="view.attempt.rma" label="仓方 RMA" /></dd>
      </template>
    </dl>
    <dl class="registration-facts logistics">
      <dt>{{ changedTracking ? (view.method === '人工关联' ? '关联时跟踪号' : '推送时跟踪号') : '退货跟踪号' }}</dt>
      <dd><NumberCopy :value="view.registrationTracking || view.check?.trackingNumber" label="退货跟踪号" /></dd>
      <dt>承运商</dt><dd>{{ request?.carrier || view.check?.carrier || '—' }}</dd>
      <template v-if="changedTracking">
        <dt>当前跟踪号</dt><dd class="changed"><NumberCopy :value="view.check?.trackingNumber" label="当前跟踪号" /></dd>
        <dt>当前承运商</dt><dd>{{ view.check?.carrier || '—' }}</dd>
      </template>
      <dt>退货地址</dt><dd class="wide">{{ request?.addressText || view.check?.addressText || '—' }}</dd>
      <template v-if="changedAddress">
        <dt>当前地址</dt><dd class="wide changed">{{ view.check?.addressText }}</dd>
      </template>
      <dt>地址依据</dt><dd class="wide">{{ request?.addressSource || view.check?.addressSource || '—' }}</dd>
    </dl>
    <div v-prototype="annotation('returnRegistrationGoods')" class="registration-goods">
      <ElTable v-if="view.goods.length" :data="view.goods" size="small" border aria-label="本次登记商品">
        <ElTableColumn label="商品名称 / 系统 SKU" min-width="170"><template #default="{ row }"><div>{{ row.title || '—' }}</div><small>{{ row.systemSku || '—' }}</small></template></ElTableColumn>
        <ElTableColumn label="仓库 SKU" prop="warehouseSku" min-width="130" />
        <ElTableColumn :label="view.attempt ? '登记数量' : '拟登记数量'" prop="quantity" width="95" align="right" />
        <ElTableColumn label="实收数量" width="85" align="right"><template #default="{ row }">{{ row.receivedQty ?? '—' }}</template></ElTableColumn>
        <ElTableColumn label="差异数量" width="105" align="right">
          <template #header><FieldHelp 标题="差异数量" 内容="实收数量减去登记数量。负数表示少收，正数表示多收。仓库尚未提供可核实的商品实收凭证时显示“—”。" /></template>
          <template #default="{ row }">
          <span :class="{ changed: row.difference }">{{ row.difference > 0 ? '+' + row.difference : row.difference ?? '—' }}</span>
        </template></ElTableColumn>
      </ElTable>
      <dl v-if="view.goods.length || view.task" class="registration-facts">
        <dt>处理方式</dt><dd>{{ view.disposition || '—' }}</dd>
        <dt>处理结果</dt><dd>{{ view.dispositionResult || '—' }}</dd>
        <template v-if="view.task || view.deadline">
          <dt>最迟处理时间</dt><dd :class="{ changed: view.task }">{{ view.deadline ? 格式化北京时间(view.deadline) : '待核实' }}</dd>
          <dt>跟进负责人</dt><dd>{{ view.owner || '待指派' }}</dd>
          <dt v-if="view.task">待处理事项</dt><dd v-if="view.task" class="wide changed">{{ view.task }}</dd>
        </template>
      </dl>
    </div>
    <div v-prototype="annotation('returnRegistrationActions')" class="registration-operations">
      <div v-if="!edit" class="registration-actions">
        <ElButton v-if="view.canSupplement" type="primary" size="small" :disabled="!enabled" @click="edit = 'tracking'; feedback = ''">补录已核实运单</ElButton>
        <ElButton v-if="view.canValidate" size="small" :disabled="!enabled" @click="validate">{{ view.willSubmit ? '校验并推仓' : '重新校验' }}</ElButton>
        <ElButton v-if="view.canLink" size="small" :disabled="!enabled" @click="edit = 'link'; feedback = ''">关联已有仓单</ElButton>
        <ElButton v-if="view.canPause" size="small" :disabled="!enabled" @click="edit = 'pause'; feedback = ''">暂停自动推送</ElButton>
        <ElButton v-if="view.canResume" size="small" :disabled="!enabled" @click="edit = 'resume'; feedback = ''">恢复自动推送</ElButton>
        <ElButton v-if="!warehouse && view.check?.addressText" size="small" :disabled="!enabled" @click="openMapping">核对地址映射</ElButton>
        <ElButton link type="primary" size="small" :disabled="!enabled" @click="openSource">查看退货申请</ElButton>
      </div>
      <div v-else class="registration-form">
        <template v-if="edit === 'tracking'">
          <div class="registration-fields">
            <label>退货跟踪号<ElInput v-model="tracking.trackingNumber" aria-label="退货跟踪号" size="small" /></label>
            <label>承运商<ElInput v-model="tracking.carrier" aria-label="承运商" size="small" /></label>
            <label>凭证来源<ElInput v-model="tracking.evidence" aria-label="凭证来源" maxlength="120" size="small" placeholder="例如买家回传面单" /></label>
          </div>
          <p v-if="!willSend">{{ preview?.issue || '请核对原始凭证。补录仅供本笔登记使用，资料齐全后自动推仓。' }}</p>
        </template>
        <template v-else-if="edit === 'link'">
          <p>请核对仓库账号、仓点、原出库包裹、退货运单和商品数量。关联已有仓单不会新建退货单。</p>
          <label>仓库退货单号<ElInput v-model="warehouseNumber" aria-label="仓库退货单号" :placeholder="registrationDemoWarehouseNumber(record)" maxlength="100" size="small" /></label>
        </template>
        <p v-else-if="edit === 'pause'">暂停后，本单不会自动推仓。请先查询原仓库，如已有登记，直接关联原仓单。</p>
        <p v-else-if="edit === 'resume'">请确认仓库尚未登记本包裹。恢复后，资料齐全时将自动推仓。</p>
        <p v-if="willSend" class="changed">确认后将向{{ warehouseName }}推送本单全部登记商品。请核实退货运单、数量及处理方式，推送后不能再次提交。</p>
        <div class="registration-actions">
          <ElButton type="primary" size="small" :disabled="!enabled || !!preview?.error || (edit === 'link' && !warehouseNumber.trim())" @click="confirmAction">{{ confirmLabel }}</ElButton>
          <ElButton size="small" @click="resetEditor">取消</ElButton>
        </div>
      </div>
      <p v-if="feedback" class="registration-feedback" role="status">{{ feedback }}</p>
    </div>
  </section>
</template>

<style scoped>
.registration, .registration-goods, .registration-operations, .registration-form {
  display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; min-width: 0;
}
.registration { scroll-margin-top: 14px; font-size: 12px; line-height: 1.65; overflow-wrap: anywhere; }
.registration-title, .registration-actions, .registration-fields, .conflicts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.registration-title h3 { margin: 0; color: var(--yy-text-heading); font-size: 14px; }
.registration-title .refresh { margin-left: auto; }
.registration-issues { padding: 7px 10px; color: #914c08; background: #fff8e9; border-radius: 4px; }
.registration-issues ul { padding-left: 16px; margin: 0; }
.registration-facts { display: grid; grid-template-columns: 94px minmax(0, 1fr) 97px minmax(0, 1fr); align-items: baseline; gap: 7px 9px; margin: 0; }
.registration-facts dt, small { color: #687587; }
.registration-facts dd { margin: 0; min-width: 0; }
.wide { grid-column: span 3; }
.logistics { border-top: 1px solid #e8edf2; padding-top: 10px; }
.registration-actions :deep(.el-button), .conflicts :deep(.el-button) { margin: 0; }
.registration-form { padding: 12px; border: 1px solid #dce6f1; border-radius: 4px; background: #f6f9fc; }
.registration-form label { flex: 1 1 158px; min-width: 0; }
.registration-form :deep(.el-input) { margin-top: 4px; }
.registration-form p, .registration-feedback { margin: 0; color: #526274; }
.registration .changed { color: #a14c0c; font-weight: 550; }
@media (max-width: 650px) {
  .registration-facts { grid-template-columns: 94px minmax(0, 1fr); }
  .wide { grid-column: auto; }
}
</style>
