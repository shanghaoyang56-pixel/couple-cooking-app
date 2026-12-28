import type Database from 'better-sqlite3';
import type { Request, Response } from 'express';
import { getDb } from '../db';
import { parseImageUrl } from '../utils/images';
import type { Ingredient } from '../utils/ingredients';
import { HttpError, parseIdParam, requireCoupleSpace, requireUserId, sendData } from '../utils/http';

interface DishRow {
  dish_id: number;
  couple_space_id: number;
  name: string;
  description: string;
  image_url: string;
  category: string;
  difficulty: string;
  cooking_time: number;
  created_by: number;
  created_at: string;
}

interface DishStepRow {
  step_id: number;
  dish_id: number;
  step_number: number;
  description: string;
  image_url: string;
  duration_minutes: number;
}

function toDish(d: DishRow) {
  return {
    dishId: d.dish_id,
    name: d.name,
    description: d.description,
    imageUrl: d.image_url,
    category: d.category,
    difficulty: d.difficulty,
    cookingTime: d.cooking_time,
    createdBy: d.created_by,
    createdAt: d.created_at,
  };
}

function toDishStep(s: DishStepRow) {
  return {
    stepId: s.step_id,
    stepNumber: s.step_number,
    description: s.description,
    imageUrl: s.image_url,
    durationMinutes: s.duration_minutes,
  };
}

/**
 * GET /api/dishes
 * List dishes for the current couple space, with optional category filter.
 * cookedCount 是包含这道菜的已完成订单数，lastCookedAt 是最近一次吃的时间，wishedBy 是想吃的人。
 */
export function listDishes(req: Request, res: Response): void {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const { category } = req.query;

  const filterByCategory = typeof category === 'string' && category !== '';
  const dishes = getDb().prepare(
    `SELECT dishes.*, (
       SELECT COUNT(*) FROM order_items oi JOIN orders o ON o.order_id = oi.order_id
       WHERE oi.dish_id = dishes.dish_id AND o.status = 'completed'
     ) AS cooked_count, (
       SELECT MAX(o.completed_at) FROM order_items oi JOIN orders o ON o.order_id = oi.order_id
       WHERE oi.dish_id = dishes.dish_id AND o.status = 'completed'
     ) AS last_cooked_at, (
       SELECT json_group_array(user_id) FROM dish_wishes w WHERE w.dish_id = dishes.dish_id
     ) AS wished_by
     FROM dishes WHERE couple_space_id = ? AND archived = 0 ${filterByCategory ? 'AND category = ?' : ''}
     ORDER BY created_at DESC, dish_id ASC`
  ).all(...(filterByCategory ? [coupleSpaceId, category] : [coupleSpaceId])) as (DishRow & {
    cooked_count: number;
    last_cooked_at: string | null;
    wished_by: string;
  })[];

  sendData(res, dishes.map((d) => ({
    ...toDish(d),
    cookedCount: d.cooked_count,
    lastCookedAt: d.last_cooked_at,
    wishedBy: JSON.parse(d.wished_by) as number[],
  })));
}

/**
 * GET /api/dishes/random
 * Randomly return one or more dishes with steps.
 * Query params: count (default 1, max 5)
 */
export function getRandomDishes(req: Request, res: Response): void {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const count = Math.min(Math.max(Math.trunc(Number(req.query.count)) || 1, 1), 5);

  const db = getDb();
  const dishes = db.prepare(
    'SELECT * FROM dishes WHERE couple_space_id = ? AND archived = 0 ORDER BY RANDOM() LIMIT ?'
  ).all(coupleSpaceId, count) as DishRow[];

  // 最多 5 道菜，逐个走索引查询即可
  const stepsOfDish = db.prepare('SELECT * FROM dish_steps WHERE dish_id = ? ORDER BY step_number');
  sendData(res, dishes.map((d) => ({
    ...toDish(d),
    steps: (stepsOfDish.all(d.dish_id) as DishStepRow[]).map(toDishStep),
  })));
}

/**
 * GET /api/dishes/:id
 * Get dish detail with ingredients and cooking steps.
 */
export function getDishDetail(req: Request, res: Response): void {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const dishId = parseIdParam(req, '菜品');

  const db = getDb();
  sendData(res, buildDishDetail(db, findDish(db, dishId, coupleSpaceId)));
}

