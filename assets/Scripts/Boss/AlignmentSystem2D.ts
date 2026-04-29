/**
 * AlignmentSystem2D - 2D 对准系统（红框提示 + 弱点模式 + 射击判定）
 * 
 * 职责：
 * - 在 TargetFrame 层上绘制红色/金色方框，指示 Boss 对准位置
 * - 提供弱点模式（WeakPoint）：红框变为金色，触摸即算命中
 * - 提供射击碰撞检测接口（checkHit / checkWeakPointHit）
 * - 提供射击阶段判定：getCenterPosition() + getTargetRadius() + calculateDamage()
 * - 使用 view.getVisibleSize() 获取动态尺寸，而非硬编码
 * 
 * 视觉风格：
 * - 外发光红色方框（半透明多层矩形）
 * - 金色方框表示弱点模式
 * - 四个角标（L 形短线）增强视觉定位
 * - 命中闪烁放射线效果
 * 
 * 手机适配：
 * - fallback 尺寸使用 view.getVisibleSize() 动态获取
 * - 所有坐标计算基于实际可见区域
 */

import {
    _decorator, Component, Graphics, Color, Vec2, Vec3,
    UITransform, rect, Rect, Size, view,
} from 'cc';
const { ccclass, property } = _decorator;

/** 对准模式 */
export enum AlignMode {
    /** 普通红框：需对准后射击 */
    Normal = 0,
    /** 弱点模式：金色框，触摸即命中 */
    WeakPoint = 1,
}

/** 弱点在目标框中的位置区域 */
export enum WeakPointRegion {
    TopLeft = 0,
    TopRight = 1,
    BottomLeft = 2,
    BottomRight = 3,
    Center = 4,
}

@ccclass('AlignmentSystem2D')
export class AlignmentSystem2D extends Component {

    // ═══════════════════════════════════════════════════════
    //  编辑器属性
    // ═══════════════════════════════════════════════════════

    @property({ tooltip: '目标框尺寸 (px)', min: 20 })
    public targetSize: number = 280;

    @property({ tooltip: '框线宽度', min: 0.5, max: 4 })
    public borderWidth: number = 3;

    @property({ tooltip: '外发光层数', min: 1, max: 5 })
    public glowLayers: number = 3;

    @property({ tooltip: '红框颜色' })
    public normalColor: Color = new Color(255, 80, 80, 220);

    @property({ tooltip: '弱点模式颜色（金色）' })
    public weakPointColor: Color = new Color(255, 200, 50, 255);

    @property({ tooltip: '角标长度', min: 5, max: 30 })
    public cornerLength: number = 15;

    @property({ tooltip: '角标偏移距离', min: 0, max: 10 })
    public cornerOffset: number = 3;

    @property({ tooltip: '弱点命中判定半径 (px)', min: 5 })
    public weakPointHitRadius: number = 40;

    @property({ tooltip: '对准精度阈值 (px)', min: 0.1, max: 1.0 })
    public alignmentThreshold: number = 0.6;

    /**
     * 射击判定最大有效半径 (px)
     * 当 Crosshair 与 TargetFrame 中心距离 < shootMaxRadius 时判定为潜在命中
     */
    @property({ tooltip: '射击最大有效半径 (px)', min: 10, max: 200 })
    public shootMaxRadius: number = 50;

    /**
     * 基础伤害值
     */
    @property({ tooltip: '基础伤害值', min: 1 })
    public baseDamage: number = 100;

    // ═══════════════════════════════════════════════════════
    //  运行时状态
    // ═══════════════════════════════════════════════════════

    private _graphics: Graphics | null = null;
    private _mode: AlignMode = AlignMode.Normal;
    private _weakPointRegion: WeakPointRegion = WeakPointRegion.Center;
    private _weakPointPos: Vec2 = new Vec2();
    private _frameRect: Rect = rect(0, 0, 0, 0);
    private _isHit: boolean = false;
    private _hitAnimTimer: number = 0;

    /** 命中动画闪烁计时 */
    private _hitFlashTimer: number = 0;
    private _isFlashing: boolean = false;

    /** 目标框中心位置（世界坐标） */
    private _centerPos: Vec2 = new Vec2();

    // ═══════════════════════════════════════════════════════
    //  生命周期
    // ═══════════════════════════════════════════════════════

    onLoad(): void {
        this._graphics = this.node.getComponent(Graphics);
        if (!this._graphics) {
            this._graphics = this.node.addComponent(Graphics);
        }
    }

