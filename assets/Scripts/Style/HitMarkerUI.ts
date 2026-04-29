/**
 * HitMarkerUI - 命中标记闪现
 * 
 * 职责：
 * 1. 命中瞬间在屏幕中心弹出标记
 * 2. 普通命中：白色 X 标记
 * 3. 弱点命中：金色 X 标记 + 扩散环
 * 4. 未命中：灰色短线闪烁
 * 5. 快速消散动画（缩放 + 透明度）
 * 
 * 风格：极细线条 (1px)，快速闪现 (0.15s) + 快速消散 (0.3s)
 */

import { _decorator, Component, Graphics, Color, UITransform, tween, Tween, Vec3 } from 'cc';
import { VisualStyleHelper } from './VisualStyleHelper';
const { ccclass, property } = _decorator;

/** 命中类型 */
export enum HitType {
    Miss = 0,       // 未命中
    Normal = 1,     // 普通命中
    WeakPoint = 2   // 弱点命中
}

@ccclass('HitMarkerUI')
export class HitMarkerUI extends Component {

    // ─── 属性 ───────────────────────────────────────────

    @property({ tooltip: 'X标记半臂长 (像素)', min: 5, max: 30 })
    public markerSize: number = 12;

    @property({ tooltip: 'X标记线宽 (像素)', min: 0.5, max: 4, step: 0.5 })
    public markerLineWidth: number = 1.5;

    @property({ tooltip: '扩散环最大半径', min: 20, max: 80 })
    public ringMaxRadius: number = 40;

    @property({ tooltip: '扩散环线宽', min: 0.5, max: 3, step: 0.5 })
    public ringLineWidth: number = 1.0;

    @property({ tooltip: '普通命中颜色' })
    public normalColor: Color = new Color(255, 255, 255, 230);

    @property({ tooltip: '弱点命中颜色' })
    public weakPointColor: Color = new Color(255, 220, 80, 255);

    @property({ tooltip: '未命中颜色' })
    public missColor: Color = new Color(150, 150, 160, 150);

    @property({ tooltip: '闪现持续时间 (秒)', min: 0.05, max: 0.5 })
    public flashDuration: number = 0.12;

    @property({ tooltip: '消散持续时间 (秒)', min: 0.1, max: 1.0 })
    public fadeDuration: number = 0.3;

    @property({ type: VisualStyleHelper, tooltip: '视觉风格系统' })
    public styleHelper: VisualStyleHelper | null = null;

    // ─── 运行时状态 ──────────────────────────────────────

    private _graphics: Graphics | null = null;
    private _isShowing: boolean = false;
    private _tween: Tween<any> | null = null;

    // ─── 生命周期 ─────────────────────────────────────────

    onLoad(): void {
        this._graphics = this.node.getComponent(Graphics);
        if (!this._graphics) {
            this._graphics = this.node.addComponent(Graphics);
        }

        if (!this.node.getComponent(UITransform)) {
            this.node.addComponent(UITransform);
        }

        // 默认隐藏
        this.node.active = false;
    }

    // ─── 公开接口 ─────────────────────────────────────────

    /**
     * 显示命中标记
     * 
     * @param type 命中类型
     * @param damage 显示的伤害数字 (可选，0=不显示)
     */
    public show(type: HitType, damage: number = 0): void {
        // 停止之前的动画
        if (this._tween) {
            this._tween.stop();
            this._tween = null;
        }

        this._isShowing = true;
        this.node.active = true;
        this.node.setScale(1, 1, 1);
        this.node.setWorldScale(1, 1, 1);

        // 绘制标记
        this._drawMarker(type, 0);

        // 动画：闪现 → 消散
        this._playAnimation(type);
    }

    /**
     * 快速显示命中标记（无动画，立即显示后淡出）
     */
    public showQuick(type: HitType): void {
        if (this._tween) {
            this._tween.stop();
            this._tween = null;
        }

        this._isShowing = true;
        this.node.active = true;
        this.node.setScale(1.2, 1.2, 1.2);

        this._drawMarker(type, 0);

        // 快速消散
        this._tween = tween(this.node)
            .to(this.fadeDuration, { scale: new Vec3(1.5, 1.5, 1.5) } as any)
            .call(() => {
                this._isShowing = false;
                this.node.active = false;
            })
            .start();
    }