function findDish(db: Database.Database, dishId: number, coupleSpaceId: number): DishRow {
  const dish = db.prepare(
    'SELECT * FROM dishes WHERE dish_id = ? AND couple_space_id = ? AND archived = 0'
  ).get(dishId, coupleSpaceId) as DishRow | undefined;
  if (!dish) throw new HttpError(404, '菜品不存在');
  return dish;
}

function buildDishDetail(db: Database.Database, dish: DishRow) {
  const steps = db.prepare(
    'SELECT * FROM dish_steps WHERE dish_id = ? ORDER BY step_number'
  ).all(dish.dish_id) as DishStepRow[];
  const ingredients = db.prepare(
    'SELECT name, amount FROM dish_ingredients WHERE dish_id = ? ORDER BY ingredient_id'
  ).all(dish.dish_id) as Ingredient[];

  const wishes = db.prepare('SELECT user_id FROM dish_wishes WHERE dish_id = ?').all(dish.dish_id) as { user_id: number }[];

  return { ...toDish(dish), wishedBy: wishes.map((w) => w.user_id), ingredients, steps: steps.map(toDishStep) };
}

const CATEGORIES = ['荤菜', '素菜', '汤', '主食'];
const DIFFICULTIES = ['简单', '中等', '困难'];
const MAX_MINUTES = 24 * 60;
const MAX_ROWS = 50;

interface DishInput {
  name: string;
  description: string;
  imageUrl: string;
  category: string;
  difficulty: string;
  cookingTime: number;
  ingredients: Ingredient[];
  steps: { description: string; durationMinutes: number }[];
}

function parseText(value: unknown, label: string, maxLength: number, required = false): string {
  if (value !== undefined && typeof value !== 'string') throw new HttpError(400, `${label}必须是文本`);
  const text = (value ?? '').trim();
  if (required && !text) throw new HttpError(400, `${label}不能为空`);
  if (text.length > maxLength) throw new HttpError(400, `${label}不能超过 ${maxLength} 字`);
  return text;
}

function parseMinutes(value: unknown, label: string): number {
  const minutes = value ?? 0;
  if (!Number.isInteger(minutes) || (minutes as number) < 0 || (minutes as number) > MAX_MINUTES) {
    throw new HttpError(400, `${label}必须是 0 到 ${MAX_MINUTES} 之间的整数`);
  }
  return minutes as number;
}

function parseChoice(value: unknown, label: string, choices: string[]): string {
  if (!choices.includes(value as string)) throw new HttpError(400, `${label}必须是：${choices.join('、')}`);
  return value as string;
}

function parseRows(value: unknown, label: string): Record<string, unknown>[] {
  const rows = value ?? [];
  if (!Array.isArray(rows) || rows.some((row) => typeof row !== 'object' || row === null)) {
    throw new HttpError(400, `${label}格式不正确`);
  }
  if (rows.length > MAX_ROWS) throw new HttpError(400, `${label}不能超过 ${MAX_ROWS} 项`);
  return rows as Record<string, unknown>[];
}

function parseDishInput(body: Record<string, unknown>): DishInput {
  return {
    name: parseText(body.name, '菜名', 30, true),
    description: parseText(body.description, '简介', 200),
    imageUrl: parseImageUrl(body.imageUrl, '图片'),
    category: parseChoice(body.category, '分类', CATEGORIES),
    difficulty: parseChoice(body.difficulty, '难度', DIFFICULTIES),
    cookingTime: parseMinutes(body.cookingTime, '烹饪时间'),
    ingredients: parseRows(body.ingredients, '食材').map((row) => ({
      name: parseText(row.name, '食材名称', 20, true),
      amount: parseText(row.amount, '食材用量', 20),
    })),
    steps: parseRows(body.steps, '步骤').map((row) => ({
      description: parseText(row.description, '步骤描述', 200, true),
      durationMinutes: parseMinutes(row.durationMinutes, '步骤时长'),
    })),
  };
}

function assertNameAvailable(db: Database.Database, name: string, coupleSpaceId: number, exceptId = 0): void {
  const duplicate = db.prepare(
    'SELECT 1 FROM dishes WHERE couple_space_id = ? AND name = ? AND archived = 0 AND dish_id <> ?'
  ).get(coupleSpaceId, name, exceptId);
  if (duplicate) throw new HttpError(400, '已经有同名的菜了');
}

