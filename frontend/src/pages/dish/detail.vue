<template>
  <view class="dish-page">
    <view
      v-if="!dish"
      class="ui-state"
    >
      <text>{{ loading ? '加载中...' : '菜品不存在或加载失败' }}</text>
    </view>

    <template v-else>
      <image
        class="photo"
        :src="dishImage(dish)"
        mode="aspectFill"
      />
      <view class="sheet">
        <view class="title-row">
          <text class="ui-h1 title">{{ dish.name }}</text>
          <WishButton
            :wished="wished"
            :label="wished ? '想吃' : '我想吃'"
            @toggle="toggleWish"
          />
        </view>
        <text
          v-if="dish.description"
          class="description"
        >
          {{ dish.description }}
        </text>
        <view class="facts">
          <view
            v-for="fact in facts"
            :key="fact.label"
            class="fact"
          >
            <text class="fact-value">{{ fact.value }}</text>
            <text class="fact-label">{{ fact.label }}</text>
          </view>
        </view>
        <view
          v-if="meal.loaded"
          class="pick"
        >
          <text class="ui-hint">{{ pickHint }}</text>
          <QuantityStepper
            v-if="picked"
            :value="picked"
            @decrease="cart.remove(dish.dishId)"
            @increase="cart.add(dish)"
          />
          <view
            v-else
            class="add-btn"
            @tap="cart.add(dish)"
          >
            <text>选这道</text>
          </view>
        </view>
      </view>

      <view
        v-if="dish.ingredients.length"
        class="ui-card"
      >
        <view class="block-header">
          <text class="ui-h2">食材</text>
          <text class="ui-hint">{{ dish.ingredients.length }} 样</text>
        </view>
        <view class="ingredients">
          <view
            v-for="(item, index) in dish.ingredients"
            :key="index"
            class="ingredient"
          >
            <text>{{ item.name }}</text>
            <text class="ingredient-amount">{{ item.amount }}</text>
          </view>
        </view>
      </view>

      <view
        v-if="dish.steps.length"
        class="ui-card"
      >
        <view class="block-header">
          <text class="ui-h2">做法</text>
          <text class="ui-hint">{{ dish.steps.length }} 步</text>
        </view>
        <view
          v-for="step in dish.steps"
          :key="step.stepId"
          class="step-item"
        >
          <view class="step-number">
            <text>{{ step.stepNumber }}</text>
          </view>
          <view class="step-content">
            <text class="step-desc">{{ step.description }}</text>
            <text
              v-if="step.durationMinutes"
              class="ui-hint"
            >
              约 {{ step.durationMinutes }} 分钟
            </text>
          </view>
        </view>
      </view>

      <view class="manage-links">
        <text
          class="manage-link"
          @tap="goEdit"
        >
          编辑这道菜
        </text>
        <text
          class="manage-link"
          @tap="handleDelete"
        >
          删除
        </text>
      </view>

      <CartBar v-if="meal.loaded" />
    </template>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { deleteDish, getDishDetail, setDishWish } from '../../api/dish'
import type { DishDetail } from '../../api/dish'
import QuantityStepper from '../../components/QuantityStepper.vue'
import CartBar from '../../components/CartBar.vue'
import WishButton from '../../components/WishButton.vue'
import { useCartStore } from '../../stores/cart'
import { useMealStore } from '../../stores/meal'
import { useUserStore } from '../../stores/user'
import { dishImage } from '../../utils/dish'

const cart = useCartStore()
const meal = useMealStore()

const dish = ref<DishDetail | null>(null)
const loading = ref(true)
const dishId = ref(0)
const picked = computed(() => cart.quantityOf(dishId.value))

const currentUserId = computed(() => useUserStore().profile?.userId ?? 0)
const wished = computed(() => !!dish.value?.wishedBy?.includes(currentUserId.value))
const partnerWished = computed(() => !!dish.value?.wishedBy?.some((id) => id !== currentUserId.value))

const pickHint = computed(() => {
  if (picked.value) return meal.currentOrder ? '选好了，点下面的「加菜」' : '已选'
  const ordered = meal.orderedCount(dishId.value)
  if (ordered) return `这顿已点 ×${ordered}，还想要？`
  if (partnerWished.value) return 'TA也想吃这道'
  return meal.currentOrder ? '给这顿加一道？' : '今天就吃它？'
})

const facts = computed(() => {
  const current = dish.value
  if (!current) return []
  return [
    ...(current.cookingTime ? [{ value: `${current.cookingTime} 分钟`, label: '时间' }] : []),
    { value: current.difficulty, label: '难度' },
    ...(current.steps.length ? [{ value: `${current.steps.length} 步`, label: '做法' }] : []),
  ]
})

