<template>
  <view
    class="dish-card"
    @tap="emit('select')"
  >
    <image
      class="dish-thumb"
      :src="dishImage(dish)"
      mode="aspectFill"
      lazy-load
    />
    <view class="dish-info">
      <view class="dish-top">
        <text class="dish-name">{{ dish.name }}</text>
        <WishButton
          :wished="wished"
          @toggle="emit('wish')"
        />
      </view>
      <text class="dish-desc">{{ dish.description || dish.category }}</text>
      <text
        v-if="partnerWished"
        class="dish-wish"
      >
        TA想吃
      </text>
      <view class="dish-bottom">
        <text
          v-if="ordered"
          class="dish-meta ordered"
        >
          这顿已点 ×{{ ordered }}
        </text>
        <text
          v-else
          class="dish-meta"
        >
          {{ dish.cookedCount ? `一起吃过 ${dish.cookedCount} 次` : dishMeta(dish) }}
        </text>
        <QuantityStepper
          v-if="pickable"
          :value="cart.quantityOf(dish.dishId)"
          @decrease="cart.remove(dish.dishId)"
          @increase="cart.add(dish)"
        />
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { DishItem } from '../api/dish'
import QuantityStepper from './QuantityStepper.vue'
import WishButton from './WishButton.vue'
import { useCartStore } from '../stores/cart'
import { useMealStore } from '../stores/meal'
import { dishImage, dishMeta } from '../utils/dish'

const props = defineProps<{
  dish: DishItem
  currentUserId: number
  /** 是否可以加入购物车 */
  pickable: boolean
}>()

// 不能命名为 tap：小程序中会与冒泡的原生 tap 事件重复触发
const emit = defineEmits<{
  select: []
  wish: []
}>()

const cart = useCartStore()
/** 这顿已经点了几份 */
const ordered = computed(() => useMealStore().orderedCount(props.dish.dishId))

const wished = computed(() => !!props.dish.wishedBy?.includes(props.currentUserId))
const partnerWished = computed(() => !!props.dish.wishedBy?.some((id) => id !== props.currentUserId))
</script>

<style scoped>
.dish-card {
  display: flex;
  gap: 24rpx;
  padding: 20rpx 0;
}

.dish-thumb {
  flex-shrink: 0;
  width: 180rpx;
  height: 180rpx;
  background-color: var(--fill);
  border-radius: var(--radius);
}

.dish-info {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.dish-top {
  display: flex;
  align-items: center;
  gap: 16rpx;
}

.dish-name,
.dish-desc {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dish-name {
  flex: 1;
  min-width: 0;
  font-size: 30rpx;
  font-weight: 700;
  line-height: 1.4;
  color: var(--ink);
}

.dish-desc {
  margin-top: 6rpx;
  font-size: 23rpx;
  color: var(--ink-3);
}

.dish-wish {
  align-self: flex-start;
  padding: 0 12rpx;
  margin-top: 6rpx;
  font-size: 20rpx;
  line-height: 34rpx;
  color: var(--on-love);
  background-color: var(--love-soft);
  border-radius: 17rpx;
}

.dish-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 56rpx;
  margin-top: auto;
}

.dish-meta {
  font-size: 22rpx;
  color: var(--ink-3);
}

.dish-meta.ordered {
  font-weight: 600;
  color: var(--on-primary);
}
</style>
