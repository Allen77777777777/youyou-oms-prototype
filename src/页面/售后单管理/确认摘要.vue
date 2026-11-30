<script setup lang="ts">
defineProps<{
  title: string
  kind: string
  items: readonly { title: string; quantity: number; lineId?: string; sku?: string; reason?: string }[]
  reason?: string
  note?: string
  originalOrder?: string
  previousSaleNo?: string
}>()
</script>

<template>
  <section class="sale-summary" aria-label="售后单确认摘要">
    <strong>{{ title }}</strong>
    <p v-if="previousSaleNo">原失败单 {{ previousSaleNo }} 保留</p>
    <p>{{ kind }}<span v-if="originalOrder"> · 原订单 {{ originalOrder }}</span></p>
    <ul v-if="items.length" class="sale-items">
      <li v-for="(item, index) in items" :key="item.lineId || index">
        <span>{{ item.title }} × {{ item.quantity }}</span>
        <small v-if="item.sku">系统 SKU {{ item.sku }}</small>
      </li>
    </ul>
    <p v-if="reason || items[0]?.reason">系统原因：{{ reason || items[0]?.reason }}</p>
    <p v-if="note">售后单备注：{{ note }}</p>
  </section>
</template>

<style scoped>
.sale-summary{min-width:0;border:1px solid #e1e6ec;background:#fff;border-radius:4px;padding:12px;margin:16px 0;font-size:12px;line-height:1.6;overflow-wrap:anywhere}
.sale-summary>strong{font-size:13px;color:var(--yy-text-heading)}
.sale-summary p,.sale-items{margin:6px 0 0}
.sale-items{list-style:none;padding:0}
.sale-items li{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 12px;padding:5px 0;border-bottom:1px solid #edf0f4}
.sale-items small{color:#647386}
</style>
