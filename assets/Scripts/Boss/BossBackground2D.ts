/**
 * BossBackground2D - Boss战视差背景（单层）
 * 
 * 职责：
 * 1. 管理单个 Boss 背景 Sprite 节点
 * 2. 根据 GyroTracker 倾斜量实现整体视差偏移
 * 3. Boss 进入时的背景切换效果
 * 
 * 说明：
 * - 简化版：废弃三层视差（Far/Mid/Near），改为单层背景整体平移
 * - 配合 AutoGameMaster 使用时，陀螺仪数据由 AutoGameMaster 直接驱动
 * - 也可独立使用，通过 GyroTracker 获取倾斜数据
 * 
 * 数据源：GyroTracker.getTiltOffset() → Vec2(x,y)
 * 更新时机：lateUpdate（在 GyroTracker.lateUpdate 之后）
 */

import { _decorator, Component, Node, Vec2, Sprite, SpriteFrame, UITransform } from 'cc';
import { GyroTracker } from '../Core/GyroTracker';
const { ccclass, property } = _decorator;

@ccclass('BossBackground2D')
export class BossBackground2D extends Component {

    // ─── 属性 ───────────────────────────────────────────

    @property({ type: SpriteFrame, tooltip: 'Boss 背景贴图（boss1.png）' })
    public bossBgSpriteFrame: SpriteFrame | null = null;

    @property({ tooltip: '背景视差最大偏移 (px)', min: 0 })
    public maxOffset: number = 40;

    @property({ tooltip: '平滑过渡系数', min: 0, max: 1 })
    public smoothFactor: number = 0.15;

    @property({ tooltip: '背景切换过渡时长 (秒)', min: 0 })
    public transitionDuration: number = 1.0;

    @property({ tooltip: '设计分辨率宽' })
    public designWidth: number = 1280;

    @property({ tooltip: '设计分辨率高' })
    public designHeight: number = 720;

    // ─── 内部状态 ────────────────────────────────────────

    private _gyroTracker: GyroTracker | null = null;

    /** 当前平滑后的偏移量 */
    private _currentOffset: Vec2 = new Vec2();

    /** 目标偏移量（预分配） */
    private _targetOffset: Vec2 = new Vec2();

    /** 背景切换过渡进度 [0,1] */
    private _transitionProgress: number = 1.0;
    private _isTransitioning: boolean = false;

    /** 背景是否已激活（Boss 战中） */
    private _bossBackgroundActive: boolean = false;

    /** 内部背景节点引用 */
    private _bgSpriteNode: Node | null = null;

    // ─── 生命周期 ─────────────────────────────────────────

    onLoad(): void {
        // 查找 GyroTracker（独立使用时）
        this._gyroTracker = this.node.scene.getComponentInChildren(GyroTracker);

        // 确保 Sprite 组件存在
        this._ensureSprite();
    }

    /** 在 GyroTracker.lateUpdate 之后执行 */
    lateUpdate(dt: number): void {
        // 1. 获取陀螺仪倾斜数据（如果有 GyroTracker）
        const tilt = this._gyroTracker ? this._gyroTracker.getTiltOffset() : Vec2.ZERO;

        // 2. 计算目标偏移
        Vec2.set(this._targetOffset, tilt.x * this.maxOffset, tilt.y * this.maxOffset);

        // 3. Lerp 平滑
        Vec2.lerp(this._currentOffset, this._currentOffset, this._targetOffset, this.smoothFactor);

        // 4. 应用偏移到节点位置
        this.node.setPosition(this._currentOffset.x, this._currentOffset.y, 0);

        // 5. 处理背景切换过渡
        if (this._isTransitioning) {
            this._transitionProgress += dt / this.transitionDuration;
            if (this._transitionProgress >= 1.0) {
                this._transitionProgress = 1.0;
                this._isTransitioning = false;
            }
        }
    }

    // ─── 内部方法 ─────────────────────────────────────────

    /** 确保 Sprite 组件和贴图已设置 */
    private _ensureSprite(): void {
        if (!this.node.getComponent(UITransform)) {
            this.node.addComponent(UITransform);
        }
        const ut = this.node.getComponent(UITransform)!;
        ut.setContentSize(this.designWidth, this.designHeight);

        if (!this.node.getComponent(Sprite)) {
            this.node.addComponent(Sprite);
        }
        const sp = this.node.getComponent(Sprite)!;
        if (this.bossBgSpriteFrame) {
            sp.spriteFrame = this.bossBgSpriteFrame;
        }
    }

    // ─── 公开接口 ─────────────────────────────────────────

    /**
     * 激活 Boss 战背景
     * 触发从普通背景到 Boss 战背景的切换过渡
     */
    public activateBossBackground(): void {
        if (this._bossBackgroundActive) return;
        this._bossBackgroundActive = true;
        this._transitionProgress = 0;
        this._isTransitioning = true;
    }

    /**
     * 停用 Boss 战背景
     * 触发从 Boss 战背景恢复到普通背景的过渡
     */
    public deactivateBossBackground(): void {
        if (!this._bossBackgroundActive) return;
        this._bossBackgroundActive = false;
        this._transitionProgress = 0;
        this._isTransitioning = true;
    }

    /** Boss 战背景是否激活 */
    public get isBossBackgroundActive(): boolean {
        return this._bossBackgroundActive;
    }

    /** 动态更换 Boss 背景贴图 */
    public setBossBgSpriteFrame(frame: SpriteFrame): void {
        const sp = this.node.getComponent(Sprite);
        if (sp) sp.spriteFrame = frame;
    }

    /** 手动设置视差偏移（供 AutoGameMaster 外部驱动时使用） */
    public setParallaxOffset(offset: Vec2): void {
        this.node.setPosition(offset.x, offset.y, 0);
    }
}