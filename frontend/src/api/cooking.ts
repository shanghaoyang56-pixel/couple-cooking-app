import { request } from './request'
import type { Assignee } from './shopping'

export interface CookingStepData {
  stepId: number
  stepNumber: number
  description: string
  checked: boolean
  checkedAt: string | null
  /** 负责的人，null 表示还没有人认领 */
  assigneeUserId: number | null
  /** 分配任务的人；派给另一半时不同于负责的人 */
  assignedByUserId: number | null
}

export interface DishStepsGroup {
  dishId: number
  dishName: string
  imageUrl: string
  /** 接单之后才加的 */
  added: boolean
  steps: CookingStepData[]
}

export interface CookingStepsResponse {
  orderId: number
  status: string
  progress: {
    total: number
    completed: number
    allDone: boolean
  }
  dishes: DishStepsGroup[]
}

export interface CheckStepResponse extends CookingStepData {
  orderId: number
  dishId: number
  allStepsDone: boolean
  hint?: string
}

/** GET /api/orders/:id/cooking-steps — 获取烹饪步骤 */
export function getCookingSteps(orderId: number) {
  return request<CookingStepsResponse>({
    url: `/orders/${orderId}/cooking-steps`,
  })
}

/** PUT /api/cooking-steps/:id/check — 勾选/取消勾选步骤 */
export function checkCookingStep(stepId: number, checked: boolean) {
  return request<CheckStepResponse>({
    url: `/cooking-steps/${stepId}/check`,
    method: 'PUT',
    data: { checked },
  })
}

/** PUT /api/cooking-steps/:id/claim — 认领、派给另一半，null 为取消分工 */
export function claimCookingStep(stepId: number, assignee: Assignee | null) {
  return request<CookingStepData>({
    url: `/cooking-steps/${stepId}/claim`,
    method: 'PUT',
    data: { assignee },
  })
}

/** PUT /api/orders/:id/cooking-steps/finish — 一道菜做好了，剩下的步骤一次勾完 */
export function finishDish(orderId: number, dishId: number) {
  return request<CookingStepsResponse>({
    url: `/orders/${orderId}/cooking-steps/finish`,
    method: 'PUT',
    data: { dish_id: dishId },
  })
}

/** PUT /api/orders/:id/cooking-steps/claim — 把一道菜里没人负责的步骤一次分给一个人 */
export function claimDishSteps(orderId: number, dishId: number, assignee: Assignee) {
  return request<CookingStepsResponse>({
    url: `/orders/${orderId}/cooking-steps/claim`,
    method: 'PUT',
    data: { dish_id: dishId, assignee },
  })
}
