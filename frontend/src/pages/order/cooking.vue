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
        @tap="loadSteps"
      >
        <text>重试</text>
      </view>
    </view>

    <template v-else>
      <view class="ui-card">
        <view class="progress-header">
          <IconBubble
            name="pot"
            tint="green"
          />
          <text class="ui-h1">{{ doneText || '做菜步骤' }}</text>
          <text class="progress-count">{{ progress.completed }}/{{ progress.total }}</text>
        </view>
        <ProgressBar
          :done="progress.completed"
          :total="progress.total"
        />
        <view
          v-if="orderStatus === 'cooking' && missingCount"
          class="missing"
          @tap="goShopping"
        >
          <text>加的菜还有 {{ missingCount }} 样食材没买</text>
          <text class="ui-link">看清单</text>
        </view>
      </view>

      <view
        v-for="dish in dishes"
        :key="dish.dishId"
        class="ui-card dish-group"
      >
        <view class="dish-header">
          <image
            class="dish-thumb"
            :src="dishImage(dish)"
            mode="aspectFill"
          />
          <view class="dish-title">
            <text
              class="ui-h2 plain"
              :class="{ finished: dish.steps.every((s) => s.checked) }"
            >
              {{ dish.dishName }}
            </text>
            <text
              v-if="dish.added"
              class="ui-tag"
            >
              加菜
            </text>
          </view>
          <text class="ui-hint">{{ dishProgress(dish) }}</text>
        </view>
        <CookingStepItem
          v-for="step in dish.steps"
          :key="step.stepId"
          :step="step"
          :is-next="orderStatus === 'cooking' && step.stepId === dish.steps.find((s) => !s.checked)?.stepId"
          :locked="orderStatus !== 'cooking'"
          @toggle="handleToggle"
          @assign="handleAssign"
        />
        <AssignRest
          v-if="restScope(dish)"
          :scope="restScope(dish)"
          @assign="(assignee) => handleAssignDish(dish.dishId, assignee)"
        />
        <view
          v-if="orderStatus === 'cooking' && dish.steps.some((s) => !s.checked)"
          class="ui-btn finish-btn"
          @tap="handleFinishDish(dish.dishId)"
        >
          <text>这道做好了</text>
        </view>
      </view>

      <EmptyState
        v-if="dishes.length === 0"
        text="还没有烹饪步骤"
      />

      <view
        v-if="progress.allDone && orderStatus === 'cooking'"
        class="ui-bar"
      >
        <view
          class="ui-btn primary grow"
          @tap="handleComplete"
        >
          <text>开饭啦</text>
        </view>
      </view>
    </template>
  </view>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { checkCookingStep, claimCookingStep, claimDishSteps, finishDish, getCookingSteps } from '../../api/cooking'
import type { CookingStepData, CookingStepsResponse, DishStepsGroup } from '../../api/cooking'
import type { Assignee } from '../../api/shopping'
import { completeOrder } from '../../api/order'
import AssignRest from '../../components/AssignRest.vue'
import CookingStepItem from '../../components/CookingStepItem.vue'
import IconBubble from '../../components/IconBubble.vue'
import EmptyState from '../../components/EmptyState.vue'
import ProgressBar from '../../components/ProgressBar.vue'
import { useMealStore } from '../../stores/meal'
import { useUserStore } from '../../stores/user'
import { dishImage } from '../../utils/dish'
import { usePolling } from '../../utils/polling'

const userStore = useUserStore()
const meal = useMealStore()

const orderId = ref<number>(0)
const orderStatus = ref('')
const dishes = ref<DishStepsGroup[]>([])
const loading = ref(true)
const error = ref('')

const progress = computed(() => {
  let total = 0
  let completed = 0
  for (const dish of dishes.value) {
    total += dish.steps.length
    completed += dish.steps.filter((s) => s.checked).length
  }
  return {
    total,
    completed,
    allDone: total > 0 && completed === total,
  }
})

const doneText = computed(() => {
  if (orderStatus.value === 'completed') return '这顿吃完啦，好吃！'
  if (orderStatus.value === 'cancelled') return '这一单取消了'
  return progress.value.allDone ? '都做好啦！' : ''
})

/** 加菜之后还没买的食材 */
const missingCount = computed(() => {
  const order = meal.currentOrder
  return order?.orderId === orderId.value ? order.shoppingItems.filter((i) => i.added && !i.checked).length : 0
})

function dishProgress({ steps }: DishStepsGroup): string {
  const done = steps.filter((s) => s.checked).length
  return done === steps.length ? '做好了' : `${done}/${steps.length}`
}

function goShopping() {
  uni.navigateTo({ url: `/pages/order/shopping?id=${orderId.value}` })
}

onLoad((options) => {
  if (options?.id) {
    orderId.value = Number(options.id)
  }
})

onMounted(() => {
  if (orderId.value) {
    loadSteps()
  } else {
    error.value = '订单ID无效'
    loading.value = false
  }
})

function setSteps(data: CookingStepsResponse) {
  dishes.value = data.dishes
  orderStatus.value = data.status
}

