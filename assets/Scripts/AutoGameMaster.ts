/**
 * AutoGameMaster - 全自动 2D 游戏主控脚本（方案 B 零配置架构）
 * 
 * 职责：
 * 1. 自动构建节点：GameLayer（inactive）→ 游戏节点 → UIMainMenu（active）
 * 2. 自动挂载组件：Sprite / Graphics + 业务脚本
 * 3. @property(SpriteFrame) 接口：编辑器里拖入 Boss 背景贴图（boss1.png）
 * 4. 集成陀螺仪监听：SHOOTING 阶段控制 Crosshair 位置；PRE_LINK/LINKING 阶段控制 BossBackground 视差
 * 5. 状态机管理：PRE_LINK → LINKING → SHOOTING
 * 6. 连线判定逻辑：TOUCH_END 时检查路径覆盖，成功进入 SHOOTING，失败显示红色错误
 * 7. 枪击阶段：陀螺仪调控准星 + 长按射击判定 + 伤害计算
 * 
 * 层级结构（方案 B）：
 *   Canvas (root)
 *     ├─ GameLayer        (siblingIdx=0, 初始 inactive，包裹所有游戏节点)
 *     │  ├─ BossBackground   (siblingIdx=0, Sprite + boss1.png)
 *     │  ├─ TargetFrame      (siblingIdx=1, Graphics + AlignmentSystem2D)
 *     │  ├─ PathGraphics     (siblingIdx=2, Graphics + PathGenerator2D)
 *     │  └─ Crosshair        (siblingIdx=3, Widget 撑满全屏)
 *     │     └─ CrosshairContent (自由移动，挂载 CrosshairUI)
 *     └─ UIMainMenu      (siblingIdx=1, 初始 active，Widget 撑满全屏，Graphics + MainMenuManager)
 * 
 * 启动流程：
 *   1. onLoad → 构建节点 + 挂载组件（不初始化状态机）
 *   2. MainMenuManager._startGame() → 动画 → 激活 GameLayer → AutoGameMaster.startGame()
 *   3. startGame() → _initState() → enableGyroScope() → _gameStarted = true
 * 
 * 游戏状态机：
 *   PRE_LINK  ──(触摸开始 并 生成路径)──→  LINKING  ──(TOUCH_END 判定)──→  SHOOTING
 *      ↑                                      │                              │
 *      │                            失败: showError() 0.5s                射击完成
 *      └──────────────────────────────────────┴──────────────────────────────┘
 * 
 * 手机适配：
 * - 使用 view.getVisibleSize() 动态获取实际屏幕尺寸
 * - 自动为所有子节点添加 Widget 组件（四边对齐 + ON_WINDOW_RESIZE）
 * - 触摸事件使用 TOUCH_START/MOVE/END
 */

import {
    _decorator, Component, Node, Vec2, Size, EventTouch,
    Sprite, SpriteFrame, Graphics, UITransform, view, Widget,
} from 'cc';
import { AlignmentSystem2D } from './Boss/AlignmentSystem2D';
import { PathGenerator2D, LinkResult } from './UI/PathGenerator2D';
import { CrosshairUI } from './Style/CrosshairUI';
import { MainMenuManager } from './UI/MainMenuManager';

const { ccclass, property } = _decorator;

// ─── 节点名称常量 ──────────────────────────────────────────

const N_GAME_LAYER     = 'GameLayer';
const N_UI_MAIN_MENU   = 'UIMainMenu';
const N_BG             = 'BossBackground';
const N_TARGET         = 'TargetFrame';
const N_PATH           = 'PathGraphics';
const N_CROSSHAIR      = 'Crosshair';
const N_CROSSHAIR_CTNT = 'CrosshairContent';

// ─── 游戏状态枚举 ──────────────────────────────────────────

/**
 * 游戏阶段状态
 * PRE_LINK  : 准备连线阶段（路径已生成但未开始触摸）
 * LINKING   : 连线进行中（玩家正在触摸连线）
 * SHOOTING  : 枪击阶段（陀螺仪瞄准 + 长按射击）
 */
export enum GameState {
    PRE_LINK  = 0,
    LINKING   = 1,
    SHOOTING  = 2,
}

@ccclass('AutoGameMaster')
export class AutoGameMaster extends Component {

    // ═══════════════════════════════════════════════════════
    //  编辑器属性
    // ═══════════════════════════════════════════════════════

