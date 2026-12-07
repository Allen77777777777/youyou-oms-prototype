<script setup lang="ts">
import { ref } from 'vue'
import { ElIcon, ElTooltip } from 'element-plus'
import { QuestionFilled } from '@element-plus/icons-vue'

const 提示 = ref<InstanceType<typeof ElTooltip>>()
</script>

<template>
  <ElTooltip ref="提示" :trigger="['hover', 'focus']" :show-after="0" :hide-after="0" placement="top" :popper-style="{ maxWidth: 'min(320px, calc(100vw - 32px))', lineHeight: '1.7' }">
    <template #content>
      <div>按订单商品行映射后的系统 SKU 去重计数。不同平台 SKU 映射到同一系统 SKU 时只计 1 种，购买件数不影响结果。</div>
      <div class="例子">例如，两行商品都映射到 X，分别买 2 件和 1 件，另一行映射到 Y，买 4 件。这笔订单共有 2 种系统 SKU（X、Y）。</div>
    </template>
    <button type="button" class="条件问号" aria-label="订单内系统 SKU 种类数说明" @click.stop="提示?.onOpen($event)" @keydown.esc.stop.prevent="提示?.hide()">
      <ElIcon aria-hidden="true"><QuestionFilled /></ElIcon>
    </button>
  </ElTooltip>
</template>

<style scoped>
.条件问号{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;padding:0;border:0;border-radius:3px;background:transparent;color:var(--yy-text-secondary);cursor:help}
.条件问号:hover,.条件问号:focus-visible{color:var(--yy-primary)}
.条件问号:focus-visible{outline:1px solid var(--yy-primary)}
.例子{margin-top:6px}
</style>
