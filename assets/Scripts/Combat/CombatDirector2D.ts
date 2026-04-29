/**
 * CombatDirector2D - 2D战斗总控
 * 
 * 职责（整合原 BossSystem + WeaponSystem + ChargeController + CameraMotor + CameraShaker）：
 * 1. 战斗阶段管理（待机→开战→循环→胜利/失败）
 * 2. 协调各子系统：RecoilSystem2D / DamageCalculator2D / AlignmentSystem2D / PathGenerator2D
 * 3. 相机控制：2D 相机跟随 + 震动
 * 4. 蓄力流程：蓄力中→释放→伤害计算→后坐力
 * 5. Boss 弱点切换与激活
 * 6. 时间缩放（慢动作）
 * 
 * 2D 适配：
 * - 相机使用正交投影，仅 (x, y) 平移
 * - 震动使用 Vec2 偏移而非 Vec3
 * - Boss 从右侧进入，玩家在左侧
 */

import { _decorator, Component, Node, Vec2, Vec3, Camera, UITransform, director } from 'cc';
import { RecoilSystem2D } from './RecoilSystem2D';
import { DamageCalculator2D, DamageResult, DamageType } from './DamageCalculator2D';
import { AlignmentSystem2D } from '../Boss/AlignmentSystem2D';
import { BossBackground2D } from '../Boss/BossBackground2D';
import { PathGenerator2D, LinkResult } from '../UI/PathGenerator2D';
import { TimeScaleController } from '../UI/TimeScaleController';
const { ccclass, property } = _decorator;

/** 战斗阶段 */
export enum CombatPhase {
    /** 待机（未开始） */
    Idle = 0,
    /** Boss 入场 */
    BossEnter = 1,
    /** 战斗中 */
    Fighting = 2,
    /** 蓄力爆发（慢动作） */
    ChargeBurst = 3,
    /** 一笔画阶段 */
    PatternPhase = 4,
    /** Boss 死亡 */
    BossDeath = 5,
    /** 胜利 */
    Victory = 6,
    /** 失败 */
    Defeat = 7,
}

/** 弱点数据 */
export interface WeakPointData {
    node: Node;
    hp: number;
    maxHp: number;
    isActive: boolean;
}

@ccclass('CombatDirector2D')
export class CombatDirector2D extends Component {

    // ─── 属性 ───────────────────────────────────────────
    @property({ type: Node, tooltip: 'Boss 根节点' })
    public bossNode: Node | null = null;

    @property({ type: Node, tooltip: '玩家节点' })
    public playerNode: Node | null = null;

    @property({ type: Camera, tooltip: '主相机' })
    public mainCamera: Camera | null = null;

    @property({ type: Node, tooltip: '弱点节点列表' })
    public weakPoints: Node[] = [];

    @property({ tooltip: 'Boss 总血量', min: 100 })
    public bossTotalHp: number = 1000;

    @property({ tooltip: 'Boss 入场时长 (秒)', min: 0.5 })
    public bossEnterDuration: number = 2.0;

    @property({ tooltip: 'Boss 入场起始 X 坐标' })
    public bossEnterStartX: number = 800;

    @property({ tooltip: 'Boss 入场目标 X 坐标' })
    public bossEnterTargetX: number = 300;

    @property({ tooltip: '相机震动强度', min: 0 })
    public cameraShakeIntensity: number = 8;

    @property({ tooltip: '相机震动衰减速度', min: 1 })
    public cameraShakeDecay: number = 10;

    @property({ tooltip: '蓄力慢动作时间缩放', min: 0.05, max: 0.5 })
    public chargeSlowMotionScale: number = 0.2;

    @property({ tooltip: '蓄力慢动作持续时长 (秒)', min: 0.1 })
    public chargeSlowMotionDuration: number = 0.5;

    @property({ tooltip: '自动射击间隔 (秒)', min: 0.05 })
    public autoFireInterval: number = 0.15;

    // ─── 子系统引用 ──────────────────────────────────────
    private _recoilSystem: RecoilSystem2D | null = null;
    private _damageCalculator: DamageCalculator2D | null = null;
    private _alignmentSystem: AlignmentSystem2D | null = null;
    private _background: BossBackground2D | null = null;
    private _pathGenerator: PathGenerator2D | null = null;
    private _timeScaleController: TimeScaleController | null = null;

    // ─── 内部状态 ────────────────────────────────────────
    private _phase: CombatPhase = CombatPhase.Idle;
    private _bossHp: number = 0;
    private _currentWeakPointIndex: number = 0;