    @property({ type: SpriteFrame, tooltip: 'Boss 背景贴图 boss1.png（编辑器拖入）' })
    public bossBgSpriteFrame: SpriteFrame | null = null;

    // ─── 陀螺仪参数 ───────────────────────────────────────

    @property({ tooltip: '陀螺仪灵敏度', min: 0.1, max: 5.0 })
    public gyroSensitivity: number = 1.5;

    @property({ tooltip: '平滑系数 (0=无平滑, 越大越平滑)', min: 0, max: 0.95, step: 0.05 })
    public gyroSmoothing: number = 0.3;

    // ─── 视差参数 ─────────────────────────────────────────

    @property({ tooltip: '背景视差最大偏移 (px)', min: 0 })
    public parallaxMaxOffset: number = 40;

    @property({ tooltip: '视差 Lerp 速度', min: 0.01, max: 0.5, step: 0.01 })
    public parallaxLerp: number = 0.15;

    // ─── 射击参数 ─────────────────────────────────────────

    @property({ tooltip: '基础伤害值', min: 1 })
    public baseDamage: number = 100;

    @property({ tooltip: '射击最大有效半径 (px)', min: 10, max: 200 })
    public shootMaxRadius: number = 50;

    @property({ tooltip: '长按蓄力时间 (秒) 达到此时间判定射击', min: 0.2, max: 2.0 })
    public holdToShootTime: number = 0.8;

    @property({ tooltip: '准星陀螺仪最大偏移范围 (px)', min: 20, max: 300 })
    public crosshairMoveRange: number = 100;

    // ═══════════════════════════════════════════════════════
    //  游戏状态
    // ═══════════════════════════════════════════════════════

    /** 游戏是否已启动（startGame 后被设为 true），用于守卫触摸事件 */
    private _gameStarted: boolean = false;

    private _gameState: GameState = GameState.PRE_LINK;

    /** 当前关卡/轮次 */
    private _currentLevel: number = 1;

    // ═══════════════════════════════════════════════════════
    //  动态屏幕尺寸
    // ═══════════════════════════════════════════════════════

    private _visibleSize: Size = new Size(1280, 720);

    // ═══════════════════════════════════════════════════════
    //  子节点引用
    // ═══════════════════════════════════════════════════════

    private _gameLayerNode: Node | null = null;
    private _bossBgNode: Node | null = null;
    private _targetNode: Node | null = null;
    private _pathNode: Node | null = null;
    private _crosshairNode: Node | null = null;
    private _crosshairContentNode: Node | null = null;
    private _mainMenuNode: Node | null = null;

    // ═══════════════════════════════════════════════════════
    //  子系统引用
    // ═══════════════════════════════════════════════════════

    private _alignmentSystem: AlignmentSystem2D | null = null;
    private _pathGenerator: PathGenerator2D | null = null;
    private _crosshairUI: CrosshairUI | null = null;
    private _mainMenuManager: MainMenuManager | null = null;

    // ═══════════════════════════════════════════════════════
    //  陀螺仪内部状态
    // ═══════════════════════════════════════════════════════

    private _gyroAvailable: boolean = false;
    /** 陀螺仪是否已启动（防止重复注册监听） */
    private _gyroStarted: boolean = false;
    private _rawGamma: number = 0;
    private _rawBeta: number = 0;
    private _hasNewGyro: boolean = false;
    private _targetTilt: Vec2 = new Vec2();
    private _smoothedTilt: Vec2 = new Vec2();
    private _ttCallback: ((res: any) => void) | null = null;
    private _browserHandler: ((e: DeviceOrientationEvent) => void) | null = null;

    // ═══════════════════════════════════════════════════════
    //  视差偏移（PRE_LINK/LINKING 阶段背景移动用）
    // ═══════════════════════════════════════════════════════

    private _bgOffset: Vec2 = new Vec2();
    private _bgTarget: Vec2 = new Vec2();

    // ═══════════════════════════════════════════════════════
    //  触摸状态（用于长按射击判定）
    // ═══════════════════════════════════════════════════════

    private _isTouching: boolean = false;
    private _touchHoldTime: number = 0;
    private _touchStartWorldPos: Vec2 = new Vec2();

    // ═══════════════════════════════════════════════════════
    //  预分配 Vec2 用于坐标转换
    // ═══════════════════════════════════════════════════════

    private static _tmpVec2: Vec2 = new Vec2();

