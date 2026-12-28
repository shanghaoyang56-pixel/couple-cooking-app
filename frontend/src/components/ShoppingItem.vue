<template>
  <view
    class="shopping-item"
    :class="{ checked: item.checked }"
  >
    <!-- Checkbox -->
    <view
      class="checkbox"
      :class="{ active: item.checked }"
      @tap="emit('toggle', item)"
    >
      <text
        v-if="item.checked"
        class="check-icon"
      >
        ✓
      </text>
    </view>

    <!-- Name -->
    <view class="item-content">
      <input
        v-if="editing"
        v-model="editName"
        class="name-input"
        :focus="true"
        confirm-type="done"
        @confirm="confirmEdit"
        @blur="confirmEdit"
      >
      <text
        v-else
        class="item-name"
        @longpress="startEdit"
      >
        {{ item.name }}
      </text>
      <text
        v-if="item.added && !item.checked && !editing"
        class="ui-tag"
      >
        新加
      </text>
    </view>

    <ClaimTag
      :assignee-user-id="item.assigneeUserId"
      :assigned-by-user-id="item.assignedByUserId"
      :locked="item.checked"
      @assign="(assignee) => emit('assign', item, assignee)"
    />

    <!-- Actions -->
    <view class="item-actions">
      <view
        class="action-icon"
        @tap="startEdit"
      >
        <text class="action-text">✎</text>
      </view>
      <view
        class="action-icon delete"
        @tap="emit('delete', item)"
      >
        <text class="action-text">×</text>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import type { Assignee, ShoppingItemData } from '../api/shopping'
import ClaimTag from './ClaimTag.vue'

const props = defineProps<{
  item: ShoppingItemData
}>()

const emit = defineEmits<{
  toggle: [item: ShoppingItemData]
  assign: [item: ShoppingItemData, assignee: Assignee | null]
  delete: [item: ShoppingItemData]
  edit: [item: ShoppingItemData, name: string]
}>()

const editing = ref(false)
const editName = ref('')

function startEdit() {
  editName.value = props.item.name
  editing.value = true
}

// 键盘「完成」和失焦都会触发，只处理第一次
function confirmEdit() {
  if (!editing.value) return
  const name = editName.value.trim()
  editing.value = false
  if (!name || name === props.item.name) return
  emit('edit', props.item, name)
}
</script>

<style scoped>
.shopping-item {
  display: flex;
  align-items: center;
  gap: 20rpx;
  min-height: 104rpx;
}

.checkbox {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 44rpx;
  height: 44rpx;
  border: 3rpx solid var(--control);
  border-radius: 50%;
}

.checkbox.active {
  background-color: var(--primary);
  border-color: var(--outline);
}

.check-icon {
  font-size: 24rpx;
  font-weight: 700;
  color: var(--on-primary);
}

.item-content {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 10rpx;
  min-width: 0;
}

.item-name {
  font-size: 30rpx;
  line-height: 1.5;
  color: var(--ink);
}

.shopping-item.checked .item-name {
  color: var(--ink-3);
  text-decoration: line-through;
}

.name-input {
  padding: 4rpx 0;
  font-size: 30rpx;
  color: var(--ink);
  border-bottom: 3rpx solid var(--primary);
}

.item-actions {
  display: flex;
  flex-shrink: 0;
  margin-right: -16rpx;
}

.action-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 56rpx;
  height: 72rpx;
}

.action-text {
  font-size: 28rpx;
  color: var(--control);
}
</style>
