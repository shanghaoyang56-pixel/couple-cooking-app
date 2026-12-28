<template>
  <view class="ui-page with-bar">
    <view
      v-if="loading"
      class="ui-state"
    >
      <text>加载中...</text>
    </view>

    <view
      v-else-if="error"
      class="ui-state"
    >
      <text>{{ error }}</text>
      <view
        class="ui-btn"
        @tap="loadOrder"
      >
        <text>重试</text>
      </view>
    </view>

    <template v-else-if="order">
      <!-- 现在到哪一步 -->
      <view class="hero">
        <text class="ui-h1">{{ orderHeadline(order, currentUserId) }}</text>
        <view class="hero-row">
          <text class="hero-role">{{ roleLabelForUser(order, currentUserId) }}</text>
          <ShareButton
            v-if="userStore.partner && call.label"
            :label="call.label"
            :card="shareCard"
            small
          />
        </view>
      </view>
      <view
        v-if="!['completed', 'cancelled'].includes(order.status)"
        class="ui-card"
      >
        <OrderStatusBar
          :status="order.status"
          :needs-accept="needsAccept(order)"
        />
      </view>

      <!-- 吃完了：照片和两个人的记录 -->
      <template v-if="order.status === 'completed'">
        <view class="ui-card finished-photos">
          <MealPhotos :images="mealImages(order)" />
        </view>
        <MealReview
          :order="order"
          @saved="setOrder"
        />
      </template>

      <!-- 对方想换个人做 -->
      <view
        v-if="showIncomingSwitchRequest"
        class="switch-request"
      >
        <text class="switch-title">TA想换个人做</text>
        <text class="switch-desc">
          {{ describePartnerRequest(pendingRequest?.requestedRoleMode ?? '') }}
        </text>
        <view class="switch-actions">
          <view
            class="ui-btn grow"
            @tap="handleRejectSwitch"
          >
            <text>先不换</text>
          </view>
          <view
            class="ui-btn primary grow"
            @tap="handleConfirmSwitch"
          >
            <text>同意</text>
          </view>
        </view>
      </view>

      <!-- 我想换个人做 -->
      <view
        v-if="showOutgoingSwitchRequest"
        class="switch-request"
      >
        <text class="switch-title">等TA同意</text>
        <text class="switch-desc">
          你想改成「{{ cookChoice(pendingRequest?.requestedRoleMode ?? '')?.title }}」，TA同意后生效
        </text>
      </view>

      <!-- 当前的任务和进度 -->
      <view
        v-if="tasks.length"
        class="tasks"
      >
        <view
          v-for="task in tasks"
          :key="task.title"
          class="ui-card task"
          @tap="openTask(task.page)"
        >
          <view class="task-header">
            <IconBubble
              :name="task.icon"
              :tint="task.tint"
            />
            <text class="task-title">{{ task.title }}</text>
            <text class="task-count">{{ task.done }}/{{ task.total }}</text>
            <text class="task-arrow">›</text>
          </view>
          <ProgressBar
            :done="task.done"
            :total="task.total"
          />
          <text
            v-if="task.claims"
            class="ui-hint task-claims"
          >
            {{ task.claims }}
          </text>
        </view>
      </view>

      <view class="ui-card ui-section">
        <text class="ui-h2">分工</text>
        <RoleStatusCard
          :diner-user-id="order.dinerUserId"
          :cook-user-id="order.cookUserId"
          :current-user-nickname="userStore.myName"
          :current-user-id="currentUserId"
          :current-user-avatar="userStore.profile?.avatarUrl ?? ''"
          :partner-nickname="userStore.partnerName"
          :partner-user-id="userStore.partner?.userId ?? 0"
          :partner-avatar="userStore.partner?.avatarUrl ?? ''"
        />
      </view>

      <!-- 每道菜拆成几步，做到哪一步 -->
      <view class="ui-card ui-section">
        <view class="dishes-header">
          <text class="ui-h2">菜品清单</text>
          <text
            v-if="isActive"
            class="ui-link"
            @tap="goMenu"
          >
            加菜
          </text>
        </view>
        <view>
          <view
            v-for="dish in dishes"
            :key="dish.itemId"
            class="dish-item"
          >
            <image
              class="dish-thumb"
              :src="dish.image"
              mode="aspectFill"
            />
            <view class="dish-info">
              <view class="dish-title">
                <text class="dish-name">{{ dish.name }}{{ dish.quantity > 1 ? ` ×${dish.quantity}` : '' }}</text>
                <text
                  v-if="dish.added"
                  class="ui-tag"
                >
                  加菜
                </text>
              </view>
              <text
                v-if="dish.stepText"
                class="ui-hint"
                :class="{ finished: dish.finished }"
              >
                {{ dish.stepText }}
              </text>
              <text
                v-if="dish.notes"
                class="ui-hint"
              >
                备注：{{ dish.notes }}
              </text>
            </view>
            <text
              v-if="removeLabel"
              class="ui-link muted"
              @tap="handleRemove(dish)"
            >
              {{ removeLabel }}
            </text>
          </view>
        </view>
        <!-- 下单之后谁改了菜单 -->
        <view
          v-if="order.events.length"
          class="changes"
        >
          <view
            v-for="event in order.events.slice(0, 5)"
            :key="event.eventId"
            class="change"
          >
            <text>{{ describeMenuChange(event) }}</text>
            <text>{{ formatClock(event.createdAt) }}</text>
          </view>
        </view>
      </view>

      <text
        v-if="isActive"
        class="cancel-link"
        @tap="handleCancel"
      >
        取消订单
      </text>

      <view
        v-if="showActionBar"
        class="ui-bar"
      >
        <view
          v-if="canSwitchRole"
          class="ui-btn grow"
          @tap="openSwitchModal"
        >
          <text>换个人做</text>
        </view>
        <view
          v-if="canConfirm"
          class="ui-btn primary grow"
          @tap="handleConfirm"
        >
          <text>接单</text>
        </view>
        <view
          v-if="canStartCooking"
          class="ui-btn primary grow"
          @tap="handleStartCooking"
        >
          <text>开始做菜</text>
        </view>
        <view
          v-if="canComplete"
          class="ui-btn primary grow"
          @tap="handleComplete"
        >
          <text>开饭啦</text>
        </view>
      </view>
    </template>

    <!-- 换个人做 -->
    <view
      v-if="showSwitchModal"
      class="ui-mask"
      @tap="showSwitchModal = false"
    >
      <view
        class="ui-sheet"
        @tap.stop
      >
        <view class="ui-sheet-header">
          <text class="ui-h2">这顿换谁下厨</text>
          <text
            class="ui-sheet-action"
            @tap="showSwitchModal = false"
          >
            关闭
          </text>
        </view>
        <view class="picker">
          <CookPicker
            v-model="selectedMode"
            :current="myRoleMode"
          />
        </view>
        <view
          class="ui-btn primary modal-btn"
          :class="{ disabled: selectedMode === myRoleMode }"
          @tap="handleRequestSwitch"
        >
          <text>{{ acting ? '发送中...' : '问问TA' }}</text>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { onLoad, onPullDownRefresh, onShareAppMessage, onShow } from '@dcloudio/uni-app'