    // ═══════════════════════════════════════════════════════
    //  生命周期
    // ═══════════════════════════════════════════════════════

    onLoad(): void {
        this._refreshVisibleSize();
        this._buildNodes();
        this._mountComponents();
        this._initGyro();

        // 状态机初始化延迟到 startGame() 调用（由 MainMenuManager 按钮触发）
        // 触摸事件已在 _mountCrosshair() 中注册，但被 _gameStarted 守卫禁止处理
        // 监听窗口大小变化，动态刷新节点尺寸
        view.on('canvas-resize', this._onCanvasResize, this);
    }

    update(dt: number): void {
        // 游戏启动前不处理任何逻辑
        if (!this._gameStarted) return;

        this._processGyro();

        switch (this._gameState) {
            case GameState.PRE_LINK:
            case GameState.LINKING:
                this._applyParallax();
                break;

            case GameState.SHOOTING:
                this._applyGyroToCrosshair();
                this._updateShooting(dt);
                break;
        }
    }

    onDestroy(): void {
        this._stopGyro();
        view.off('canvas-resize', this._onCanvasResize, this);
    }

    // ═══════════════════════════════════════════════════════
    //  游戏状态管理
    // ═══════════════════════════════════════════════════════

    /** 获取当前游戏状态 */
    public get gameState(): GameState {
        return this._gameState;
    }

    /** 设置游戏状态 */
    public setGameState(state: GameState): void {
        this._gameState = state;
    }

    /** 初始状态：PRE_LINK，生成路径 */
    private _initState(): void {
        this._gameState = GameState.PRE_LINK;
        this._currentLevel = 1;
        this._enterPreLink();
    }

    /** 进入 PRE_LINK 阶段 */
    private _enterPreLink(): void {
        this._gameState = GameState.PRE_LINK;

        // 生成路径
        if (this._pathGenerator) {
            this._pathGenerator.generateLevel(this._currentLevel);
        }

        // 重置 Crosshair 位置到中心
        if (this._crosshairContentNode) {
            this._crosshairContentNode.setPosition(0, 0, 0);
        }

        // 重置准星 UI
        if (this._crosshairUI) {
            this._crosshairUI.show();
        }
    }

    /** 进入 LINKING 阶段（触摸事件由 PathGenerator2D 处理） */
    private _enterLinking(): void {
        this._gameState = GameState.LINKING;
    }

    /** 进入 SHOOTING 阶段（陀螺仪 + 长按射击） */
    private _enterShooting(): void {
        this._gameState = GameState.SHOOTING;

        // 清除网格路径绘制
        if (this._pathGenerator) {
            this._pathGenerator.clearAll();
        }

        // 重置 TargetFrame 到新的随机位置
        if (this._alignmentSystem) {
            this._alignmentSystem.resetTarget();
        }

        // 重置触摸状态
        this._isTouching = false;
        this._touchHoldTime = 0;

        // 重置 Crosshair 位置
        if (this._crosshairContentNode) {
            this._crosshairContentNode.setPosition(0, 0, 0);
        }
    }

    // ═══════════════════════════════════════════════════════
    //  连线判定逻辑
    // ═══════════════════════════════════════════════════════

    /**
     * 当 TOUCH_END 发生时的全局判定
     * 在 SHOOTING 阶段由 AutoGameMaster 自身触摸事件触发，
     * 在 LINKING 阶段由 PathGenerator2D 回调触发
     */
    private _onPathComplete(result: LinkResult): void {
        if (result === LinkResult.Success) {
            // 连线成功 → 进入 SHOOTING
            this._enterShooting();
        } else {
            // 连线失败 → 显示错误
            this._onPathFailed();
        }
    }

    /** 连线失败处理 */
    private _onPathFailed(): void {
        if (this._pathGenerator) {
            this._pathGenerator.showError();
        }
    }

    /** 连线失败后恢复（错误动画结束后回调） */
    private _onPathErrorRecovery(): void {
        // 回到 PRE_LINK，重新生成路径
        this._enterPreLink();
    }

    // ═══════════════════════════════════════════════════════
    //  射击判定（SHOOTING 阶段）
    // ═══════════════════════════════════════════════════════

    /** 每帧更新射击状态 */
    private _updateShooting(dt: number): void {
        if (!this._isTouching) return;

        this._touchHoldTime += dt;

        if (this._touchHoldTime >= this.holdToShootTime) {
            this._performShoot();
            this._isTouching = false;
            this._touchHoldTime = 0;
        }
    }

