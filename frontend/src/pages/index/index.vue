<template>
  <view
    class="home"
    :style="{ paddingTop: statusBarHeight + 'px' }"
  >
    <view class="header">
      <text class="header-title">{{ title }}</text>
    </view>

    <!-- 正在进行的这一餐 -->
    <view
      v-if="meal.currentOrder"
      class="current-meal"
    >
      <MealCard
        :order="meal.currentOrder"
        :current-user-id="currentUserId"
        @select="goOrder"
      />
    </view>

    <view class="menu">
      <!-- 左侧分类 -->
      <scroll-view
        scroll-y
        class="sidebar"
      >
        <view
          v-for="(section, index) in sections"
          :key="section.name"
          class="tab-item"
          :class="{ active: index === activeSection }"
          @tap="goSection(index)"
        >
          <image
            class="tab-icon"
            :src="`/static/icon/cat-${section.icon}.png`"
            mode="aspectFit"
          />
          <text>{{ section.name }}</text>
        </view>
        <view
          class="add-dish"
          @tap="goAddDish"
        >
          <image
            class="tab-icon"
            src="/static/icon/cat-add.png"
            mode="aspectFit"
          />
          <text>新菜谱</text>
        </view>
      </scroll-view>

      <!-- 右侧菜品 -->
      <scroll-view
        scroll-y
        scroll-with-animation
        :show-scrollbar="false"
        class="dish-scroll"
        :scroll-into-view="scrollTarget"
        refresher-enabled
        :refresher-triggered="refreshing"
        @refresherrefresh="onRefresh"
        @scroll="onScroll"
      >
        <EmptyState
          v-if="!dishes.length"
          :text="loading ? '加载中...' : emptyText"
        />
        <view
          v-for="(section, index) in sections"
          :id="`section-${index}`"
          :key="section.name"
          class="dish-section"
        >
          <template v-if="section.name === TODAY">
            <TodayPick
              :suggestions="suggestions"
              :pickable="meal.loaded"
              @select="goDetail"
            />
            <template v-if="meal.loaded && !meal.currentOrder && mealSets.length">
              <text class="section-name sets-name">两个人刚刚好</text>
              <MealSets
                :sets="mealSets"
                @pick="pickSet"
              />
            </template>
          </template>
          <template v-else>
            <text class="section-name">{{ section.name }}</text>
            <DishCard
              v-for="dish in section.dishes"
              :key="dish.dishId"
              :dish="dish"
              :current-user-id="currentUserId"
              :pickable="meal.loaded"
              @select="goDetail(dish.dishId)"
              @wish="toggleWish(dish)"
            />
          </template>
        </view>
        <view
          class="list-end"
          :style="{ minHeight: endSpace + 'px' }"
        />
      </scroll-view>
    </view>

    <CartBar
      v-if="meal.loaded"
      above-tab-bar
    />
  </view>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { getDishes, setDishWish } from '../../api/dish'
import type { DishItem } from '../../api/dish'
import CartBar from '../../components/CartBar.vue'
import DishCard from '../../components/DishCard.vue'
import EmptyState from '../../components/EmptyState.vue'
import MealCard from '../../components/MealCard.vue'
import MealSets from '../../components/MealSets.vue'
import TodayPick from '../../components/TodayPick.vue'
import { useCartStore } from '../../stores/cart'
import { useMealStore } from '../../stores/meal'
import { useUserStore } from '../../stores/user'
import { DISH_CATEGORIES } from '../../utils/dish'
import { statusBarHeight } from '../../utils/layout'
import { orderHeadline } from '../../utils/order'
import { usePolling } from '../../utils/polling'
import { suggestDishes, suggestMealSets } from '../../utils/suggest'
import type { MealSet } from '../../utils/suggest'

const userStore = useUserStore()
const cart = useCartStore()
const meal = useMealStore()

const dishes = ref<DishItem[]>([])
const loading = ref(false)
const refreshing = ref(false)
const emptyText = ref('')

const currentUserId = computed(() => userStore.profile?.userId ?? 0)

/** 有正在进行的一餐时，直接说到哪一步了 */
const title = computed(() =>
  meal.currentOrder ? orderHeadline(meal.currentOrder, currentUserId.value) : '今天吃什么呀',
)

const suggestions = computed(() => suggestDishes(dishes.value, currentUserId.value))
const mealSets = computed(() => suggestMealSets(dishes.value))

/** 第一栏是推荐，不是菜品分类 */
const TODAY = '今日'
const CATEGORY_ICONS: Record<string, string> = { 荤菜: 'meat', 素菜: 'vegetable', 汤: 'soup', 主食: 'staple' }

/** 推荐 + 按分类分组，没有菜的分类不显示 */
const sections = computed(() => [
  ...(suggestions.value.length ? [{ name: TODAY, icon: 'today', dishes: [] as DishItem[] }] : []),
  ...DISH_CATEGORIES
    .map((name) => ({ name, icon: CATEGORY_ICONS[name], dishes: dishes.value.filter((d) => d.category === name) }))
    .filter((s) => s.dishes.length > 0),
])

function pickSet(set: MealSet) {
  for (const dish of set.dishes) {
    if (!cart.quantityOf(dish.dishId)) cart.add(dish)
  }
}

/** 先改界面再提交，失败时恢复 */
async function toggleWish(dish: DishItem) {
  const before = dish.wishedBy ?? []
  const wished = !before.includes(currentUserId.value)
  dish.wishedBy = wished ? [...before, currentUserId.value] : before.filter((id) => id !== currentUserId.value)
  try {
    const res = await setDishWish(dish.dishId, wished)
    if (!res.success) throw new Error(res.message)
    if (wished && userStore.partner) uni.showToast({ title: '记下了，TA会看到', icon: 'none' })
  } catch {
    dish.wishedBy = before
    uni.showToast({ title: '没有保存成功，再试一次', icon: 'none' })
  }
}