import {
  cancelOrder,
  completeOrder,
  confirmOrder,
  confirmRoleSwitch,
  getOrderById,
  rejectRoleSwitch,
  removeOrderItem,
  requestRoleSwitch,
  startCooking,
} from '../../api/order'
import type { OrderDetail } from '../../api/order'
import { useUserStore } from '../../stores/user'
import { usePolling } from '../../utils/polling'
import { mealImages } from '../../utils/diary'
import { dishImage } from '../../utils/dish'
import { announceMenuChanges, describeMenuChange } from '../../utils/menuChanges'
import {
  canUserCook,
  claimSummary,
  cookingProgress,
  needsAccept,
  orderHeadline,
  shoppingProgress,
} from '../../utils/order'
import { orderCall } from '../../utils/share'
import { formatClock } from '../../utils/time'
import { cookChoice, describePartnerRequest, roleLabelForUser, roleModeForUser } from '../../utils/role'
import CookPicker from '../../components/CookPicker.vue'
import IconBubble from '../../components/IconBubble.vue'
import MealPhotos from '../../components/MealPhotos.vue'
import MealReview from '../../components/MealReview.vue'
import OrderStatusBar from '../../components/OrderStatusBar.vue'
import ProgressBar from '../../components/ProgressBar.vue'
import RoleStatusCard from '../../components/RoleStatusCard.vue'
import ShareButton from '../../components/ShareButton.vue'

