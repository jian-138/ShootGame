/**
 * RecoilSystem2D - 2D后坐力系统
 * 
 * 职责（替代原 RecoilSpring + WeaponSystem 中的后坐力部分）：
 * 1. 射击时产生 X 轴后坐力偏移（2D 横版，只有 X 方向）
 * 2. 弹簧恢复：recoilOffset = recoil * e^(-damping * t) * cos(freq * t)
 * 3. 支持蓄力后坐力（蓄力越久，后坐力越大）
 * 4. 提供当前后坐力偏移量供 UI/相机使用
 * 
 * 2D 适配：
 * - 原 RecoilSpring 是 3D Vec3 偏移，现在简化为 X 轴单值偏移
 * - 无 Y/Z 方向后坐力（横版射击不需要垂直后坐力）
 * - 相机震动由 CombatDirector2D 统一调度
 */

import { _decorator, Component } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('RecoilSystem2D')
export class RecoilSystem2D extends Component {

    // ─── 属性 ───────────────────────────────────────────
    @property({ tooltip: '弹簧阻尼系数，值越大恢复越快', min: 1, max: 30 })
    public damping: number = 12;

    @property({ tooltip: '弹簧频率，值越大振荡越快', min: 1, max: 50 })
    public frequency: number = 25;

    @property({ tooltip: '单次射击基础后坐力 (px)', min: 0 })
    public baseRecoil: number = 15;

    @property({ tooltip: '蓄力射击最大后坐力 (px)', min: 0 })
    public maxChargeRecoil: number = 40;

    @property({ tooltip: '后坐力方向（-1=向左, 1=向右），横版射击通常为 -1' })
    public recoilDirection: number = -1;

    @property({ tooltip: '后坐力缩放（用于不同武器）', min: 0.1, max: 5.0 })
    public recoilScale: number = 1.0;

    // ─── 内部状态 ────────────────────────────────────────
    /** 当前后坐力偏移量 (px)，正值=向右 */
    private _currentOffset: number = 0;

    /** 后坐力弹簧初速度 */
    private _velocity: number = 0;

    /** 弹簧当前位移 */
    private _displacement: number = 0;

    /** 是否有活跃的后坐力 */
    private _active: boolean = false;

    /** 蓄力进度 [0, 1]，由 ChargeController 设置 */
    private _chargeProgress: number = 0;

    // ─── 生命周期 ─────────────────────────────────────────

    update(dt: number): void {
        if (!this._active) return;

        // 阻尼弹簧模型：x'' + 2*damping*x' + (2*PI*freq)^2 * x = 0
        // 离散积分（半隐式欧拉）
        const omega = 2 * Math.PI * this.frequency;
        const force = -omega * omega * this._displacement;
        const drag = -2 * this.damping * this._velocity;

        this._velocity += (force + drag) * dt;
        this._displacement += this._velocity * dt;

        // 更新输出偏移
        this._currentOffset = this._displacement * this.recoilDirection * this.recoilScale;

        // 判断弹簧是否已静止
        if (Math.abs(this._displacement) < 0.01 && Math.abs(this._velocity) < 0.01) {
            this._displacement = 0;
            this._velocity = 0;
            this._currentOffset = 0;
            this._active = false;
        }
    }

    // ─── 公开接口 ─────────────────────────────────────────

    /**
     * 触发普通射击后坐力
     */
    public fireRecoil(): void {
        this._applyImpulse(this.baseRecoil);
    }

    /**
     * 触发蓄力射击后坐力
     * 后坐力大小 = baseRecoil + chargeProgress * (maxChargeRecoil - baseRecoil)
     */
    public fireChargedRecoil(): void {
        const recoil = this.baseRecoil + this._chargeProgress * (this.maxChargeRecoil - this.baseRecoil);
        this._applyImpulse(recoil);
    }

    /**
     * 设置蓄力进度 [0, 1]
     * 由 ChargeController 在蓄力过程中持续调用
     */
    public setChargeProgress(progress: number): void {
        this._chargeProgress = progress;
    }

    /** 获取当前后坐力偏移量 (px) */
    public get recoilOffset(): number {
        return this._currentOffset;
    }

    /** 后坐力是否活跃 */
    public get isActive(): boolean {
        return this._active;
    }

    /**
     * 立即重置后坐力（如武器切换时）
     */
    public reset(): void {
        this._displacement = 0;
        this._velocity = 0;
        this._currentOffset = 0;
        this._active = false;
    }

    // ─── 内部方法 ─────────────────────────────────────────

    /** 施加后坐力冲量 */
    private _applyImpulse(magnitude: number): void {
        // 在当前位移基础上叠加冲量
        this._velocity += magnitude;
        this._active = true;
    }
}