    lateUpdate(dt: number): void {
        if (this._isFlashing) {
            this._hitFlashTimer -= dt;
            if (this._hitFlashTimer <= 0) {
                this._isFlashing = false;
                this._drawFrame(false);
            }
        }
    }

    // ═══════════════════════════════════════════════════════
    //  公开接口
    // ═══════════════════════════════════════════════════════

    /**
     * 重置目标框到随机位置
     * @param forceRegion 可选：强制指定弱点区域
     */
    public resetTarget(forceRegion?: WeakPointRegion): void {
        this._mode = AlignMode.Normal;
        this._isHit = false;
        this._isFlashing = false;

        // 随机选择弱点区域
        if (forceRegion !== undefined) {
            this._weakPointRegion = forceRegion;
        } else {
            const regions = [
                WeakPointRegion.TopLeft,
                WeakPointRegion.TopRight,
                WeakPointRegion.BottomLeft,
                WeakPointRegion.BottomRight,
                WeakPointRegion.Center,
            ];
            this._weakPointRegion = regions[Math.floor(Math.random() * regions.length)];
        }

        // 计算弱点位置
        this._recalcWeakPoint();
        // 重新绘制
        this._drawFrame(false);
    }

    /**
     * 设定弱点模式（金色框 + 触摸即命中）
     */
    public setWeakPointMode(): void {
        this._mode = AlignMode.WeakPoint;
        this._isHit = false;
        this._isFlashing = false;
        this._drawFrame(false);
    }

    /**
     * 切换回普通模式（红框）
     */
    public setNormalMode(): void {
        this._mode = AlignMode.Normal;
        this._isHit = false;
        this._isFlashing = false;
        this._drawFrame(false);
    }

    /** 当前是否为弱点模式 */
    public get isWeakPointMode(): boolean {
        return this._mode === AlignMode.WeakPoint;
    }

    /** 获取弱点（金框）在世界空间中的位置 */
    public get weakPointWorldPos(): Vec3 {
        const wp = this._weakPointPos;
        return new Vec3(wp.x, wp.y, 0);
    }

    /** 获取目标框中心位置（节点本地坐标） */
    public get centerPos(): Readonly<Vec2> {
        return this._centerPos;
    }

    /** 获取目标框中心位置（Vec3 世界坐标） */
    public get centerWorldPos(): Vec3 {
        return new Vec3(this._centerPos.x, this._centerPos.y, 0);
    }

    /**
     * 获取目标框尺寸（用于距离判定）
     */
    public get targetRadius(): number {
        return this.targetSize * 0.5;
    }

    /**
     * 检查屏幕坐标是否命中目标框
     * @param localPos 本地坐标
     * @returns 是否命中框体（含弱点）
     */
    public checkHit(localPos: Vec2 | Vec3): boolean {
        if (this._isHit) return false;

        const posX = localPos instanceof Vec2 ? localPos.x : localPos.x;
        const posY = localPos instanceof Vec2 ? localPos.y : localPos.y;

        // 获取节点实际尺寸（fallback 使用 view.getVisibleSize()）
        const ut = this.node.getComponent(UITransform);
        const nodeW = ut ? ut.contentSize.width : view.getVisibleSize().width;
        const nodeH = ut ? ut.contentSize.height : view.getVisibleSize().height;

        // 目标框实际边界（相对节点原点）
        const halfW = this.targetSize * 0.5;
        const halfH = this.targetSize * 0.5;
        const cx = nodeW * 0.5 + this._frameRect.x;
        const cy = nodeH * 0.5 + this._frameRect.y;

        const left = cx - halfW;
        const right = cx + halfW;
        const bottom = cy - halfH;
        const top = cy + halfH;

        // 检查是否在框内（带精度阈值）
        const threshold = this.targetSize * (1 - this.alignmentThreshold) * 0.5;
        return (posX >= left + threshold && posX <= right - threshold &&
                posY >= bottom + threshold && posY <= top - threshold);
    }

    /**
     * 检查是否命中了弱点区域
     * @param localPos 本地坐标
     * @returns 是否命中弱点
     */
    public checkWeakPointHit(localPos: Vec2 | Vec3): boolean {
        if (this._mode !== AlignMode.WeakPoint || this._isHit) return false;

        const posX = localPos instanceof Vec2 ? localPos.x : localPos.x;
        const posY = localPos instanceof Vec2 ? localPos.y : localPos.y;

        const dist = Math.sqrt(
            (posX - this._weakPointPos.x) * (posX - this._weakPointPos.x) +
            (posY - this._weakPointPos.y) * (posY - this._weakPointPos.y)
        );

        return dist <= this.weakPointHitRadius;
    }

