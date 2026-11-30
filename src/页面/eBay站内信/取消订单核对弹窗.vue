<script setup lang="ts">
import { computed } from 'vue'
import { ElButton, ElDialog, ElTag } from 'element-plus'
import CopyNumber from '@/组件/单号复制.vue'
import { getSellerCancellationShipping } from './卖家取消资格'
import { mailAnnotation } from './站内信标注'
import type { RelatedOrder, SellerCancellationOutbound } from './类型'

const props = defineProps<{ modelValue: boolean; order: RelatedOrder; buyer: string; blockReason: string }>()
const emit = defineEmits<{ 'update:modelValue': [open: boolean]; confirm: [] }>()
const shipping = computed(() => getSellerCancellationShipping(props.order))

function outboundTone(status: SellerCancellationOutbound['status']) {
  if (status === '已出库' || status === '出库异常') return 'danger'
  if (status === '待出库' || status === '下单中' || status === '取消中') return 'warning'
  return 'info'
}
</script>

<template>
  <ElDialog :model-value="modelValue" title="确认取消订单" width="min(760px, calc(100vw - 36px))"
    :close-on-click-modal="false" destroy-on-close align-center @update:model-value="emit('update:modelValue', $event)">
    <div class="cancellation-review" v-prototype="mailAnnotation('sellerCancellationConfirm', '确认整单取消')">
      <dl class="order-facts">
        <div><dt>平台订单号</dt><dd><strong>{{ order.orderNo }}</strong></dd></div>
        <div><dt>店铺</dt><dd>{{ order.shopName || order.shopId }}</dd></div>
        <div><dt>买家</dt><dd>{{ buyer }}</dd></div>
        <div><dt>取消原因</dt><dd>买家要求取消</dd></div>
      </dl>

      <dl class="shipping-facts" aria-label="订单履约情况">
        <div><dt>OMS 订单处理状态</dt><dd>{{ order.omsStatus || '待核实' }}</dd></div>
        <div><dt>实际发货数量</dt><dd :class="{ 'shipping-danger': shipping.shipped }">{{ shipping.quantity === null ? '待核实' : `${shipping.quantity} 件` }}</dd></div>
        <div><dt>仓库执行</dt><dd>{{ shipping.executing === true ? '有未结束执行' : shipping.executing === false ? '无未结束执行' : '待核实' }}</dd></div>
      </dl>

      <section class="outbound-section" aria-labelledby="cancellation-outbound-heading">
        <h3 id="cancellation-outbound-heading">包裹出库明细</h3>
        <div v-if="shipping.outbounds?.length" class="outbound-scroll" tabindex="0" aria-label="包裹出库明细表格">
          <table class="outbound-table">
            <thead><tr><th scope="col">包裹 / 出库单号</th><th scope="col">发货仓</th><th scope="col">出库状态</th><th scope="col">跟踪号</th></tr></thead>
            <tbody>
              <tr v-for="(parcel, index) in shipping.outbounds" :key="parcel.outboundNo || `${parcel.packageId}-${index}`">
                <td><strong>{{ parcel.packageId }}</strong><span v-if="parcel.outboundNo" class="outbound-number">{{ parcel.outboundNo }}</span></td>
                <td>{{ parcel.warehouse || '—' }}</td>
                <td><ElTag size="small" effect="plain" :type="outboundTone(parcel.status)">{{ parcel.status || '待核实' }}</ElTag></td>
                <td><CopyNumber :value="parcel.trackingNumber" label="跟踪号" /></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="outbound-empty">{{ shipping.outbounds ? '暂无关联包裹出库单' : '包裹出库资料待核实' }}</p>
      </section>

      <div v-if="blockReason" class="cancellation-block" role="alert"><strong>当前无法取消</strong><p>{{ blockReason }}</p></div>
      <p v-else class="cancellation-impact">{{ order.sellerCancellation?.payment === 'paid' ? '确认后将提交整单取消。eBay 处理已付款订单的退款，办理进度以平台结果为准。' : '确认后将提交整单取消。该订单尚未付款。' }}</p>
    </div>
    <template #footer>
      <ElButton @click="emit('update:modelValue', false)">返回</ElButton>
      <ElButton type="danger" :disabled="!!blockReason" @click="emit('confirm')">确认取消订单</ElButton>
    </template>
  </ElDialog>
</template>

<style scoped>
.cancellation-review { display: grid; gap: 16px; max-height: min(65vh, 580px); overflow-y: auto; padding: 1px; }
.order-facts, .shipping-facts { display: grid; gap: 12px 20px; margin: 0; }
.order-facts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.order-facts > div { display: grid; grid-template-columns: 88px minmax(0, 1fr); gap: 8px; }
.order-facts dt, .shipping-facts dt { color: var(--el-text-color-secondary); font-size: 12px; }
.order-facts dd, .shipping-facts dd { margin: 0; overflow-wrap: anywhere; }
.shipping-facts { grid-template-columns: repeat(3, minmax(0, 1fr)); padding: 12px 14px; border: 1px solid var(--el-border-color-lighter); border-radius: 5px; background: var(--el-fill-color-light); }
.shipping-facts dd { margin-top: 5px; color: var(--yy-text-heading); font-weight: 600; }
.shipping-facts dd.shipping-danger { color: var(--el-color-danger-dark-2); }
.outbound-section h3 { margin: 0 0 9px; color: var(--yy-text-heading); font-size: 14px; }
.outbound-scroll { max-height: 210px; overflow: auto; border: 1px solid var(--el-border-color-lighter); border-radius: 5px; }
.outbound-table { width: 100%; min-width: 440px; border-collapse: collapse; table-layout: fixed; font-size: 12px; }
.outbound-table th, .outbound-table td { padding: 9px 10px; text-align: left; overflow-wrap: anywhere; }
.outbound-table th { position: sticky; top: 0; z-index: 1; background: var(--el-fill-color-light); color: var(--yy-text-heading); }
.outbound-table th:nth-child(3) { width: 84px; }
.outbound-table td { border-top: 1px solid var(--el-border-color-lighter); }
.outbound-number { display: block; margin-top: 3px; color: var(--el-text-color-secondary); }
.outbound-empty { margin: 0; padding: 14px; border: 1px solid var(--el-border-color-lighter); border-radius: 5px; color: var(--el-text-color-secondary); font-size: 12px; }
.cancellation-block { padding: 11px 14px; border-radius: 5px; background: var(--el-color-danger-light-9); color: var(--el-color-danger-dark-2); }
.cancellation-block p { margin: 4px 0 0; }
.cancellation-impact { margin: 0; color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.6; }
@media (max-width: 520px) {
  .order-facts { grid-template-columns: minmax(0, 1fr); }
  .shipping-facts { gap: 10px; padding: 10px; }
}
</style>
