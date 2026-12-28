import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'couple-cooking-test-'));
process.env.DB_PATH = path.join(tmpDir, 'test.db');
delete process.env.UPLOAD_DIR;
delete process.env.WX_APPID;
delete process.env.WX_SECRET;

interface ApiResult {
  status: number;
  success: boolean;
  message?: string;
  // 测试里直接按响应结构断言，不重复声明每个接口的类型
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data?: any;
}

let server: Server;
let baseUrl = '';
let userSeq = 0;

async function call(token: string, method: string, url: string, body?: unknown): Promise<ApiResult> {
  const res = await fetch(`${baseUrl}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, ...(await res.json() as Omit<ApiResult, 'status'>) };
}

async function login(): Promise<{ token: string; userId: number }> {
  const res = await call('', 'POST', '/auth/wechat-login', { code: `user-${++userSeq}` });
  assert.equal(res.status, 200);
  return { token: res.data.token, userId: res.data.user.userId };
}

/** 两个已绑定的用户和他们空间里的菜品 ID */
async function createCouple() {
  const a = await login();
  const b = await login();
  const { data } = await call(a.token, 'POST', '/couple/create');
  assert.equal((await call(b.token, 'POST', '/couple/bind', { inviteCode: data.inviteCode })).status, 200);
  const dishes = await call(a.token, 'GET', '/dishes');
  return { a, b, dishIds: dishes.data.map((d: { dishId: number }) => d.dishId) as number[] };
}

async function createOrder(token: string, roleMode: string, dishIds: number[]): Promise<number> {
  const res = await call(token, 'POST', '/orders', {
    role_mode: roleMode,
    items: dishIds.map((id) => ({ dish_id: id, quantity: 1 })),
  });
  assert.equal(res.status, 201, res.message);
  return res.data.orderId;
}

before(async () => {
  const { runMigrations } = await import('../migrations/migrate');
  const { default: app } = await import('../app');
  runMigrations();
  runMigrations(); // 重复执行不应报错
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  const { closeDb } = await import('../db');
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('每个新建的情侣空间都有带步骤的默认菜品', async () => {
  for (let i = 0; i < 2; i++) {
    const { a, dishIds } = await createCouple();
    assert.ok(dishIds.length >= 30);
    for (const id of dishIds) {
      const detail = await call(a.token, 'GET', `/dishes/${id}`);
      assert.ok(detail.data.steps.length > 0, `${detail.data.name} 没有步骤`);
      assert.ok(detail.data.ingredients.length > 0, `${detail.data.name} 没有食材`);
      const photo = await fetch(baseUrl.replace('/api', detail.data.imageUrl));
      assert.equal(photo.headers.get('content-type'), 'image/jpeg', `${detail.data.name} 没有照片`);
      await photo.arrayBuffer();
    }
  }
});

test('完整流程：下单 → 接单 → 买菜 → 做饭 → 完成 → 历史', async () => {
  const { a, b, dishIds } = await createCouple();
  const placed = await call(a.token, 'POST', '/orders', {
    role_mode: 'self_order_partner_cook',
    items: [{ dish_id: dishIds[0], quantity: 2 }, { dish_id: dishIds[1], quantity: 1 }],
  });
  const { orderId } = placed.data;
  assert.equal(placed.data.status, 'pending_confirm');
  assert.equal(placed.data.items.length, 2);
  assert.ok(placed.data.shoppingItems.length > 0);
  assert.equal((await call(b.token, 'GET', '/orders/current')).data.orderId, orderId);
  assert.equal((await call(b.token, 'POST', `/orders/${orderId}/confirm`)).data.status, 'waiting_shopping');

  const added = await call(b.token, 'POST', `/orders/${orderId}/shopping-items`, { name: ' 酱油 ' });
  assert.equal(added.data.name, '酱油');
  assert.ok(added.data.createdAt);
  const itemUrl = `/shopping-items/${added.data.itemId}`;
  assert.equal((await call(b.token, 'PUT', `${itemUrl}/check`, { checked: true })).data.checked, true);
  assert.equal((await call(b.token, 'PUT', itemUrl, { name: '生抽' })).data.name, '生抽');
  const list = await call(a.token, 'GET', `/orders/${orderId}/shopping-list`);
  assert.deepEqual(
    list.data.map((i: { name: string; checked: boolean }) => [i.name, i.checked]).at(-1),
    ['生抽', true],
  );
  assert.equal((await call(b.token, 'DELETE', itemUrl)).status, 200);

  assert.equal((await call(b.token, 'POST', `/orders/${orderId}/start-cooking`)).data.status, 'cooking');
  const cooking = await call(b.token, 'GET', `/orders/${orderId}/cooking-steps`);
  const steps = cooking.data.dishes.flatMap((d: { steps: { stepId: number }[] }) => d.steps);
  assert.equal(steps.length, cooking.data.progress.total);
  let last: ApiResult | undefined;
  for (const step of steps) {
    assert.ok(!last?.data.allStepsDone);
    last = await call(b.token, 'PUT', `/cooking-steps/${step.stepId}/check`, { checked: true });
    assert.ok(last.data.checkedAt);
  }
  assert.equal(last?.data.allStepsDone, true);

  const done = await call(a.token, 'POST', `/orders/${orderId}/complete`);
  assert.equal(done.data.status, 'completed');
  assert.ok(done.data.completedAt);

  // 菜单上的「吃过几次」只统计已完成的订单
  const menu = await call(a.token, 'GET', '/dishes');
  const cookedCount = (id: number) =>
    menu.data.find((d: { dishId: number }) => d.dishId === id).cookedCount;
  assert.deepEqual([cookedCount(dishIds[0]), cookedCount(dishIds[2])], [1, 0]);
  assert.equal((await call(a.token, 'GET', '/orders/current')).data, null);

  const second = await createOrder(b.token, 'together', [dishIds[2]]);
  for (const action of ['start-cooking', 'complete']) {
    assert.equal((await call(b.token, 'POST', `/orders/${second}/${action}`)).status, 200);
  }
  const history = await call(b.token, 'GET', '/orders/history');
  assert.deepEqual(
    history.data.map((o: { orderId: number; items: unknown[] }) => [o.orderId, o.items.length]),
    [[second, 1], [orderId, 2]],
  );
  assert.equal(history.data[1].items[0].quantity, 2);
});

test('只有做饭的人能确认接单和开始做饭', async () => {
  const { a, b, dishIds } = await createCouple();
  const orderId = await createOrder(a.token, 'self_order_partner_cook', dishIds.slice(0, 1));

  assert.equal((await call(a.token, 'POST', `/orders/${orderId}/confirm`)).status, 403);
  assert.equal((await call(b.token, 'POST', `/orders/${orderId}/confirm`)).status, 200);
  assert.equal((await call(a.token, 'POST', `/orders/${orderId}/start-cooking`)).status, 403);
  assert.equal((await call(b.token, 'POST', `/orders/${orderId}/start-cooking`)).status, 200);
});

test('交给另一半做才需要接单，自己做或一起做直接开始买菜', async () => {
  const { a, b, dishIds } = await createCouple();
  const cases: [string, string][] = [
    ['self_order_partner_cook', 'pending_confirm'],
    ['partner_order_self_cook', 'waiting_shopping'],
    ['together', 'waiting_shopping'],
    ['self_order_self_cook', 'waiting_shopping'],
  ];
  for (const [mode, expected] of cases) {
    const orderId = await createOrder(a.token, mode, dishIds.slice(0, 1));
    assert.equal((await call(a.token, 'GET', `/orders/${orderId}`)).data.status, expected, `${mode} 下单后`);
    await call(a.token, 'POST', `/orders/${orderId}/cancel`);
  }

  // 等接单时换人做，对方同意就算说好了
  const orderId = await createOrder(a.token, 'self_order_partner_cook', dishIds.slice(0, 1));
  await call(b.token, 'POST', `/orders/${orderId}/role-switch/request`, { requested_role_mode: 'self_order_partner_cook' });
  const approved = await call(a.token, 'POST', `/orders/${orderId}/role-switch/confirm`);
  assert.equal(approved.data.order.cookUserId, a.userId);
  assert.equal(approved.data.order.status, 'waiting_shopping');
});

test('点餐者和做饭者由服务端推导，忽略客户端传入的用户 ID', async () => {
  const { a, b, dishIds } = await createCouple();
  const res = await call(a.token, 'POST', '/orders', {
    items: [{ dish_id: dishIds[0], quantity: 1 }],
    role_mode: 'partner_order_self_cook', diner_user_id: 9999, cook_user_id: 9999,
  });
  assert.equal(res.data.dinerUserId, b.userId);
  assert.equal(res.data.cookUserId, a.userId);
});

test('没有选菜不能下单；一顿只有一单，取消后可以重新下单', async () => {
  const { a, b, dishIds } = await createCouple();
  assert.equal((await call(a.token, 'POST', '/orders', { role_mode: 'together' })).status, 400);
  assert.equal((await call(a.token, 'POST', '/orders', { role_mode: 'together', items: [] })).status, 400);

  const orderId = await createOrder(a.token, 'together', dishIds.slice(0, 1));
  const body = { role_mode: 'together', items: [{ dish_id: dishIds[1], quantity: 1 }] };
  const conflict = await call(b.token, 'POST', '/orders', body);
  assert.equal(conflict.status, 400);
  assert.equal(conflict.data.orderId, orderId);

  assert.equal((await call(b.token, 'POST', `/orders/${orderId}/cancel`)).data.status, 'cancelled');
  assert.equal((await call(b.token, 'POST', `/orders/${orderId}/cancel`)).status, 400);
  assert.equal((await call(b.token, 'POST', '/orders', body)).status, 201);
});

const shoppingNames = (order: ApiResult) =>
  order.data.shoppingItems.map((i: { name: string }) => i.name);

test('加菜：开饭前随时能加，只补缺的食材，买好的和做完的不变', async () => {
  const { a, b } = await createCouple();
  const make = async (name: string, ingredients: [string, string][], steps: string[]) =>
    (await call(a.token, 'POST', '/dishes', {
      ...NEW_DISH,
      name,
      ingredients: ingredients.map(([n, amount]) => ({ name: n, amount })),
      steps: steps.map((description) => ({ description })),
    })).data.dishId as number;
  const egg = await make('测试炒蛋', [['鸡蛋', '3个'], ['盐', '适量'], ['油', '10克']], ['打蛋', '炒']);
  const soup = await make('测试蛋汤', [['鸡蛋', '2个'], ['盐', '适量'], ['油', '5克'], ['紫菜', '1把']], []);
  const rice = await make('测试米饭', [['米', '1杯']], ['煮']);

  const orderId = (await call(a.token, 'POST', '/orders', {
    role_mode: 'self_order_partner_cook', items: [{ dish_id: egg, quantity: 1, notes: '少盐' }],
  })).data.orderId;
  const url = `/orders/${orderId}/items`;
  const add = (token: string, dishId: number, quantity = 1, notes = '') =>
    call(token, 'POST', url, { items: [{ dish_id: dishId, quantity, notes }] });

  // 接单前：合成一份完整的菜单，不标「加菜」
  let order = await add(b.token, rice);
  assert.equal(order.status, 200, order.message);
  assert.equal(order.data.status, 'pending_confirm');
  assert.deepEqual(order.data.items.map((i: { added: boolean }) => i.added), [false, false]);
  assert.deepEqual(shoppingNames(order), ['鸡蛋 3个', '盐 适量', '油 10克', '米 1杯']);

  // 买菜时：鸡蛋和盐买好了，油还没买
  await call(b.token, 'POST', `/orders/${orderId}/confirm`);
  for (const item of order.data.shoppingItems.slice(0, 2)) {
    await call(b.token, 'PUT', `/shopping-items/${item.itemId}/check`, { checked: true });
  }
  order = await add(a.token, soup);
  assert.deepEqual(
    order.data.shoppingItems.map((i: { name: string; checked: boolean }) => [i.name, i.checked]),
    [['鸡蛋 3个', true], ['盐 适量', true], ['油 15克', false], ['米 1杯', false], ['鸡蛋 2个', false], ['紫菜 1把', false]],
  );
  const list = await call(b.token, 'GET', `/orders/${orderId}/shopping-list`);
  assert.deepEqual(list.data.map((i: { added: boolean }) => i.added), [false, false, true, false, true, true]);
  assert.equal(order.data.items.at(-1).added, true);
  assert.deepEqual(
    order.data.events.map((e: Record<string, unknown>) => [e.userId, e.type, e.dishName, e.quantity]),
    [[a.userId, 'add', '测试蛋汤', 1], [b.userId, 'add', '测试米饭', 1]],
  );
  // 没写步骤的菜也能勾选「做好了」
  assert.deepEqual(
    order.data.cookingSteps.filter((s: { dishId: number }) => s.dishId === soup)
      .map((s: { description: string }) => s.description),
    ['做好测试蛋汤'],
  );

  // 做饭时：整道做好以后又加一份，要重新做
  const finishUrl = `/orders/${orderId}/cooking-steps/finish`;
  assert.equal((await call(b.token, 'PUT', finishUrl, { dish_id: egg })).status, 400, '还没开始做饭');
  await call(b.token, 'POST', `/orders/${orderId}/start-cooking`);
  const finished = await call(b.token, 'PUT', finishUrl, { dish_id: egg });
  assert.deepEqual(finished.data.dishes.map((d: { dishId: number }) => d.dishId), [egg, rice, soup], '后加的排在后面');
  assert.deepEqual(finished.data.dishes.map((d: { added: boolean }) => d.added), [false, false, true]);
  assert.equal(finished.data.progress.completed, 2);
  order = await add(a.token, egg, 1, '多放葱');
  const eggItem = order.data.items[0];
  assert.deepEqual([eggItem.quantity, eggItem.notes, eggItem.added], [2, '少盐；多放葱', true]);
  assert.ok(order.data.cookingSteps.every((s: { checked: boolean }) => !s.checked));

  assert.equal((await add(a.token, egg, 98)).status, 400);
  assert.equal((await add(a.token, 999999)).status, 400);
  const outsider = await createCouple();
  assert.equal((await add(outsider.a.token, rice)).status, 404);

  await call(b.token, 'POST', `/orders/${orderId}/complete`);
  assert.equal((await add(a.token, rice)).status, 400);
});

test('去掉菜：接单前都可以，接单后只有做饭的人可以，只去掉还没买的食材', async () => {
  const { a, b, dishIds } = await createCouple();
  const make = async (name: string, ingredients: [string, string][]) =>
    (await call(a.token, 'POST', '/dishes', {
      ...NEW_DISH, name, ingredients: ingredients.map(([n, amount]) => ({ name: n, amount })),
    })).data.dishId as number;
  const first = await make('测试甲', [['鸡蛋', '3个'], ['葱', '1根'], ['盐', '适量']]);
  const second = await make('测试乙', [['鸡蛋', '2个'], ['葱', '1根'], ['盐', '适量'], ['米', '1杯']]);
  const orderId = await createOrder(a.token, 'self_order_partner_cook', [first, second, dishIds[0]]);
  const remove = (token: string, itemId: number) => call(token, 'DELETE', `/orders/${orderId}/items/${itemId}`);
  let { data } = await call(a.token, 'GET', `/orders/${orderId}`);
  const [one, two, three] = data.items.map((i: { itemId: number }) => i.itemId);

  let order = await remove(a.token, three);
  assert.equal(order.status, 200, order.message);
  assert.deepEqual(shoppingNames(order), ['鸡蛋 5个', '葱 2根', '盐 适量', '米 1杯']);
  assert.equal(order.data.events[0].type, 'remove');

  await call(b.token, 'POST', `/orders/${orderId}/confirm`);
  await call(b.token, 'POST', `/orders/${orderId}/shopping-items`, { name: '米 5斤' });
  ({ data } = await call(b.token, 'GET', `/orders/${orderId}/shopping-list`));
  await call(b.token, 'PUT', `/shopping-items/${data[1].itemId}/check`, { checked: true });

  assert.equal((await remove(a.token, two)).status, 403);
  order = await remove(b.token, two);
  assert.deepEqual(shoppingNames(order), ['鸡蛋 3个', '葱 2根', '盐 适量', '米 5斤'], '买过的和手动添加的保留');
  assert.ok(order.data.cookingSteps.every((s: { dishId: number }) => s.dishId === first));
  assert.equal(order.data.events[0].type, 'decline');

  assert.equal((await remove(b.token, two)).status, 404);
  assert.equal((await remove(b.token, one)).status, 400, '最后一道菜不能去掉');
});

test('菜品无效时下单整体回滚，重复菜品合并数量', async () => {
  const { a, dishIds } = await createCouple();
  const other = await createCouple();

  const bad = await call(a.token, 'POST', '/orders', {
    role_mode: 'together',
    items: [{ dish_id: dishIds[0], quantity: 1 }, { dish_id: other.dishIds[0], quantity: 1 }],
  });
  assert.equal(bad.status, 400);
  assert.equal((await call(a.token, 'GET', '/orders/current')).data, null);

  const merged = await call(a.token, 'POST', '/orders', {
    role_mode: 'together',
    items: [{ dish_id: dishIds[0], quantity: 1 }, { dish_id: dishIds[0], quantity: 2 }],
  });
  assert.equal(merged.data.items.length, 1);
  assert.equal(merged.data.items[0].quantity, 3);
});

test('角色切换：只能由另一半批准，且按发起人视角更新', async () => {
  const { a, b, dishIds } = await createCouple();
  const orderId = await createOrder(a.token, 'self_order_partner_cook', dishIds.slice(0, 1));
  const url = `/orders/${orderId}/role-switch`;

  // b 说「TA点我做」就是当前分工，不算切换
  const same = await call(b.token, 'POST', `${url}/request`, { requested_role_mode: 'partner_order_self_cook' });
  assert.equal(same.status, 400);

  // b 说「我点TA做」是真正的对调；指定自己为确认人无效
  const request = await call(b.token, 'POST', `${url}/request`, {
    requested_role_mode: 'self_order_partner_cook', to_user_id: b.userId,
  });
  assert.equal(request.status, 201);
  assert.equal(request.data.toUserId, a.userId);
  assert.equal((await call(b.token, 'POST', `${url}/confirm`)).status, 403);

  const approved = await call(a.token, 'POST', `${url}/confirm`);
  assert.equal(approved.data.order.dinerUserId, b.userId);
  assert.equal(approved.data.order.cookUserId, a.userId);
  assert.equal(approved.data.order.roleMode, 'partner_order_self_cook', '以创建者 a 的视角存储');
});

test('开始做饭后不能切换角色，未处理的请求自动失效', async () => {
  const { a, dishIds } = await createCouple();
  const orderId = await createOrder(a.token, 'self_order_self_cook', dishIds.slice(0, 1));
  await call(a.token, 'POST', `/orders/${orderId}/role-switch/request`, { requested_role_mode: 'together' });
  const cooking = await call(a.token, 'POST', `/orders/${orderId}/start-cooking`);
  assert.equal(cooking.data.pendingRoleSwitchRequest, null);

  const late = await call(a.token, 'POST', `/orders/${orderId}/role-switch/request`, { requested_role_mode: 'together' });
  assert.equal(late.status, 400);
});

test('双方都创建了空间时仍能互相绑定；邀请码不区分大小写', async () => {
  const a = await login();
  const b = await login();
  const c = await login();
  const spaceA = await call(a.token, 'POST', '/couple/create');
  const spaceB = await call(b.token, 'POST', '/couple/create');

  assert.equal((await call(a.token, 'POST', '/couple/bind', { inviteCode: spaceA.data.inviteCode })).status, 400);
  const bound = await call(b.token, 'POST', '/couple/bind', { inviteCode: ` ${spaceA.data.inviteCode.toLowerCase()}` });
  assert.equal(bound.data.coupleSpaceId, spaceA.data.coupleSpaceId);
  assert.equal((await call(a.token, 'GET', '/couple/current')).data.partner.userId, b.userId);
  assert.equal((await call(b.token, 'GET', '/couple/current')).data.partner.userId, a.userId);

  // 已停用的空间和已满的空间都不能再加入
  assert.equal((await call(c.token, 'POST', '/couple/bind', { inviteCode: spaceB.data.inviteCode })).status, 404);
  assert.equal((await call(c.token, 'POST', '/couple/bind', { inviteCode: spaceA.data.inviteCode })).status, 400);
  assert.equal((await call(a.token, 'POST', '/couple/bind', { inviteCode: spaceB.data.inviteCode })).status, 400);
});

test('另一半未加入时不能选择需要对方的模式', async () => {
  const { token } = await login();
  await call(token, 'POST', '/couple/create');
  const { data: dishes } = await call(token, 'GET', '/dishes');
  const items = [{ dish_id: dishes[0].dishId, quantity: 1 }];
  assert.equal((await call(token, 'POST', '/orders', { role_mode: 'self_order_partner_cook', items })).status, 400);
  assert.equal((await call(token, 'POST', '/orders', { role_mode: 'self_order_self_cook', items })).status, 201);
});

const NEW_DISH = {
  name: '可乐鸡翅',
  description: '甜甜的',
  category: '荤菜',
  difficulty: '简单',
  cookingTime: 30,
  ingredients: [{ name: '鸡翅', amount: '8个' }, { name: '可乐', amount: '1罐' }],
  steps: [{ description: '鸡翅划刀焯水', durationMinutes: 5 }, { description: '倒入可乐焖煮收汁', durationMinutes: 25 }],
};

test('自定义菜品：新增、修改、删除，删除后历史订单仍可查看', async () => {
  const { a, b } = await createCouple();
  const created = await call(a.token, 'POST', '/dishes', NEW_DISH);
  assert.equal(created.status, 201, created.message);
  const { dishId } = created.data;
  assert.deepEqual(created.data.ingredients, NEW_DISH.ingredients);
  assert.deepEqual(created.data.steps.map((s: { stepNumber: number }) => s.stepNumber), [1, 2]);
  assert.equal((await call(b.token, 'POST', '/dishes', NEW_DISH)).status, 400, '同名应被拒绝');

  // 另一半也可以编辑；保存时不改名不算重名
  const updated = await call(b.token, 'PUT', `/dishes/${dishId}`, {
    ...NEW_DISH, cookingTime: 40, steps: [{ description: '直接炖' }], ingredients: [],
  });
  assert.equal(updated.data.cookingTime, 40);
  assert.equal(updated.data.steps.length, 1);
  assert.deepEqual(updated.data.ingredients, []);

  const orderId = await createOrder(a.token, 'together', [dishId]);
  for (const action of ['start-cooking', 'complete']) {
    await call(a.token, 'POST', `/orders/${orderId}/${action}`);
  }

  assert.equal((await call(a.token, 'DELETE', `/dishes/${dishId}`)).status, 200);
  assert.equal((await call(a.token, 'GET', `/dishes/${dishId}`)).status, 404);
  const list = await call(a.token, 'GET', '/dishes');
  assert.ok(!list.data.some((d: { dishId: number }) => d.dishId === dishId));
  assert.equal(
    (await call(a.token, 'POST', '/orders', { role_mode: 'together', items: [{ dish_id: dishId, quantity: 1 }] })).status,
    400,
  );
  assert.equal((await call(a.token, 'GET', '/orders/history')).data[0].items[0].dish.name, '可乐鸡翅');
  assert.equal((await call(a.token, 'POST', '/dishes', NEW_DISH)).status, 201, '删除后可以重新使用菜名');
});

test('自定义菜品：校验输入，且不能改动其他空间的菜', async () => {
  const { a, dishIds } = await createCouple();
  const outsider = await createCouple();
  for (const bad of [
    { name: '  ' },
    { name: 'x'.repeat(31) },
    { category: '甜品' },
    { difficulty: undefined },
    { cookingTime: -1 },
    { cookingTime: '30' },
    { ingredients: [{ name: '' }] },
    { ingredients: 'abc' },
    { steps: [null] },
  ]) {
    const res = await call(a.token, 'POST', '/dishes', { ...NEW_DISH, ...bad });
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
  assert.equal((await call(outsider.a.token, 'PUT', `/dishes/${dishIds[0]}`, NEW_DISH)).status, 404);
  assert.equal((await call(outsider.a.token, 'DELETE', `/dishes/${dishIds[0]}`)).status, 404);
});

test('购物清单按食材合并，并乘以份数', async () => {
  const { a } = await createCouple();
  const { data: dishes } = await call(a.token, 'GET', '/dishes');
  const idOf = (name: string) => dishes.find((d: { name: string }) => d.name === name).dishId;
  const plain = await call(a.token, 'POST', '/dishes', { ...NEW_DISH, ingredients: [] });

  const order = await call(a.token, 'POST', '/orders', {
    role_mode: 'together',
    items: [
      { dish_id: idOf('番茄炒蛋'), quantity: 2 }, // 番茄 2个、鸡蛋 3个
      { dish_id: idOf('番茄蛋花汤'), quantity: 1 }, // 番茄 1个、鸡蛋 2个
      { dish_id: plain.data.dishId, quantity: 1 },
    ],
  });
  assert.deepEqual(
    order.data.shoppingItems.map((i: { name: string }) => i.name),
    ['番茄 5个', '鸡蛋 8个', '盐 适量', '糖 适量', '可乐鸡翅食材'],
  );
});

test('食材用量合并规则', async () => {
  const { mergeIngredients, shoppingName, addAmounts, subtractAmounts } = await import('../utils/ingredients');
  const names = (...rows: [string, string, number][]) =>
    mergeIngredients(rows.map(([name, amount, quantity]) => ({ ingredients: [{ name, amount }], quantity })))
      .map(shoppingName);

  assert.deepEqual(names(['油', '0.1斤', 1], ['油', '0.2斤', 1]), ['油 0.3斤']);
  assert.deepEqual(names(['姜', '3片', 2], ['姜', '20克', 1]), ['姜 6片 + 20克']);
  assert.deepEqual(names(['葱', '适量', 3], ['葱', '1根', 1]), ['葱 1根']);
  assert.deepEqual(names(['辣椒', '1-2个', 2]), ['辣椒 1-2个×2']);
  assert.deepEqual(names(['蒜', '1-2瓣', 1], ['蒜', '1-2瓣', 1]), ['蒜 1-2瓣 + 1-2瓣']);
  assert.deepEqual(names(['米', '1/2杯', 1]), ['米 1/2杯']);
  assert.deepEqual(names(['酱油', '', 2]), ['酱油']);

  assert.equal(addAmounts('6片 + 20克', '2片'), '8片 + 20克');
  assert.equal(addAmounts('适量', '1根'), '1根');
  assert.equal(addAmounts('', ''), '');
  assert.equal(subtractAmounts('8片 + 20克', '2片'), '6片 + 20克');
  assert.equal(subtractAmounts('0.3斤', '0.1斤'), '0.2斤');
  assert.equal(subtractAmounts('0.3斤', '0.3斤'), '');
  assert.equal(subtractAmounts('3个 + 1-2个', '1-2个'), '3个');
  assert.equal(subtractAmounts('3个', '适量'), '3个');
});

test('认领任务：不能抢对方已认领的，可以整道菜认领，订单结束后不能再认领', async () => {
  const { a, b, dishIds } = await createCouple();
  const orderId = await createOrder(a.token, 'together', dishIds.slice(0, 2));
  await call(b.token, 'POST', `/orders/${orderId}/confirm`);

  const list = await call(a.token, 'GET', `/orders/${orderId}/shopping-list`);
  assert.equal(list.data[0].assigneeUserId, null);
  const itemUrl = `/shopping-items/${list.data[0].itemId}`;
  const claim = (token: string, url: string, assignee: unknown) => call(token, 'PUT', `${url}/claim`, { assignee });

  assert.equal((await claim(a.token, itemUrl, 'yes')).status, 400);
  assert.equal((await claim(a.token, itemUrl, 'me')).data.assigneeUserId, a.userId);
  assert.equal((await claim(b.token, itemUrl, 'me')).status, 409);
  assert.equal((await claim(b.token, itemUrl, null)).status, 409);
  // 对方认领的也可以帮忙勾选，改名和勾选都不影响认领
  assert.equal((await call(b.token, 'PUT', `${itemUrl}/check`, { checked: true })).data.assigneeUserId, a.userId);
  assert.equal((await call(b.token, 'PUT', itemUrl, { name: '土豆' })).data.assigneeUserId, a.userId);
  const order = await call(b.token, 'GET', `/orders/${orderId}`);
  assert.equal(order.data.shoppingItems[0].assigneeUserId, a.userId);
  assert.equal((await claim(a.token, itemUrl, null)).data.assigneeUserId, null);
  assert.equal((await claim(b.token, itemUrl, 'me')).data.assigneeUserId, b.userId);

  await call(a.token, 'POST', `/orders/${orderId}/start-cooking`);
  const steps = order.data.cookingSteps as { stepId: number; dishId: number }[];
  const [first, second] = steps.filter((s) => s.dishId === steps[0].dishId);
  assert.equal((await claim(a.token, `/cooking-steps/${first.stepId}`, 'me')).data.assigneeUserId, a.userId);
  await call(a.token, 'PUT', `/cooking-steps/${second.stepId}/check`, { checked: true });

  // 整道菜认领：跳过对方认领的和已经做完的，也不影响其他菜
  const dishUrl = `/orders/${orderId}/cooking-steps/claim`;
  assert.equal((await call(b.token, 'PUT', dishUrl, {})).status, 400);
  const claimed = await call(b.token, 'PUT', dishUrl, { dish_id: first.dishId, assignee: 'me' });
  const assignees = claimed.data.dishes.map(
    (d: { steps: { assigneeUserId: number | null }[] }) => d.steps.map((s) => s.assigneeUserId),
  );
  assert.deepEqual(assignees[0].slice(0, 2), [a.userId, null]);
  assert.ok(assignees[0].slice(2).every((id: number | null) => id === b.userId));
  assert.ok(assignees[1].every((id: number | null) => id === null));

  await call(a.token, 'POST', `/orders/${orderId}/complete`);
  assert.equal((await claim(b.token, itemUrl, null)).status, 400);
  assert.equal((await claim(a.token, `/cooking-steps/${first.stepId}`, null)).status, 400);
  assert.equal((await call(b.token, 'PUT', dishUrl, { dish_id: first.dishId, assignee: 'me' })).status, 400);
});

test('派给另一半：派的人可以收回，对方可以退回，剩下的可以一次分完', async () => {
  const { a, b, dishIds } = await createCouple();
  const orderId = await createOrder(a.token, 'together', dishIds.slice(0, 2));
  const { data: items } = await call(a.token, 'GET', `/orders/${orderId}/shopping-list`);
  assert.ok(items.length >= 4);
  const assign = (token: string, index: number, assignee: unknown) =>
    call(token, 'PUT', `/shopping-items/${items[index].itemId}/claim`, { assignee });

  const sent = await assign(a.token, 0, 'partner');
  assert.deepEqual([sent.data.assigneeUserId, sent.data.assignedByUserId], [b.userId, a.userId]);
  const back = await assign(a.token, 0, 'me');
  assert.deepEqual([back.data.assigneeUserId, back.data.assignedByUserId], [a.userId, a.userId]);
  await assign(a.token, 0, 'partner');
  assert.equal((await assign(b.token, 0, null)).data.assigneeUserId, null);
  // 对方自己认领的不能改派
  await assign(b.token, 1, 'me');
  assert.equal((await assign(a.token, 1, 'partner')).status, 409);

  await call(a.token, 'PUT', `/shopping-items/${items[2].itemId}/check`, { checked: true });
  const restUrl = `/orders/${orderId}/shopping-items/claim`;
  assert.equal((await call(a.token, 'PUT', restUrl, { assignee: null })).status, 400);
  const rest = await call(a.token, 'PUT', restUrl, { assignee: 'partner' });
  const summary = rest.data.map((i: { assigneeUserId: number | null; assignedByUserId: number | null }) =>
    [i.assigneeUserId, i.assignedByUserId]);
  assert.deepEqual(summary.slice(0, 4), [
    [b.userId, a.userId], [b.userId, b.userId], [null, null], [b.userId, a.userId],
  ]);

  const outsider = await createCouple();
  assert.equal((await call(outsider.a.token, 'PUT', restUrl, { assignee: 'me' })).status, 404);

  // 另一半还没加入时不能派
  const solo = await login();
  await call(solo.token, 'POST', '/couple/create');
  const { data: dishes } = await call(solo.token, 'GET', '/dishes');
  const soloOrder = await createOrder(solo.token, 'self_order_self_cook', [dishes[0].dishId]);
  assert.equal(
    (await call(solo.token, 'PUT', `/orders/${soloOrder}/shopping-items/claim`, { assignee: 'partner' })).status,
    400,
  );
});

/** 从选菜到完成走一遍，返回订单 ID */
async function finishMeal(token: string, dishIds: number[]): Promise<number> {
  const orderId = await createOrder(token, 'together', dishIds);
  for (const step of ['start-cooking', 'complete']) {
    assert.equal((await call(token, 'POST', `/orders/${orderId}/${step}`)).status, 200);
  }
  return orderId;
}

test('想吃的菜两个人都能看到，吃过之后自动清掉', async () => {
  const { a, b, dishIds } = await createCouple();
  const [eaten, other] = dishIds;
  const find = async (id: number) =>
    (await call(a.token, 'GET', '/dishes')).data.find((d: { dishId: number }) => d.dishId === id);

  for (const id of [eaten, eaten, other]) {
    assert.equal((await call(b.token, 'PUT', `/dishes/${id}/wish`, { wished: true })).status, 200);
  }
  await call(a.token, 'PUT', `/dishes/${other}/wish`, { wished: true });
  await call(a.token, 'PUT', `/dishes/${other}/wish`, { wished: false });
  assert.deepEqual((await find(eaten)).wishedBy, [b.userId]);
  assert.deepEqual((await find(other)).wishedBy, [b.userId]);
  assert.equal((await find(eaten)).lastCookedAt, null);
  assert.equal((await call(a.token, 'PUT', `/dishes/${other}/wish`, { wished: 'yes' })).status, 400);

  await finishMeal(a.token, [eaten]);
  assert.deepEqual((await find(eaten)).wishedBy, []);
  assert.ok((await find(eaten)).lastCookedAt);
  assert.deepEqual((await find(other)).wishedBy, [b.userId]);

  const outsider = await createCouple();
  assert.equal((await call(outsider.a.token, 'PUT', `/dishes/${other}/wish`, { wished: true })).status, 404);
});

test('吃饭日记：吃完才能写，两个人各写各的，可以修改', async () => {
  const { a, b, dishIds } = await createCouple();
  const orderId = await createOrder(a.token, 'together', dishIds.slice(0, 1));
  const url = `/orders/${orderId}/review`;
  assert.equal((await call(a.token, 'PUT', url, { rating: 3 })).status, 400);
  await call(a.token, 'POST', `/orders/${orderId}/cancel`);

  const done = await finishMeal(a.token, dishIds.slice(0, 1));
  const doneUrl = `/orders/${done}/review`;
  const photo = (await upload(a.token, PNG)).data.url;
  assert.equal((await call(a.token, 'PUT', doneUrl, { rating: 2, content: ' 有点咸 ' })).status, 200);
  await call(a.token, 'PUT', doneUrl, { rating: 3, content: '其实很好吃', imageUrl: photo });
  await call(b.token, 'PUT', doneUrl, { rating: 2 });

  const history = await call(b.token, 'GET', '/orders/history');
  assert.deepEqual(
    history.data[0].reviews.map((r: Record<string, unknown>) => [r.userId, r.rating, r.content, r.imageUrl]),
    [[a.userId, 3, '其实很好吃', photo], [b.userId, 2, '', '']],
  );
  assert.equal((await call(a.token, 'GET', `/orders/${done}`)).data.reviews.length, 2);

  for (const body of [{ rating: 4 }, { rating: 0 }, {}, { rating: 1, content: 'x'.repeat(201) }, { rating: 1, imageUrl: 'https://x.com/a.png' }]) {
    assert.equal((await call(a.token, 'PUT', doneUrl, body)).status, 400);
  }
  const outsider = await createCouple();
  assert.equal((await call(outsider.a.token, 'PUT', doneUrl, { rating: 3 })).status, 404);
});

test('在一起的日期两个人共用，拒绝无效和将来的日期', async () => {
  const { a, b } = await createCouple();
  assert.equal((await call(a.token, 'GET', '/couple/current')).data.togetherSince, null);
  assert.equal((await call(a.token, 'PUT', '/couple/together-since', { date: '2024-02-29' })).status, 200);
  assert.equal((await call(b.token, 'GET', '/couple/current')).data.togetherSince, '2024-02-29');
  for (const date of ['2024-02-31', '2024-2-1', '2999-01-01', '', null]) {
    assert.equal((await call(a.token, 'PUT', '/couple/together-since', { date })).status, 400);
  }
});

test('不能访问其他情侣空间的数据', async () => {
  const { a, dishIds } = await createCouple();
  const outsider = await createCouple();
  const orderId = await createOrder(a.token, 'together', dishIds.slice(0, 1));
  const { data: order } = await call(a.token, 'GET', `/orders/${orderId}`);

  const token = outsider.a.token;
  assert.equal((await call(token, 'GET', `/orders/${orderId}`)).status, 404);
  assert.equal((await call(token, 'POST', `/orders/${orderId}/cancel`)).status, 404);
  assert.equal((await call(token, 'GET', `/dishes/${dishIds[0]}`)).status, 404);
  assert.equal((await call(token, 'DELETE', `/shopping-items/${order.shoppingItems[0].itemId}`)).status, 404);
  assert.equal(
    (await call(token, 'PUT', `/cooking-steps/${order.cookingSteps[0].stepId}/check`, { checked: true })).status,
    404,
  );
  for (const url of [
    `/shopping-items/${order.shoppingItems[0].itemId}/claim`,
    `/cooking-steps/${order.cookingSteps[0].stepId}/claim`,
  ]) {
    assert.equal((await call(token, 'PUT', url, { assignee: 'me' })).status, 404);
  }
  assert.equal(
    (await call(token, 'PUT', `/orders/${orderId}/cooking-steps/claim`, { dish_id: dishIds[0], assignee: 'me' })).status,
    404,
  );
});

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function upload(token: string, data: Buffer | null, filename = 'a.png'): Promise<ApiResult> {
  const form = new FormData();
  if (data) form.append('file', new Blob([new Uint8Array(data)], { type: 'image/png' }), filename);
  const res = await fetch(`${baseUrl}/uploads`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form,
  });
  return { status: res.status, ...(await res.json() as Omit<ApiResult, 'status'>) };
}

test('上传图片并用于菜品，图片可以访问', async () => {
  const { a } = await createCouple();
  const uploaded = await upload(a.token, PNG, '../../evil.html');
  assert.equal(uploaded.status, 201, uploaded.message);
  assert.match(uploaded.data.url, /^\/uploads\/[0-9a-f]{32}\.png$/, '扩展名取自文件内容而不是文件名');

  const image = await fetch(baseUrl.replace(/\/api$/, uploaded.data.url));
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.equal(image.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), PNG);

  const dish = await call(a.token, 'POST', '/dishes', { ...NEW_DISH, imageUrl: uploaded.data.url });
  assert.equal(dish.data.imageUrl, uploaded.data.url);
  const cleared = await call(a.token, 'PUT', `/dishes/${dish.data.dishId}`, { ...NEW_DISH, imageUrl: '' });
  assert.equal(cleared.data.imageUrl, '');
});

test('拒绝未登录、非图片、过大的上传，以及外部图片地址', async () => {
  const { a } = await createCouple();
  assert.equal((await upload('', PNG)).status, 401);
  assert.equal((await upload(a.token, null)).status, 400);
  assert.equal((await upload(a.token, Buffer.from('<script>alert(1)</script>'))).status, 400);
  const large = await upload(a.token, Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]));
  assert.equal(large.status, 400);
  assert.match(large.message ?? '', /5MB/);

  for (const imageUrl of ['https://example.com/a.png', '/uploads/../app.db', 123]) {
    assert.equal((await call(a.token, 'POST', '/dishes', { ...NEW_DISH, imageUrl })).status, 400);
  }
  const root = baseUrl.replace(/\/api$/, '');
  assert.equal((await fetch(`${root}/uploads/..%2ftest.db`)).ok, false, '不能通过图片路径读到数据库');
});

test('修改昵称和头像，另一半能看到', async () => {
  const { a, b } = await createCouple();
  const { data: { url } } = await upload(a.token, PNG);
  const updated = await call(a.token, 'PUT', '/user/profile', { nickname: ' 小厨 ', avatarUrl: url });
  assert.equal(updated.data.nickname, '小厨');
  assert.equal(updated.data.avatarUrl, url);

  // 不传头像时保留原来的
  await call(a.token, 'PUT', '/user/profile', { nickname: '大厨' });
  const { partner } = (await call(b.token, 'GET', '/couple/current')).data;
  assert.deepEqual([partner.nickname, partner.avatarUrl], ['大厨', url]);

  assert.equal((await call(a.token, 'PUT', '/user/profile', { nickname: ' ' })).status, 400);
  assert.equal((await call(a.token, 'PUT', '/user/profile', { nickname: 'x'.repeat(21) })).status, 400);
  assert.equal((await call(a.token, 'PUT', '/user/profile', { nickname: 'x', avatarUrl: 'http://a/b.png' })).status, 400);
});

test('清理图片时只删除超过一天且没有使用的', async () => {
  const { getDb } = await import('../db');
  const { deleteUnusedImages } = await import('../utils/images');
  const { a, b } = await createCouple();
  const newImage = async () => (await upload(a.token, PNG)).data.url as string;
  const fileOf = (url: string) => path.join(tmpDir, url);

  const avatar = await newImage();
  await call(a.token, 'PUT', '/user/profile', { nickname: 'x', avatarUrl: avatar });
  const [replaced, current, deletedDish, abandoned] = [
    await newImage(), await newImage(), await newImage(), await newImage(),
  ];
  const dish = await call(a.token, 'POST', '/dishes', { ...NEW_DISH, imageUrl: replaced });
  await call(b.token, 'PUT', `/dishes/${dish.data.dishId}`, { ...NEW_DISH, imageUrl: current });
  const removed = await call(a.token, 'POST', '/dishes', { ...NEW_DISH, name: '要删的菜', imageUrl: deletedDish });
  assert.equal((await call(a.token, 'DELETE', `/dishes/${removed.data.dishId}`)).status, 200);

  const diary = await newImage();
  const mealId = await finishMeal(a.token, [dish.data.dishId]);
  assert.equal((await call(b.token, 'PUT', `/orders/${mealId}/review`, { rating: 3, imageUrl: diary })).status, 200);

  // 目录里没有登记过的文件不能动
  const unknown = `/uploads/${'0'.repeat(32)}.png`;
  fs.writeFileSync(fileOf(unknown), PNG);

  getDb().prepare("UPDATE uploads SET created_at = datetime('now', '-2 days')").run();
  const fresh = await newImage();
  deleteUnusedImages();

  for (const url of [avatar, current, deletedDish, diary, unknown, fresh]) assert.ok(fs.existsSync(fileOf(url)), url);
  for (const url of [replaced, abandoned]) assert.ok(!fs.existsSync(fileOf(url)), url);
  assert.equal(deleteUnusedImages(), 0);
});

test('无请求体、未知路由、未认证都返回 JSON 错误而不是 500', async () => {
  const { token } = await login();
  assert.equal((await call(token, 'POST', '/couple/bind')).status, 400);
  assert.equal((await call('', 'POST', '/auth/wechat-login')).status, 400);
  assert.equal((await call(token, 'GET', '/nope')).success, false);
  assert.equal((await call('bad-token', 'GET', '/user/profile')).status, 401);
});

test('配置微信凭证后用 code 换取真实 openid', async (t) => {
  const { config } = await import('../config');
  config.wxAppId = 'app';
  config.wxSecret = 'secret';
  t.after(() => {
    config.wxAppId = '';
    config.wxSecret = '';
  });

  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname !== 'api.weixin.qq.com') return realFetch(input, init);
    return Response.json(
      url.searchParams.get('js_code') === 'expired' ? { errcode: 40029, errmsg: 'invalid code' } : { openid: 'wx-openid' },
    );
  }) as typeof fetch);

  // 每次登录的 code 都不同，但应当是同一个用户
  const first = await call('', 'POST', '/auth/wechat-login', { code: 'code-1' });
  const second = await call('', 'POST', '/auth/wechat-login', { code: 'code-2' });
  assert.equal(first.data.user.openid, 'wx-openid');
  assert.equal(first.data.user.userId, second.data.user.userId);
  assert.equal((await call('', 'POST', '/auth/wechat-login', { code: 'expired' })).status, 400);
});
