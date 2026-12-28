<template>
  <view class="order-status-bar">
    <view
      v-for="(step, index) in steps"
      :key="step.status"
      class="status-step"
      :class="{ done: index < currentIndex, current: index === currentIndex }"
    >
      <view class="step-node">
        <image
          v-if="index === currentIndex"
          class="step-heart"
          src="/static/icon/heart-fill.png"
          mode="aspectFit"
        />
        <text v-else-if="index < currentIndex">✓</text>
      </view>
      <text class="step-label">{{ step.label }}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const STEPS = [
  { status: 'placed', label: '下单' },
  { status: 'pending_confirm', label: '接单' },
  { status: 'waiting_shopping', label: '备菜' },
  { status: 'cooking', label: '做菜' },
  { status: 'completed', label: '开饭' },
]

const props = defineProps<{
  status: string
  /** 是否需要另一半接单，不需要时不显示这一步 */
  needsAccept: boolean
}>()

const steps = computed(() => STEPS.filter((s) => props.needsAccept || s.status !== 'pending_confirm'))
const currentIndex = computed(() => Math.max(0, steps.value.findIndex((s) => s.status === props.status)))
</script>

<style scoped>
.order-status-bar {
  display: flex;
}

.status-step {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
}

/* 连到上一步的线 */
.status-step::before {
  position: absolute;
  top: 17rpx;
  right: 50%;
  width: 100%;
  height: 8rpx;
  content: '';
  background-color: var(--line);
}

.status-step:first-child::before {
  display: none;
}

.status-step.done::before,
.status-step.current::before {
  background-color: var(--primary);
}

.step-node {
  position: relative;
  /* 盖住从下一步连过来的线 */
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 42rpx;
  height: 42rpx;
  font-size: 22rpx;
  font-weight: 700;
  color: var(--on-primary);
  background-color: var(--line);
  border-radius: 50%;
}

.status-step.done .step-node {
  background-color: var(--primary);
}

.status-step.current .step-node {
  background-color: var(--love-soft);
}

.step-heart {
  width: 28rpx;
  height: 28rpx;
}

.step-label {
  margin-top: 10rpx;
  font-size: 22rpx;
  color: var(--ink-3);
}

.status-step.current .step-label {
  font-weight: 700;
  color: var(--ink);
}
</style>