    /** 相机震动偏移 */
    private _shakeOffset: Vec2 = new Vec2();
    private _shakeMagnitude: number = 0;

    /** 相机基础位置 */
    private _cameraBasePos: Vec3 = new Vec3();

    /** 蓄力进度 [0, 1] */
    private _chargeProgress: number = 0;

    /** 是否正在蓄力 */
    private _isCharging: boolean = false;

    /** 自动射击计时器 */
    private _autoFireTimer: number = 0;

    /** Boss 入场计时器 */
    private _enterTimer: number = 0;

    /** 慢动作计时器 */
    private _slowMotionTimer: number = 0;

    /** 时间缩放请求 ID */
    private _timeScaleRequestId: string = '';

    /** 弱点数据列表 */
    private _weakPointDataList: WeakPointData[] = [];

    // ─── 生命周期 ─────────────────────────────────────────

    onLoad(): void {
        // 获取子系统引用
        this._recoilSystem = this.node.getComponentInChildren(RecoilSystem2D);
        this._damageCalculator = this.node.getComponentInChildren(DamageCalculator2D);
        this._alignmentSystem = this.node.getComponentInChildren(AlignmentSystem2D);
        this._background = this.node.scene.getComponentInChildren(BossBackground2D);
        this._pathGenerator = this.node.scene.getComponentInChildren(PathGenerator2D);
        this._timeScaleController = this.node.getComponentInChildren(TimeScaleController);

        // 初始化相机基础位置
        if (this.mainCamera) {
            Vec3.copy(this._cameraBasePos, this.mainCamera.node.position);
        }

        // 初始化弱点数据
        this._initWeakPoints();
    }

    update(dt: number): void {
        const scaledDt = dt; // 使用未缩放的 dt 驱动逻辑

        switch (this._phase) {
            case CombatPhase.BossEnter:
                this._updateBossEnter(scaledDt);
                break;
            case CombatPhase.Fighting:
                this._updateFighting(scaledDt);
                break;
            case CombatPhase.ChargeBurst:
                this._updateChargeBurst(scaledDt);
                break;
            case CombatPhase.PatternPhase:
                // 一笔画阶段等待 PathGenerator2D 回调
                break;
            case CombatPhase.BossDeath:
                this._updateBossDeath(scaledDt);
                break;
        }

        // 更新相机震动
        this._updateCameraShake(scaledDt);

        // 更新相机位置
        this._updateCameraPosition();
    }

    // ─── 公开接口 ─────────────────────────────────────────

    /** 开始 Boss 战 */
    public startCombat(): void {
        this._bossHp = this.bossTotalHp;
        this._phase = CombatPhase.BossEnter;
        this._enterTimer = 0;

        // 激活 Boss 背景
        if (this._background) {
            this._background.activateBossBackground();
        }

        // 重置伤害统计
        if (this._damageCalculator) {
            this._damageCalculator.resetStats();
        }

        // Boss 初始位置
        if (this.bossNode) {
            this.bossNode.setPosition(this.bossEnterStartX, 0, 0);
        }
    }

    /** 获取当前战斗阶段 */
    public get phase(): CombatPhase {
        return this._phase;
    }

    /** 获取 Boss 当前血量 */
    public get bossHp(): number {
        return this._bossHp;
    }

    /** 获取 Boss 血量百分比 [0, 1] */
    public get bossHpPercent(): number {
        return this.bossTotalHp > 0 ? this._bossHp / this.bossTotalHp : 0;
    }

    /** 开始蓄力 */
    public startCharge(): void {
        if (this._phase !== CombatPhase.Fighting) return;
        this._isCharging = true;
        this._chargeProgress = 0;
    }

    /** 释放蓄力 */
    public releaseCharge(): void {
        if (!this._isCharging) return;
        this._isCharging = false;

        // 触发蓄力射击
        this._fireChargedShot();

        // 进入蓄力爆发阶段（慢动作）
        this._phase = CombatPhase.ChargeBurst;
        this._slowMotionTimer = 0;

        if (this._timeScaleController) {
            // 移除之前的请求（如有）
            if (this._timeScaleRequestId) {
                this._timeScaleController.removeRequest(this._timeScaleRequestId);
            }
            this._timeScaleRequestId = this._timeScaleController.requestTimeScale(this.chargeSlowMotionScale, 10);
        }
    }

    /** 触发相机震动 */
    public shakeCamera(intensity?: number): void {
        this._shakeMagnitude = intensity || this.cameraShakeIntensity;
    }

