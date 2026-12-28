<template>
  <view class="ui-page">
    <view class="current">
      <MealCard
        v-if="currentOrder"
        :order="currentOrder"
        :current-user-id="currentUserId"
        detailed
        @select="goDetail"
      />
      <view
        v-else
        class="ui-card"
      >
        <text class="ui-h2">{{ loaded ? '下一顿吃什么' : '加载中...' }}</text>
        <template v-if="loaded">
          <text class="ui-hint lead">现在没有进行中的订单，挑一套，或者自己去选。</text>
          <view class="sets">
            <MealSets
              :sets="mealSets"
              @pick="pickSet"
            />
          </view>
          <view
            class="ui-btn primary"
            @tap="goMenu"
          >
            <text>去点菜</text>
          </view>
        </template>
      </view>
    </view>

    <view
      v-if="loaded"
      class="history"
    >
      <text class="ui-h2">一起吃过的</text>
      <text
        v-if="historyOrders.length === 0"
        class="ui-hint"
      >
        吃完第一顿，这里就会开始记录。
      </text>
      <view
        v-for="order in historyOrders"
        :key="order.orderId"
        class="history-row"
      >
        <OrderCard
          :order="order"
          :current-user-id="currentUserId"
          @select="goDetail"
        />
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { getDishes } from '../../api/dish'
import type { DishItem } from '../../api/dish'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import { getCurrentOrder, getOrderHistory } from '../../api/order'
import type { OrderDetail, OrderHistoryItem } from '../../api/order'
import MealCard from '../../components/MealCard.vue'
import MealSets from '../../components/MealSets.vue'
import OrderCard from '../../components/OrderCard.vue'
import { useCartStore } from '../../stores/cart'
import { useUserStore } from '../../stores/user'
import { announceMenuChanges } from '../../utils/menuChanges'
import { usePolling } from '../../utils/polling'
import { suggestMealSets } from '../../utils/suggest'
import type { MealSet } from '../../utils/suggest'

const userStore = useUserStore()

const currentOrder = ref<OrderDetail | null>(null)
const historyOrders = ref<OrderHistoryItem[]>([])
const loaded = ref(false)

const currentUserId = computed(() => userStore.profile?.userId ?? 0)
const dishes = ref<DishItem[]>([])
const mealSets = computed(() => suggestMealSets(dishes.value))

async function loadOrders() {
  try {
    const [current, history, menu] = await Promise.all([
      getCurrentOrder(),
      getOrderHistory(),
      getDishes(),
      userStore.ensureLoaded(),
    ])
    if (!current.success || !history.success) {
      uni.showToast({ title: current.message || history.message || '加载失败', icon: 'none' })
      return
    }
    currentOrder.value = current.data ?? null
    announceMenuChanges(currentOrder.value)
    historyOrders.value = history.data ?? []
    dishes.value = menu.data ?? []
    loaded.value = true
  } catch {
    uni.showToast({ title: '加载失败，请下拉重试', icon: 'none' })
  }
}

function goDetail(orderId: number) {
  uni.navigateTo({ url: `/pages/order/detail?id=${orderId}` })
}

/** 把整套放进购物车，回到点菜页再调整 */
function pickSet(set: MealSet) {
  useCartStore().replace(set.dishes.map((dish) => ({ dish, quantity: 1, notes: '' })))
  goMenu()
}

function goMenu() {
  uni.switchTab({ url: '/pages/index/index' })
}

// 每次切回来都刷新，这样能看到另一半的操作
onShow(loadOrders)

usePolling(async () => {
  const res = await getCurrentOrder()
  if (!res.success) return
  const latest = res.data ?? null
  if (latest?.orderId === currentOrder.value?.orderId) {
    currentOrder.value = latest
    announceMenuChanges(latest)
  } else {
    // 新下了一单，或当前订单已结束，历史订单也要一起更新
    await loadOrders()
  }
})

onPullDownRefresh(async () => {
  await loadOrders()
  uni.stopPullDownRefresh()
})
</script>

<style scoped>
.current {
  padding-bottom: 40rpx;
}

.lead {
  margin-top: 8rpx;
}

.sets {
  /* 横向滑动时一直滑到卡片边缘 */
  margin: 28rpx -30rpx 32rpx 0;
}

.history > .ui-h2 {
  margin: 0 8rpx 20rpx;
}

.history > .ui-hint {
  margin: 0 8rpx;
}
</style>