    /** 执行射击判定 */
    private _performShoot(): void {
        if (!this._alignmentSystem || !this._crosshairContentNode) return;

        // 获取 Crosshair 的世界坐标
        const crosshairPos = this._crosshairContentNode.getPosition();
        const crosshairWorld = AutoGameMaster._tmpVec2;
        crosshairWorld.set(crosshairPos.x, crosshairPos.y);

        // 计算距离
        const distance = this._alignmentSystem.getDistanceFromCenter(crosshairWorld);

        if (distance < this.shootMaxRadius) {
            // 命中！
            const damage = this._alignmentSystem.calculateDamage(distance);

            // 触发命中特效
            this._alignmentSystem.markHit();
            if (this._crosshairUI) {
                this._crosshairUI.playHitAnimation(distance < this.shootMaxRadius * 0.3);
            }

            console.log(`[AutoGameMaster] HIT! Damage: ${damage.toFixed(1)}, Distance: ${distance.toFixed(1)}`);

            // 射击完成后进入下一轮
            this._scheduleNextRound();
        } else {
            // 未命中
            this._isTouching = false;
            this._touchHoldTime = 0;

            if (this._crosshairUI) {
                this._crosshairUI.playHitAnimation(false);
            }
            console.log(`[AutoGameMaster] MISS! Distance: ${distance.toFixed(1)}, required < ${this.shootMaxRadius}`);
        }
    }

    /** 安排下一轮 */
    private _scheduleNextRound(): void {
        this.scheduleOnce(() => {
            this._currentLevel++;
            this._enterPreLink();
        }, 0.5);
    }

    // ═══════════════════════════════════════════════════════
    //  触摸事件处理（统一入口）
    // ═══════════════════════════════════════════════════════

    private _onTouchStart(e: EventTouch): void {
        // startGame() 调用前禁止触摸交互（主菜单期间）
        if (!this._gameStarted) return;

        switch (this._gameState) {
            case GameState.PRE_LINK:
                this._enterLinking();
                break;

            case GameState.SHOOTING:
                this._isTouching = true;
                this._touchHoldTime = 0;
                break;

            case GameState.LINKING:
                break;
        }
    }

    private _onTouchEnd(e: EventTouch): void {
        if (!this._gameStarted) return;

        switch (this._gameState) {
            case GameState.LINKING:
                break;

            case GameState.SHOOTING:
                if (this._isTouching) {
                    this._isTouching = false;
                    if (this._touchHoldTime >= this.holdToShootTime) {
                        this._performShoot();
                    }
                    this._touchHoldTime = 0;
                }
                break;
        }
    }

    // ═══════════════════════════════════════════════════════
    //  动态屏幕尺寸
    // ═══════════════════════════════════════════════════════

    private _refreshVisibleSize(): void {
        const vs = view.getVisibleSize();
        if (vs.width > 0 && vs.height > 0) {
            this._visibleSize.set(vs);
        }
    }

    private _onCanvasResize(): void {
        this._refreshVisibleSize();
        this._updateAllNodeSizes();
    }

    private _updateAllNodeSizes(): void {
        const w = this._visibleSize.width;
        const h = this._visibleSize.height;
        // 同时更新 GameLayer 及其子节点
        const nodes = [this._gameLayerNode, this._bossBgNode, this._targetNode, this._pathNode, this._crosshairNode];
        for (const node of nodes) {
            if (node) {
                this._setupTransform(node, w, h);
            }
        }
    }

    // ═══════════════════════════════════════════════════════
    //  1. 自动构建节点（方案 B）
    // ═══════════════════════════════════════════════════════

