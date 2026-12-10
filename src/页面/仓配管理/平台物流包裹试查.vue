<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElButton, ElDescriptions, ElDescriptionsItem, ElDialog, ElOption, ElSelect, ElTable, ElTableColumn, ElTag } from 'element-plus'
import type { 原型标注 } from '@/类型/标注'
import type { Region } from '../Temu店铺授权/授权模型'
import { isQuoteWarehouse, type PlatformWarehouse } from './平台物流模型'

const props = defineProps<{ warehouses: PlatformWarehouse[]; region?: Region; disabled: boolean }>()
const open = ref(false)
const warehouse = ref('')
const scenario = ref('standard')
const queried = ref(false)
const eligible = computed(() => props.warehouses.filter(isQuoteWarehouse))
const selected = computed(() => eligible.value.find(row => row.id === warehouse.value))
const signed = computed(() => scenario.value === 'signature')
const us = computed(() => props.region === 'US')
const weight = computed(() => us.value ? (signed.value ? '2 lb' : '1 lb') : (signed.value ? '0.9 kg' : '0.45 kg'))
const dimensions = computed(() => us.value ? '10 × 8 × 4 in' : '25 × 20 × 10 cm')
const packageId = computed(() => signed.value ? '02' : '01')
const currency = computed(() => us.value ? 'USD' : 'EUR')

const result = computed(() => [
  {
    channelId: '900000000000000001',
    shipCompanyId: us.value ? '90071992547409921' : '90071992547409922',
    shippingCompanyName: us.value ? '示例承运商 A' : '示例承运商 B',
    shipLogisticsType: us.value ? 'Standard Delivery' : 'Parcel Service',
    estimatedAmount: us.value ? '$6.20' : '5,80 €',
    signServiceId: '',
    signServiceName: '—',
    pickup: '无需预约',
    unavailableReason: signed.value ? '该服务不支持签收确认' : '',
  },
  {
    channelId: '900000000000000002',
    shipCompanyId: us.value ? '90071992547409921' : '90071992547409922',
    shippingCompanyName: us.value ? '示例承运商 A' : '示例承运商 B',
    shipLogisticsType: us.value ? 'Express Delivery' : 'Express Parcel',
    estimatedAmount: us.value ? '$8.40' : '7,60 €',
    signServiceId: signed.value ? '101' : '',
    signServiceName: signed.value ? '签收确认（演示服务 101）' : '—',
    pickup: '可预约时段 14:00–16:00（当地时间）',
    unavailableReason: '',
  },
])

function resultRowKey(row: typeof result.value[number]) {
  return JSON.stringify([row.shipCompanyId, row.channelId, row.signServiceId])
}

const quoteAnnotation: 原型标注 = {
  id: 'oms.channels.temu.package-quote',
  分类: '交互',
  标题: '按包裹试查 Temu 平台物流',
  说明: '同一平台仓也需按当前订单行、件数、包装和签收条件重新查渠。',
  事实等级: '合理假设',
  版本: '2026-12-09',
  状态: '待评审',
  prd引用: ['PRD/Temu半托管平台物流接口对接PRD.md#21-取得下单所需的仓库和渠道'],
  系统动作: ['查询服务调用 bg.logistics.shippingservices.get，传 warehouseId、本包父单/子单/数量、重量和三边尺寸；签收场景带 signatureOnDelivery。', '从 onlineChannelDtoList 与 unavailableChannelDtoList 读取可用性、渠道、报价和原因。承运商名称为 shippingCompanyName，配送服务为 shipLogisticsType。', '展示原始格式化报价 estimatedAmount 及独立币种 estimatedCurrencyCode；服务选项与揽收时段随渠道返回。'],
  数据来源: ['本弹窗使用本地虚构订单、报价、承运商和服务条件。'],
}

function showDialog() {
  warehouse.value = eligible.value[0]?.id ?? ''
  scenario.value = 'standard'
  queried.value = false
  open.value = true
}

watch([warehouse, scenario, selected], () => { queried.value = false })
</script>

