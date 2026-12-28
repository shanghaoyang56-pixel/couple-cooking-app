<template>
  <!-- 这顿已经点好、又没有要加的菜时，不占底部 -->
  <view v-if="cart.count > 0 || !meal.currentOrder">
    <view
      class="cart-bar"
      :class="{ 'above-tab-bar': aboveTabBar }"
      @tap="handleBar"
    >
      <view class="cart-icon">
        <image
          class="cart-image"
          src="/static/icon/bag.png"
          mode="aspectFit"
        />
        <view
          v-if="cart.count > 0"
          class="cart-badge"
        >
          <text>{{ cart.count }}</text>
        </view>
      </view>
      <view class="cart-text">
        <text class="cart-title">{{ title }}</text>
        <text class="cart-hint">{{ hint }}</text>
      </view>
      <view
        class="cart-btn"
        :class="{ disabled: cart.count === 0 || adding }"
        @tap.stop="handleButton"
      >
        <text>{{ buttonText }}</text>
      </view>
    </view>

    <!-- 已选的菜 -->
    <view
      v-if="showSheet && cart.count > 0"
      class="ui-mask"
      @tap="showSheet = false"
    >
      <view
        class="ui-sheet cart-sheet"
        @tap.stop
      >
        <view class="ui-sheet-header">
          <text class="ui-h2">{{ meal.currentOrder ? '要加的菜' : '已选的菜' }}</text>
          <text
            class="ui-sheet-action"
            @tap="cart.clear()"
          >
            清空
          </text>
        </view>
        <scroll-view
          scroll-y
          class="cart-list"
        >
          <view
            v-for="item in cart.items"
            :key="item.dish.dishId"
            class="cart-item"
          >
            <image
              class="cart-thumb"
              :src="dishImage(item.dish)"
              mode="aspectFill"
            />
            <view class="cart-info">
              <text class="cart-name">{{ item.dish.name }}</text>
              <!-- 新下单时在确认页写备注 -->
              <input
                v-if="meal.currentOrder"
                v-model="item.notes"
                class="cart-notes"
                maxlength="50"
                placeholder="口味备注，比如少放辣"
              >
            </view>
            <QuantityStepper
              :value="item.quantity"
              @decrease="cart.remove(item.dish.dishId)"
              @increase="cart.add(item.dish)"
            />
          </view>
        </scroll-view>
        <view
          class="ui-btn primary"
          :class="{ disabled: adding }"
          @tap="handleButton"
        >
          <text>{{ buttonText }}</text>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import QuantityStepper from './QuantityStepper.vue'
import { addOrderItems } from '../api/order'
import { useCartStore } from '../stores/cart'
import { useMealStore } from '../stores/meal'
import { useUserStore } from '../stores/user'
import { dishImage } from '../utils/dish'

defineProps<{
  /** 所在页面底部有 tabBar，不用再留安全区 */
  aboveTabBar?: boolean
}>()

const cart = useCartStore()
const meal = useMealStore()
const userStore = useUserStore()

const showSheet = ref(false)

/** 正在把菜加进这顿，防止重复点击 */
const adding = ref(false)

const title = computed(() => {
  if (cart.count === 0) return '还没有选菜'
  return meal.currentOrder ? `加 ${cart.items.length} 道菜` : `已选 ${cart.items.length} 道菜`
})
const hint = computed(() => {
  if (cart.count === 0) return '点 + 把想吃的加进来'
  return meal.currentOrder ? '加到正在进行的这一单' : '点这里看看选了什么'
})
const buttonText = computed(() => {
  if (adding.value) return '加菜中...'
  return meal.currentOrder ? '加菜' : '去下单'
})

function handleBar() {
  if (cart.count > 0) showSheet.value = true
}

function handleButton() {
  if (cart.count === 0) return
  if (meal.currentOrder) {
    addToOrder(meal.currentOrder.orderId)
  } else {
    showSheet.value = false
    uni.navigateTo({ url: '/pages/order/create' })
  }
}

async function addToOrder(orderId: number) {
  if (adding.value) return
  adding.value = true
  try {
    const res = await addOrderItems(orderId, cart.toOrderItems())
    if (res.success && res.data) {
      meal.set(res.data)
      cart.clear()
      showSheet.value = false
      uni.showToast({ title: userStore.partner ? '加好了，TA会看到' : '加好了', icon: 'none' })
    } else {
      uni.showToast({ title: res.message || '没有加上，再试一次', icon: 'none' })
      // 多半是这顿刚刚吃完或取消了，选的菜留着，可以重新下单
      await meal.refresh()
    }
  } catch {
    uni.showToast({ title: '网络错误，再试一次', icon: 'none' })
  } finally {
    adding.value = false
  }
}
</script>

<style scoped>
.cart-bar {
  position: fixed;
  right: calc(var(--window-right) + 24rpx);
  bottom: calc(20rpx + env(safe-area-inset-bottom));
  left: calc(var(--window-left) + 24rpx);
  z-index: 20;
  display: flex;
  align-items: center;
  box-sizing: border-box;
  height: 108rpx;
  background-color: var(--surface);
  border: 3rpx solid var(--primary);
  border-radius: 54rpx;
  box-shadow: 0 12rpx 32rpx rgba(143, 96, 50, 0.16);
}

.cart-bar.above-tab-bar {
  bottom: calc(var(--window-bottom) + 20rpx);
}

.cart-icon {
  position: relative;
  flex-shrink: 0;
  width: 56rpx;
  height: 56rpx;
  margin: 0 14rpx 0 32rpx;
}

.cart-image {
  width: 100%;
  height: 100%;
}

.cart-badge {
  position: absolute;
  top: -12rpx;
  right: -18rpx;
  box-sizing: border-box;
  min-width: 36rpx;
  height: 36rpx;
  padding: 0 8rpx;
  font-size: 22rpx;
  font-weight: 600;
  line-height: 36rpx;
  text-align: center;
  color: #ffffff;
  background-color: var(--love);
  border-radius: 18rpx;
}

.cart-text {
  flex: 1;
  min-width: 0;
  padding: 0 12rpx;
}

.cart-title,
.cart-hint {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cart-title {
  font-size: 27rpx;
  font-weight: 700;
  color: var(--ink);
}

.cart-hint {
  margin-top: 2rpx;
  font-size: 21rpx;
  color: var(--ink-3);
}

.cart-btn {
  flex-shrink: 0;
  padding: 0 36rpx;
  margin-right: 14rpx;
  font-size: 27rpx;
  font-weight: 600;
  line-height: 76rpx;
  color: var(--on-primary);
  background: var(--primary);
  border: 3rpx solid var(--outline);
  border-radius: 42rpx;
}

.cart-btn.disabled {
  color: var(--ink-3);
  background: var(--fill);
  border-color: var(--line);
}

.cart-list {
  max-height: 50vh;
  margin-bottom: 28rpx;
}

.cart-item {
  display: flex;
  align-items: center;
  gap: 20rpx;
  padding: 14rpx 0;
}

.cart-thumb {
  flex-shrink: 0;
  width: 92rpx;
  height: 92rpx;
  border-radius: 20rpx;
}

.cart-info {
  flex: 1;
  min-width: 0;
}

.cart-notes {
  height: 48rpx;
  margin-top: 4rpx;
  font-size: 24rpx;
  color: var(--ink);
}

.cart-name {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 29rpx;
  font-weight: 500;
  color: var(--ink);
}
</style>
