/**
 * DamageCalculator2D - 2D伤害计算器
 * 
 * 职责（替代原 DamageCalculator + BossSystem 中的伤害部分）：
 * 1. 统一伤害计算管线：基础伤害 × 蓄力倍率 × 对齐倍率 × 弱点倍率
 * 2. 支持暴击判定（对齐完美时触发）
 * 3. 伤害数字飘字调度
 * 4. 连击计数与连击加成
 * 
 * 2D 适配：
 * - 新增对齐加成（AlignmentSystem2D.damageMultiplier）
 * - 简化距离衰减（2D 横版无需 3D 距离衰减）
 * - 连击系统（连续命中增加伤害倍率）
 */

import { _decorator, Component, Vec2 } from 'cc';
import { AlignmentSystem2D, AlignmentState } from '../Boss/AlignmentSystem2D';
const { ccclass, property } = _decorator;

/** 伤害类型 */
export enum DamageType {
    /** 普通伤害 */
    Normal = 0,
    /** 蓄力伤害 */
    Charged = 1,
    /** 暴击伤害（对齐完美时） */
    Critical = 2,
    /** 弱点伤害 */
    WeakPoint = 3,
}

/** 伤害结果 */
export interface DamageResult {
    /** 最终伤害值 */
    damage: number;
    /** 伤害类型 */
    type: DamageType;
    /** 基础伤害 */
    baseDamage: number;
    /** 蓄力倍率 */
    chargeMultiplier: number;
    /** 对齐倍率 */
    alignMultiplier: number;
    /** 弱点倍率 */
    weakPointMultiplier: number;
    /** 连击倍率 */
    comboMultiplier: number;
    /** 是否暴击 */
    isCritical: boolean;
    /** 伤害位置（用于飘字） */
    position: Vec2;
}

@ccclass('DamageCalculator2D')
export class DamageCalculator2D extends Component {

    // ─── 属性 ───────────────────────────────────────────
    @property({ tooltip: '基础伤害值', min: 1 })
    public baseDamage: number = 10;

    @property({ tooltip: '蓄力最小倍率', min: 1.0 })
    public minChargeMultiplier: number = 1.0;

    @property({ tooltip: '蓄力最大倍率', min: 1.0, max: 10.0 })
    public maxChargeMultiplier: number = 3.0;

    @property({ tooltip: '弱点命中倍率', min: 1.0, max: 10.0 })
    public weakPointMultiplier: number = 2.5;

    @property({ tooltip: '暴击倍率（在弱点倍率基础上额外乘）', min: 1.0, max: 5.0 })
    public criticalMultiplier: number = 1.5;

    @property({ tooltip: '暴击触发概率（对齐完美时）', min: 0, max: 1 })
    public criticalChance: number = 0.5;

    @property({ tooltip: '连击加成系数（每连击增加的伤害比例）', min: 0, max: 0.5 })
    public comboBonusRate: number = 0.1;

    @property({ tooltip: '连击最大加成倍率', min: 1.0, max: 5.0 })
    public maxComboMultiplier: number = 3.0;

    @property({ tooltip: '连击重置时间（秒），超过此时间未命中则重置连击', min: 0.5 })
    public comboResetTime: number = 2.0;

    // ─── 内部状态 ────────────────────────────────────────
    private _alignmentSystem: AlignmentSystem2D | null = null;

    /** 当前连击数 */
    private _comboCount: number = 0;

    /** 上次命中时间 */
    private _lastHitTime: number = 0;

    /** 总伤害统计 */
    private _totalDamage: number = 0;

    /** 总命中次数 */
    private _totalHits: number = 0;

    // ─── 生命周期 ─────────────────────────────────────────

    onLoad(): void {
        this._alignmentSystem = this.node.scene.getComponentInChildren(AlignmentSystem2D);
    }

    update(dt: number): void {
        // 连击超时重置
        if (this._comboCount > 0) {
            const now = Date.now() / 1000;
            if (now - this._lastHitTime > this.comboResetTime) {
                this._comboCount = 0;
            }
        }
    }

    // ─── 公开接口 ─────────────────────────────────────────

    /**
     * 计算普通射击伤害
     * @param position 命中位置
     * @param isWeakPoint 是否命中弱点
     */
    public calculateNormalDamage(position: Vec2, isWeakPoint: boolean): DamageResult {
        return this._calculateDamage(1.0, position, isWeakPoint, false);
    }

    /**
     * 计算蓄力射击伤害
     * @param chargeProgress 蓄力进度 [0, 1]
     * @param position 命中位置
     * @param isWeakPoint 是否命中弱点
     */
    public calculateChargedDamage(chargeProgress: number, position: Vec2, isWeakPoint: boolean): DamageResult {
        const chargeMult = this.minChargeMultiplier + chargeProgress * (this.maxChargeMultiplier - this.minChargeMultiplier);
        return this._calculateDamage(chargeMult, position, isWeakPoint, true);
    }

    /** 获取当前连击数 */
    public get comboCount(): number {
        return this._comboCount;
    }

    /** 获取总伤害统计 */
    public get totalDamage(): number {
        return this._totalDamage;
    }

    /** 获取总命中次数 */
    public get totalHits(): number {
        return this._totalHits;
    }

    /**
     * 重置统计（新 Boss 战开始时）
     */
    public resetStats(): void {
        this._comboCount = 0;
        this._totalDamage = 0;
        this._totalHits = 0;
    }

    // ─── 内部方法 ─────────────────────────────────────────

    /** 统一伤害计算管线 */
    private _calculateDamage(
        chargeMultiplier: number,
        position: Vec2,
        isWeakPoint: boolean,
        isCharged: boolean
    ): DamageResult {
        // 1. 对齐倍率
        let alignMultiplier = 1.0;
        let isCritical = false;
        if (this._alignmentSystem && this._alignmentSystem.isAligned) {
            alignMultiplier = this._alignmentSystem.damageMultiplier;
            // 完美对齐时概率触发暴击
            if (this._alignmentSystem.isPerfectAligned && Math.random() < this.criticalChance) {
                isCritical = true;
            }
        }

        // 2. 弱点倍率
        const weakMult = isWeakPoint ? this.weakPointMultiplier : 1.0;

        // 3. 连击倍率
        this._comboCount++;
        this._lastHitTime = Date.now() / 1000;
        const comboMult = Math.min(
            1.0 + (this._comboCount - 1) * this.comboBonusRate,
            this.maxComboMultiplier
        );

        // 4. 暴击额外倍率
        const critMult = isCritical ? this.criticalMultiplier : 1.0;

        // 5. 计算最终伤害
        const damage = Math.floor(
            this.baseDamage * chargeMultiplier * alignMultiplier * weakMult * comboMult * critMult
        );

        // 6. 更新统计
        this._totalDamage += damage;
        this._totalHits++;

        // 7. 确定伤害类型
        let type = DamageType.Normal;
        if (isCritical) {
            type = DamageType.Critical;
        } else if (isWeakPoint) {
            type = DamageType.WeakPoint;
        } else if (isCharged) {
            type = DamageType.Charged;
        }

        return {
            damage,
            type,
            baseDamage: this.baseDamage,
            chargeMultiplier,
            alignMultiplier,
            weakPointMultiplier: weakMult,
            comboMultiplier: comboMult,
            isCritical,
            position,
        };
    }
}