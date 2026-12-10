<script setup lang="ts">
import { computed, ref } from 'vue'
import { Picture } from '@element-plus/icons-vue'
import { ElIcon } from 'element-plus'
import semiAtlas from '@/资源/Temu在线商品/货品缩略图.jpg'
import localAtlas from '@/资源/Temu在线商品/本土货品缩略图.jpg'
import type { ProductRow } from './在线商品模型'

const { row } = defineProps<{ row: ProductRow }>()
const failedUrl = ref('')
const semiTiles = new Map([
  ['DEMO-800001:92010001001', '0% 0%'],
  ['DEMO-800001:92010001008', '50% 0%'],
  ['DEMO-800001:92010001009', '100% 0%'],
  ['DEMO-800001:92010001002', '0% 50%'],
  ['DEMO-800001:92010001003', '50% 50%'],
  ['DEMO-800001:92010001004', '100% 50%'],
  ['DEMO-800007:92070001001', '0% 100%'],
  ['DEMO-800007:92070001002', '50% 100%'],
  ['DEMO-800007:92070001003', '100% 100%'],
])
const localTiles = new Map([
  ['DEMO-800003:US:91010001001', '0% 0%'],
  ['DEMO-800003:US:93030001002', '100% 0%'],
  ['DEMO-800003:US:93030001003', '0% 100%'],
  ['DEMO-800006:CA:91010001001', '100% 100%'],
])
const tile = computed(() => {
  const local = row.source === 'LOCAL'
  const position = local ? localTiles.get(`${row.shopId}:${row.salesSite}:${row.skuId}`)
    : semiTiles.get(`${row.shopId}:${row.skcId}`)
  if (!position) return undefined
  return { backgroundImage: `url(${local ? localAtlas : semiAtlas})`, backgroundPosition: position,
    backgroundSize: local ? '200% 200%' : '300% 300%' }
})
</script>

<template>
  <img v-if="row.imageUrl && row.imageUrl !== failedUrl" :src="row.imageUrl" alt="" class="goods-image"
    loading="lazy" @error="failedUrl = row.imageUrl" />
  <span v-else-if="tile" class="goods-image goods-atlas" :style="tile" aria-hidden="true"></span>
  <span v-else class="goods-image goods-placeholder" aria-hidden="true"><ElIcon><Picture /></ElIcon></span>
</template>

<style scoped>
.goods-image { flex: 0 0 42px; width: 42px; height: 42px; border-radius: 4px; object-fit: cover; }
.goods-placeholder { display: grid; place-items: center; color: #a1adbd; background: #f2f5f9; font-size: 17px; }
</style>