    /** 开始一笔画阶段 */
    public startPatternPhase(): void {
        this._phase = CombatPhase.PatternPhase;
        if (this._pathGenerator) {
            this._pathGenerator.generatePath();
            this._pathGenerator.setOnComplete((result: LinkResult) => {
                this._onPatternComplete(result);
            });
        }
    }

    // ─── 阶段更新 ─────────────────────────────────────────

    /** Boss 入场动画 */
    private _updateBossEnter(dt: number): void {
        this._enterTimer += dt;
        const progress = Math.min(this._enterTimer / this.bossEnterDuration, 1.0);

        // 缓动函数 (ease-out)
        const eased = 1 - Math.pow(1 - progress, 3);

        if (this.bossNode) {
            const x = this.bossEnterStartX + (this.bossEnterTargetX - this.bossEnterStartX) * eased;
            this.bossNode.setPosition(x, 0, 0);
        }

        if (progress >= 1.0) {
            this._phase = CombatPhase.Fighting;
            this._activateNextWeakPoint();
        }
    }

    /** 战斗阶段更新 */
    private _updateFighting(dt: number): void {
        // 蓄力更新
        if (this._isCharging) {
            this._chargeProgress = Math.min(this._chargeProgress + dt * 0.8, 1.0);
            if (this._recoilSystem) {
                this._recoilSystem.setChargeProgress(this._chargeProgress);
            }
        }

        // 自动射击
        this._autoFireTimer += dt;
        if (this._autoFireTimer >= this.autoFireInterval && !this._isCharging) {
            this._autoFireTimer = 0;
            this._fireNormalShot();
        }
    }

    /** 蓄力爆发阶段 */
    private _updateChargeBurst(dt: number): void {
        this._slowMotionTimer += dt;
        if (this._slowMotionTimer >= this.chargeSlowMotionDuration) {
            // 恢复正常时间：移除慢动作请求
            if (this._timeScaleController && this._timeScaleRequestId) {
                this._timeScaleController.removeRequest(this._timeScaleRequestId);
                this._timeScaleRequestId = '';
            }
            this._phase = CombatPhase.Fighting;
        }
    }

    /** Boss 死亡阶段 */
    private _updateBossDeath(dt: number): void {
        // 简单的消失动画
        if (this.bossNode) {
            const scale = this.bossNode.scale;
            const newScale = Math.max(scale.x - dt * 0.5, 0);
            this.bossNode.setScale(newScale, newScale, newScale);
            if (newScale <= 0) {
                this._phase = CombatPhase.Victory;
                if (this._background) {
                    this._background.deactivateBossBackground();
                }
            }
        }
    }

    // ─── 射击处理 ─────────────────────────────────────────

    /** 普通射击 */
    private _fireNormalShot(): void {
        if (!this._damageCalculator) return;

        // 后坐力
        if (this._recoilSystem) {
            this._recoilSystem.fireRecoil();
        }

        // 判断是否命中弱点
        const currentWp = this._getCurrentActiveWeakPoint();
        const isWeakPoint = currentWp !== null && Math.random() < 0.3; // 30% 弱点命中率

        // 计算伤害
        const hitPos = currentWp
            ? new Vec2(currentWp.worldPosition.x, currentWp.worldPosition.y)
            : new Vec2(
                this.bossNode ? this.bossNode.worldPosition.x : 0,
                this.bossNode ? this.bossNode.worldPosition.y : 0
            );

        const result = this._damageCalculator.calculateNormalDamage(hitPos, isWeakPoint);
        this._applyDamage(result);
    }

    /** 蓄力射击 */
    private _fireChargedShot(): void {
        if (!this._damageCalculator) return;

        // 蓄力后坐力
        if (this._recoilSystem) {
            this._recoilSystem.fireChargedRecoil();
        }

        // 相机震动
        this.shakeCamera(this.cameraShakeIntensity * 2);

        // 蓄力射击必定命中弱点（如果弱点激活）
        const currentWp = this._getCurrentActiveWeakPoint();
        const isWeakPoint = currentWp !== null;

        const hitPos = currentWp
            ? new Vec2(currentWp.worldPosition.x, currentWp.worldPosition.y)
            : new Vec2(
                this.bossNode ? this.bossNode.worldPosition.x : 0,
                this.bossNode ? this.bossNode.worldPosition.y : 0
            );

        const result = this._damageCalculator.calculateChargedDamage(this._chargeProgress, hitPos, isWeakPoint);
        this._applyDamage(result);

        // 重置蓄力
        this._chargeProgress = 0;
    }

