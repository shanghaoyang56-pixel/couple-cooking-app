# 情侣做饭点餐小程序 - Claude Code 项目指令

## 项目概述

情侣专属做饭协作小程序。两位伴侣在同一个空间中，一人点餐、一人做饭（或一起做）。流程和餐馆点餐一样，点菜的人是顾客，做饭的人是后厨：下单 → 接单 → 备菜 → 做菜 → 开饭，开饭之前随时能加菜。下单时只问「这顿谁下厨」：TA来做、我来做、一起做，另有不常用的「只有我自己吃」。

## 技术栈

- **前端**: uni-app (Vue 3 + Composition API + TypeScript)
- **后端**: Node.js + Express + TypeScript
- **数据库**: SQLite (better-sqlite3，轻量本地开发) / 可迁移至 PostgreSQL
- **构建工具**: Vite（uni-app 内置）

## 项目结构

```
├── frontend/          # uni-app 小程序前端
│   ├── src/
│   │   ├── pages/     # 页面
│   │   ├── components/# 组件
│   │   ├── api/       # API 请求封装
│   │   ├── stores/    # Pinia 状态管理
│   │   ├── utils/     # 工具函数
│   │   └── static/    # 静态资源
│   └── ...
├── backend/           # 后端服务
│   ├── src/
│   │   ├── routes/    # 路由
│   │   ├── controllers/ # 控制器
│   │   ├── models/    # 数据模型
│   │   ├── middleware/ # 中间件
│   │   └── utils/     # 工具函数
│   └── ...
├── deploy/            # 服务器部署：Docker Compose、HTTPS、备份恢复，见 deploy/README.md
├── scripts/ralph/     # Ralph 自动编排脚本
└── skills/            # PRD 技能文件
```

## 质量检查命令

### 前端 (frontend/)
```bash
npm run typecheck    # TypeScript 类型检查
npm run lint         # ESLint 检查
npm run build        # 构建验证（微信小程序，等同 build:mp-weixin）
npm run build:h5     # H5 构建
```

### 后端 (backend/)
```bash
npm run typecheck    # TypeScript 类型检查
npm run lint         # ESLint 检查
npm test             # 运行接口测试（使用临时数据库，不影响本地数据）
npm run build        # 编译到 dist/，并复制迁移 SQL
```

## 环境变量

后端（开发时均可不设；`NODE_ENV=production` 时标 * 的缺失会拒绝启动）：

| 变量 | 说明 |
| --- | --- |
| `JWT_SECRET` * | 令牌签名密钥 |
| `WX_APPID` * / `WX_SECRET` * | 微信小程序凭证。未设置时为开发模式，登录 code 直接当作 openid |
| `DB_PATH` | SQLite 文件路径，默认 `backend/data/app.db` |
| `UPLOAD_DIR` | 上传图片的目录，默认在数据库文件旁的 `uploads/`，部署和备份时要一起保留 |
| `PORT` | 监听端口，默认 3000 |

前端：`VITE_API_BASE_URL`，见 `frontend/.env.example`。

新增后端环境变量时，要同时加到 `deploy/docker-compose.yml` 和 `deploy/.env.example`。

## 代码规范

- 使用 TypeScript，禁止 `any` 类型（除非有充分注释说明）
- Vue 组件使用 `<script setup lang="ts">` 语法
- API 请求统一通过 `api/` 目录封装，不直接在组件中调用 `uni.request`
- 状态管理使用 Pinia
- 后端遵循 RESTful API 设计
- 提交信息格式: `feat: [Story ID] - [描述]`

## 微信小程序注意事项

- rpx 是小程序专有单位，设计稿以 750rpx 为基准宽度
- 小程序不支持 DOM 操作，不能使用 document/window 对象
- 网络请求必须使用 `uni.request`，且需要配置合法域名
- 页面路由使用 `uni.navigateTo` / `uni.switchTab` 等 API
- 图片使用 `<image>` 标签而非 `<img>`
- 列表渲染使用 `v-for`，必须绑定 `:key`
- 小程序包大小限制：主包 2MB，总包 20MB

## Ralph 自动编排

本项目使用 Ralph 进行自动化开发。工作流程：

1. 编写 `prd.json` 定义用户故事（参考 `prd.json.example`）
2. 运行 `./scripts/ralph/ralph.sh --tool claude` 启动自动循环
3. Ralph 会逐个完成用户故事并提交代码
4. 进度记录在 `progress.txt` 中

## Codebase Patterns

（Ralph 迭代过程中会自动积累模式记录到这里）

