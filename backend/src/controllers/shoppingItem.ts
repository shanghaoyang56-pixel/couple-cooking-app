import type Database from 'better-sqlite3';
import type { Request, Response } from 'express';
import { getDb } from '../db';
import { assignRest, parseAssignee, requireActiveOrder, setAssignee } from '../models/claim';
import { findOrder, type OrderStatus } from '../models/order';
import { HttpError, parseIdParam, requireCoupleSpace, requireUserId, sendData } from '../utils/http';

interface ShoppingItemRow {
  item_id: number;
  order_id: number;
  name: string;
  checked: number;
  assignee_user_id: number | null;
  assigned_by_user_id: number | null;
  added: number;
  created_at: string;
}

const MAX_NAME_LENGTH = 50;

function toShoppingItem(item: ShoppingItemRow) {
  return {
    itemId: item.item_id,
    orderId: item.order_id,
    name: item.name,
    checked: item.checked === 1,
    assigneeUserId: item.assignee_user_id,
    assignedByUserId: item.assigned_by_user_id,
    /** 加菜之后新增或加量的 */
    added: item.added === 1,
    createdAt: item.created_at,
  };
}

function parseName(req: Request): string {
  const { name } = req.body as { name?: unknown };
  if (typeof name !== 'string' || !name.trim()) {
    throw new HttpError(400, '购物项名称不能为空');
  }
  if (name.trim().length > MAX_NAME_LENGTH) {
    throw new HttpError(400, `购物项名称不能超过 ${MAX_NAME_LENGTH} 字`);
  }
  return name.trim();
}

/** 取 :id 对应的购物项，并校验它属于当前情侣空间 */
function findShoppingItem(req: Request): ShoppingItemRow & { order_status: OrderStatus } {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const item = getDb().prepare(
    `SELECT si.*, o.status AS order_status FROM shopping_items si
     JOIN orders o ON si.order_id = o.order_id
     WHERE si.item_id = ? AND o.couple_space_id = ?`
  ).get(parseIdParam(req, '购物项'), coupleSpaceId) as
    | (ShoppingItemRow & { order_status: OrderStatus })
    | undefined;
  if (!item) throw new HttpError(404, '购物项不存在');
  return item;
}

function listItems(db: Database.Database, orderId: number) {
  const items = db.prepare(
    'SELECT * FROM shopping_items WHERE order_id = ? ORDER BY item_id'
  ).all(orderId) as ShoppingItemRow[];
  return items.map(toShoppingItem);
}

/**
 * GET /api/orders/:id/shopping-list
 * Return all shopping items for an order.
 */
export function getShoppingList(req: Request, res: Response): void {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const db = getDb();
  const order = findOrder(db, parseIdParam(req, '订单'), coupleSpaceId);

  sendData(res, listItems(db, order.order_id));
}

/**
 * POST /api/orders/:id/shopping-items
 * Manually add a shopping item to an order.
 * Body: { name: string }
 */
export function addShoppingItem(req: Request, res: Response): void {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const orderId = parseIdParam(req, '订单');
  const name = parseName(req);

  const db = getDb();
  findOrder(db, orderId, coupleSpaceId);

  const item = db.prepare(
    'INSERT INTO shopping_items (order_id, name, is_manual) VALUES (?, ?, 1) RETURNING *'
  ).get(orderId, name) as ShoppingItemRow;
  sendData(res, toShoppingItem(item), 201);
}

/**
 * PUT|PATCH /api/shopping-items/:id/check
 * Check/uncheck a shopping item.
 * Body: { checked: boolean }
 */
export function checkShoppingItem(req: Request, res: Response): void {
  const { checked } = req.body as { checked?: unknown };
  if (typeof checked !== 'boolean') throw new HttpError(400, 'checked 必须为布尔值');

  const item = findShoppingItem(req);
  getDb().prepare('UPDATE shopping_items SET checked = ? WHERE item_id = ?')
    .run(checked ? 1 : 0, item.item_id);
  sendData(res, { ...toShoppingItem(item), checked });
}

/**
 * PUT /api/shopping-items/:id/claim
 * 认领一个购物项、派给另一半，或取消分工。
 * Body: { assignee: 'me' | 'partner' | null }
 */
export function claimShoppingItem(req: Request, res: Response): void {
  const userId = requireUserId(req);
  const assigneeId = parseAssignee(req);
  const item = findShoppingItem(req);
  requireActiveOrder(item.order_status);
  const updated = setAssignee<ShoppingItemRow>(getDb(), 'shoppingItem', item.item_id, userId, assigneeId);
  sendData(res, toShoppingItem(updated));
}

/**
 * PUT /api/orders/:id/shopping-items/claim
 * 把还没买、也没人负责的购物项一次分给一个人，返回最新的清单。
 * Body: { assignee: 'me' | 'partner' }
 */
export function claimRestItems(req: Request, res: Response): void {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const userId = requireUserId(req);
  const assigneeId = parseAssignee(req);

  const db = getDb();
  const order = findOrder(db, parseIdParam(req, '订单'), coupleSpaceId);
  requireActiveOrder(order.status);
  assignRest(db, 'shoppingItem', order.order_id, userId, assigneeId);
  sendData(res, listItems(db, order.order_id));
}

/**
 * PUT|PATCH /api/shopping-items/:id
 * Update a shopping item's name.
 * Body: { name: string }
 */
export function updateShoppingItem(req: Request, res: Response): void {
  const name = parseName(req);
  const item = findShoppingItem(req);
  getDb().prepare('UPDATE shopping_items SET name = ? WHERE item_id = ?').run(name, item.item_id);
  sendData(res, { ...toShoppingItem(item), name });
}

/**
 * DELETE /api/shopping-items/:id
 * Delete a shopping item.
 */
export function deleteShoppingItem(req: Request, res: Response): void {
  const item = findShoppingItem(req);
  getDb().prepare('DELETE FROM shopping_items WHERE item_id = ?').run(item.item_id);
  sendData(res, { itemId: item.item_id });
}