    /**
     * 射击判定：计算 Crosshair 位置与 TargetFrame 中心的距离
     * @param crosshairWorldPos Crosshair 的世界坐标
     * @returns 距离值（像素）
     */
    public getDistanceFromCenter(crosshairWorldPos: Vec2 | Vec3): number {
        const cx = crosshairWorldPos instanceof Vec2 ? crosshairWorldPos.x : crosshairWorldPos.x;
        const cy = crosshairWorldPos instanceof Vec2 ? crosshairWorldPos.y : crosshairWorldPos.y;
        const dx = cx - this._centerPos.x;
        const dy = cy - this._centerPos.y;
        return Math.sqrt(dx * dx + dy * dy);
    }

    /**
     * 计算伤害值
     * @param distance Crosshair 到 TargetFrame 中心的距离（像素）
     * @returns 实际伤害值（浮点数）
     * 
     * 公式：
     *   Damage = BaseDamage × (1 - d / MaxRadius)
     *   当 d >= MaxRadius 时返回 0
     *   当 d < 0 时返回 BaseDamage
     */
    public calculateDamage(distance: number): number {
        if (distance >= this.shootMaxRadius) return 0;
        if (distance <= 0) return this.baseDamage;
        const ratio = 1.0 - (distance / this.shootMaxRadius);
        return this.baseDamage * ratio;
    }

    /** 标记命中（触发击中视觉效果） */
    public markHit(): void {
        this._isHit = true;
        this._isFlashing = true;
        this._hitFlashTimer = 0.3;
        this._drawFrame(true);
    }

    /** 重置命中和闪烁状态 */
    public resetHit(): void {
        this._isHit = false;
        this._isFlashing = false;
        this._hitFlashTimer = 0;
        this._drawFrame(false);
    }

    /** 获取目标框的信息 */
    public getFrameInfo(): { rect: Rect; centerPos: Vec2; weakPointPos: Vec2; mode: AlignMode } {
        return {
            rect: this._frameRect.clone(),
            centerPos: this._centerPos.clone(),
            weakPointPos: this._weakPointPos.clone(),
            mode: this._mode,
        };
    }

    // ═══════════════════════════════════════════════════════
    //  内部方法
    // ═══════════════════════════════════════════════════════

    /**
     * 重新计算弱点位置（基于节点尺寸和弱点区域）
     */
    private _recalcWeakPoint(): void {
        // 获取节点实际尺寸（不再硬编码 fallback）
        const ut = this.node.getComponent(UITransform);
        const visibleSize = view.getVisibleSize();
        const nodeW = ut ? ut.contentSize.width : visibleSize.width;
        const nodeH = ut ? ut.contentSize.height : visibleSize.height;

        // 目标框居中偏移
        const cx = nodeW * 0.5;
        const cy = nodeH * 0.5;
        Vec2.set(this._frameRect, 0, 0);
        Vec2.set(this._centerPos, cx, cy);

        // 弱点相对框中心的偏移
        const margin = this.targetSize * 0.25;
        let weakLocalX = 0;
        let weakLocalY = 0;

        switch (this._weakPointRegion) {
            case WeakPointRegion.TopLeft:
                weakLocalX = -margin;
                weakLocalY = margin;
                break;
            case WeakPointRegion.TopRight:
                weakLocalX = margin;
                weakLocalY = margin;
                break;
            case WeakPointRegion.BottomLeft:
                weakLocalX = -margin;
                weakLocalY = -margin;
                break;
            case WeakPointRegion.BottomRight:
                weakLocalX = margin;
                weakLocalY = -margin;
                break;
            case WeakPointRegion.Center:
            default:
                weakLocalX = 0;
                weakLocalY = 0;
                break;
        }

        // 弱点位置 = 目标框中心 + 弱点相对偏移
        Vec2.set(this._weakPointPos, cx + weakLocalX, cy + weakLocalY);
    }