const userStore = useUserStore()

const orderId = ref<number>(0)
const order = ref<OrderDetail | null>(null)
const loading = ref(true)
const error = ref('')
const showSwitchModal = ref(false)
const selectedMode = ref('')
/** 有操作正在提交，防止重复点击 */
const acting = ref(false)

onLoad((options) => {
  orderId.value = Number(options?.id) || 0
})

// 从买菜 / 做饭页返回，或切回小程序时刷新，以便看到另一半的操作
onShow(loadOrder)

onPullDownRefresh(async () => {
  await loadOrder()
  uni.stopPullDownRefresh()
})

// 停留在本页时自动更新；完成后也要更新，才能看到另一半写的日记
usePolling(async () => {
  if (!order.value || acting.value || order.value.status === 'cancelled') return
  await fetchOrder()
})

/** 每次请求或更新订单时递增，只采用最新一次的结果，避免较慢的旧响应盖掉新状态 */
let latestUpdate = 0

function setOrder(data: OrderDetail) {
  latestUpdate += 1
  order.value = data
}

/** 获取最新订单，返回服务端给出的错误信息，成功时返回空字符串 */
async function fetchOrder(): Promise<string> {
  latestUpdate += 1
  const current = latestUpdate
  const [res] = await Promise.all([getOrderById(orderId.value), userStore.refreshPartner()])
  if (!res.success || !res.data) return res.message || '加载订单失败'
  if (current === latestUpdate) setOrder(res.data)
  announceMenuChanges(res.data)
  return ''
}

async function loadOrder() {
  if (!orderId.value) {
    error.value = '订单ID无效'
    loading.value = false
    return
  }
  // 已有内容时静默刷新，不闪回加载状态
  loading.value = !order.value
  error.value = ''
  try {
    error.value = await fetchOrder()
  } catch {
    if (order.value) {
      uni.showToast({ title: '刷新失败', icon: 'none' })
    } else {
      error.value = '网络错误，请稍后重试'
    }
  } finally {
    loading.value = false
  }
}

const currentUserId = computed(() => userStore.profile?.userId ?? 0)
const myRoleMode = computed(() => (order.value ? roleModeForUser(order.value, currentUserId.value) : ''))

const canCook = computed(() => !!order.value && canUserCook(order.value, currentUserId.value))

// Role switch request state
const pendingRequest = computed(() => order.value?.pendingRoleSwitchRequest ?? null)
const showIncomingSwitchRequest = computed(() => pendingRequest.value?.toUserId === currentUserId.value)
const showOutgoingSwitchRequest = computed(() => pendingRequest.value?.fromUserId === currentUserId.value)

// Status-based visibility
const status = computed(() => order.value?.status ?? '')

const canSwitchRole = computed(() =>
  !!userStore.partner &&
  !pendingRequest.value &&
  ['pending_confirm', 'waiting_shopping'].includes(status.value)
)
const canConfirm = computed(() => status.value === 'pending_confirm' && canCook.value)
const canStartCooking = computed(() => status.value === 'waiting_shopping' && canCook.value)
/** 还没做完的步骤 */
const stepsLeft = computed(() => {
  if (!order.value) return 0
  const { done, total } = cookingProgress(order.value)
  return total - done
})
/** 由做饭的人喊开饭；都做好了但忘了点时，等着吃的人也可以 */
const canComplete = computed(() => status.value === 'cooking' && (canCook.value || stepsLeft.value === 0))
/** 开饭之前都可以加菜、取消 */
const isActive = computed(() => ['pending_confirm', 'waiting_shopping', 'cooking'].includes(status.value))
/** 去掉一道菜的按钮文字，空字符串表示不能去掉：接单之后只有做饭的人可以 */
const removeLabel = computed(() => {
  const current = order.value
  if (!current || !isActive.value || current.items.length < 2) return ''
  if (!canCook.value) return status.value === 'pending_confirm' ? '退掉' : ''
  return current.cookUserId === currentUserId.value && current.dinerUserId !== currentUserId.value ? '做不了' : '去掉'
})
const showActionBar = computed(() =>
  canSwitchRole.value || canConfirm.value || canStartCooking.value || canComplete.value
)

