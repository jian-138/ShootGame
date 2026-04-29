# ShootGame 开发日志

## 项目概况

- **引擎**: Cocos Creator 3.8.x (TypeScript)
- **平台**: 抖音小游戏 (Douyin Mini-Game)
- **类型**: 2D 横版 Boss 射击游戏
- **核心机制**: 陀螺仪瞄准 + 一笔画连线强化 + 蓄力射击

---

## Round 2: 游戏状态机 + 连线判定 + 枪击阶段 (2026-04-27)

### 变更概述

引入完整的三阶段状态机（PRE_LINK → LINKING → SHOOTING），实现连线失败红色错误提示和射击阶段的陀螺仪瞄准 + 长按蓄力射击。

### 变更文件

#### 1. `assets/Scripts/AutoGameMaster.ts`

**新增功能：**
- **GameState 枚举**: PRE_LINK(0)、LINKING(1)、SHOOTING(2) 三阶段状态机
- **状态管理**: `_enterPreLink()` / `_enterLinking()` / `_enterShooting()` 各自处理进入/退出逻辑
- **连线判定**: `_onPathComplete()` 接收 PathGenerator2D 的 TOUCH_END 回调 → 成功进入 SHOOTING / 失败调用 showError()
- **错误恢复**: `_onPathErrorRecovery()` 在红色闪烁结束后将状态重置回 PRE_LINK
- **枪击阶段**:
  - 陀螺仪控制 CrosshairContent 节点位置（`_applyGyroToCrosshair()`）
  - 长按蓄力：`_isTouching` + `_touchHoldTime` 累积，达到 `holdToShootTime(0.8s)` 执行射击
  - `/` 未命中：重置触摸状态，准星闪烁红色
  - **轮次循环**: 射击完成后延迟 0.5s → `_currentLevel++` → 重新进入 PRE_LINK
- **参数**: `baseDamage(100)`、`shootMaxRadius(50)`、`holdToShootTime(0.8)`、`crosshairMoveRange(100)`

**清理：**
- 删除未使用的 `Vec3`、`Tween`、`AlignMode`、`WeakPointRegion` import

#### 2. `assets/Scripts/UI/PathGenerator2D.ts`

**新增功能：**
- **`errorColor: Color`**: 错误颜色 #FF4D4D，透明度 220
- **`errorDuration: number`**: 错误闪烁持续时间 0.5s
- **`isPathComplete` getter**: 判断玩家是否已完成所有节点的连线
- **`showError()`**: 
  1. 设置 `_isError = true`，禁用交互（`_interactive = false`）
  2. 调用 `_drawAllWithError(true)` 用红色重绘
  3. 通过 `tween().delay(errorDuration).call(...)` 延迟恢复
  4. 恢复时调用 `resetPlayerPath()` + `_onErrorRecovery` 回调
- **`setOnErrorRecovery(callback)`**: 错误恢复通知接口
- **`_drawAllWithError(showError: boolean)`**: 以错误颜色重绘玩家路径和节点装饰
- **`_onTouchEnd()`**: TOUCH_END 时自动检测 `isPathComplete` → 触发成功回调

#### 3. `assets/Scripts/Boss/AlignmentSystem2D.ts`

**新增功能：**
- **`shootMaxRadius: number`**: 射击最大有效半径 (50px)
- **`baseDamage: number`**: 基础伤害值 (100)
- **`_centerPos: Vec2`**: 目标框中心位置追踪
- **`get centerPos()`**: 返回目标框中心（只读 Vec2）
- **`get centerWorldPos()`**: 返回 Vec3 格式的世界坐标
- **`get targetRadius()`**: 返回目标框半径（targetSize * 0.5）
- **`getDistanceFromCenter(crosshairWorldPos)`**: 
  - 计算 Crosshair 世界坐标与 TargetFrame 中心距离
  - 用于距离判定
- **`calculateDamage(distance)`**:
  - 公式：`Damage = BaseDamage × (1 - d / MaxRadius)`
  - d >= MaxRadius → 0 伤害
  - d <= 0 → 全额伤害
  - 线性衰减
- **`resetTarget()`**: 随机重置弱点区域，自动重绘
- **`markHit()`**: 触发命中闪烁效果（闪白 + 放射线，0.3s）

### `tsconfig.json`

- 添加 `"lib": ["ES2016", "DOM"]` 启用现代 JS API（如 `Array.includes()`）

### 技术决策

- **触摸路由策略**: PathGenerator2D 处理 LINKING 阶段触摸；AutoGameMaster 在 Canvas 层注册全局 TOUCH_START/END 处理状态切换和 SHOOTING 阶段
- **Crosshair 层级**: Crosshair（Widget 撑满全屏）→ CrosshairContent（自由移动，挂载 CrosshairUI）
- **错误恢复**: showError() 通过 tween + delay + call 实现非阻塞延迟，避免阻塞主线程
- **路径不吞没事件**: `_onTouchStart/Move` 中**不调用** `e.propagationStopped = true`，确保事件传递

### 状态流转

```
PRE_LINK ──(触摸开始)──→ LINKING ──(TOUCH_END 判定)──→ SHOOTING
   ↑                         │                              │
   │              失败: showError() 0.5s                射击完成
   └─────────────────────────┴──────────────────────────────┘
```

### 待实现

- [ ] 命中音效播放
- [ ] 屏幕震动效果
- [ ] 陀螺仪校准界面
- [ ] Boss 血条 UI

---

## Round 1: 手机适配与触摸修复 (Previous Session)

### 变更概述

解决手机端屏幕适配问题和触摸交互失效问题，将所有 3D 遗留代码重构为纯 2D 实现。

### 核心问题

1. **硬编码尺寸**: `designWidth/Height` 固定 640/360，导致非标准屏幕比例显示异常
2. **节点不撑满**: 子节点无 Widget 组件，窗口大小变化时不自动适配
3. **触摸坐标错误**: 使用 `getLocation()` 原始屏幕坐标 → 未转换到节点空间 → 离线判定失效

### 解决方案

- `view.getVisibleSize()` 动态获取实际屏幕尺寸
- 自动为所有子节点挂载 Widget（四边对齐 + ON_WINDOW_RESIZE）
- 触摸坐标转换：`e.getLocation()` → `Camera.screenToWorld()` → `UITransform.convertToNodeSpaceAR()`
- 监听 `canvas-resize` 事件动态刷新

### 文件影响

- `AutoGameMaster.ts`: 全量重写为 4 层节点自动构建（Background / TargetFrame / PathGraphics / Crosshair）
- `PathGenerator2D.ts`: 新增 `_touchToLocal()` + `_getUICamera()` 精确坐标转换
- `AlignmentSystem2D.ts`: fallback 尺寸使用 `view.getVisibleSize()` 而非硬编码
