import { request } from './request'

export interface OrderDish {
  name: string
  description: string
  imageUrl: string
  category: string
  difficulty: string
  cookingTime: number
}

export interface OrderItem {
  itemId: number
  dishId: number
  quantity: number
  notes: string
  /** 接单之后才加的 */
  added: boolean
  dish: OrderDish
}

/** 一个人对一餐的记录 */
export interface MealReview {
  userId: number
  /** 1 一般般，2 好吃，3 还想再吃 */
  rating: number
  content: string
  imageUrl: string
  createdAt: string
}

export interface ShoppingItem {
  itemId: number
  name: string
  checked: boolean
  /** 加菜之后新增或加量的 */
  added: boolean
  createdAt: string
  /** 认领的人，null 表示还没有人认领 */
  assigneeUserId: number | null
}

export interface CookingStep {
  stepId: number
  dishId: number
  stepNumber: number
  description: string
  checked: boolean
  checkedAt: string | null
  /** 认领的人，null 表示还没有人认领 */
  assigneeUserId: number | null
}

export interface PendingRoleSwitchRequest {
  requestId: number
  fromUserId: number
  toUserId: number
  currentRoleMode: string
  requestedRoleMode: string
  status: string
  createdAt: string
}

/** 下单之后菜单的变化 */
export interface MenuChange {
  eventId: number
  userId: number
  /** add 加菜，remove 去掉，decline 做饭的人做不了 */
  type: 'add' | 'remove' | 'decline'
  dishName: string
  quantity: number
  createdAt: string
}

export interface OrderDetail {
  orderId: number
  coupleSpaceId: number
  creatorUserId: number
  dinerUserId: number | null
  cookUserId: number | null
  roleMode: string
  status: string
  createdAt: string
  updatedAt: string
  completedAt: string | null
  items: OrderItem[]
  reviews: MealReview[]
  /** 最近的在前 */
  events: MenuChange[]
  shoppingItems: ShoppingItem[]
  cookingSteps: CookingStep[]
  pendingRoleSwitchRequest: PendingRoleSwitchRequest | null
}

export interface OrderItemInput {
  dish_id: number
  quantity: number
  notes?: string
}

/** POST /api/orders — 下单；点餐者和做饭者由服务端根据 role_mode 推导 */
export function createOrder(data: { role_mode: string; items: OrderItemInput[] }) {
  return request<OrderDetail>({
    url: '/orders',
    method: 'POST',
    data,
  })
}

/** GET /api/orders/current — 获取当前进行中的订单 */
export function getCurrentOrder() {
  return request<OrderDetail | null>({
    url: '/orders/current',
  })
}

export interface OrderHistoryItem {
  orderId: number
  dinerUserId: number | null
  cookUserId: number | null
  roleMode: string
  status: string
  createdAt: string
  completedAt: string | null
  items: OrderItem[]
  reviews: MealReview[]
}

/** GET /api/orders/history — 获取已完成的历史订单 */
export function getOrderHistory() {
  return request<OrderHistoryItem[]>({
    url: '/orders/history',
  })
}

/** GET /api/orders/:id — 获取订单详情 */
export function getOrderById(id: number) {
  return request<OrderDetail>({
    url: `/orders/${id}`,
  })
}

/** POST /api/orders/:id/items — 加菜，开饭之前随时都可以 */
export function addOrderItems(id: number, items: OrderItemInput[]) {
  return request<OrderDetail>({
    url: `/orders/${id}/items`,
    method: 'POST',
    data: { items },
  })
}

/** DELETE /api/orders/:id/items/:itemId — 去掉一道菜，接单之后只有做饭的人可以 */
export function removeOrderItem(id: number, itemId: number) {
  return request<OrderDetail>({
    url: `/orders/${id}/items/${itemId}`,
    method: 'DELETE',
  })
}

/** POST /api/orders/:id/confirm — 确认订单 (pending_confirm → waiting_shopping) */
export function confirmOrder(id: number) {
  return request<OrderDetail>({
    url: `/orders/${id}/confirm`,
    method: 'POST',
  })
}

/** POST /api/orders/:id/start-cooking — 开始做饭 (waiting_shopping → cooking) */
export function startCooking(id: number) {
  return request<OrderDetail>({
    url: `/orders/${id}/start-cooking`,
    method: 'POST',
  })
}

/** POST /api/orders/:id/complete — 完成订单 (cooking → completed) */
export function completeOrder(id: number) {
  return request<OrderDetail>({
    url: `/orders/${id}/complete`,
    method: 'POST',
  })
}

/** POST /api/orders/:id/cancel — 取消进行中的订单 */
export function cancelOrder(id: number) {
  return request<OrderDetail>({
    url: `/orders/${id}/cancel`,
    method: 'POST',
  })
}

/** PUT /api/orders/:id/review — 写下或修改自己对这一餐的记录 */
export function reviewOrder(id: number, data: { rating: number; content: string; imageUrl: string }) {
  return request<OrderDetail>({
    url: `/orders/${id}/review`,
    method: 'PUT',
    data,
  })
}

/** POST /api/orders/:id/role-switch/request — 发起角色切换请求，由另一半确认 */
export function requestRoleSwitch(orderId: number, data: { requested_role_mode: string }) {
  return request<{
    requestId: number
    orderId: number
    fromUserId: number
    toUserId: number
    currentRoleMode: string
    requestedRoleMode: string
    status: string
  }>({
    url: `/orders/${orderId}/role-switch/request`,
    method: 'POST',
    data,
  })
}

/** POST /api/orders/:id/role-switch/confirm — 确认角色切换 */
export function confirmRoleSwitch(orderId: number) {
  return request<{ requestId: number; status: string; order: OrderDetail }>({
    url: `/orders/${orderId}/role-switch/confirm`,
    method: 'POST',
  })
}

/** POST /api/orders/:id/role-switch/reject — 拒绝角色切换 */
export function rejectRoleSwitch(orderId: number) {
  return request<{ requestId: number; status: string; order: OrderDetail }>({
    url: `/orders/${orderId}/role-switch/reject`,
    method: 'POST',
  })
}