    /** 是否正在显示 */
    public get isShowing(): boolean {
        return this._isShowing;
    }

    // ─── 内部方法 ─────────────────────────────────────────

    /** 绘制命中标记 */
    private _drawMarker(type: HitType, ringProgress: number): void {
        if (!this._graphics) return;

        const g = this._graphics;
        g.clear();

        const size = this.markerSize;
        const lw = this.markerLineWidth;

        switch (type) {
            case HitType.Normal:
                this._drawX(g, size, lw, this.normalColor);
                break;

            case HitType.WeakPoint:
                this._drawX(g, size, lw, this.weakPointColor);
                // 扩散环
                if (ringProgress > 0) {
                    this._drawRing(g, ringProgress, this.weakPointColor);
                }
                break;

            case HitType.Miss:
                this._drawMissLines(g, size, lw, this.missColor);
                break;
        }
    }

    /** 绘制 X 标记 */
    private _drawX(g: Graphics, size: number, lw: number, color: Color): void {
        g.strokeColor = color;
        g.lineWidth = lw;

        // 右上 - 左下
        g.moveTo(-size, size);
        g.lineTo(size, -size);
        g.stroke();

        // 左上 - 右下
        g.moveTo(size, size);
        g.lineTo(-size, -size);
        g.stroke();
    }

    /** 绘制未命中的短线 */
    private _drawMissLines(g: Graphics, size: number, lw: number, color: Color): void {
        g.strokeColor = color;
        g.lineWidth = lw * 0.7;

        const halfSize = size * 0.6;

        // 上
        g.moveTo(0, halfSize * 0.3);
        g.lineTo(0, halfSize);
        g.stroke();

        // 下
        g.moveTo(0, -halfSize * 0.3);
        g.lineTo(0, -halfSize);
        g.stroke();

        // 左
        g.moveTo(-halfSize * 0.3, 0);
        g.lineTo(-halfSize, 0);
        g.stroke();

        // 右
        g.moveTo(halfSize * 0.3, 0);
        g.lineTo(halfSize, 0);
        g.stroke();
    }

    /** 绘制扩散环 */
    private _drawRing(g: Graphics, progress: number, color: Color): void {
        const radius = this.markerSize + (this.ringMaxRadius - this.markerSize) * progress;
        const alpha = Math.round(255 * (1 - progress));

        g.strokeColor = new Color(color.r, color.g, color.b, alpha);
        g.lineWidth = this.ringLineWidth * (1 - progress * 0.5);
        g.circle(0, 0, radius);
        g.stroke();
    }

    /** 播放命中动画 */
    private _playAnimation(type: HitType): void {
        // 阶段1: 闪现（缩放弹出）
        const popScale = type === HitType.WeakPoint ? 1.4 : 1.2;

        this._tween = tween(this.node)
            .to(this.flashDuration, { scale: new Vec3(popScale, popScale, popScale) } as any)
            // 阶段2: 消散（缩放 + 渐隐通过重绘模拟）
            .call(() => {
                if (type === HitType.WeakPoint) {
                    // 弱点命中：额外播放扩散环
                    this._playRingAnimation();
                }
            })
            .to(this.fadeDuration, { scale: new Vec3(popScale + 0.3, popScale + 0.3, 1) } as any)
            .call(() => {
                this._isShowing = false;
                this.node.active = false;
                this.node.setScale(1, 1, 1);
            })
            .start();
    }

    /** 播放扩散环动画（弱点命中专用） */
    private _playRingAnimation(): void {
        const duration = this.fadeDuration * 1.5;
        let elapsed = 0;

        // 使用 update 回调模拟扩散环
        const tick = (dt: number) => {
            elapsed += dt;
            const progress = Math.min(1, elapsed / duration);

            // 重绘标记 + 扩散环
            this._drawMarker(HitType.WeakPoint, progress);

            if (progress >= 1) {
                this.unschedule(tick);
            }
        };

        this.schedule(tick, 0);
    }
}