    private _buildNodes(): void {
        const w = this._visibleSize.width;
        const h = this._visibleSize.height;

        // ── GameLayer（包裹所有游戏节点，初始 inactive） ──
        this._gameLayerNode = this._ensureChild(N_GAME_LAYER, 0);
        this._gameLayerNode.active = false;
        this._setupTransform(this._gameLayerNode, w, h);

        // 所有游戏子节点创建到 GameLayer 下
        this._bossBgNode = this._createGameSubNode(N_BG, 0, w, h);
        this._targetNode = this._createGameSubNode(N_TARGET, 1, w, h);
        this._pathNode = this._createGameSubNode(N_PATH, 2, w, h);

        // Crosshair 保留 Widget 撑满全屏 + 居中对齐（用于陀螺仪偏移控制）
        this._crosshairNode = this._createGameSubNode(N_CROSSHAIR, 3, w, h);
        const cw = this._crosshairNode.getComponent(Widget);
        if (cw) {
            cw.isAlignHorizontalCenter = true;
            cw.isAlignVerticalCenter = true;
            cw.horizontalCenter = 0;
            cw.verticalCenter = 0;
        }

        // CrosshairContent 子节点：自由移动，无 Widget
        this._crosshairContentNode = new Node(N_CROSSHAIR_CTNT);
        this._crosshairNode.addChild(this._crosshairContentNode);
        const ctUt = this._crosshairContentNode.addComponent(UITransform);
        ctUt.setContentSize(1, 1);

        // ── UIMainMenu（直接作为 Canvas 子节点，初始 active） ──
        this._mainMenuNode = this._ensureChild(N_UI_MAIN_MENU, 1);
        this._mainMenuNode.active = true;
        this._setupTransform(this._mainMenuNode, w, h);
    }

    /**
     * 确保 this.node 下存在指定名称的子节点（用于 Canvas 的直接子节点）
     */
    private _ensureChild(name: string, siblingIdx: number): Node {
        let child = this.node.getChildByName(name);
        if (!child) {
            child = new Node(name);
            this.node.addChild(child);
        }
        if (!child.getComponent(UITransform)) {
            child.addComponent(UITransform);
        }
        child.setSiblingIndex(siblingIdx);
        this._addWidget(child);
        return child;
    }

    /**
     * 在 GameLayer 下创建游戏子节点
     */
    private _createGameSubNode(name: string, siblingIdx: number, w: number, h: number): Node {
        const parent = this._gameLayerNode!;
        let child = parent.getChildByName(name);
        if (!child) {
            child = new Node(name);
            parent.addChild(child);
        }
        if (!child.getComponent(UITransform)) {
            child.addComponent(UITransform);
        }
        child.setSiblingIndex(siblingIdx);
        this._addWidget(child);
        this._setupTransform(child, w, h);
        return child;
    }

    private _addWidget(node: Node): void {
        let widget = node.getComponent(Widget);
        if (!widget) {
            widget = node.addComponent(Widget);
        }
        widget.isAlignTop = true;
        widget.isAlignBottom = true;
        widget.isAlignLeft = true;
        widget.isAlignRight = true;
        widget.top = 0;
        widget.bottom = 0;
        widget.left = 0;
        widget.right = 0;
        widget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
    }

    private _setupTransform(node: Node, w: number, h: number): void {
        const ut = node.getComponent(UITransform);
        if (ut) {
            ut.setContentSize(w, h);
        }
    }

    // ═══════════════════════════════════════════════════════
    //  2. 自动挂载组件
    // ═══════════════════════════════════════════════════════

    private _mountComponents(): void {
        this._mountBossBg();
        this._mountTargetFrame();
        this._mountPathGraphics();
        this._mountCrosshair();
        this._mountMainMenu();
    }

    private _mountBossBg(): void {
        if (!this._bossBgNode) return;
        if (!this._bossBgNode.getComponent(Sprite)) {
            this._bossBgNode.addComponent(Sprite);
        }
        const sp = this._bossBgNode.getComponent(Sprite)!;
        if (this.bossBgSpriteFrame) {
            sp.spriteFrame = this.bossBgSpriteFrame;
        }
    }

    private _mountTargetFrame(): void {
        if (!this._targetNode) return;
        if (!this._targetNode.getComponent(Graphics)) {
            this._targetNode.addComponent(Graphics);
        }
        this._alignmentSystem = this._targetNode.getComponent(AlignmentSystem2D)
            || this._targetNode.addComponent(AlignmentSystem2D);
    }

    private _mountPathGraphics(): void {
        if (!this._pathNode) return;
        if (!this._pathNode.getComponent(Graphics)) {
            this._pathNode.addComponent(Graphics);
        }
        this._pathGenerator = this._pathNode.getComponent(PathGenerator2D)
            || this._pathNode.addComponent(PathGenerator2D);

        this._pathGenerator.setOnComplete((result: LinkResult) => {
            this._onPathComplete(result);
        });

        this._pathGenerator.setOnErrorRecovery(() => {
            this._onPathErrorRecovery();
        });
    }

    private _mountMainMenu(): void {
        if (!this._mainMenuNode) return;
        this._mainMenuManager = this._mainMenuNode.getComponent(MainMenuManager)
            || this._mainMenuNode.addComponent(MainMenuManager);
    }

