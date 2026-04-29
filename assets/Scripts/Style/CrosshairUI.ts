/**
 * CrosshairUI - 屏幕中心准心（卡片网格风格 - 中心点模式）
 * 
 * 职责：
 * 1. 绘制中心发光点 + 细十字线 + 外圈圆环
 * 2. 蓄力时圆环收缩 + 十字线聚拢（表示聚焦）
 * 3. 射击时圆环扩张 + 十字线散开（表示后坐力冲击）
 * 4. 命中时准心闪烁变色反馈
 * 
 * 视觉风格：
 * - 中心发光实心圆点 + 半透明光晕
 * - 4 条短细十字线（8-12px）
 * - 外圈细线圆环
 * - 蓄力：圆环收缩 + 十字聚拢 + 颜色渐变
 * - 射击：圆环扩张 + 十字散开
 */

import { _decorator, Component, Graphics, Color, Vec2, tween, Tween, UITransform } from 'cc';
import { VisualStyleHelper } from './VisualStyleHelper';
const { ccclass, property } = _decorator;

/** 准心状态 */
enum CrosshairState {
    Idle = 0,
    Charging = 1,
    Firing = 2,
    Hit = 3
}

@ccclass('CrosshairUI')
export class CrosshairUI extends Component {

    // ─── 属性 ───────────────────────────────────────────

    @property({ tooltip: '十字线段长度 (像素)', min: 5, max: 20 })
    public lineLength: number = 10;

    @property({ tooltip: '十字线到中心的间距 (像素)', min: 2, max: 20 })
    public gapFromCenter: number = 6;

    @property({ tooltip: '十字线宽 (细线)', min: 0.5, max: 3, step: 0.5 })
    public lineWidth: number = 1.0;

    @property({ tooltip: '中心发光点半径', min: 1, max: 6 })
    public centerDotRadius: number = 3;

    @property({ tooltip: '中心光晕半径', min: 5, max: 20 })
    public haloRadius: number = 10;

    @property({ tooltip: '外圈圆环半径', min: 10, max: 40 })
    public ringRadius: number = 20;

    @property({ tooltip: '准心默认颜色' })
    public defaultColor: Color = new Color(255, 255, 255, 180);

    @property({ tooltip: '蓄力时颜色' })
    public chargingColor: Color = new Color(100, 150, 255, 220);

    @property({ tooltip: '命中时颜色' })
    public hitColor: Color = new Color(255, 70, 70, 255);

    @property({ tooltip: '蓄力收缩比例 (0~1, 1=不收缩)', min: 0.3, max: 1.0 })
    public chargeShrinkRatio: number = 0.5;

    @property({ tooltip: '射击扩张倍率', min: 1.0, max: 3.0 })
    public fireExpandMultiplier: number = 1.8;

    @property({ tooltip: '动画过渡时间 (秒)', min: 0.05, max: 0.5 })
    public animDuration: number = 0.15;

    @property({ type: VisualStyleHelper, tooltip: '视觉风格系统' })
    public styleHelper: VisualStyleHelper | null = null;

    // ─── 运行时状态 ──────────────────────────────────────

    private _graphics: Graphics | null = null;
    private _state: CrosshairState = CrosshairState.Idle;
    private _currentScale: number = 1.0;
    private _currentRotation: number = 0;
    private _chargeValue: number = 0;
    private _currentColor: Color = new Color(255, 255, 255, 180);

    // ─── 生命周期 ─────────────────────────────────────────

    onLoad(): void {
        this._graphics = this.node.getComponent(Graphics);
        if (!this._graphics) {
            this._graphics = this.node.addComponent(Graphics);
        }

        if (!this.node.getComponent(UITransform)) {
            this.node.addComponent(UITransform);
        }

        this._currentColor = this.defaultColor;
        this._drawCrosshair();
    }

    // ─── 公开接口 ─────────────────────────────────────────

    /**
     * 更新蓄力状态
     * @param chargeValue 蓄力值 (0~1)
     */
    public setChargeValue(chargeValue: number): void {
        this._chargeValue = chargeValue;

        if (chargeValue > 0) {
            this._state = CrosshairState.Charging;
            const targetScale = 1.0 - (1.0 - this.chargeShrinkRatio) * chargeValue;
            this._animateScale(targetScale);

            this._currentColor = VisualStyleHelper.lerpColor(
                this.defaultColor,
                this.chargingColor,
                chargeValue
            );
        } else {
            this._state = CrosshairState.Idle;
            this._animateScale(1.0);
            this._currentColor = this.defaultColor;
        }

        this._drawCrosshair();
    }

    /** 射击动画：圆环扩张 + 十字散开，然后恢复 */
    public playFireAnimation(): void {
        this._state = CrosshairState.Firing;

        this._animateScale(this.fireExpandMultiplier, () => {
            this._animateScale(1.0, () => {
                this._state = CrosshairState.Idle;
            });
        });

        tween(this)
            .to(this.animDuration * 0.5, { _currentRotation: 15 } as any)
            .to(this.animDuration, { _currentRotation: 0 } as any)
            .start();
    }

    /** 命中反馈动画：闪烁 */
    public playHitAnimation(isWeakPoint: boolean = false): void {
        this._state = CrosshairState.Hit;

        const flashColor = isWeakPoint
            ? new Color(255, 255, 50, 255)
            : this.hitColor;

        const originalColor = this._currentColor.clone();

        tween(this)
            .call(() => {
                this._currentColor = flashColor;
                this._drawCrosshair();
            })
            .delay(0.1)
            .call(() => {
                this._currentColor = originalColor;
                this._drawCrosshair();
            })
            .delay(0.05)
            .call(() => {
                this._currentColor = flashColor;
                this._drawCrosshair();
            })
            .delay(0.1)
            .call(() => {
                this._currentColor = this.defaultColor;
                this._state = CrosshairState.Idle;
                this._drawCrosshair();
            })
            .start();
    }