/** 叫另一半来做下一步，对方点开卡片直接进入这一餐 */
const call = computed(() => (order.value ? orderCall(order.value, currentUserId.value) : { label: '', title: '' }))
const shareCard = computed(() => ({ title: call.value.title, path: `/pages/order/detail?id=${orderId.value}` }))
onShareAppMessage(() => shareCard.value)

/** 当前能做的任务，正在进行的排在最前面 */
const tasks = computed(() => {
  const current = order.value
  if (!current) return []
  const claims = (items: OrderDetail['shoppingItems'] | OrderDetail['cookingSteps']) => {
    if (!userStore.partner) return ''
    const summary = claimSummary(items, currentUserId.value, userStore.partnerName)
    // 「一起做」没有默认负责的人，提醒先分工
    const needsClaims = current.cookUserId === null && items.some((i) => !i.checked)
    return summary || (needsClaims ? '还没有分工，点进去分一下' : '')
  }
  const shopping = {
    title: '买菜清单',
    icon: 'cart',
    tint: 'blue' as const,
    page: 'shopping',
    claims: claims(current.shoppingItems),
    ...shoppingProgress(current),
  }
  const cooking = {
    title: '做菜步骤',
    icon: 'pot',
    tint: 'green' as const,
    page: 'cooking',
    claims: claims(current.cookingSteps),
    ...cookingProgress(current),
  }
  if (status.value === 'waiting_shopping') return [shopping]
  if (status.value === 'cooking') return [cooking, shopping]
  return []
})

/** 每道菜拆成几步，做饭时显示做到哪一步 */
const dishes = computed(() => {
  const current = order.value
  if (!current) return []
  return current.items.map((item) => {
    const { done, total } = cookingProgress(current, item.dishId)
    const finished = total > 0 && done === total
    let stepText = total > 0 ? `共 ${total} 步` : ''
    if (finished) stepText = `${total} 步都做完了`
    else if (current.status === 'cooking' && total > 0) {
      const next = current.cookingSteps.find((s) => s.dishId === item.dishId && !s.checked)
      stepText = `${done}/${total} 步，接下来：${next?.description ?? ''}`
    }
    return {
      itemId: item.itemId,
      name: item.dish.name,
      image: dishImage(item.dish),
      quantity: item.quantity,
      notes: item.notes,
      added: item.added,
      stepText,
      finished,
    }
  })
})

/** 执行一个订单操作：防重复点击，成功后提示，失败时显示服务端给出的原因 */
async function runAction<T>(
  action: () => Promise<{ success: boolean; data?: T; message?: string }>,
  successText: string,
  onSuccess: (data: T) => void | Promise<void>,
) {
  if (acting.value) return
  acting.value = true
  try {
    const res = await action()
    if (res.success && res.data) {
      await onSuccess(res.data)
      uni.showToast({ title: successText, icon: 'success' })
    } else {
      uni.showToast({ title: res.message || '操作失败', icon: 'none' })
      // 失败多半是因为对方刚刚改变了订单状态，刷新到最新
      await loadOrder()
    }
  } catch {
    uni.showToast({ title: '网络错误', icon: 'none' })
  } finally {
    acting.value = false
  }
}

const handleConfirm = () => runAction(() => confirmOrder(orderId.value), '接单啦', setOrder)
const handleStartCooking = () => runAction(() => startCooking(orderId.value), '开始做菜', setOrder)
const handleConfirmSwitch = () =>
  runAction(() => confirmRoleSwitch(orderId.value), '换好啦', (data) => setOrder(data.order))
const handleRejectSwitch = () =>
  runAction(() => rejectRoleSwitch(orderId.value), '先不换', (data) => setOrder(data.order))

function handleComplete() {
  const complete = () => runAction(() => completeOrder(orderId.value), '开饭啦！', setOrder)
  if (stepsLeft.value === 0) {
    complete()
    return
  }
  uni.showModal({
    title: '现在开饭吗',
    content: `还有 ${stepsLeft.value} 步没有勾，确定都做好了吗？`,
    confirmText: '开饭啦',
    cancelText: '再等等',
    success(res) {
      if (res.confirm) complete()
    },
  })
}

