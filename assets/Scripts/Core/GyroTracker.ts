/**
 * GyroTracker - 陀螺仪数据追踪器 (2D 版)
 * 
 * 职责：
 * 1. 监听 tt.onDeviceMotionChange，将异步陀螺仪数据写入缓冲区
 * 2. 提供 lateUpdate 中同步读取的接口，避免画面撕裂
 * 3. 陀螺仪零点校准（启动时 & 手动校准）
 * 4. 平滑滤波（Lerp），防止准头晃动
 * 5. 输出 Vec2 倾斜量 (gamma→x, beta→y)，用于 2D 视差背景和对齐系统
 * 
 * 性能注意：所有 Vec2 均为预分配成员变量，update 中不创建新对象
 */

import { _decorator, Component, Vec2 } from 'cc';
const { ccclass, property } = _decorator;

/** 设备运动数据结构（对应抖音 tt.onDeviceMotionChange 回调） */
export interface DeviceMotionData {
    alpha: number; // Z 轴旋转 [0, 360)
    beta: number;  // X 轴旋转 [-180, 180)
    gamma: number; // Y 轴旋转 [-90, 90)
}

@ccclass('GyroTracker')
export class GyroTracker extends Component {

    // ─── 属性 ───────────────────────────────────────────
    @property({ tooltip: '陀螺仪灵敏度，值越大映射偏移越大', min: 0.1, max: 5.0 })
    public sensitivity: number = 1.5;

    @property({ tooltip: '平滑滤波系数 (0=无平滑, 1=极平滑)', min: 0.0, max: 0.95 })
    public smoothing: number = 0.3;

    @property({ tooltip: '垂直方向最大倾斜角度 (度)', min: 10, max: 90 })
    public verticalClamp: number = 45;

    @property({ tooltip: '水平方向最大倾斜角度 (度)', min: 10, max: 180 })
    public horizontalClamp: number = 60;

    @property({ tooltip: '校准采样帧数，越大校准越准但越慢', min: 10, max: 120 })
    public calibrateSamples: number = 30;

    // ─── 缓冲区 ─────────────────────────────────────────
    /** 异步写入的原始陀螺仪数据（缓冲区） */
    private _rawAlpha: number = 0;
    private _rawBeta: number = 0;
    private _rawGamma: number = 0;
    private _hasNewData: boolean = false;

    // ─── 校准偏移 ────────────────────────────────────────
    private _calibAlpha: number = 0;
    private _calibBeta: number = 0;
    private _calibGamma: number = 0;
    private _isCalibrating: boolean = false;
    private _calibAccumAlpha: number = 0;
    private _calibAccumBeta: number = 0;
    private _calibAccumGamma: number = 0;
    private _calibCount: number = 0;

    // ─── 预分配输出向量 (2D) ────────────────────────────
    /** 当前帧计算后的目标倾斜量 (gamma→x, beta→y) */
    private _targetOffset: Vec2 = new Vec2();
    /** 上一帧平滑后的倾斜量 */
    private _smoothedOffset: Vec2 = new Vec2();
    /** 最终输出倾斜量 */
    private _outputOffset: Vec2 = new Vec2();

    /** 陀螺仪是否可用 */
    private _gyroAvailable: boolean = false;

    /** 抖音 SDK 陀螺仪回调引用（用于销毁时移除） */
    private _deviceMotionCallback: ((res: any) => void) | null = null;

    // ─── 生命周期 ─────────────────────────────────────────

    onLoad(): void {
        this._gyroAvailable = this._checkGyroAvailable();
        if (this._gyroAvailable) {
            this._startDeviceMotion();
        }
    }

    onDestroy(): void {
        this._stopDeviceMotion();
    }

    /**
     * 在 lateUpdate 中统一同步倾斜数据，避免异步数据导致画面撕裂。
     * 外部（BossBackground2D、AlignmentSystem2D）应在 lateUpdate 之后调用 getTiltOffset() 读取。
     */
    lateUpdate(dt: number): void {
        if (!this._hasNewData) return;
        this._hasNewData = false;

        // 1. 校准采样中
        if (this._isCalibrating) {
            this._calibAccumAlpha += this._rawAlpha;
            this._calibAccumBeta += this._rawBeta;
            this._calibAccumGamma += this._rawGamma;
            this._calibCount++;
            if (this._calibCount >= this.calibrateSamples) {
                this._calibAlpha = this._calibAccumAlpha / this._calibCount;
                this._calibBeta = this._calibAccumBeta / this._calibCount;
                this._calibGamma = this._calibAccumGamma / this._calibCount;
                this._isCalibrating = false;
                this._calibCount = 0;
                this._calibAccumAlpha = 0;
                this._calibAccumBeta = 0;
                this._calibAccumGamma = 0;
            }
            return; // 校准期间不更新目标偏移
        }

        // 2. 计算校准后的偏移量
        //    gamma → 水平倾斜 (x轴)，beta → 垂直倾斜 (y轴)
        let deltaGamma = (this._rawGamma - this._calibGamma) * this.sensitivity;
        let deltaBeta = (this._rawBeta - this._calibBeta) * this.sensitivity;

        // 3. 角度限制
        deltaGamma = this._clampAngle(deltaGamma, -this.horizontalClamp, this.horizontalClamp);
        deltaBeta = this._clampAngle(deltaBeta, -this.verticalClamp, this.verticalClamp);

        // 4. 设置目标 2D 偏移量 (x=水平gamma, y=垂直beta)
        //    归一化到 [-1, 1] 范围，方便外部使用
        Vec2.set(
            this._targetOffset,
            -deltaGamma / this.horizontalClamp,  // 水平：左倾为正
            deltaBeta / this.verticalClamp        // 垂直：上倾为正
        );

        // 5. Lerp 平滑
        const lerpFactor = 1.0 - this.smoothing;
        Vec2.lerp(this._smoothedOffset, this._smoothedOffset, this._targetOffset, lerpFactor);

        // 6. 输出
        Vec2.copy(this._outputOffset, this._smoothedOffset);
    }

