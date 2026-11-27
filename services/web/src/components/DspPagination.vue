<template>
  <div class="dsp-pagination">
    <el-pagination
      v-model:current-page="currentPage"
      v-model:page-size="size"
      :total="total"
      :page-sizes="[10, 20, 50, 100]"
      layout="total, sizes, prev, pager, next"
      @change="onChange"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

// 全站统一分页控件：默认每页 10 条，页大小选项统一为 10/20/50/100。
// 用法：<DspPagination v-model:page="query.page" v-model:page-size="query.pageSize" :total="total" @change="load" />
const props = defineProps<{
  page: number
  pageSize: number
  total: number
}>()

const emit = defineEmits<{
  (e: 'update:page', value: number): void
  (e: 'update:pageSize', value: number): void
  (e: 'change', page: number, pageSize: number): void
}>()

const currentPage = computed({
  get: () => props.page,
  set: (value: number) => emit('update:page', value),
})

const size = computed({
  get: () => props.pageSize,
  set: (value: number) => emit('update:pageSize', value),
})

function onChange(page: number, pageSize: number) {
  emit('change', page, pageSize)
}
</script>

<style scoped>
.dsp-pagination {
  display: flex;
  justify-content: flex-end;
  margin-top: 14px;
}
</style>
