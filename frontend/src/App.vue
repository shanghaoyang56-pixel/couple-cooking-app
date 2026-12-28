<script setup lang="ts">
import { onLaunch } from '@dcloudio/uni-app'
import { useUserStore } from './stores/user'

onLaunch(async (options) => {
  const userStore = useUserStore()
  userStore.rememberInvite(options?.query)
  const state = await userStore.initUser()
  if (state === 'guest') {
    uni.reLaunch({ url: '/pages/login/index' })
  } else if (state === 'offline') {
    uni.showToast({ title: '网络异常，请稍后重试', icon: 'none' })
  } else if (!userStore.isBound()) {
    uni.reLaunch({ url: '/pages/couple/index' })
  }
})
</script>

<style>
/*
 * 全局样式：设计变量 + 各页面共用的 ui-* 类。
 * 页面和组件里不要写死颜色，统一用下面的变量。
 */
page {
  /* 奶黄的底、白色圆角卡片、棕色文字和描边 */
  --bg: #fff9ea;
  --surface: #ffffff;
  --fill: #fff6de;
  --line: #f4ead2;
  --control: #d3bd97;
  --ink: #4a3526;
  --ink-2: #6b5542;
  --ink-3: #806c57;
  /* 明黄：按钮、选中、进度、「我」；上面的文字用 --on-primary，按钮带 --outline 描边 */
  --primary: #ffd95e;
  --primary-soft: #ffefb5;
  --on-primary: #5c3d1c;
  --outline: #8f6032;
  /* 粉红：爱心、「TA」，只用在小面积上 */
  --love: #f76d6d;
  --love-soft: #ffe1e1;
  --on-love: #a63f45;
  --danger: #b3261e;
  /* 图标圆底 */
  --tint-yellow: #fdf0b8;
  --tint-pink: #ffe1e8;
  --tint-blue: #dfe7fb;
  --tint-green: #e0f0dc;
  --tint-orange: #ffdfcf;
  --radius: 24rpx;
  --radius-card: 36rpx;

  background-color: var(--bg);
  color: var(--ink);
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Noto Sans CJK SC', 'Microsoft YaHei', sans-serif;
}

/* #ifdef H5 */
/* 隐藏页面滚动条：它出现和消失时窗口宽度会变，居中的页面会左右跳，底部栏也会对不齐 */
html {
  scrollbar-width: none;
}

html::-webkit-scrollbar {
  display: none;
}

/* 电脑上页面居中显示（宽度见 pages.json 的 maxWidth），两侧用灰色隔开 */
@media (min-width: 451px) {
  body {
    background-color: #f3e8cc;
  }

  /* 下拉刷新条默认和窗口一样宽，会撑出横向滚动条 */
  uni-page-refresh {
    max-width: 450px;
  }
}
/* #endif */

/* 页面容器 */
.ui-page {
  box-sizing: border-box;
  min-height: calc(100vh - var(--window-top) - var(--window-bottom));
  padding: 24rpx 28rpx calc(64rpx + env(safe-area-inset-bottom));
  background-color: var(--bg);
}

/* 底部有固定操作栏的页面 */
.ui-page.with-bar {
  padding-bottom: calc(200rpx + env(safe-area-inset-bottom));
}

/* 文字 */
.ui-h1 {
  display: block;
  font-size: 44rpx;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: 1rpx;
  color: var(--ink);
}

.ui-h2 {
  display: block;
  font-size: 31rpx;
  font-weight: 700;
  line-height: 1.4;
  color: var(--ink);
}

/* 标题前面的黄色小竖条，不需要时加 plain */
.ui-h2::before {
  display: inline-block;
  width: 10rpx;
  height: 30rpx;
  margin-right: 14rpx;
  vertical-align: -4rpx;
  content: '';
  background-color: var(--primary);
  border-radius: 5rpx;
}

.ui-h2.plain::before {
  display: none;
}

.ui-hint {
  display: block;
  font-size: 24rpx;
  line-height: 1.6;
  color: var(--ink-3);
}

/* 白色圆角卡片 */
.ui-card {
  box-sizing: border-box;
  padding: 32rpx 30rpx;
  margin-bottom: 24rpx;
  background-color: var(--surface);
  border-radius: var(--radius-card);
}

.ui-link {
  flex-shrink: 0;
  padding: 8rpx 0 8rpx 16rpx;
  font-size: 26rpx;
  font-weight: 600;
  color: var(--outline);
}

.ui-link.muted {
  font-weight: 400;
  color: var(--ink-3);
}

/* 小标签，例如「加菜」 */
.ui-tag {
  flex-shrink: 0;
  padding: 0 12rpx;
  font-size: 20rpx;
  font-weight: 600;
  line-height: 34rpx;
  color: var(--on-love);
  background-color: var(--love-soft);
  border-radius: 17rpx;
}

.ui-section > .ui-h2 {
  margin-bottom: 20rpx;
}

/* 按钮 */
.ui-btn {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 92rpx;
  margin: 0;
  padding: 0 40rpx;
  font-size: 29rpx;
  font-weight: 600;
  line-height: 1;
  letter-spacing: 1rpx;
  color: var(--ink-2);
  background: var(--surface);
  border: 3rpx solid var(--control);
  border-radius: 48rpx;
}

.ui-btn::after {
  border: none;
}

.ui-btn.primary {
  color: var(--on-primary);
  background: var(--primary);
  border-color: var(--outline);
}

.ui-btn.grow {
  flex: 1;
}

.ui-btn.disabled {
  opacity: 0.5;
}

/* 盖掉原生 button 自带的禁用样式 */
.ui-btn.ui-btn[disabled] {
  color: var(--ink-2);
  background: var(--surface);
  opacity: 0.5;
}

.ui-btn.primary[disabled] {
  color: var(--on-primary);
  background: var(--primary);
}

/* 固定在底部的操作栏 */
.ui-bar {
  position: fixed;
  /* --window-left / right 是电脑上页面居中后两侧的留白，手机和小程序里为 0 */
  left: var(--window-left);
  right: var(--window-right);
  bottom: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 20rpx;
  padding: 20rpx 28rpx calc(20rpx + env(safe-area-inset-bottom));
  background-color: var(--surface);
  border-radius: 36rpx 36rpx 0 0;
  box-shadow: 0 -6rpx 28rpx rgba(143, 96, 50, 0.08);
}

/* 从底部弹出的面板 */
.ui-mask {
  position: fixed;
  top: 0;
  left: var(--window-left);
  right: var(--window-right);
  bottom: 0;
  z-index: 1000;
  display: flex;
  align-items: flex-end;
  background-color: rgba(74, 53, 38, 0.5);
}

.ui-sheet {
  box-sizing: border-box;
  width: 100%;
  padding: 44rpx 40rpx calc(36rpx + env(safe-area-inset-bottom));
  background-color: var(--surface);
  border-radius: 44rpx 44rpx 0 0;
}

.ui-sheet-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 24rpx;
}

.ui-sheet-action {
  padding: 12rpx 0 12rpx 32rpx;
  font-size: 27rpx;
  color: var(--ink-3);
}

/* 输入框 */
.ui-input {
  box-sizing: border-box;
  height: 88rpx;
  padding: 0 24rpx;
  font-size: 28rpx;
  color: var(--ink);
  background-color: var(--fill);
  border-radius: var(--radius);
}

/* 加载中、出错、没有内容 */
.ui-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 28rpx;
  min-height: 60vh;
  font-size: 28rpx;
  color: var(--ink-3);
}
</style>