    public show(): void {
        this._state = CrosshairState.Idle;
        this._chargeValue = 0;
        this._currentScale = 1.0;
        this._currentColor = this.defaultColor;
        this._drawCrosshair();
    }

    public hide(): void {
        if (this._graphics) this._graphics.clear();
    }

    public reset(): void {
        this._state = CrosshairState.Idle;
        this._chargeValue = 0;
        this._currentScale = 1.0;
        this._currentRotation = 0;
        this._currentColor = this.defaultColor;
        Tween.stopAllByTarget(this);
        this._drawCrosshair();
    }

    // ─── 绘制准心 ────────────────────────────────────────

    private _drawCrosshair(): void {
        if (!this._graphics) return;

        const g = this._graphics;
        g.clear();

        const scale = this._currentScale;
        const color = this._currentColor;
        const gap = this.gapFromCenter * scale;
        const len = this.lineLength * scale;
        const dotR = this.centerDotRadius * scale;
        const haloR = this.haloRadius * scale;
        const ringR = this.ringRadius * scale;

        // ═══ ① 外圈细线圆环 ═══
        g.strokeColor = new Color(color.r, color.g, color.b, Math.floor(color.a * 0.5));
        g.lineWidth = 1;
        g.circle(0, 0, ringR);
        g.stroke();

        // 外圈上的 4 个小刻度点（12点/3点/6点/9点位置）
        const tickR = 2 * scale;
        const tickPos = ringR;
        g.fillColor = new Color(color.r, color.g, color.b, Math.floor(color.a * 0.6));
        g.circle(0, tickPos, tickR);
        g.fill();
        g.circle(0, -tickPos, tickR);
        g.fill();
        g.circle(tickPos, 0, tickR);
        g.fill();
        g.circle(-tickPos, 0, tickR);
        g.fill();

        // ═══ ② 十字细线（4 条短线） ═══
        g.strokeColor = color;
        g.lineWidth = this.lineWidth;

        // 上
        g.moveTo(0, gap);
        g.lineTo(0, gap + len);
        g.stroke();

        // 下
        g.moveTo(0, -gap);
        g.lineTo(0, -(gap + len));
        g.stroke();

        // 左
        g.moveTo(-gap, 0);
        g.lineTo(-(gap + len), 0);
        g.stroke();

        // 右
        g.moveTo(gap, 0);
        g.lineTo(gap + len, 0);
        g.stroke();

        // 十字线末端小横杠装饰（增加线条复杂度）
        const endTick = 3 * scale;
        g.strokeColor = new Color(color.r, color.g, color.b, Math.floor(color.a * 0.5));
        g.lineWidth = 0.5;

        // 上端横杠
        g.moveTo(-endTick, gap + len);
        g.lineTo(endTick, gap + len);
        g.stroke();
        // 下端横杠
        g.moveTo(-endTick, -(gap + len));
        g.lineTo(endTick, -(gap + len));
        g.stroke();
        // 左端横杠
        g.moveTo(-(gap + len), -endTick);
        g.lineTo(-(gap + len), endTick);
        g.stroke();
        // 右端横杠
        g.moveTo(gap + len, -endTick);
        g.lineTo(gap + len, endTick);
        g.stroke();

        // ═══ ③ 中心光晕（半透明大圈） ═══
        g.fillColor = new Color(color.r, color.g, color.b, Math.floor(color.a * 0.15));
        g.circle(0, 0, haloR);
        g.fill();

        // 中层光晕
        g.fillColor = new Color(color.r, color.g, color.b, Math.floor(color.a * 0.3));
        g.circle(0, 0, haloR * 0.6);
        g.fill();

        // ═══ ④ 中心发光实心点 ═══
        g.fillColor = color;
        g.circle(0, 0, dotR);
        g.fill();

        // 中心亮点（更亮的内核）
        g.fillColor = new Color(
            Math.min(255, color.r + 50),
            Math.min(255, color.g + 50),
            Math.min(255, color.b + 50),
            Math.min(255, color.a + 30)
        );
        g.circle(0, 0, dotR * 0.5);
        g.fill();

        // ═══ ⑤ 蓄力时额外：进度弧线 ═══
        if (this._chargeValue > 0) {
            const arcRadius = ringR + 4 * scale;
            const progressAngle = this._chargeValue * Math.PI * 2;

            g.strokeColor = new Color(color.r, color.g, color.b, Math.floor(color.a * 0.4));
            g.lineWidth = 1;
            g.arc(0, 0, arcRadius, -Math.PI / 2, -Math.PI / 2 + progressAngle, false);
            g.stroke();

            // 弧线末端小圆点
            const endX = Math.cos(-Math.PI / 2 + progressAngle) * arcRadius;
            const endY = Math.sin(-Math.PI / 2 + progressAngle) * arcRadius;
            g.fillColor = new Color(color.r, color.g, color.b, Math.floor(color.a * 0.6));
            g.circle(endX, endY, 2 * scale);
            g.fill();
        }
    }

    // ─── 缩放动画 ────────────────────────────────────────

    private _animateScale(targetScale: number, onComplete?: () => void): void {
        tween(this)
            .to(this.animDuration, { _currentScale: targetScale } as any, {
                onComplete: onComplete
            })
            .start();
    }
}