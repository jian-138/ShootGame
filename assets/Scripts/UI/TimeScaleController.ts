/**
 * TimeScaleController - 时间缩放控制器
 * 
 * 职责：
 * 1. 安全地修改 director.timeScale
 * 2. 管理缩放请求栈（多个系统可能同时请求时间缩放）
 * 3. 确保 UI 动画使用 unscaledDeltaTime 不受影响
 * 4. 提供平滑过渡（渐进减速/恢复）
 */

import { _decorator, Component, director } from 'cc';
const { ccclass, property } = _decorator;

/** 时间缩放请求 */
interface TimeScaleRequest {
    /** 请求 ID */
    id: string;
    /** 请求的时间缩放值 (0~1) */
    scale: number;
    /** 优先级 (越大越优先) */
    priority: number;
}

@ccclass('TimeScaleController')
export class TimeScaleController extends Component {

    // ─── 属性 ───────────────────────────────────────────
    @property({ tooltip: '时间缩放过渡速度 (每秒变化量)', min: 0.5, max: 10.0 })
    public transitionSpeed: number = 4.0;

    @property({ tooltip: '一笔画模式下的时间缩放值', min: 0.05, max: 0.5 })
    public patternTimeScale: number = 0.2;

    // ─── 运行时状态 ──────────────────────────────────────
    private _requests: TimeScaleRequest[] = [];
    private _currentScale: number = 1.0;
    private _targetScale: number = 1.0;
    private _requestIdCounter: number = 0;

    // ─── 单例访问 ────────────────────────────────────────
    private static _instance: TimeScaleController | null = null;

    public static get instance(): TimeScaleController | null {
        return TimeScaleController._instance;
    }

    // ─── 生命周期 ─────────────────────────────────────────

    onLoad(): void {
        TimeScaleController._instance = this;
    }

    onDestroy(): void {
        if (TimeScaleController._instance === this) {
            TimeScaleController._instance = null;
        }
        // 恢复正常时间流速
        director.timeScale = 1.0;
    }

    update(dt: number): void {
        // 计算目标缩放值（取优先级最高的请求）
        this._targetScale = this._calculateTargetScale();

        // 平滑过渡
        if (Math.abs(this._currentScale - this._targetScale) > 0.001) {
            if (this._currentScale < this._targetScale) {
                this._currentScale = Math.min(
                    this._currentScale + this.transitionSpeed * dt,
                    this._targetScale
                );
            } else {
                this._currentScale = Math.max(
                    this._currentScale - this.transitionSpeed * dt,
                    this._targetScale
                );
            }
        } else {
            this._currentScale = this._targetScale;
        }

        // 应用到 director
        director.timeScale = this._currentScale;
    }

    // ─── 公开接口 ─────────────────────────────────────────

    /**
     * 请求时间缩放
     * @param scale 缩放值 (0~1, 1=正常速度)
     * @param priority 优先级 (默认0)
     * @returns 请求 ID，用于后续移除
     */
    public requestTimeScale(scale: number, priority: number = 0): string {
        const id = `tsr_${this._requestIdCounter++}`;
        this._requests.push({ id, scale: Math.max(0, Math.min(1, scale)), priority });
        return id;
    }

    /**
     * 移除时间缩放请求
     * @param id 请求 ID
     */
    public removeRequest(id: string): void {
        const index = this._requests.findIndex(r => r.id === id);
        if (index !== -1) {
            this._requests.splice(index, 1);
        }
    }

    /**
     * 清除所有请求，恢复正常时间流速
     */
    public clearAll(): void {
        this._requests.length = 0;
    }

    /** 当前实际时间缩放值 */
    public get currentScale(): number {
        return this._currentScale;
    }

    /** 目标时间缩放值 */
    public get targetScale(): number {
        return this._targetScale;
    }

    /** 是否正在减速中 */
    public get isSlowingDown(): boolean {
        return this._currentScale < 0.99;
    }

    // ─── 内部方法 ─────────────────────────────────────────

    /** 计算目标缩放值 */
    private _calculateTargetScale(): number {
        if (this._requests.length === 0) {
            return 1.0;
        }

        // 取优先级最高的请求（优先级相同时取最小缩放值）
        let best = this._requests[0];
        for (let i = 1; i < this._requests.length; i++) {
            const req = this._requests[i];
            if (req.priority > best.priority ||
                (req.priority === best.priority && req.scale < best.scale)) {
                best = req;
            }
        }

        return best.scale;
    }
}