function handleRemove(dish: { itemId: number; name: string }) {
  const declining = removeLabel.value === '做不了'
  uni.showModal({
    title: declining ? `${dish.name}做不了吗` : `${removeLabel.value}${dish.name}吗`,
    content: declining ? 'TA会看到这道做不了，还没买的食材也会从清单里去掉。' : '还没买的食材也会从清单里去掉。',
    confirmText: removeLabel.value,
    cancelText: '再想想',
    success(res) {
      if (res.confirm) runAction(() => removeOrderItem(orderId.value, dish.itemId), '已去掉', setOrder)
    },
  })
}

function goMenu() {
  uni.switchTab({ url: '/pages/index/index' })
}

function handleCancel() {
  uni.showModal({
    title: '取消订单',
    content: '取消后无法恢复，确定要取消这一餐吗？',
    confirmText: '取消订单',
    cancelText: '再想想',
    success(res) {
      if (res.confirm) runAction(() => cancelOrder(orderId.value), '已取消', setOrder)
    },
  })
}

function openSwitchModal() {
  selectedMode.value = myRoleMode.value
  showSwitchModal.value = true
}

function handleRequestSwitch() {
  if (selectedMode.value === myRoleMode.value) return
  runAction(
    () => requestRoleSwitch(orderId.value, { requested_role_mode: selectedMode.value }),
    '已经问TA了',
    async () => {
      showSwitchModal.value = false
      await loadOrder()
    },
  )
}

function openTask(page: string) {
  uni.navigateTo({ url: `/pages/order/${page}?id=${orderId.value}` })
}
</script>

<style scoped>
.hero {
  padding: 12rpx 12rpx 32rpx;
}

.hero-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 60rpx;
  margin-top: 8rpx;
}

.hero-role {
  font-size: 26rpx;
  color: var(--ink-3);
}

.finished-photos {
  height: 460rpx;
  padding: 20rpx;
}

.switch-request {
  padding: 30rpx;
  margin-bottom: 24rpx;
  background-color: var(--love-soft);
  border-radius: var(--radius-card);
}

.switch-title {
  display: block;
  font-size: 30rpx;
  font-weight: 700;
  color: var(--ink);
}

.switch-desc {
  display: block;
  margin-top: 8rpx;
  font-size: 27rpx;
  line-height: 1.6;
  color: var(--ink-2);
}

.switch-actions {
  display: flex;
  gap: 20rpx;
  margin-top: 24rpx;
}

.switch-actions .ui-btn {
  height: 80rpx;
}

.task-header {
  display: flex;
  align-items: center;
  gap: 18rpx;
  margin-bottom: 20rpx;
}

.task-claims {
  margin-top: 14rpx;
}

.task-title {
  flex: 1;
  font-size: 30rpx;
  font-weight: 700;
  color: var(--ink);
}

.task-count {
  font-size: 34rpx;
  font-weight: 700;
  color: var(--ink);
}

.task-arrow {
  font-size: 32rpx;
  color: var(--control);
}

.dish-item {
  display: flex;
  align-items: center;
  gap: 22rpx;
  padding: 12rpx 0;
}

.dish-thumb {
  flex-shrink: 0;
  width: 112rpx;
  height: 112rpx;
  border-radius: var(--radius);
}

.dish-info {
  flex: 1;
  min-width: 0;
}

.dishes-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12rpx;
}

.dish-title {
  display: flex;
  align-items: center;
  gap: 12rpx;
}

.changes {
  padding-top: 18rpx;
  margin-top: 14rpx;
  border-top: 1px solid var(--line);
}

.change {
  display: flex;
  justify-content: space-between;
  gap: 20rpx;
  font-size: 24rpx;
  line-height: 1.8;
  color: var(--ink-3);
}

.dish-name {
  font-size: 29rpx;
  font-weight: 600;
  color: var(--ink);
}

.ui-hint.finished {
  color: var(--ink);
}

.cancel-link {
  display: block;
  padding: 24rpx 0 16rpx;
  font-size: 25rpx;
  text-align: center;
  color: var(--ink-3);
}

.picker {
  margin-top: 12rpx;
}

.modal-btn {
  margin-top: 32rpx;
}
</style>