- 后端控制器用 `throw new HttpError(status, message)` 返回业务错误，由全局 `errorHandler` 统一格式化；成功用 `sendData`
- 微信 `wx.request` 不支持 PATCH：更新类接口需要同时注册 PUT，前端统一用 PUT
- `orders.role_mode` 以订单创建者的视角存储，前端展示必须经过 `utils/role.ts` 换算成当前用户视角，分工的文案也都集中在这里，选择用 `CookPicker.vue`
- 只有交给另一半做时才需要接单（`pending_confirm`）；下单的人自己做或一起做，下单后直接进入 `waiting_shopping`。等接单时换人做，对方同意就不用再接单
- 服务端时间是 UTC 的 `YYYY-MM-DD HH:MM:SS`，iOS 无法直接解析，前端统一用 `utils/time.ts`
- 组件自定义事件不要命名为 `tap`，小程序中会与原生 tap 重复触发
- 默认菜品在创建情侣空间时写入，见 `backend/src/data/defaultDishes.ts`；照片在 `backend/assets/dishes/`，由 `/photos` 提供。增加默认菜品后，要在 `migrate.ts` 的 `DATA_MIGRATIONS` 末尾再加一条补齐任务，已有的空间才会有
- 删除菜品只标记 `dishes.archived = 1`（历史订单会引用），查询可选菜品时要带 `archived = 0`
- 图片先传到 `POST /api/uploads`，数据库只存返回的相对路径；前端显示时用 `resolveImageUrl` 拼上服务器地址
- 不再使用的图片由 `deleteUnusedImages` 每天清理；新增存放图片地址的字段时，必须同时加到它的查询里，否则图片会被误删
- 需要及时看到另一半操作的页面用 `utils/polling.ts` 的 `usePolling` 定时刷新，只在页面可见时请求
- 购物清单由菜品食材合并生成，用量是自由文本，合并规则见 `backend/src/utils/ingredients.ts`
- 布局参考外卖点餐（左分类、右菜品、底部购物车），视觉参考情侣应用「心动日常」的温暖可爱：奶黄底、白色圆角卡片、棕色文字和描边、明黄按钮。粉红（`--love`）只用在爱心、小标签和「TA」上，不要大面积用；不用黑底和大面积渐变。不要照搬它的插画和人物。设计变量和共用的 `ui-*` 类在 `frontend/src/App.vue`，页面里不要写死颜色
- 网页版在电脑上居中显示，最宽 450px（`pages.json` 的 `maxWidth`）；固定定位的元素左右要用 `var(--window-left)` / `var(--window-right)`，不要写 0；网页版隐藏了页面滚动条，否则它出现时底部栏会和页面错开（测试时浏览器要加 `ignoreDefaultArgs: ['--hide-scrollbars']` 才看得到）
- 已选未下单的菜存在 `stores/cart.ts`（仅本机），正在进行的这一餐存在 `stores/meal.ts`。一顿只有一单，没有「选了没提交」的状态；有正在进行的一餐时，菜单上的「+」一直可用，购物车变成「加菜」
- 加菜和去掉菜只增量修改，不重建买菜清单和步骤（`backend/src/models/orderItems.ts`）：买好的、做完的、手动添加的都保留。接单之前谁都能退菜，接单之后只有做饭的人能去掉。每次变化记在 `order_events`，前端用 `utils/menuChanges.ts` 提示另一半
- 菜品图统一用 `utils/dish.ts` 的 `dishImage`，没有照片时用占位图。默认照片都裁成特写并统一过曝光和色调，新增时要保持一致；来源和许可见 `frontend/THIRD_PARTY.md`，换照片时要同步改 `PHOTO_CREDITS`
- 图标统一用 Phosphor 的双色图标，改成棕色描边（`#6b4522`）加黄色填充（`#ffd45c`），放在淡彩圆底上时用 `IconBubble.vue`；不用 emoji、3D 图标和拼贴插画
- 首页只放点菜和当前这一餐，保持清爽；两个人的头像、名字、在一起的天数、绑定和个人资料都放在「我的」页
- 组件样式的状态类要写成 `.status-step.current .step-line` 这种带组件根类的形式，只写 `.current` 会被外层页面的同名类影响
- 订单状态文案和买菜 / 做饭进度统一由 `utils/order.ts` 计算；tabBar 图标是 81x81 的 PNG，未选中用线条、选中用双色，改颜色时要和 `pages.json` 一起改
- 买菜清单和做饭步骤用 `assignee_user_id` 记录负责的人（NULL 为没人认领），`assigned_by_user_id` 记录是谁分的；自己负责的和自己派出去的可以改，对方自己认领的不能改。分工不限制另一半勾选。前端统一用 `ClaimTag.vue` 和 `AssignRest.vue`
- 微信转发统一用 `ShareButton.vue`，所在页面要写 `onShareAppMessage`，卡片内容在 `utils/share.ts`；网页版改为复制链接。邀请卡片带 `?invite=邀请码`，由 `userStore.rememberInvite` 记下，登录后仍然有效
- 「想吃」存在 `dish_wishes`，两个人各自标记，这道菜吃过后自动清掉；首页推荐的先后顺序和搭配见 `utils/suggest.ts`，每天换一批
- 吃饭日记存在 `order_reviews`，每餐每人一条，完成后才能写；日记配图和统计见 `utils/diary.ts`
- 显示称呼用 `userStore.myName` / `partnerName`，没改过默认昵称时是「我」「TA」，不要直接显示 `nickname`
