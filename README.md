# 🎯 ShootGame — 陀螺仪连线射击

基于 **Cocos Creator 3.8** (TypeScript) 开发的 **2D 横版 Boss 射击** 抖音小游戏。

## 🎮 玩法特色

- **三阶段状态机**：PRE_LINK（等待连线）→ LINKING（连线中）→ SHOOTING（射击阶段）
- **一笔画连线强化**：在 Boss 弱点区域之间绘制路径，成功即可进入射击阶段
- **陀螺仪瞄准**：手机端通过陀螺仪控制准星，精准瞄准 Boss 弱点
- **蓄力射击**：长按蓄力，松手释放，伤害随距离衰减（线性公式）
- **轮次循环**：每轮射击完成后自动进入下一轮，难度递增

## 🛠️ 技术栈

| 技术 | 说明 |
|------|------|
| Cocos Creator 3.8+ | 游戏引擎 |
| TypeScript | 开发语言 |
| 纯 2D 渲染 | Graphics 组件绘制 UI |
| 抖音小游戏 | 目标平台 |

## 📁 项目结构

```
ShootGame/
├── assets/
│   └── Scripts/
│       ├── AutoGameMaster.ts              # 主控制器（状态机、触摸路由）
│       ├── Boss/
│       │   ├── AlignmentSystem2D.ts       # Boss 弱点判定与伤害计算
│       │   └── BossBackground2D.ts        # Boss 背景
│       └── UI/
│           └── PathGenerator2D.ts         # 连线路径绘制与判定
├── docs/
│   └── DEV_LOG.md                        # 开发日志
├── package.json
└── tsconfig.json
```

## 🔄 核心状态流转

```
PRE_LINK ──(触摸开始)──→ LINKING ──(TOUCH_END 判定)──→ SHOOTING
   ↑                         │                              │
   │              失败: showError() 0.5s                 射击完成
   └─────────────────────────┴──────────────────────────────┘
```

## 🚀 开始开发

```bash
# 使用 Cocos Creator 3.8 打开 ShootGame 目录即可
# 或通过 Dashboard 导入项目
```

## 📌 待实现功能

- [ ] 命中音效播放
- [ ] 屏幕震动效果
- [ ] 陀螺仪校准界面
- [ ] Boss 血条 UI