    /** 应用伤害到 Boss */
    private _applyDamage(result: DamageResult): void {
        this._bossHp -= result.damage;
        if (this._bossHp <= 0) {
            this._bossHp = 0;
            this._phase = CombatPhase.BossDeath;
        }

        // 弱点伤害处理
        if (result.isCritical || result.type === DamageType.WeakPoint) {
            const currentWp = this._getCurrentActiveWeakPoint();
            if (currentWp) {
                const wpData = this._weakPointDataList[this._currentWeakPointIndex];
                if (wpData) {
                    wpData.hp -= result.damage;
                    if (wpData.hp <= 0) {
                        wpData.isActive = false;
                        this._activateNextWeakPoint();
                    }
                }
            }
        }

        // 小幅震动
        if (result.type === DamageType.Critical) {
            this.shakeCamera(this.cameraShakeIntensity * 1.5);
        }
    }

    // ─── 弱点管理 ─────────────────────────────────────────

    /** 初始化弱点数据 */
    private _initWeakPoints(): void {
        this._weakPointDataList = [];
        for (const wpNode of this.weakPoints) {
            this._weakPointDataList.push({
                node: wpNode,
                hp: 100,
                maxHp: 100,
                isActive: false,
            });
            wpNode.active = false;
        }
    }

    /** 激活下一个弱点 */
    private _activateNextWeakPoint(): void {
        // 停用当前弱点
        if (this._currentWeakPointIndex < this._weakPointDataList.length) {
            const current = this._weakPointDataList[this._currentWeakPointIndex];
            if (current) {
                current.isActive = false;
                current.node.active = false;
            }
        }

        // 激活下一个
        this._currentWeakPointIndex++;
        if (this._currentWeakPointIndex < this._weakPointDataList.length) {
            const next = this._weakPointDataList[this._currentWeakPointIndex];
            next.isActive = true;
            next.node.active = true;
            next.hp = next.maxHp;

            // 更新对齐系统目标
            if (this._alignmentSystem) {
                this._alignmentSystem.setTargetWeakPoint(next.node);
            }
        } else {
            // 所有弱点已击破 → 进入一笔画阶段或直接胜利
            if (this._pathGenerator) {
                this.startPatternPhase();
            }
        }
    }

    /** 获取当前激活的弱点节点 */
    private _getCurrentActiveWeakPoint(): Node | null {
        if (this._currentWeakPointIndex < this._weakPointDataList.length) {
            const wpData = this._weakPointDataList[this._currentWeakPointIndex];
            if (wpData && wpData.isActive) {
                return wpData.node;
            }
        }
        return null;
    }

    // ─── 相机控制 ─────────────────────────────────────────

    /** 更新相机震动 */
    private _updateCameraShake(dt: number): void {
        if (this._shakeMagnitude > 0.1) {
            // 随机偏移
            Vec2.set(
                this._shakeOffset,
                (Math.random() * 2 - 1) * this._shakeMagnitude,
                (Math.random() * 2 - 1) * this._shakeMagnitude
            );
            // 衰减
            this._shakeMagnitude *= Math.exp(-this.cameraShakeDecay * dt);
        } else {
            Vec2.set(this._shakeOffset, 0, 0);
            this._shakeMagnitude = 0;
        }
    }

    /** 更新相机位置 */
    private _updateCameraPosition(): void {
        if (!this.mainCamera) return;

        // 基础位置 + 后坐力偏移 + 震动偏移
        const recoilOffset = this._recoilSystem ? this._recoilSystem.recoilOffset : 0;
        this.mainCamera.node.setPosition(
            this._cameraBasePos.x + recoilOffset + this._shakeOffset.x,
            this._cameraBasePos.y + this._shakeOffset.y,
            this._cameraBasePos.z
        );
    }

    // ─── 一笔画回调 ───────────────────────────────────────

    /** 一笔画完成回调 */
    private _onPatternComplete(result: LinkResult): void {
        if (result === LinkResult.Success) {
            // 一笔画成功 → Boss 受到大量伤害
            if (this._damageCalculator) {
                const hitPos = new Vec2(
                    this.bossNode ? this.bossNode.worldPosition.x : 0,
                    this.bossNode ? this.bossNode.worldPosition.y : 0
                );
                const result = this._damageCalculator.calculateChargedDamage(1.0, hitPos, true);
                this._applyDamage(result);
            }
            this.shakeCamera(this.cameraShakeIntensity * 3);

            // 检查是否还有弱点
            if (this._currentWeakPointIndex < this._weakPointDataList.length) {
                this._phase = CombatPhase.Fighting;
            }
        } else {
            // 失败 → 回到战斗
            this._phase = CombatPhase.Fighting;
        }
    }
}