async function fetchDishes() {
  // 未登录时由 App.vue 跳转登录页，这里不必再发请求
  if (!userStore.isLoggedIn()) return
  loading.value = true
  try {
    const res = await getDishes()
    if (res.success && res.data) {
      dishes.value = res.data
      cart.sync(res.data)
    }
    emptyText.value = res.success ? '还没有菜品，点左边「新菜谱」添加吧' : res.message || '加载失败'
  } catch {
    emptyText.value = '加载失败，请下拉重试'
    uni.showToast({ title: '加载失败', icon: 'none' })
  } finally {
    loading.value = false
    refreshing.value = false
  }
}

async function refreshMeal() {
  if (userStore.isLoggedIn()) await meal.refresh()
}

usePolling(refreshMeal)

// 左侧分类和右侧列表联动
const activeSection = ref(0)
const scrollTarget = ref('')
/** 每个分类在列表里的起始位置，单位 px */
let sectionTops: number[] = []
/** 列表末尾的留白，让最后一个分类也能滚到顶部，否则左侧选中的分类会停在前面 */
const endSpace = ref(0)
let scrollTop = 0
/** 点击分类后列表会自动滚动，这段时间内不要反过来改变选中的分类 */
let jumpingUntil = 0

interface Rect {
  top: number
  height: number
}

function measureSections() {
  uni.createSelectorQuery()
    .select('.dish-scroll').boundingClientRect()
    .selectAll('.dish-section').boundingClientRect()
    .exec((result) => {
      const [box, rects] = result as [Rect | null, Rect[] | null]
      if (!box || !rects) return
      sectionTops = rects.map((r) => r.top - box.top + scrollTop)
      endSpace.value = rects.length ? Math.max(0, box.height - rects[rects.length - 1].height) : 0
    })
}

// 上方的订单卡片、推荐里的搭配出现或消失时，各分类的位置也会变
watch([sections, () => !!meal.currentOrder, () => meal.loaded], async () => {
  activeSection.value = Math.min(activeSection.value, Math.max(0, sections.value.length - 1))
  await nextTick()
  measureSections()
})

function onScroll(e: { detail: { scrollTop: number } }) {
  scrollTop = e.detail.scrollTop
  if (Date.now() < jumpingUntil || sectionTops.length === 0) return
  let current = 0
  sectionTops.forEach((top, index) => {
    if (top <= scrollTop + 20) current = index
  })
  activeSection.value = current
}

async function goSection(index: number) {
  jumpingUntil = Date.now() + 800
  activeSection.value = index
  // 目标没变时不会再次滚动，先清空
  scrollTarget.value = ''
  await nextTick()
  scrollTarget.value = `section-${index}`
}

function onRefresh() {
  refreshing.value = true
  fetchDishes()
  refreshMeal().catch(() => {})
}

function goDetail(dishId: number) {
  uni.navigateTo({ url: `/pages/dish/detail?id=${dishId}` })
}

function goOrder(orderId: number) {
  uni.navigateTo({ url: `/pages/order/detail?id=${orderId}` })
}

function goAddDish() {
  uni.navigateTo({ url: '/pages/dish/edit' })
}

onShow(() => {
  fetchDishes()
  // 菜单是主要内容，这一餐的进度加载失败时不打扰用户，等下次刷新
  refreshMeal().catch(() => {})
  // 另一半可能刚加入或改了昵称
  if (userStore.isLoggedIn()) userStore.refreshPartner().catch(() => {})
})
</script>

<style scoped>
.home {
  box-sizing: border-box;
  /* 固定高度，让左右两栏各自滚动；--window-* 为 H5 的导航栏和 tabBar 高度 */
  height: calc(100vh - var(--window-top) - var(--window-bottom));
  display: flex;
  flex-direction: column;
  background-color: var(--bg);
}

.header {
  /* 高度和右上角的胶囊按钮一致 */
  padding: 20rpx 32rpx 24rpx;
}

.header-title {
  display: block;
  font-size: 42rpx;
  font-weight: 700;
  line-height: 1.35;
  color: var(--ink);
}

.current-meal {
  padding: 0 24rpx 24rpx;
}

.menu {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.sidebar {
  flex-shrink: 0;
  width: 144rpx;
  height: 100%;
}

.tab-item,
.add-dish {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6rpx;
  width: 112rpx;
  padding: 14rpx 0 12rpx;
  margin: 0 auto 10rpx;
  font-size: 24rpx;
  color: var(--ink-3);
  border-radius: 28rpx;
}

.tab-item.active {
  font-weight: 700;
  color: var(--on-primary);
  background-color: var(--primary-soft);
}

.tab-icon {
  width: 48rpx;
  height: 48rpx;
}

/* 菜单放在一整块白色面板里 */
.dish-scroll {
  box-sizing: border-box;
  flex: 1;
  width: 0;
  height: 100%;
  padding: 0 24rpx;
  background-color: var(--surface);
  border-radius: 40rpx 0 0 0;
}

.dish-section {
  padding: 24rpx 0 8rpx;
}

.section-name {
  display: block;
  font-size: 27rpx;
  font-weight: 700;
  color: var(--ink);
}

.sets-name {
  padding: 32rpx 0 18rpx;
}

/* 避开底部的购物车 */
.list-end {
  height: 180rpx;
}
</style>