    /**
     * 绘制目标框
     * @param isHitFlash 是否命中闪烁（白屏）
     */
    private _drawFrame(isHitFlash: boolean): void {
        if (!this._graphics) return;
        const g = this._graphics;
        g.clear();

        // 获取节点尺寸（fallback 使用 view.getVisibleSize()）
        const ut = this.node.getComponent(UITransform);
        const visibleSize = view.getVisibleSize();
        const nodeW = ut ? ut.contentSize.width : visibleSize.width;
        const nodeH = ut ? ut.contentSize.height : visibleSize.height;

        const cx = nodeW * 0.5 + this._frameRect.x;
        const cy = nodeH * 0.5 + this._frameRect.y;
        const halfSize = this.targetSize * 0.5;

        const left = cx - halfSize;
        const right = cx + halfSize;
        const bottom = cy - halfSize;
        const top = cy + halfSize;

        // 选择颜色
        let baseColor: Color;
        if (isHitFlash) {
            baseColor = new Color(255, 255, 255, 255); // 命中闪白
        } else if (this._mode === AlignMode.WeakPoint) {
            baseColor = this.weakPointColor; // 金色
        } else {
            baseColor = this.normalColor; // 红色
        }

        // ═══ ① 外发光层（多层半透明矩形叠加） ═══
        const glowColor = new Color(baseColor.r, baseColor.g, baseColor.b, 15);
        const glowStep = 8;
        for (let i = this.glowLayers; i > 0; i--) {
            const offset = i * glowStep;
            g.strokeColor = glowColor;
            g.lineWidth = 1;
            g.rect(
                left - offset, bottom - offset,
                this.targetSize + offset * 2,
                this.targetSize + offset * 2
            );
            g.stroke();
        }

        // ═══ ② 主体框线（双线） ═══
        // 外框
        g.strokeColor = new Color(
            Math.min(255, baseColor.r + 40),
            Math.min(255, baseColor.g + 40),
            Math.min(255, baseColor.b + 40),
            Math.floor(baseColor.a * 0.6)
        );
        g.lineWidth = this.borderWidth + 1;
        g.rect(left, bottom, this.targetSize, this.targetSize);
        g.stroke();

        // 内框
        g.strokeColor = baseColor;
        g.lineWidth = this.borderWidth * 0.5;
        g.rect(
            left + 4, bottom + 4,
            this.targetSize - 8,
            this.targetSize - 8
        );
        g.stroke();

        // ═══ ③ 四个角标（L 形短线段） ═══
        const cl = this.cornerLength;
        const co = this.cornerOffset;
        g.strokeColor = baseColor;
        g.lineWidth = this.borderWidth;

        // 左上角
        g.moveTo(left - co, top - cl);
        g.lineTo(left - co, top + co);
        g.lineTo(left + cl, top + co);
        g.stroke();
        // 右上角
        g.moveTo(right + co, top - cl);
        g.lineTo(right + co, top + co);
        g.lineTo(right - cl, top + co);
        g.stroke();
        // 左下角
        g.moveTo(left - co, bottom + cl);
        g.lineTo(left - co, bottom - co);
        g.lineTo(left + cl, bottom - co);
        g.stroke();
        // 右下角
        g.moveTo(right + co, bottom + cl);
        g.lineTo(right + co, bottom - co);
        g.lineTo(right - cl, bottom - co);
        g.stroke();

        // ═══ ④ 弱点指示器（金框模式下显示弱点标记） ═══
        if (this._mode === AlignMode.WeakPoint) {
            const wpX = cx;
            const wpY = cy;

            // 弱点命中范围圆环
            g.strokeColor = new Color(baseColor.r, baseColor.g, baseColor.b, 80);
            g.lineWidth = 1;
            g.circle(wpX, wpY, this.weakPointHitRadius);
            g.stroke();

            // 弱点中心十字标
            const crossLen = 8;
            g.strokeColor = baseColor;
            g.lineWidth = 1.5;
            g.moveTo(wpX - crossLen, wpY);
            g.lineTo(wpX + crossLen, wpY);
            g.stroke();
            g.moveTo(wpX, wpY - crossLen);
            g.lineTo(wpX, wpY + crossLen);
            g.stroke();

            // 中心光点
            g.fillColor = baseColor;
            g.circle(wpX, wpY, 3);
            g.fill();
        }

        // ═══ ⑤ 命中闪烁：额外放射光线 ═══
        if (isHitFlash) {
            g.strokeColor = new Color(255, 255, 255, 60);
            g.lineWidth = 0.5;
            const rays = 8;
            for (let i = 0; i < rays; i++) {
                const angle = (i / rays) * Math.PI * 2;
                const r1 = halfSize + 10;
                const r2 = halfSize + 25;
                g.moveTo(
                    cx + Math.cos(angle) * r1,
                    cy + Math.sin(angle) * r1
                );
                g.lineTo(
                    cx + Math.cos(angle) * r2,
                    cy + Math.sin(angle) * r2
                );
            }
            g.stroke();
        }
    }
}