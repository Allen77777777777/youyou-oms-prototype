<script setup lang="ts">
import { ElFormItem, ElOption, ElSelect } from 'element-plus'
import FieldHelp from './渠道字段说明.vue'
import { 面单渠道说明, 面单渠道选项名称, type 面单渠道 } from './面单渠道目录'

defineProps<{ modelValue: string; options: readonly 面单渠道[]; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
</script>

<template>
  <ElFormItem label="面单渠道">
    <template #label><FieldHelp 标题="面单渠道" :内容="面单渠道说明" /></template>
    <ElSelect :model-value="modelValue" :disabled="disabled" filterable aria-label="面单渠道" placeholder="下单时选择" @update:model-value="emit('update:modelValue', String($event ?? ''))">
      <ElOption label="下单时选择" :value="''" />
      <ElOption v-for="item in options" :key="item.id" :label="面单渠道选项名称(item)" :value="item.id" />
    </ElSelect>
  </ElFormItem>
</template>
