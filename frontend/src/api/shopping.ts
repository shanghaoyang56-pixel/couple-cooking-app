import { request } from './request'

export interface ShoppingItemData {
  itemId: number
  orderId: number
  name: string
  checked: boolean
  /** 加菜之后新增或加量的 */
  added: boolean
  createdAt: string
  /** 负责的人，null 表示还没有人认领 */
  assigneeUserId: number | null
  /** 分配任务的人；派给另一半时不同于负责的人 */
  assignedByUserId: number | null
}

/** 把任务分给谁：me 认领，partner 派给另一半 */
export type Assignee = 'me' | 'partner'

/** GET /api/orders/:id/shopping-list — 获取购物清单 */
export function getShoppingList(orderId: number) {
  return request<ShoppingItemData[]>({
    url: `/orders/${orderId}/shopping-list`,
  })
}

/** POST /api/orders/:id/shopping-items — 添加购物项 */
export function addShoppingItem(orderId: number, name: string) {
  return request<ShoppingItemData>({
    url: `/orders/${orderId}/shopping-items`,
    method: 'POST',
    data: { name },
  })
}

/** PUT /api/shopping-items/:id/check — 勾选/取消勾选 */
export function checkShoppingItem(itemId: number, checked: boolean) {
  return request<ShoppingItemData>({
    url: `/shopping-items/${itemId}/check`,
    method: 'PUT',
    data: { checked },
  })
}

/** PUT /api/shopping-items/:id/claim — 认领、派给另一半，null 为取消分工 */
export function claimShoppingItem(itemId: number, assignee: Assignee | null) {
  return request<ShoppingItemData>({
    url: `/shopping-items/${itemId}/claim`,
    method: 'PUT',
    data: { assignee },
  })
}

/** PUT /api/orders/:id/shopping-items/claim — 把没人负责的购物项一次分给一个人 */
export function claimRestItems(orderId: number, assignee: Assignee) {
  return request<ShoppingItemData[]>({
    url: `/orders/${orderId}/shopping-items/claim`,
    method: 'PUT',
    data: { assignee },
  })
}

/** PUT /api/shopping-items/:id — 修改购物项名称 */
export function updateShoppingItem(itemId: number, name: string) {
  return request<ShoppingItemData>({
    url: `/shopping-items/${itemId}`,
    method: 'PUT',
    data: { name },
  })
}

/** DELETE /api/shopping-items/:id — 删除购物项 */
export function deleteShoppingItem(itemId: number) {
  return request<{ itemId: number }>({
    url: `/shopping-items/${itemId}`,
    method: 'DELETE',
  })
}