async function toggleWish() {
  const next = !wished.value
  try {
    const res = await setDishWish(dishId.value, next)
    if (!res.success) throw new Error(res.message)
    if (dish.value) {
      const others = (dish.value.wishedBy ?? []).filter((id) => id !== currentUserId.value)
      dish.value.wishedBy = next ? [...others, currentUserId.value] : others
    }
  } catch {
    uni.showToast({ title: '没有保存成功，再试一次', icon: 'none' })
  }
}

async function fetchDish(id: number) {
  loading.value = !dish.value
  try {
    const res = await getDishDetail(id)
    if (res.success && res.data) {
      dish.value = res.data
    }
  } catch {
    uni.showToast({ title: '加载失败', icon: 'none' })
  } finally {
    loading.value = false
  }
}

onLoad((options) => {
  const id = Number(options?.id)
  if (!id) {
    loading.value = false
    return
  }
  dishId.value = id
})

// 编辑后返回时也要刷新
onShow(() => {
  if (dishId.value) fetchDish(dishId.value)
  meal.refresh().catch(() => {})
})

function goEdit() {
  uni.navigateTo({ url: `/pages/dish/edit?id=${dishId.value}` })
}

function handleDelete() {
  uni.showModal({
    title: '删除菜品',
    content: '删除后菜单里不再显示，历史订单不受影响。确定删除吗？',
    confirmText: '删除',
    success(res) {
      if (res.confirm) removeDish()
    },
  })
}

async function removeDish() {
  try {
    const res = await deleteDish(dishId.value)
    if (res.success) {
      uni.navigateBack()
    } else {
      uni.showToast({ title: res.message || '删除失败', icon: 'none' })
    }
  } catch {
    uni.showToast({ title: '网络错误', icon: 'none' })
  }
}
</script>

<style scoped>
.dish-page {
  box-sizing: border-box;
  min-height: calc(100vh - var(--window-top) - var(--window-bottom));
  padding-bottom: calc(180rpx + env(safe-area-inset-bottom));
  background-color: var(--bg);
}

.dish-page .ui-card {
  margin: 0 28rpx 24rpx;
}

.photo {
  display: block;
  width: 100%;
  height: 640rpx;
  background-color: var(--fill);
}

.sheet {
  position: relative;
  padding: 40rpx 32rpx 36rpx;
  margin: -56rpx 28rpx 24rpx;
  background-color: var(--surface);
  border-radius: var(--radius-card);
}

.title-row {
  display: flex;
  align-items: center;
  gap: 24rpx;
}

.title {
  flex: 1;
  min-width: 0;
}

.description {
  display: block;
  margin-top: 12rpx;
  font-size: 28rpx;
  line-height: 1.6;
  color: var(--ink-2);
}

.facts {
  display: flex;
  gap: 16rpx;
  margin-top: 28rpx;
}

.fact {
  flex: 1;
  padding: 18rpx 0 16rpx;
  text-align: center;
  background-color: var(--fill);
  border-radius: var(--radius);
}

.fact-value,
.fact-label {
  display: block;
}

.fact-value {
  font-size: 29rpx;
  font-weight: 700;
  color: var(--ink);
}

.fact-label {
  margin-top: 2rpx;
  font-size: 22rpx;
  color: var(--ink-3);
}

.pick {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 68rpx;
  margin-top: 28rpx;
}

.add-btn {
  padding: 0 32rpx;
  font-size: 26rpx;
  font-weight: 700;
  line-height: 64rpx;
  color: var(--on-primary);
  background: var(--primary);
  border: 3rpx solid var(--outline);
  border-radius: 34rpx;
}

.block-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 14rpx;
}

.ingredients {
  display: flex;
  flex-wrap: wrap;
  column-gap: 48rpx;
}

.ingredient {
  box-sizing: border-box;
  display: flex;
  justify-content: space-between;
  gap: 12rpx;
  width: calc(50% - 24rpx);
  padding: 18rpx 0;
  font-size: 27rpx;
  color: var(--ink);
}

.ingredient-amount {
  color: var(--ink-3);
}

.step-item {
  display: flex;
  gap: 22rpx;
  padding: 18rpx 0;
}

.step-number {
  flex-shrink: 0;
  width: 48rpx;
  height: 48rpx;
  font-size: 25rpx;
  font-weight: 700;
  line-height: 48rpx;
  text-align: center;
  color: var(--on-primary);
  background-color: var(--primary);
  border-radius: 50%;
}

.step-content {
  flex: 1;
  min-width: 0;
}

.step-desc {
  display: block;
  font-size: 29rpx;
  line-height: 1.7;
  color: var(--ink);
}

.manage-links {
  display: flex;
  justify-content: center;
  gap: 32rpx;
  padding: 28rpx 0;
}

.manage-link {
  padding: 12rpx;
  font-size: 25rpx;
  color: var(--ink-3);
}
</style>