    // ─── 公开接口 ─────────────────────────────────────────

    /**
     * 获取当前帧的 2D 倾斜偏移量 (x, y)
     * x: 水平倾斜 [-1, 1]，左倾为正
     * y: 垂直倾斜 [-1, 1]，上倾为正
     * 注意：应在 lateUpdate 之后读取
     */
    public getTiltOffset(): Readonly<Vec2> {
        return this._outputOffset;
    }

    /** 陀螺仪是否可用 */
    public get isGyroAvailable(): boolean {
        return this._gyroAvailable;
    }

    /**
     * 触发零点校准
     * 校准期间约 calibrateSamples 帧内不更新偏移
     */
    public calibrate(): void {
        this._isCalibrating = true;
        this._calibCount = 0;
        this._calibAccumAlpha = 0;
        this._calibAccumBeta = 0;
        this._calibAccumGamma = 0;
    }

    /** 是否正在校准中 */
    public get isCalibrating(): boolean {
        return this._isCalibrating;
    }

    // ─── 内部方法 ─────────────────────────────────────────

    /** 检测陀螺仪可用性 */
    private _checkGyroAvailable(): boolean {
        // 抖音环境
        if (typeof tt !== 'undefined' && tt.onDeviceMotionChange) {
            return true;
        }
        // 浏览器环境 (调试用)
        if (typeof window !== 'undefined' && window.DeviceMotionEvent) {
            return true;
        }
        return false;
    }

    /** 启动设备运动监听 */
    private _startDeviceMotion(): void {
        // ── 抖音小游戏环境 ──
        if (typeof tt !== 'undefined') {
            // 先申请权限
            try {
                if (typeof tt.authorize === 'function') {
                    tt.authorize({
                        scope: 'scope.deviceMotion',
                        success: () => { this._registerTtCallback(); },
                        fail: () => { console.warn('[GyroTracker] 陀螺仪权限被拒绝'); }
                    });
                } else {
                    this._registerTtCallback();
                }
            } catch (e) {
                console.warn('[GyroTracker] 抖音陀螺仪启动异常:', e);
            }
            // 启动陀螺仪
            if (tt.startDeviceMotionListening) {
                try { tt.startDeviceMotionListening({ interval: 'game' }); } catch (e) { /* ignore */ }
            }
            return;
        }

        // ── 浏览器环境 (Editor/调试) ──
        if (typeof window !== 'undefined' && window.DeviceMotionEvent) {
            // iOS 13+ 需要用户授权
            if (typeof (DeviceMotionEvent as any).requestPermission === 'function') {
                (DeviceMotionEvent as any).requestPermission()
                    .then((state: string) => {
                        if (state === 'granted') {
                            window.addEventListener('deviceorientation', this._onBrowserOrientation.bind(this));
                        }
                    })
                    .catch(console.warn);
            } else {
                window.addEventListener('deviceorientation', this._onBrowserOrientation.bind(this));
            }
        }
    }

    /** 注册抖音陀螺仪回调 */
    private _registerTtCallback(): void {
        this._deviceMotionCallback = (res: any) => {
            this._onDeviceMotion(res.alpha, res.beta, res.gamma);
        };
        tt.onDeviceMotionChange(this._deviceMotionCallback);
    }

    /** 停止设备运动监听 */
    private _stopDeviceMotion(): void {
        if (typeof tt !== 'undefined') {
            if (this._deviceMotionCallback) {
                try { tt.offDeviceMotionChange(this._deviceMotionCallback); } catch (e) { /* ignore */ }
                this._deviceMotionCallback = null;
            }
            if (tt.stopDeviceMotionListening) {
                try { tt.stopDeviceMotionListening(); } catch (e) { /* ignore */ }
            }
        }
    }

    /** 陀螺仪数据回调 — 仅写入缓冲区，不做计算 */
    private _onDeviceMotion(alpha: number, beta: number, gamma: number): void {
        this._rawAlpha = alpha;
        this._rawBeta = beta;
        this._rawGamma = gamma;
        this._hasNewData = true;
    }

    /** 浏览器 deviceorientation 回调 */
    private _onBrowserOrientation(e: DeviceOrientationEvent): void {
        this._onDeviceMotion(e.alpha || 0, e.beta || 0, e.gamma || 0);
    }

    /** 将角度限制在 [min, max] 范围内 */
    private _clampAngle(angle: number, min: number, max: number): number {
        if (angle < min) return min;
        if (angle > max) return max;
        return angle;
    }
}