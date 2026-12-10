<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { ElFormItem, ElInput } from 'element-plus'
import type { 本地面单, 人工面单资料 } from '../订单处理/Temu仓配分离'

const props = defineProps<{ modelValue?: 人工面单资料 }>()
const emit = defineEmits<{ 'update:modelValue': [value: 人工面单资料 | undefined] }>()
const 跟踪号 = ref(props.modelValue?.trackingNumber ?? '')
const 面单 = ref<本地面单>()
const 错误 = ref('')
let 选择版本 = 0
onBeforeUnmount(() => { 选择版本 += 1 })

function 发送资料() {
  emit('update:modelValue', 面单.value ? { trackingNumber: 跟踪号.value, label: 面单.value } : undefined)
}

function 选择文件(event: Event) {
  const 本次 = ++选择版本
  const 文件 = (event.target as HTMLInputElement).files?.[0]
  const 格式表: Record<string, 本地面单['format']> = { 'application/pdf': 'PDF', 'image/png': 'PNG', 'image/jpeg': 'JPG' }
  面单.value = undefined
  发送资料()
  错误.value = ''
  if (!文件) return
  const format = 格式表[文件.type]
  if (!format || !文件.size || 文件.size > 5 * 1024 * 1024) {
    错误.value = '请选择 5 MB 以内的 PDF、PNG 或 JPG 文件'
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    if (本次 !== 选择版本 || typeof reader.result !== 'string') return
    面单.value = { ref: 文件.name, uri: reader.result, format }
    发送资料()
  }
  reader.onerror = () => { if (本次 === 选择版本) 错误.value = '读取面单失败，请重新选择' }
  reader.readAsDataURL(文件)
}
</script>

<template>
  <ElFormItem label="跟踪号" required>
    <ElInput v-model="跟踪号" aria-label="跟踪号" maxlength="128" @update:model-value="发送资料" />
  </ElFormItem>
  <ElFormItem label="面单文件" required :error="错误">
    <input type="file" accept="application/pdf,image/png,image/jpeg" aria-label="面单文件" @change="选择文件">
  </ElFormItem>
</template>