    private _mountCrosshair(): void {
        if (!this._crosshairContentNode) return;

        if (!this._crosshairContentNode.getComponent(Graphics)) {
            this._crosshairContentNode.addComponent(Graphics);
        }

        this._crosshairUI = this._crosshairContentNode.getComponent(CrosshairUI)
            || this._crosshairContentNode.addComponent(CrosshairUI);

        // 注册全局触摸事件，由 _gameStarted 守卫防止主菜单期间误触
        this.node.on(Node.EventType.TOUCH_START, this._onTouchStart, this);
        this.node.on(Node.EventType.TOUCH_END, this._onTouchEnd, this);
        this.node.on(Node.EventType.TOUCH_CANCEL, this._onTouchEnd, this);
    }

    // ═══════════════════════════════════════════════════════
    //  3. 陀螺仪集成
    // ═══════════════════════════════════════════════════════

    private _initGyro(): void {
        this._gyroAvailable = this._checkGyroAvailability();
    }

    private _checkGyroAvailability(): boolean {
        if (typeof tt !== 'undefined' && tt.onDeviceMotionChange) return true;
        if (typeof window !== 'undefined' && window.DeviceMotionEvent) return true;
        return false;
    }

    public enableGyroScope(): void {
        if (this._gyroStarted || !this._gyroAvailable) return;
        this._gyroStarted = true;

        if (typeof tt !== 'undefined') {
            try {
                const doRegister = () => {
                    this._ttCallback = (res: any) => {
                        this._rawGamma = res.gamma ?? 0;
                        this._rawBeta  = res.beta  ?? 0;
                        this._hasNewGyro = true;
                    };
                    tt.onDeviceMotionChange(this._ttCallback);
                };
                try {
                    tt.authorize({
                        scope: 'scope.deviceMotion',
                        success: () => doRegister(),
                        fail: () => console.warn('[AutoGameMaster] 陀螺仪权限被拒绝'),
                    });
                } catch (_) {
                    doRegister();
                }
            } catch (e) {
                console.warn('[AutoGameMaster] 抖音陀螺仪启动异常:', e);
            }
            if (tt.startDeviceMotionListening) {
                try { tt.startDeviceMotionListening({ interval: 'game' }); } catch (_) { /* noop */ }
            }
            return;
        }

        if (typeof window !== 'undefined' && window.DeviceMotionEvent) {
            this._browserHandler = (e: DeviceOrientationEvent) => {
                this._rawGamma = e.gamma ?? 0;
                this._rawBeta  = e.beta  ?? 0;
                this._hasNewGyro = true;
            };

            if (typeof (DeviceMotionEvent as any).requestPermission === 'function') {
                (DeviceMotionEvent as any).requestPermission()
                    .then((state: string) => {
                        if (state === 'granted') {
                            window.addEventListener('deviceorientation', this._browserHandler!);
                        } else {
                            console.warn('[AutoGameMaster] 浏览器陀螺仪权限被拒绝:', state);
                        }
                    })
                    .catch((err: any) => console.warn('[AutoGameMaster] 请求陀螺仪权限失败:', err));
            } else {
                window.addEventListener('deviceorientation', this._browserHandler!);
            }
        }
    }

    private _stopGyro(): void {
        if (typeof tt !== 'undefined') {
            if (this._ttCallback) {
                try { tt.offDeviceMotionChange(this._ttCallback); } catch (_) { /* noop */ }
                this._ttCallback = null;
            }
            if (tt.stopDeviceMotionListening) {
                try { tt.stopDeviceMotionListening(); } catch (_) { /* noop */ }
            }
        }
        if (this._browserHandler) {
            window.removeEventListener('deviceorientation', this._browserHandler);
            this._browserHandler = null;
        }
        this._gyroStarted = false;
    }

    private _getScreenOrientation(): 'portrait' | 'landscape' {
        if (typeof window !== 'undefined' && window.screen?.orientation) {
            return window.screen.orientation.type.startsWith('landscape')
                ? 'landscape' : 'portrait';
        }
        const ttAny = (typeof tt !== 'undefined') ? (tt as any) : null;
        if (ttAny && typeof ttAny.getSystemInfoSync === 'function') {
            try {
                const info = ttAny.getSystemInfoSync();
                return info.windowWidth > info.windowHeight ? 'landscape' : 'portrait';
            } catch (_) { /* fallthrough */ }
        }
        return 'portrait';
    }