/** 整体替换食材和步骤。订单里的步骤是下单时复制的，不受影响。须在事务中调用 */
function replaceDishParts(db: Database.Database, dishId: number, input: DishInput): void {
  db.prepare('DELETE FROM dish_ingredients WHERE dish_id = ?').run(dishId);
  db.prepare('DELETE FROM dish_steps WHERE dish_id = ?').run(dishId);

  const insertIngredient = db.prepare('INSERT INTO dish_ingredients (dish_id, name, amount) VALUES (?, ?, ?)');
  for (const { name, amount } of input.ingredients) insertIngredient.run(dishId, name, amount);

  const insertStep = db.prepare(
    'INSERT INTO dish_steps (dish_id, step_number, description, duration_minutes) VALUES (?, ?, ?, ?)'
  );
  input.steps.forEach((step, index) => {
    insertStep.run(dishId, index + 1, step.description, step.durationMinutes);
  });
}

/**
 * POST /api/dishes
 * Body: { name, description?, imageUrl?, category, difficulty, cookingTime?,
 *         ingredients?: [{ name, amount? }], steps?: [{ description, durationMinutes? }] }
 */
export function createDish(req: Request, res: Response): void {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const userId = requireUserId(req);
  const input = parseDishInput(req.body as Record<string, unknown>);

  const db = getDb();
  assertNameAvailable(db, input.name, coupleSpaceId);

  const dishId = db.transaction(() => {
    const result = db.prepare(
      `INSERT INTO dishes (couple_space_id, name, description, image_url, category, difficulty, cooking_time, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      coupleSpaceId, input.name, input.description, input.imageUrl,
      input.category, input.difficulty, input.cookingTime, userId
    );
    const id = Number(result.lastInsertRowid);
    replaceDishParts(db, id, input);
    return id;
  })();

  sendData(res, buildDishDetail(db, findDish(db, dishId, coupleSpaceId)), 201);
}

/**
 * PUT /api/dishes/:id
 * Replace a dish, including its ingredients and steps. Body: same as POST.
 */
export function updateDish(req: Request, res: Response): void {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const dishId = parseIdParam(req, '菜品');
  const input = parseDishInput(req.body as Record<string, unknown>);

  const db = getDb();
  findDish(db, dishId, coupleSpaceId);
  assertNameAvailable(db, input.name, coupleSpaceId, dishId);

  db.transaction(() => {
    db.prepare(
      'UPDATE dishes SET name = ?, description = ?, image_url = ?, category = ?, difficulty = ?, cooking_time = ? WHERE dish_id = ?'
    ).run(
      input.name, input.description, input.imageUrl,
      input.category, input.difficulty, input.cookingTime, dishId
    );
    replaceDishParts(db, dishId, input);
  })();

  sendData(res, buildDishDetail(db, findDish(db, dishId, coupleSpaceId)));
}

/**
 * DELETE /api/dishes/:id
 * 只标记为已删除，历史订单仍能显示这道菜。
 */
export function deleteDish(req: Request, res: Response): void {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const dishId = parseIdParam(req, '菜品');

  const db = getDb();
  findDish(db, dishId, coupleSpaceId);

  db.prepare('UPDATE dishes SET archived = 1 WHERE dish_id = ?').run(dishId);
  sendData(res, { dishId });
}

/**
 * PUT /api/dishes/:id/wish
 * 标记或取消「我想吃」。Body: { wished: boolean }
 */
export function setDishWish(req: Request, res: Response): void {
  const { coupleSpaceId } = requireCoupleSpace(req);
  const userId = requireUserId(req);
  const dishId = parseIdParam(req, '菜品');
  const { wished } = req.body as { wished?: unknown };
  if (typeof wished !== 'boolean') throw new HttpError(400, 'wished 必须是布尔值');

  const db = getDb();
  findDish(db, dishId, coupleSpaceId);
  db.prepare(
    wished
      ? 'INSERT OR IGNORE INTO dish_wishes (dish_id, user_id) VALUES (?, ?)'
      : 'DELETE FROM dish_wishes WHERE dish_id = ? AND user_id = ?'
  ).run(dishId, userId);
  sendData(res, { dishId, wished });
}
