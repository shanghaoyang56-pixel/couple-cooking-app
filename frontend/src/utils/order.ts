import type { OrderDetail, OrderItem } from '../api/order'

export interface Progress {
  done: number
  total: number
}

function countChecked(items: { checked: boolean }[]): Progress {
  return { done: items.filter((i) => i.checked).length, total: items.length }
}

/** 「一起做」时 cookUserId 为 null，双方都可以操作 */
export function canUserCook(order: OrderDetail, userId: number): boolean {
  return order.cookUserId === null || order.cookUserId === userId
}

/** 这一餐是否要等另一半接单：下单的人自己做或一起做时直接开始 */
export function needsAccept(order: OrderDetail): boolean {
  if (order.status === 'pending_confirm') return true
  return order.cookUserId !== null && order.cookUserId !== order.creatorUserId
}

/** 当前状态的一句话说明，以当前用户的视角描述 */
export function orderHeadline(order: OrderDetail, userId: number): string {
  const canCook = canUserCook(order, userId)
  const map: Record<string, string> = {
    'pending_confirm': canCook ? '有新订单，等你接单' : '已下单，等TA接单',
    'waiting_shopping': canCook ? '备菜中，先把菜买齐' : 'TA接单啦，正在备菜',
    'cooking': canCook ? '做菜中，做好一道划一道' : 'TA正在做菜，等着开饭吧',
    'completed': '这顿吃完啦，好吃！',
    'cancelled': '这一单取消了',
  }
  return map[order.status] ?? ''
}

export function shoppingProgress(order: OrderDetail): Progress {
  return countChecked(order.shoppingItems)
}

/** 做饭进度；传入 dishId 时只统计这道菜 */
export function cookingProgress(order: OrderDetail, dishId?: number): Progress {
  return countChecked(order.cookingSteps.filter((s) => dishId === undefined || s.dishId === dishId))
}

/** 例如「番茄炒蛋 ×2、可乐鸡翅」 */
export function dishSummary(items: OrderItem[]): string {
  if (items.length === 0) return '还没有选菜'
  return items.map((i) => (i.quantity > 1 ? `${i.dish.name} ×${i.quantity}` : i.dish.name)).join('、')
}

interface Task {
  checked: boolean
  assigneeUserId: number | null
}

/** 两个人各认领了多少、完成了多少，例如「我 1/2 · 小明 0/3 · 5 项没人认领」；没有人认领时返回空字符串 */
export function claimSummary(tasks: Task[], userId: number, partnerName: string): string {
  const claimed = tasks.filter((t) => t.assigneeUserId !== null)
  if (claimed.length === 0) return ''

  const describe = (name: string, items: Task[]) => {
    const { done, total } = countChecked(items)
    return total > 0 ? `${name} ${done}/${total}` : ''
  }
  const free = tasks.filter((t) => t.assigneeUserId === null && !t.checked).length
  return [
    describe('我', claimed.filter((t) => t.assigneeUserId === userId)),
    describe(partnerName, claimed.filter((t) => t.assigneeUserId !== userId)),
    free > 0 ? `${free} 项没人认领` : '',
  ].filter(Boolean).join(' · ')
}
