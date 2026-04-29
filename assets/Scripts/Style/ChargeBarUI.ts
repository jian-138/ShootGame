/**
 * ChargeBarUI - 蓄力进度条
 * 
 * 职责：
 * 1. 显示蓄力进度 (0~100%)
 * 2. 颜色渐变：灰 → 蓝 → 金（完美蓄力）
 * 3. 完美蓄力时闪光脉冲动画
 * 4. 极简风格：细长条 + 圆角
 * 
 * 视觉规范：
 * - 进度条高度：4px
 * - 进度条宽度：80px
 * - 边框：0.5px 极细线
 * - 正常蓄力：蓝到青渐变
 * - 完美蓄力：金色闪光
 */

import { _decorator, Component, Graphics, Color, UITransform, tween, Tween, Vec3 } from 'cc';
import { VisualStyleHelper } from './VisualStyleHelper';
const { ccclass, property } = _decorator;

@ccclass('ChargeBarUI')
export class ChargeBarUI extends Component {

    // ─── 属性 ───────────────────────────────────────────

    @property({ tooltip: '进度条宽度', min: 20, max: 300 })
    public barWidth: number = 80;

    @property({ tooltip: '进度条高度', min: 2, max: 20 })
    public barHeight: number = 4;

    @property({ tooltip: '边框线宽', min: 0.5, max: 3, step: 0.5 })
    public borderWidth: number = 0.5;

    @property({ tooltip: '圆角半径', min: 0, max: 10 })
    public cornerRadius: number = 2;

    @property({ tooltip: '进度条起始颜色 (0%蓄力)' })
    public startColor: Color = new Color(100, 100, 120, 200);

    @property({ tooltip: '进度条中间颜色 (50%蓄力)' })
    public midColor: Color = new Color(80, 160, 255, 230);

    @property({ tooltip: '进度条满颜色 (100%蓄力)' })
    public fullColor: Color = new Color(120, 220, 255, 255);

    @property({ tooltip: '完美蓄力颜色' })
    public perfectColor: Color = new Color(255, 220, 80, 255);

    @property({ tooltip: '边框颜色' })
    public borderColor: Color = new Color(180, 180, 200, 150);

    @property({ tooltip: '背景填充色' })
    public bgColor: Color = new Color(30, 30, 40, 100);

    @property({ tooltip: '完美蓄力闪光脉冲速度', min: 2, max: 20 })
    public perfectPulseSpeed: number = 8;

    @property({ type: VisualStyleHelper, tooltip: '视觉风格系统' })
    public styleHelper: VisualStyleHelper | null = null;

    // ─── 运行时状态 ──────────────────────────────────────

    private _graphics: Graphics | null = null;
    private _chargeValue: number = 0;
    private _isPerfect: boolean = false;
    private _isVisible: boolean = false;
    private _pulsePhase: number = 0;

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
        this._isVisible = false;
    }

    update(dt: number): void {
        // 完美蓄力时脉冲动画
        if (this._isPerfect && this._isVisible) {
            this._pulsePhase += dt * this.perfectPulseSpeed;
            this._drawBar();
        }
    }

    // ─── 公开接口 ─────────────────────────────────────────

    /**
     * 显示蓄力条并更新进度
     * @param chargeValue 蓄力值 (0~1)
     * @param isPerfect 是否完美蓄力
     */
    public show(chargeValue: number, isPerfect: boolean = false): void {
        this._chargeValue = chargeValue;
        this._isPerfect = isPerfect;
        this._isVisible = true;
        this.node.active = true;
        this._drawBar();
    }

    /**
     * 更新蓄力进度（不改变可见性）
     * @param chargeValue 蓄力值 (0~1)
     */
    public updateCharge(chargeValue: number): void {
        this._chargeValue = chargeValue;
        if (this._isVisible) {
            this._drawBar();
        }
    }

    /**
     * 设置完美蓄力状态
     */
    public setPerfect(): void {
        this._isPerfect = true;
        this._pulsePhase = 0;
        if (this._isVisible) {
            this._drawBar();
        }
    }

    /**
     * 隐藏蓄力条
     */
    public hide(): void {
        this._isVisible = false;
        this._isPerfect = false;
        this._chargeValue = 0;
        this._pulsePhase = 0;

        // 淡出动画
        tween(this.node)
            .to(0.15, { scale: new Vec3(1.0, 0.0, 1.0) } as any)
            .call(() => {
                this.node.active = false;
                this.node.setScale(1, 1, 1);
            })
            .start();
    }

    /** 获取当前蓄力值 */
    public get chargeValue(): number {
        return this._chargeValue;
    }

    /** 是否正在显示 */
    public get isShowing(): boolean {
        return this._isVisible;
    }

    // ─── 内部方法 ─────────────────────────────────────────

    /** 绘制进度条 */
    private _drawBar(): void {
        if (!this._graphics) return;

        const g = this._graphics;
        g.clear();

        const hw = this.barWidth / 2;
        const hh = this.barHeight / 2;
        const r = Math.min(this.cornerRadius, hh);

        // 1. 背景填充
        g.fillColor = this.bgColor;
        g.roundRect(-hw, -hh, this.barWidth, this.barHeight, r);
        g.fill();

        // 2. 进度填充
        if (this._chargeValue > 0) {
            const fillWidth = this.barWidth * Math.min(1, this._chargeValue);
            const fillX = -hw;

            // 计算渐变颜色
            let fillColor: Color;
            if (this._isPerfect) {
                // 完美蓄力：金色脉冲
                const pulse = 0.7 + 0.3 * Math.sin(this._pulsePhase);
                fillColor = new Color(
                    Math.round(this.perfectColor.r * pulse),
                    Math.round(this.perfectColor.g * pulse),
                    Math.round(this.perfectColor.b * pulse),
                    this.perfectColor.a
                );
            } else if (this._chargeValue < 0.5) {
                // 0~50%: startColor → midColor
                fillColor = VisualStyleHelper.lerpColor(
                    this.startColor,
                    this.midColor,
                    this._chargeValue * 2
                );
            } else {
                // 50~100%: midColor → fullColor
                fillColor = VisualStyleHelper.lerpColor(
                    this.midColor,
                    this.fullColor,
                    (this._chargeValue - 0.5) * 2
                );
            }

            g.fillColor = fillColor;
            // 左对齐的进度填充（圆角仅右侧保留）
            const fillR = Math.min(r, fillWidth / 2);
            g.roundRect(fillX, -hh, fillWidth, this.barHeight, fillR);
            g.fill();

            // 3. 完美蓄力时额外发光层
            if (this._isPerfect) {
                const glowAlpha = Math.round(60 + 40 * Math.sin(this._pulsePhase));
                g.fillColor = new Color(
                    this.perfectColor.r,
                    this.perfectColor.g,
                    this.perfectColor.b,
                    glowAlpha
                );
                g.roundRect(fillX - 1, -hh - 1, fillWidth + 2, this.barHeight + 2, fillR + 1);
                g.fill();
            }
        }

        // 4. 边框
        g.strokeColor = this.borderColor;
        g.lineWidth = this.borderWidth;
        g.roundRect(-hw, -hh, this.barWidth, this.barHeight, r);
        g.stroke();
    }
}