async function loadSteps() {
  loading.value = true
  error.value = ''
  try {
    const res = await getCookingSteps(orderId.value)
    if (res.success && res.data) {
      setSteps(res.data)
    } else {
      error.value = res.message || '加载失败'
    }
  } catch {
    error.value = '网络错误，请稍后重试'
  } finally {
    loading.value = false
  }
}

/** 本页每次修改成功后递增，用来丢弃修改之前发出、之后才返回的刷新结果 */
let localChanges = 0

async function refreshSteps() {
  // 已结束的订单不会再变
  if (loading.value || error.value || orderStatus.value !== 'cooking') return
  const changesBefore = localChanges
  // 一起刷新这一餐，才知道对方加了什么菜、还缺什么食材
  const [res] = await Promise.all([getCookingSteps(orderId.value), meal.refresh()])
  if (res.success && res.data && changesBefore === localChanges) setSteps(res.data)
}

usePolling(refreshSteps)

// 从买菜清单返回时，还缺几样食材要马上更新
onShow(() => {
  meal.refresh().catch(() => {})
})

/** 用服务端返回的最新内容更新一个步骤 */
function applyStep(updated: CookingStepData) {
  localChanges += 1
  for (const dish of dishes.value) {
    const idx = dish.steps.findIndex((s) => s.stepId === updated.stepId)
    if (idx !== -1) dish.steps[idx] = updated
  }
}

async function handleToggle(step: CookingStepData) {
  try {
    const res = await checkCookingStep(step.stepId, !step.checked)
    if (res.success && res.data) {
      applyStep(res.data)
      // Show hint when all done
      if (res.data.allStepsDone) {
        uni.showToast({ title: '所有步骤已完成！', icon: 'success' })
      }
    } else {
      uni.showToast({ title: res.message || '操作失败', icon: 'none' })
    }
  } catch {
    uni.showToast({ title: '网络错误', icon: 'none' })
  }
}

async function handleAssign(step: CookingStepData, assignee: Assignee | null) {
  try {
    const res = await claimCookingStep(step.stepId, assignee)
    if (res.success && res.data) {
      applyStep(res.data)
    } else {
      uni.showToast({ title: res.message || '操作失败', icon: 'none' })
      // 多半是对方抢先认领了，马上显示最新的分工
      await refreshSteps()
    }
  } catch {
    uni.showToast({ title: '网络错误', icon: 'none' })
  }
}

/** 一次分完一道菜的入口文案；只剩一步时直接点那一步即可，不用显示 */
function restScope(dish: DishStepsGroup): string {
  if (!userStore.partner || orderStatus.value !== 'cooking') return ''
  const free = dish.steps.filter((s) => !s.checked && s.assigneeUserId === null)
  if (free.length < 2) return ''
  return free.length === dish.steps.length ? '这道菜' : '剩下的'
}

async function handleAssignDish(dishId: number, assignee: Assignee) {
  try {
    const res = await claimDishSteps(orderId.value, dishId, assignee)
    if (res.success && res.data) {
      localChanges += 1
      setSteps(res.data)
    } else {
      uni.showToast({ title: res.message || '操作失败', icon: 'none' })
    }
  } catch {
    uni.showToast({ title: '网络错误', icon: 'none' })
  }
}

async function handleFinishDish(dishId: number) {
  try {
    const res = await finishDish(orderId.value, dishId)
    if (res.success && res.data) {
      localChanges += 1
      setSteps(res.data)
    } else {
      uni.showToast({ title: res.message || '操作失败', icon: 'none' })
    }
  } catch {
    uni.showToast({ title: '网络错误', icon: 'none' })
  }
}

async function handleComplete() {
  try {
    const res = await completeOrder(orderId.value)
    if (res.success) {
      localChanges += 1
      orderStatus.value = 'completed'
      uni.showToast({ title: '开饭啦！', icon: 'success' })
      setTimeout(() => {
        // 本页从订单详情进入，返回即可（详情会在 onShow 中刷新），避免页面栈里出现两个详情
        uni.navigateBack()
      }, 1500)
    } else {
      uni.showToast({ title: res.message || '操作失败', icon: 'none' })
    }
  } catch {
    uni.showToast({ title: '网络错误', icon: 'none' })
  }
}
</script>

<style scoped>
.progress-header {
  display: flex;
  align-items: center;
  gap: 18rpx;
  margin-bottom: 24rpx;
}

.progress-header .ui-h1 {
  flex: 1;
}

.progress-count {
  font-size: 38rpx;
  font-weight: 700;
  line-height: 1;
  color: var(--ink);
}

.dish-header {
  display: flex;
  align-items: center;
  gap: 22rpx;
  margin-bottom: 12rpx;
}

.dish-thumb {
  width: 96rpx;
  height: 96rpx;
  border-radius: var(--radius);
}

.dish-title {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 12rpx;
  min-width: 0;
}

.dish-title .finished {
  color: var(--ink-3);
  text-decoration: line-through;
}

.finish-btn {
  margin-top: 8rpx;
}

.missing {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 20rpx;
  font-size: 26rpx;
  color: var(--ink-2);
}
</style>