    private _processGyro(): void {
        if (!this._hasNewGyro) return;
        this._hasNewGyro = false;

        const maxAngle = 45;
        const sensitivity = Math.max(0.1, this.gyroSensitivity);

        const isLandscape = this._getScreenOrientation() === 'landscape';
        const rawX = isLandscape ? (this._rawBeta)  : -(this._rawGamma);
        const rawY = isLandscape ? -(this._rawGamma) :  (this._rawBeta);

        const nx = Math.max(-1, Math.min(1, (rawX * sensitivity) / maxAngle));
        const ny = Math.max(-1, Math.min(1, (rawY * sensitivity) / maxAngle));

        Vec2.set(this._targetTilt, nx, ny);

        const effectiveSmoothing = Math.min(this.gyroSmoothing, 0.92);
        const f = 1.0 - effectiveSmoothing;
        Vec2.lerp(this._smoothedTilt, this._smoothedTilt, this._targetTilt, f);
    }

    private _applyGyroToCrosshair(): void {
        if (!this._crosshairNode) return;
        const t = this._smoothedTilt;
        const range = this.crosshairMoveRange;

        const widget = this._crosshairNode.getComponent(Widget);
        if (widget) {
            widget.horizontalCenter = t.x * range;
            widget.verticalCenter   = t.y * range;
        }
    }

    private _applyParallax(): void {
        const t = this._smoothedTilt;
        const max = this.parallaxMaxOffset;
        Vec2.set(this._bgTarget, t.x * max, t.y * max);
        Vec2.lerp(this._bgOffset, this._bgOffset, this._bgTarget, this.parallaxLerp);
        if (this._bossBgNode) {
            this._bossBgNode.setPosition(this._bgOffset.x, this._bgOffset.y, 0);
        }
    }

    // ═══════════════════════════════════════════════════════
    //  公开接口
    // ═══════════════════════════════════════════════════════

    /**
     * 开始游戏：由 MainMenuManager 按钮点击触发。
     * 1. 激活 GameLayer 节点
     * 2. 初始化状态机（PRE_LINK + 生成路径）
     * 3. 启动陀螺仪
     * 4. 启用触摸交互（_gameStarted = true）
     */
    public startGame(): void {
        console.log('[AutoGameMaster] startGame()');

        // 激活 GameLayer
        if (this._gameLayerNode) {
            this._gameLayerNode.active = true;
        }

        // 初始化状态机
        this._initState();

        // 启动陀螺仪
        this.enableGyroScope();

        // 启用触摸交互
        this._gameStarted = true;

        // 调整 GameLayer 子节点尺寸（刚激活可能需要刷新）
        const w = this._visibleSize.width;
        const h = this._visibleSize.height;
        const nodes = [this._bossBgNode, this._targetNode, this._pathNode, this._crosshairNode];
        for (const node of nodes) {
            if (node) {
                this._setupTransform(node, w, h);
            }
        }
    }

    public get gameLayerNode(): Node | null { return this._gameLayerNode; }
    public get alignmentSystem(): AlignmentSystem2D | null { return this._alignmentSystem; }
    public get pathGenerator(): PathGenerator2D | null { return this._pathGenerator; }
    public get crosshairUI(): CrosshairUI | null { return this._crosshairUI; }

    public get gyroTilt(): Readonly<Vec2> { return this._smoothedTilt; }
    public get isGyroAvailable(): boolean { return this._gyroAvailable; }
    public get visibleSize(): Readonly<Size> { return this._visibleSize; }

    public get currentLevel(): number { return this._currentLevel; }
    public get bossBackgroundNode(): Node | null { return this._bossBgNode; }
    public get targetFrameNode(): Node | null { return this._targetNode; }
    public get pathGraphicsNode(): Node | null { return this._pathNode; }
    public get crosshairNode(): Node | null { return this._crosshairNode; }
    public get crosshairContentNode(): Node | null { return this._crosshairContentNode; }
    public get mainMenuNode(): Node | null { return this._mainMenuNode; }
    public get mainMenuManager(): MainMenuManager | null { return this._mainMenuManager; }

    public setBossBgSpriteFrame(frame: SpriteFrame): void {
        if (!this._bossBgNode) return;
        const sp = this._bossBgNode.getComponent(Sprite);
        if (sp) sp.spriteFrame = frame;
    }
}