<template>
  <ElButton :disabled="disabled" @click="showDialog">包裹渠道试查</ElButton>
  <ElDialog v-model="open" title="Temu 包裹渠道试查" width="min(1060px, calc(100vw - 56px))" destroy-on-close>
    <div class="package-quote" v-prototype="quoteAnnotation">
      <p class="quote-note">使用演示订单试查。同一发货仓的可用渠道、报价和服务条件会随包裹变化。</p>
      <form class="quote-filters" @submit.prevent="queried = Boolean(selected)">
        <label>
          <span>Temu 发货仓</span>
          <ElSelect v-model="warehouse" aria-label="试查发货仓" placeholder="选择已映射且可购面单的仓库">
            <ElOption v-for="row in eligible" :key="row.id" :label="`${row.warehouseName} · ${row.warehouseId}`" :value="row.id" />
          </ElSelect>
        </label>
        <label>
          <span>演示包裹</span>
          <ElSelect v-model="scenario" aria-label="演示包裹">
            <ElOption label="普通包裹" value="standard" />
            <ElOption label="要求签收的包裹" value="signature" />
          </ElSelect>
        </label>
        <ElButton type="primary" :disabled="!selected" native-type="submit">查询渠道</ElButton>
      </form>
      <p v-if="!eligible.length" class="quote-note" role="status">请先同步发货仓，并为支持购面单的仓库建立中台仓映射。</p>
      <ElDescriptions :column="2" border class="quote-package">
        <ElDescriptionsItem label="父单 / 子单">PO-DEMO-{{ packageId }} / DEMO-{{ packageId }}-A</ElDescriptionsItem>
        <ElDescriptionsItem label="本包商品数量">{{ signed ? 2 : 1 }} 件</ElDescriptionsItem>
        <ElDescriptionsItem label="包裹重量 / 尺寸">{{ weight }} / {{ dimensions }}</ElDescriptionsItem>
        <ElDescriptionsItem label="要求签收">{{ signed ? '是' : '否' }}</ElDescriptionsItem>
      </ElDescriptions>

      <ElTable v-if="queried && selected" :data="result" :row-key="resultRowKey" class="quote-result" aria-label="包裹渠道试查结果">
        <ElTableColumn label="承运商 / 承运商 ID" min-width="178">
          <template #default="{ row }">{{ row.shippingCompanyName }}<div class="quote-id">{{ row.shipCompanyId }}</div></template>
        </ElTableColumn>
        <ElTableColumn label="配送服务 / 渠道 ID" min-width="178">
          <template #default="{ row }">{{ row.shipLogisticsType }}<div class="quote-id">{{ row.channelId }}</div></template>
        </ElTableColumn>
        <ElTableColumn label="预估运费" min-width="99">
          <template #default="{ row }">{{ row.unavailableReason ? '—' : `${row.estimatedAmount} ${currency}` }}</template>
        </ElTableColumn>
        <ElTableColumn label="签收 / 揽收要求" min-width="210">
          <template #default="{ row }">
            <template v-if="!row.unavailableReason">{{ row.signServiceName }}<div>{{ row.pickup }}</div></template>
            <template v-else>—</template>
          </template>
        </ElTableColumn>
        <ElTableColumn label="可用性" min-width="170">
          <template #default="{ row }">
            <ElTag size="small" :type="row.unavailableReason ? 'info' : 'success'">{{ row.unavailableReason ? '不可用' : '可用' }}</ElTag>
            <div v-if="row.unavailableReason" class="quote-reason">{{ row.unavailableReason }}</div>
          </template>
        </ElTableColumn>
      </ElTable>
    </div>
    <template #footer><ElButton @click="open = false">关闭</ElButton></template>
  </ElDialog>
</template>

<style scoped>
.quote-note { color:#627086; margin:0 0 14px; font-size:13px; line-height:1.6; }
.quote-filters { display:grid; grid-template-columns:minmax(220px, 1fr) minmax(150px, .6fr) auto; align-items:end; gap:12px; margin-bottom:16px; }
.quote-filters label { display:grid; gap:6px; font-size:12px; color:#4b5a70; }
.quote-package { margin-bottom:16px; }
.quote-result { font-size:12px; --el-table-header-bg-color:#f7f8fb; }
.quote-id { color:#6e7c90; font:11px/1.7 Consolas,monospace; }
.quote-reason { color:#667085; margin-top:3px; }
</style>
