<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { formatMinor, parseMoney } from '../eBay退换货申请/接口契约'
import { afterSaleRecords, canViewAfterSale, hasInquiryRefundConflict, type AfterSaleRecord, type afterSaleReturnSummary } from './会话'
import { afterSaleResultPresentation, inquiryRefundConflictMessage } from './办理结果'

const props = defineProps<{
  records: readonly AfterSaleRecord[]
  returnSummary?: ReturnType<typeof afterSaleReturnSummary>
  viewable: boolean
  label?: string
  heading?: string
  showOriginalOrder?: boolean
}>()
const router = useRouter()
const hasReturnSale = computed(() => props.records.some(sale => sale.kind === '退货'))
const unambiguousSaleNos = computed(() => {
  const seen = new Set<string>(), duplicates = new Set<string>()
  for (const sale of afterSaleRecords.value) {
    if (seen.has(sale.no)) duplicates.add(sale.no)
    seen.add(sale.no)
  }
  return new Set([...seen].filter(no => no && !duplicates.has(no)))
})
const refundSummary = computed(() => {
  if (props.returnSummary) return props.returnSummary
  const amounts = new Map<string, bigint>()
  let hasUnverifiedRefund = false
  for (const sale of props.records) {
    if (sale.kind !== '全额退款' || !unambiguousSaleNos.value.has(sale.no)) continue
    const actual = sale.actualAmount
    const attempts = sale.inquiryRefundAttempts ?? []
    const latest = attempts[attempts.length - 1]
    const verified = actual && latest?.outcome === 'COMPLETED' && latest.refundId ? parseMoney(actual.value, actual.currency) : null
    if (!actual || verified == null || verified <= 0n) {
      if (latest?.outcome !== 'FAILED') hasUnverifiedRefund = true
      continue
    }
    amounts.set(actual.currency, (amounts.get(actual.currency) ?? 0n) + verified)
  }
  return { hasUnverifiedRefund, actualAmounts: [...amounts].map(([currency, value]) => ({ currency, value: formatMinor(value, currency) })) }
})

function openSale(sale: AfterSaleRecord) {
  if (!props.viewable || !props.records.includes(sale) || !canViewAfterSale(sale) || !unambiguousSaleNos.value.has(sale.no)) return
  void router.push({ path: '/oms/ebay-service/after-sale-orders', query: { documentNo: sale.no } })
}
</script>

<template>
  <section class="linked-sales" :aria-label="label || heading || '关联售后单'">
    <header><h3>{{ heading || '关联售后单' }}</h3><span v-if="viewable" class="sale-count">{{ records.length }} 笔</span></header>
    <p v-if="!viewable" class="muted">当前人员无权查看该店铺的售后单</p>
    <template v-else>
      <div v-for="(sale, index) in records" :key="`${sale.no}-${index}`" class="sale-link">
        <button v-if="unambiguousSaleNos.has(sale.no)" type="button" class="link-button" @click="openSale(sale)">{{ sale.no }}</button>
        <span v-else>{{ sale.no || '售后单号未取得' }} · 关联待核查</span>
        <span>{{ sale.kind }}</span><span>{{ afterSaleResultPresentation(sale).text }}</span>
        <span v-if="showOriginalOrder" class="original-order">补寄原订单 {{ sale.orderNo }}</span>
        <p v-if="hasInquiryRefundConflict(sale)" class="conflict">{{ inquiryRefundConflictMessage }}</p>
      </div>
      <div v-if="refundSummary.actualAmounts.length || refundSummary.hasUnverifiedRefund || hasReturnSale" class="sale-totals">
        <div v-if="refundSummary.actualAmounts.length">累计实退 <b v-for="amount in refundSummary.actualAmounts" :key="amount.currency">{{ amount.currency }} {{ amount.value }}</b></div>
        <div v-if="refundSummary.hasUnverifiedRefund">含尚无实退金额的记录</div>
        <div v-if="returnSummary?.approvedReturnQty != null">批准寄回 <b>{{ returnSummary.approvedReturnQty }} 件</b></div>
        <div v-if="returnSummary && hasReturnSale">实收入库
          <b v-if="returnSummary.receivedQty != null">{{ returnSummary.receivedQty }} 件{{ returnSummary.hasUnverifiedReceipt ? '，另有待核实' : '' }}</b>
          <b v-else>{{ returnSummary.hasUnverifiedReceipt ? '待核实' : '无需寄回' }}</b>
        </div>
      </div>
      <p v-if="!records.length" class="muted">暂无关联售后单</p>
    </template>
  </section>
</template>

<style scoped>
.linked-sales{min-width:0;border:1px solid #e1e6ec;background:#fff;border-radius:4px;padding:12px;margin:16px 0;overflow-wrap:anywhere}
.linked-sales header{display:flex;align-items:center;justify-content:space-between;gap:8px}
.linked-sales h3{font-size:13px;color:var(--yy-text-heading);margin:0}
.linked-sales p{margin:6px 0 0;font-size:12px}
.sale-count{font-size:11px;line-height:19px;padding:0 7px;border-radius:3px;background:#f2f5f9;color:#63748a}
.sale-link{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;font-size:12px;margin-top:10px;color:#647386}
.link-button{border:0;background:transparent;cursor:pointer;color:var(--el-color-primary);font:inherit;padding:0;line-height:1.6;text-align:left;overflow-wrap:anywhere}
.link-button:hover{text-decoration:underline}
.muted{color:#68778a}
.conflict{flex-basis:100%;color:#8a5a11}
.original-order{flex-basis:100%;color:#526275}
.sale-totals{display:flex;flex-wrap:wrap;gap:5px 16px;font-size:11px;line-height:1.7;margin-top:9px;padding-top:8px;border-top:1px solid #edf0f4;color:#647386}
.sale-totals b{margin-left:4px;color:#3e5065;font-weight:500}
</style>
