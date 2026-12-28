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
        @tap="loadItems"
      >
        <text>重试</text>
      </view>
    </view>

    <template v-else>
      <view class="ui-card">
        <view class="progress-header">
          <IconBubble
            name="cart"
            tint="blue"
          />
          <text class="ui-h1">{{ allDone ? '全部买齐啦！' : '买菜清单' }}</text>
          <text class="progress-count">{{ checkedCount }}/{{ items.length }}</text>
        </view>
        <ProgressBar
          :done="checkedCount"
          :total="items.length"
        />
      </view>

      <view
        v-if="items.length > 0"
        class="ui-card items-list"
      >
        <view
          v-for="item in items"
          :key="item.itemId"
          class="item-row"
        >
          <ShoppingItem
            :item="item"
            @toggle="handleToggle"
            @assign="handleAssign"
            @delete="handleDelete"
            @edit="handleEdit"
          />
        </view>
        <AssignRest
          v-if="restScope"
          :scope="restScope"
          @assign="handleAssignRest"
        />
      </view>
      <EmptyState
        v-else
        text="还没有购物项，添加一个吧"
      />

      <view class="ui-bar">
        <input
          v-model="newItemName"
          class="ui-input add-input"
          placeholder="还要买什么"
          confirm-type="done"
          @confirm="handleAdd"
        >
        <view
          class="ui-btn primary add-btn"
          :class="{ disabled: !newItemName.trim() }"
          @tap="handleAdd"
        >
          <text>添加</text>
        </view>
      </view>
    </template>
  </view>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import {
  getShoppingList,
  addShoppingItem,
  checkShoppingItem,
  claimShoppingItem,
  claimRestItems,
  updateShoppingItem,
  deleteShoppingItem,
} from '../../api/shopping'
import type { Assignee, ShoppingItemData } from '../../api/shopping'
import AssignRest from '../../components/AssignRest.vue'
import ShoppingItem from '../../components/ShoppingItem.vue'
import IconBubble from '../../components/IconBubble.vue'
import EmptyState from '../../components/EmptyState.vue'
import ProgressBar from '../../components/ProgressBar.vue'
import { useMealStore } from '../../stores/meal'
import { useUserStore } from '../../stores/user'
import { usePolling } from '../../utils/polling'

const userStore = useUserStore()
const meal = useMealStore()

const orderId = ref<number>(0)
const items = ref<ShoppingItemData[]>([])
const loading = ref(true)
const error = ref('')
const newItemName = ref('')

onLoad((options) => {
  if (options?.id) {
    orderId.value = Number(options.id)
  }
})

onMounted(() => {
  if (orderId.value) {
    loadItems()
  } else {
    error.value = '订单ID无效'
    loading.value = false
  }
})

async function loadItems() {
  loading.value = true
  error.value = ''
  try {
    const res = await getShoppingList(orderId.value)
    if (res.success && res.data) {
      items.value = res.data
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

async function refreshItems() {
  if (loading.value || error.value) return
  const changesBefore = localChanges
  // 一起刷新这一餐，对方加了菜会有提示
  const [res] = await Promise.all([getShoppingList(orderId.value), meal.refresh()])
  if (res.success && res.data && changesBefore === localChanges) items.value = res.data
}

usePolling(refreshItems)

/** 用服务端返回的最新内容更新一项；刷新可能已经先拿到了新增的项，不能重复添加 */
function applyItem(updated: ShoppingItemData) {
  localChanges += 1
  const idx = items.value.findIndex((i) => i.itemId === updated.itemId)
  if (idx === -1) items.value.push(updated)
  else items.value[idx] = updated
}

const checkedCount = computed(() => items.value.filter((i) => i.checked).length)
const allDone = computed(() => items.value.length > 0 && checkedCount.value === items.value.length)

/** 一次分完的入口文案；只剩一项时直接点那一项即可，不用显示 */
const restScope = computed(() => {
  if (!userStore.partner) return ''
  const free = items.value.filter((i) => !i.checked && i.assigneeUserId === null)
  if (free.length < 2) return ''
  return free.length === items.value.length ? '全部' : '剩下的'
})

async function handleAssignRest(assignee: Assignee) {
  try {
    const res = await claimRestItems(orderId.value, assignee)
    if (res.success && res.data) {
      localChanges += 1
      items.value = res.data
    } else {
      uni.showToast({ title: res.message || '操作失败', icon: 'none' })
    }
  } catch {
    uni.showToast({ title: '网络错误', icon: 'none' })
  }
}

async function handleToggle(item: ShoppingItemData) {
  try {
    const res = await checkShoppingItem(item.itemId, !item.checked)
    if (res.success && res.data) {
      applyItem(res.data)
    } else {
      uni.showToast({ title: res.message || '操作失败', icon: 'none' })
    }
  } catch {
    uni.showToast({ title: '网络错误', icon: 'none' })
  }
}

async function handleAssign(item: ShoppingItemData, assignee: Assignee | null) {
  try {
    const res = await claimShoppingItem(item.itemId, assignee)
    if (res.success && res.data) {
      applyItem(res.data)
    } else {
      uni.showToast({ title: res.message || '操作失败', icon: 'none' })
      // 多半是对方抢先认领了，马上显示最新的分工
      await refreshItems()
    }
  } catch {
    uni.showToast({ title: '网络错误', icon: 'none' })
  }
}

async function handleDelete(item: ShoppingItemData) {
  try {
    const res = await deleteShoppingItem(item.itemId)
    if (res.success) {
      localChanges += 1
      items.value = items.value.filter((i) => i.itemId !== item.itemId)
      uni.showToast({ title: '已删除', icon: 'success' })
    } else {
      uni.showToast({ title: res.message || '删除失败', icon: 'none' })
    }
  } catch {
    uni.showToast({ title: '网络错误', icon: 'none' })
  }
}

async function handleEdit(item: ShoppingItemData, name: string) {
  try {
    const res = await updateShoppingItem(item.itemId, name)
    if (res.success && res.data) {
      applyItem(res.data)
      uni.showToast({ title: '已更新', icon: 'success' })
    } else {
      uni.showToast({ title: res.message || '更新失败', icon: 'none' })
    }
  } catch {
    uni.showToast({ title: '网络错误', icon: 'none' })
  }
}

async function handleAdd() {
  const name = newItemName.value.trim()
  if (!name) return
  try {
    const res = await addShoppingItem(orderId.value, name)
    if (res.success && res.data) {
      applyItem(res.data)
      newItemName.value = ''
    } else {
      uni.showToast({ title: res.message || '添加失败', icon: 'none' })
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

.items-list {
  padding: 8rpx 30rpx;
}

.item-row + .item-row {
  border-top: 1px solid var(--line);
}

.add-input {
  flex: 1;
}

.add-btn {
  height: 88rpx;
}
</style>
