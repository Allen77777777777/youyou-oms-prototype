<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElAlert, ElButton, ElDialog, ElForm, ElFormItem, ElInput, ElMessage } from 'element-plus'
import type { 全渠道订单, 脱敏收件信息 } from '../全渠道订单/类型'
import { 当前版本 } from './演示会话'
import { 修改收货地址阻断原因, 执行演示修改收货地址, 收货地址字段 } from './修改收货地址模型'
import { 订单处理标注 } from './订单处理原型标注'

const 打开 = ref(false)
const 目标订单 = ref<全渠道订单>()
const 打开时版本 = ref(0)
const 草稿 = ref<脱敏收件信息>()
const 错误 = ref('')
const 阻断 = computed(() => 目标订单.value ? 修改收货地址阻断原因(目标订单.value).join('；') : '')
const 必填字段 = new Set(['fullName', 'countryCode', 'addressLine1'])

function open(订单: 全渠道订单) {
  目标订单.value = 订单
  打开时版本.value = 当前版本(订单.systemOrderNo)
  草稿.value = { ...订单.address }
  错误.value = ''
  打开.value = true
}

function 保存() {
  if (!打开.value || !目标订单.value || !草稿.value) return
  const 结果 = 执行演示修改收货地址(目标订单.value.systemOrderNo, 打开时版本.value, 草稿.value)
  if (!结果.成功) {
    错误.value = 结果.信息
    return
  }
  打开.value = false
  ElMessage.success(结果.信息)
}

defineExpose({ open })
</script>

<template>
  <ElDialog v-model="打开" title="修改收货地址" width="min(600px, 94vw)" append-to-body destroy-on-close :close-on-click-modal="false">
    <div v-if="目标订单 && 草稿" v-prototype="订单处理标注.修改收货地址">
      <div class="订单识别">
        <strong>{{ 目标订单.systemOrderNo }}</strong>
        <span v-if="目标订单.manualOrder">手工创建 · {{ 目标订单.manualOrder.scenario }}</span>
        <template v-else>
          <span>{{ 目标订单.platformCode }} · {{ 目标订单.storeName || '—' }}</span>
          <span>平台订单号 {{ 目标订单.platformOrderNo || '—' }}</span>
        </template>
      </div>
      <ElForm label-position="top" class="地址表单" :disabled="!!阻断" @submit.prevent="保存">
        <ElFormItem v-for="(名称, 字段) in 收货地址字段" :key="字段" :label="名称" :required="必填字段.has(字段)" :class="{ '整行': 字段.startsWith('addressLine') }">
          <ElInput v-model="草稿[字段]" :aria-label="名称" :placeholder="字段 === 'countryCode' ? '两位国家或地区代码，如 DE' : undefined" @input="错误 = ''" />
        </ElFormItem>
      </ElForm>
      <ElAlert v-if="阻断 || 错误" :title="阻断 || 错误" type="warning" show-icon :closable="false" />
    </div>
    <template #footer>
      <ElButton @click="打开 = false">取消</ElButton>
      <ElButton type="primary" :disabled="!!阻断" @click="保存">保存</ElButton>
    </template>
  </ElDialog>
</template>

<style scoped>
.订单识别 { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-bottom: 16px; color: var(--el-text-color-secondary); overflow-wrap: anywhere; }
.订单识别 strong { color: var(--el-text-color-primary); }
.地址表单 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 16px; }
.地址表单 .整行 { grid-column: 1 / -1; }
.地址表单 :deep(.el-form-item) { margin-bottom: 12px; }
@media (max-width: 520px) {
  .地址表单 { grid-template-columns: 1fr; }
}
</style>
