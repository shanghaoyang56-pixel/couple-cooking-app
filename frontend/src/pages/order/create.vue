<template>
  <view class="ui-page with-bar">
    <view
      v-if="cart.items.length === 0"
      class="empty"
    >
      <EmptyState text="还没有选菜" />
      <view
        class="ui-btn primary"
        @tap="goMenu"
      >
        <text>去选菜</text>
      </view>
    </view>

    <template v-else>
      <!-- 另一半还没加入时只能自己做，不用选 -->
      <view
        v-if="userStore.partner"
        class="ui-card"
      >
        <text class="ui-h2">这顿谁下厨</text>
        <view class="picker">
          <CookPicker v-model="roleMode" />
        </view>
      </view>

      <view class="ui-card ui-section">
        <text class="ui-h2">已选的菜</text>
        <view
          v-for="item in cart.items"
          :key="item.dish.dishId"
          class="review-item"
        >
          <image
            class="review-thumb"
            :src="dishImage(item.dish)"
            mode="aspectFill"
          />
          <view class="review-info">
            <view class="review-main">
              <text class="review-name">{{ item.dish.name }}</text>
              <QuantityStepper
                :value="item.quantity"
                @decrease="cart.remove(item.dish.dishId)"
                @increase="cart.add(item.dish)"
              />
            </view>
            <input
              v-model="item.notes"
              class="review-notes"
              maxlength="50"
              placeholder="口味备注，比如少放辣"
            >
          </view>
        </view>
      </view>

      <view class="ui-bar">
        <view
          class="ui-btn primary grow"
          :class="{ disabled: submitting }"
          @tap="placeOrder"
        >
          <text>{{ submitting ? '下单中...' : '下单' }}</text>
        </view>
      </view>
    </template>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import CookPicker from '../../components/CookPicker.vue'
import EmptyState from '../../components/EmptyState.vue'
import QuantityStepper from '../../components/QuantityStepper.vue'
import { addOrderItems, createOrder } from '../../api/order'
import { useCartStore } from '../../stores/cart'
import { useUserStore } from '../../stores/user'
import { dishImage } from '../../utils/dish'
import { SOLO_MODE, lastCookChoice, rememberCookChoice } from '../../utils/role'

const userStore = useUserStore()
const cart = useCartStore()

const roleMode = ref('')
const submitting = ref(false)

const currentUserId = computed(() => userStore.profile?.userId ?? 0)

/** 提交一次，成功后打开订单；没有成功时返回服务端的响应 */
async function send(action: () => ReturnType<typeof createOrder>) {
  if (submitting.value) return null
  submitting.value = true
  try {
    const res = await action()
    if (!res.success || !res.data) return res
    cart.clear()
    uni.redirectTo({ url: `/pages/order/detail?id=${res.data.orderId}` })
  } catch {
    uni.showToast({ title: '网络错误，请重试', icon: 'none' })
  } finally {
    submitting.value = false
  }
  return null
}

async function placeOrder() {
  const failed = await send(async () => {
    const res = await createOrder({ role_mode: roleMode.value, items: cart.toOrderItems() })
    if (res.success) rememberCookChoice(currentUserId.value, roleMode.value)
    return res
  })
  if (!failed) return
  // 对方刚刚先下了单，服务端会返回那一单的 ID
  if (failed.data?.orderId) offerAdding(failed.data.orderId)
  else uni.showToast({ title: failed.message || '下单失败', icon: 'none' })
}

function offerAdding(orderId: number) {
  uni.showModal({
    title: 'TA刚刚先点好了',
    content: '把你选的菜加到同一单里吗？',
    confirmText: '加进去',
    async success({ confirm }) {
      if (!confirm) return
      const failed = await send(() => addOrderItems(orderId, cart.toOrderItems()))
      if (failed) uni.showToast({ title: failed.message || '没有加上，再试一次', icon: 'none' })
    },
  })
}

function goMenu() {
  uni.switchTab({ url: '/pages/index/index' })
}

/** 有另一半时默认上次选的，否则自己做自己吃 */
async function applyDefaultMode() {
  const defaultMode = () => (userStore.partner ? lastCookChoice(currentUserId.value) : SOLO_MODE)
  const initial = defaultMode()
  roleMode.value = initial
  if (userStore.partner) return
  // 对方可能刚刚加入，确认后再更新；用户已经自己选过就不动
  try {
    await userStore.refreshPartner()
  } catch {
    return
  }
  if (roleMode.value === initial) roleMode.value = defaultMode()
}

onLoad(() => {
  applyDefaultMode()
})
</script>

<style scoped>
.empty {
  padding: 120rpx 80rpx 0;
}

.picker {
  margin-top: 24rpx;
}

.review-item {
  display: flex;
  gap: 20rpx;
  padding: 18rpx 0;
}

.review-thumb {
  flex-shrink: 0;
  width: 140rpx;
  height: 140rpx;
  border-radius: var(--radius);
}

.review-info {
  flex: 1;
  min-width: 0;
}

.review-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  height: 60rpx;
}

.review-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 30rpx;
  font-weight: 700;
  color: var(--ink);
}

.review-notes {
  box-sizing: border-box;
  height: 60rpx;
  margin-top: 14rpx;
  font-size: 25rpx;
  color: var(--ink);
  border-bottom: 1px solid var(--line);
}
</style>
