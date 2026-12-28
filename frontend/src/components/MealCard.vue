<template>
  <view
    class="ui-card meal-card"
    @tap="emit('select', order.orderId)"
  >
    <view class="meal-main">
      <IconBubble
        :name="look.icon"
        :tint="look.tint"
      />
      <view class="meal-info">
        <text class="meal-headline">{{ detailed ? headline : roleLabel }}</text>
        <view class="meal-sub">
          <text
            v-if="detailed"
            class="meal-role"
          >
            {{ roleLabel }}
          </text>
          <text class="meal-dishes">{{ dishSummary(order.items) }}</text>
        </view>
      </view>
      <text class="meal-link">{{ task ? `${task.label} ${task.done}/${task.total}` : '去看看' }}</text>
    </view>
    <template v-if="detailed">
      <view
        v-if="order.items.length"
        class="meal-photos"
      >
        <MealPhotos :images="order.items.map((item) => dishImage(item.dish))" />
      </view>
      <view class="meal-progress">
        <OrderStatusBar
          :status="order.status"
          :needs-accept="needsAccept(order)"
        />
      </view>
    </template>
  </view>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { OrderDetail } from '../api/order'
import IconBubble from './IconBubble.vue'
import MealPhotos from './MealPhotos.vue'
import OrderStatusBar from './OrderStatusBar.vue'
import { dishImage } from '../utils/dish'
import { cookingProgress, dishSummary, needsAccept, orderHeadline, shoppingProgress } from '../utils/order'
import { roleLabelForUser } from '../utils/role'

const props = defineProps<{
  order: OrderDetail
  currentUserId: number
  /** 显示状态、菜品照片和每一步的进度；首页的标题已经是状态，只要一行 */
  detailed?: boolean
}>()

const emit = defineEmits<{
  select: [orderId: number]
}>()

const roleLabel = computed(() => roleLabelForUser(props.order, props.currentUserId))
const headline = computed(() => orderHeadline(props.order, props.currentUserId))

/** 当前阶段的任务完成了多少 */
const task = computed(() => {
  if (props.order.status === 'waiting_shopping') return { label: '备菜', ...shoppingProgress(props.order) }
  if (props.order.status === 'cooking') return { label: '做菜', ...cookingProgress(props.order) }
  return null
})

const LOOKS = {
  pending_confirm: { icon: 'bell', tint: 'pink' },
  waiting_shopping: { icon: 'cart', tint: 'blue' },
  cooking: { icon: 'pot', tint: 'green' },
} as const
const look = computed(() => LOOKS[props.order.status as keyof typeof LOOKS] ?? LOOKS.pending_confirm)
</script>

<style scoped>
.meal-card {
  margin-bottom: 0;
}

.meal-main {
  display: flex;
  align-items: center;
  gap: 20rpx;
}

.meal-info {
  flex: 1;
  min-width: 0;
}

.meal-headline {
  display: block;
  font-size: 30rpx;
  font-weight: 700;
  line-height: 1.4;
  color: var(--ink);
}

.meal-sub {
  display: flex;
  gap: 12rpx;
  margin-top: 4rpx;
  font-size: 24rpx;
  color: var(--ink-3);
}

.meal-role {
  flex-shrink: 0;
  font-weight: 600;
  color: var(--on-primary);
}

.meal-dishes {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meal-link {
  flex-shrink: 0;
  padding: 0 22rpx;
  font-size: 23rpx;
  font-weight: 600;
  line-height: 50rpx;
  color: var(--on-primary);
  background-color: var(--primary-soft);
  border-radius: 26rpx;
}

.meal-photos {
  height: 340rpx;
  margin-top: 28rpx;
}

.meal-progress {
  margin-top: 32rpx;
}
</style>
