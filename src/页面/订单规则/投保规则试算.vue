<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElButton, ElDrawer, ElEmpty, ElOption, ElSelect, ElTable, ElTableColumn, ElTag } from 'element-plus'
import type { 全渠道订单, 人工发货分配, 订单路由 } from '../全渠道订单/类型'
import type { 渠道配置 } from '../仓配管理/物流渠道配置'
import type { 订单规则 } from './规则逻辑'
import { 判定包裹投保, type 投保包裹 } from './投保规则判定'
import { 投保标注 } from './投保规则标注'

const open = defineModel<boolean>({ default: false })
const props = defineProps<{ orders: 全渠道订单[]; rules: 订单规则[]; channels: 渠道配置[] }>()
const 示例名称: Record<string, string> = {
  'OMS-INS-STANDARD': '普通包裹 · 100 USD',
  'OMS-INS-SPLIT': '拆单 · 同一商品分两包',
  'OMS-INS-MERGE-A': '合单 · 两笔订单共同发货',
  'OMS-INS-CHECK': '资料不足 · 兄弟包独立判断',
}
const 来源选项 = computed(() => props.orders
  .filter(order => order.fulfillmentMode === '自配送' && (order.processingStatus === '待审核' || order.fulfillmentOrders.some(pkg => pkg.isActive)))
  .map(order => ({ value: order.systemOrderNo, label: [示例名称[order.systemOrderNo], order.systemOrderNo].filter(Boolean).join(' ｜ '), demo: Boolean(示例名称[order.systemOrderNo]) }))
  .sort((a, b) => Number(b.demo) - Number(a.demo)))
const orderNo = ref('')
const order = computed(() => props.orders.find(item => item.systemOrderNo === orderNo.value))
interface 试算包裹 extends 投保包裹 { name: string }
function 拟发包(name: string, items: 人工发货分配[], route?: 订单路由): 试算包裹 {
  return { name, items, route, plannedQuantity: items.reduce((sum, row) => sum + row.quantity, 0) }
}
const packages = computed<试算包裹[]>(() => {
  const selected = order.value
  if (!selected) return []
  const active = selected.fulfillmentOrders.filter(pkg => pkg.isActive)
  if (active.length) return active.map(pkg => ({
    ...pkg, name: pkg.fulfillmentOrderNo,
    sourceOrderNos: props.orders.filter(source => source.fulfillmentOrders.some(copy => copy.fulfillmentOrderNo === pkg.fulfillmentOrderNo)).map(source => source.systemOrderNo),
  }))
  if (selected.processingStatus !== '待审核') return []
  if (selected.manualShippingPlan) return selected.manualShippingPlan.packages.map((pkg, index) => 拟发包('拟发包裹 ' + (index + 1), pkg.items, pkg.route))
  if (selected.ruleSplitDraft) return selected.ruleSplitDraft.packages.map((pkg, index) => 拟发包('待分仓包裹 ' + (index + 1), pkg.items))
  const items = selected.items.filter(line => line.fulfillableQuantity !== 0).map(line => ({
    orderNo: selected.systemOrderNo, externalLineId: line.externalLineId, quantity: line.fulfillableQuantity ?? NaN,
  }))
  return [{ ...拟发包('拟发包裹 1', items, selected.defaultRoute), sourceOrderNos: [selected.systemOrderNo] }]
})
const ranAt = ref('')
watch(open, value => {
  if (!value) return
  if (!来源选项.value.some(o => o.value === orderNo.value)) orderNo.value = 来源选项.value[0]?.value ?? ''
  ranAt.value = ''
})
watch(orderNo, () => { ranAt.value = '' })
const results = computed(() => !ranAt.value ? [] : packages.value.map(pkg => ({
  ...判定包裹投保(pkg, props.orders, props.rules, props.channels, ranAt.value),
  name: pkg.name, source: [...new Set(pkg.items?.map(row => row.orderNo) ?? pkg.sourceOrderNos)].join('、'),
})))
</script>

<template>
  <ElDrawer v-model="open" title="投保规则试算" size="min(940px, calc(100vw - 60px))" append-to-body destroy-on-close>
    <section class="投保试算" v-prototype="投保标注('simulation')">
      <p>按当前启用规则逐包试算。履约单已保存的投保决定可在订单处理中查看。</p>
      <label>来源订单</label>
      <div class="试算操作">
        <ElSelect v-model="orderNo" filterable aria-label="投保试算来源订单" placeholder="选择有拟发安排或履约单的自配送订单">
          <ElOption v-for="option in 来源选项" :key="option.value" :label="option.label" :value="option.value" />
        </ElSelect>
        <ElButton type="primary" :disabled="!packages.length" @click="ranAt = new Date().toISOString()">开始试算</ElButton>
      </div>
      <ElTable v-if="ranAt" :data="results" row-key="name" class="试算包裹" empty-text="当前没有可试算的包裹">
        <ElTableColumn label="包裹 / 来源订单" min-width="190"><template #default="{ row }">{{ row.name }}<small>{{ row.source }}</small></template></ElTableColumn>
        <ElTableColumn label="包裹商品金额" min-width="112"><template #default="{ row }">{{ row.amount ? row.amount.value + ' ' + row.amount.currency : '—' }}</template></ElTableColumn>
        <ElTableColumn label="是否投保" width="92"><template #default="{ row }"><ElTag :type="row.required === null ? 'warning' : row.required ? 'success' : 'info'">{{ row.required === null ? '待核实' : row.required ? '是' : '否' }}</ElTag></template></ElTableColumn>
        <ElTableColumn label="规则与判断依据" min-width="210"><template #default="{ row }"><strong v-if="row.ruleName">{{ row.ruleName }}</strong>{{ row.reason }}</template></ElTableColumn>
      </ElTable>
      <ElEmpty v-else-if="!来源选项.length" description="暂无可试算的自配送订单" />
    </section>
    <template #footer><ElButton @click="open = false">关闭</ElButton></template>
  </ElDrawer>
</template>

<style scoped>
.投保试算{display:grid;gap:12px;color:var(--yy-text-regular);font-size:13px}
.投保试算 p{margin:0 0 8px;line-height:1.7;color:var(--yy-text-secondary)}
.试算操作{display:flex;align-items:center;gap:12px}.试算操作 .el-select{max-width:490px}
.试算包裹{margin-top:12px}.试算包裹 small,.试算包裹 strong{display:block}
.试算包裹 small{color:var(--yy-text-secondary);font-size:12px}.试算包裹 strong{font-weight:500}
</style>
