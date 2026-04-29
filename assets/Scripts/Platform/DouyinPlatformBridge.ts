/**
 * DouyinPlatformBridge - 抖音平台桥接层
 * 
 * 职责：
 * 1. 封装所有抖音 SDK 调用，提供跨平台兼容
 * 2. 振动管理：tt.vibrateShort / tt.vibrateLong
 * 3. 录屏管理：tt.getGameRecorderManager()
 * 4. 分享管理：tt.shareAppMessage()
 * 5. 陀螺仪权限：tt.authorize({scope: 'scope.deviceMotion'})
 * 
 * 设计原则：
 * - 所有 tt.* 调用必须包裹 typeof tt !== 'undefined' 检测
 * - 提供统一的异步接口，非抖音平台返回默认值
 * - 振动防抖：避免高频调用导致振动堆叠
 */

import { _decorator, Component, sys } from 'cc';
const { ccclass, property } = _decorator;

// ─── 振动类型 ──────────────────────────────────────────

/** 振动强度等级 */
export enum VibrateType {
    Light = 0,     // 轻微振动（如UI点击）
    Medium = 1,    // 中等振动（如连线节点）
    Heavy = 2      // 重振动（如射击、弱点命中）
}

/** 振动配置 */
interface VibrateConfig {
    /** 振动持续时间 (ms)，仅 vibrateLong 使用 */
    duration: number;
    /** 冷却时间 (ms)，防止振动堆叠 */
    cooldown: number;
    /** 使用 vibrateLong 还是 vibrateShort */
    useLong: boolean;
}

// ─── 录屏状态 ──────────────────────────────────────────

export enum RecordState {
    Idle = 0,       // 空闲
    Recording = 1,  // 录制中
    Paused = 2      // 已暂停
}

/** 录屏结果 */
export interface RecordResult {
    success: boolean;
    videoPath?: string;
    duration?: number;
    error?: string;
}

// ─── 分享结果 ──────────────────────────────────────────

export interface ShareResult {
    success: boolean;
    shareTicket?: string;
    error?: string;
}

// ─── 权限结果 ──────────────────────────────────────────

export interface PermissionResult {
    granted: boolean;
    scope: string;
    error?: string;
}

@ccclass('DouyinPlatformBridge')
export class DouyinPlatformBridge extends Component {

    // ─── 属性 ───────────────────────────────────────────

    @property({ tooltip: '振动防抖间隔 (ms)', min: 10, max: 500 })
    public vibrateCooldownMs: number = 50;

    @property({ tooltip: '轻振动冷却 (ms)', min: 10, max: 500 })
    public lightCooldownMs: number = 30;

    @property({ tooltip: '中振动冷却 (ms)', min: 10, max: 500 })
    public mediumCooldownMs: number = 50;

    @property({ tooltip: '重振动冷却 (ms)', min: 10, max: 1000 })
    public heavyCooldownMs: number = 100;

    @property({ tooltip: '录屏最大时长 (秒)', min: 3, max: 300 })
    public recordMaxDuration: number = 30;

    @property({ tooltip: '录屏最短时长 (秒)', min: 1, max: 10 })
    public recordMinDuration: number = 3;

    @property({ tooltip: '是否在启动时自动请求陀螺仪权限' })
    public autoRequestGyroPermission: boolean = true;

    // ─── 运行时状态 ──────────────────────────────────────

    /** 是否在抖音平台运行 */
    private _isDouyinPlatform: boolean = false;

    /** 振动冷却计时器 (每种类型独立) */
    private _vibrateTimers: Map<VibrateType, number> = new Map();

    /** 录屏状态 */
    private _recordState: RecordState = RecordState.Idle;

    /** 录屏开始时间 */
    private _recordStartTime: number = 0;

    /** 录屏管理器引用 (抖音) */
    private _recorderManager: any = null;

    /** 陀螺仪权限是否已获取 */
    private _gyroPermissionGranted: boolean = false;

    // ─── 回调 ────────────────────────────────────────────

    /** 录屏状态变化回调 */
    public onRecordStateChanged: ((state: RecordState) => void) | null = null;

    /** 录屏完成回调 */
    public onRecordComplete: ((result: RecordResult) => void) | null = null;

    /** 分享完成回调 */
    public onShareComplete: ((result: ShareResult) => void) | null = null;

    /** 权限请求回调 */
    public onPermissionResult: ((result: PermissionResult) => void) | null = null;

    // ─── 生命周期 ─────────────────────────────────────────

    onLoad(): void {
        // 检测平台
        this._isDouyinPlatform = typeof tt !== 'undefined';

        if (this._isDouyinPlatform) {
            this._initDouyinSDK();
        }

        // 初始化振动冷却计时器
        this._vibrateTimers.set(VibrateType.Light, 0);
        this._vibrateTimers.set(VibrateType.Medium, 0);
        this._vibrateTimers.set(VibrateType.Heavy, 0);
    }

    start(): void {
        // 自动请求陀螺仪权限
        if (this.autoRequestGyroPermission) {
            this.requestGyroPermission();
        }
    }

    update(dt: number): void {
        // 更新振动冷却计时器
        const dtMs = dt * 1000;
        for (const [type, timer] of this._vibrateTimers) {
            if (timer > 0) {
                this._vibrateTimers.set(type, Math.max(0, timer - dtMs));
            }
        }
    }

    // ─── 公开接口 ─────────────────────────────────────────

    /**
     * 统一振动接口
     * 
     * 根据振动类型调用不同的抖音振动API，带防抖冷却
     * - Light:  tt.vibrateShort (最轻)
     * - Medium: tt.vibrateShort (默认)
     * - Heavy:  tt.vibrateLong  (最强)
     * 
     * @param type 振动强度等级
     */
    public vibrate(type: VibrateType = VibrateType.Medium): void {
        // 冷却检查
        const timer = this._vibrateTimers.get(type) || 0;
        if (timer > 0) return;

        if (!this._isDouyinPlatform) return;

        try {
            switch (type) {
                case VibrateType.Light:
                    tt.vibrateShort({
                        success: () => {
                            this._vibrateTimers.set(VibrateType.Light, this.lightCooldownMs);
                        }
                    });
                    break;

                case VibrateType.Medium:
                    tt.vibrateShort({
                        success: () => {
                            this._vibrateTimers.set(VibrateType.Medium, this.mediumCooldownMs);
                        }
                    });
                    break;

                case VibrateType.Heavy:
                    tt.vibrateLong({
                        success: () => {
                            this._vibrateTimers.set(VibrateType.Heavy, this.heavyCooldownMs);
                        }
                    });
                    break;
            }
        } catch (e) {
            // 振动失败不影响游戏流程
            console.warn('[PlatformBridge] 振动调用失败:', e);
        }
    }

    /**
     * 开始录屏
     * 
     * 调用 tt.getGameRecorderManager().start()
     * 仅在抖音平台可用
     */
    public startRecording(): void {
        if (!this._isDouyinPlatform) {
            console.warn('[PlatformBridge] 非抖音平台，无法录屏');
            return;
        }

        if (this._recordState === RecordState.Recording) {
            console.warn('[PlatformBridge] 录屏已在进行中');
            return;
        }

        try {
            if (!this._recorderManager) {
                this._recorderManager = tt.getGameRecorderManager();
                this._bindRecorderEvents();
            }

            this._recorderManager.start({
                duration: this.recordMaxDuration,
            });

            this._recordState = RecordState.Recording;
            this._recordStartTime = Date.now();

            if (this.onRecordStateChanged) {
                this.onRecordStateChanged(this._recordState);
            }
        } catch (e) {
            console.warn('[PlatformBridge] 启动录屏失败:', e);
        }
    }

    /**
     * 停止录屏
     */
    public stopRecording(): void {
        if (this._recordState !== RecordState.Recording) {
            console.warn('[PlatformBridge] 当前未在录屏');
            return;
        }

        try {
            const elapsed = (Date.now() - this._recordStartTime) / 1000;

            // 检查最短时长
            if (elapsed < this.recordMinDuration) {
                console.warn(`[PlatformBridge] 录屏时长不足 ${this.recordMinDuration}秒，取消录屏`);
                this._recordState = RecordState.Idle;
                if (this.onRecordStateChanged) {
                    this.onRecordStateChanged(this._recordState);
                }
                return;
            }

            this._recorderManager.stop();

            this._recordState = RecordState.Idle;

            if (this.onRecordStateChanged) {
                this.onRecordStateChanged(this._recordState);
            }
        } catch (e) {
            console.warn('[PlatformBridge] 停止录屏失败:', e);
        }
    }

    /**
     * 暂停录屏
     */
    public pauseRecording(): void {
        if (this._recordState !== RecordState.Recording) return;

        try {
            if (this._recorderManager && this._recorderManager.pause) {
                this._recorderManager.pause();
                this._recordState = RecordState.Paused;

                if (this.onRecordStateChanged) {
                    this.onRecordStateChanged(this._recordState);
                }
            }
        } catch (e) {
            console.warn('[PlatformBridge] 暂停录屏失败:', e);
        }
    }

    /**
     * 恢复录屏
     */
    public resumeRecording(): void {
        if (this._recordState !== RecordState.Paused) return;

        try {
            if (this._recorderManager && this._recorderManager.resume) {
                this._recorderManager.resume();
                this._recordState = RecordState.Recording;

                if (this.onRecordStateChanged) {
                    this.onRecordStateChanged(this._recordState);
                }
            }
        } catch (e) {
            console.warn('[PlatformBridge] 恢复录屏失败:', e);
        }
    }

    /**
     * 分享游戏
     * 
     * 调用 tt.shareAppMessage()
     * @param title 分享标题
     * @param imageUrl 分享图片 URL
     * @param query 分享参数
     */
    public share(title?: string, imageUrl?: string, query?: string): void {
        if (!this._isDouyinPlatform) {
            console.warn('[PlatformBridge] 非抖音平台，无法分享');
            return;
        }

        try {
            tt.shareAppMessage({
                title: title || '来挑战这个超酷的陀螺仪射击游戏！',
                imageUrl: imageUrl || '',
                query: query || '',
                success: () => {
                    if (this.onShareComplete) {
                        this.onShareComplete({ success: true });
                    }
                },
                fail: (err: any) => {
                    console.warn('[PlatformBridge] 分享失败:', err);
                    if (this.onShareComplete) {
                        this.onShareComplete({ success: false, error: String(err) });
                    }
                }
            });
        } catch (e) {
            console.warn('[PlatformBridge] 分享调用失败:', e);
        }
    }

    /**
     * 请求陀螺仪权限
     * 
     * 调用 tt.authorize({scope: 'scope.deviceMotion'})
     * 在抖音平台，使用陀螺仪前必须获得用户授权
     */
    public requestGyroPermission(): void {
        if (!this._isDouyinPlatform) {
            // 非抖音平台，标记为已授权（使用浏览器 DeviceOrientation）
            this._gyroPermissionGranted = true;

            if (this.onPermissionResult) {
                this.onPermissionResult({
                    granted: true,
                    scope: 'scope.deviceMotion',
                });
            }
            return;
        }

        // 先检查是否已授权
        try {
            tt.getSetting({
                success: (res: any) => {
                    if (res.authSetting && res.authSetting['scope.deviceMotion']) {
                        // 已授权
                        this._gyroPermissionGranted = true;
                        if (this.onPermissionResult) {
                            this.onPermissionResult({
                                granted: true,
                                scope: 'scope.deviceMotion',
                            });
                        }
                    } else {
                        // 未授权，发起授权请求
                        this._doRequestGyroAuth();
                    }
                },
                fail: () => {
                    // 获取设置失败，直接尝试授权
                    this._doRequestGyroAuth();
                }
            });
        } catch (e) {
            console.warn('[PlatformBridge] 权限检查失败:', e);
            // 降级：直接尝试授权
            this._doRequestGyroAuth();
        }
    }

    // ─── 属性访问 ─────────────────────────────────────────

    /** 是否在抖音平台运行 */
    public get isDouyinPlatform(): boolean {
        return this._isDouyinPlatform;
    }

    /** 陀螺仪权限是否已获取 */
    public get hasGyroPermission(): boolean {
        return this._gyroPermissionGranted;
    }

    /** 录屏状态 */
    public get recordState(): RecordState {
        return this._recordState;
    }

    /** 录屏时长 (秒) */
    public get recordDuration(): number {
        if (this._recordState !== RecordState.Recording) return 0;
        return (Date.now() - this._recordStartTime) / 1000;
    }

    // ─── 内部方法 ─────────────────────────────────────────

    /** 初始化抖音 SDK */
    private _initDouyinSDK(): void {
        try {
            // 录屏管理器
            this._recorderManager = tt.getGameRecorderManager();
            this._bindRecorderEvents();

            console.log('[PlatformBridge] 抖音 SDK 初始化完成');
        } catch (e) {
            console.warn('[PlatformBridge] 抖音 SDK 初始化失败:', e);
        }
    }

    /** 绑定录屏管理器事件 */
    private _bindRecorderEvents(): void {
        if (!this._recorderManager) return;

        try {
            this._recorderManager.onStart = () => {
                console.log('[PlatformBridge] 录屏已开始');
            };

            this._recorderManager.onStop = (res: any) => {
                console.log('[PlatformBridge] 录屏已停止');

                if (this.onRecordComplete) {
                    this.onRecordComplete({
                        success: true,
                        videoPath: res?.videoPath || '',
                        duration: (Date.now() - this._recordStartTime) / 1000,
                    });
                }
            };

            this._recorderManager.onError = (err: any) => {
                console.warn('[PlatformBridge] 录屏错误:', err);

                this._recordState = RecordState.Idle;

                if (this.onRecordComplete) {
                    this.onRecordComplete({
                        success: false,
                        error: String(err),
                    });
                }

                if (this.onRecordStateChanged) {
                    this.onRecordStateChanged(this._recordState);
                }
            };
        } catch (e) {
            console.warn('[PlatformBridge] 绑定录屏事件失败:', e);
        }
    }

    /** 执行陀螺仪授权请求 */
    private _doRequestGyroAuth(): void {
        try {
            tt.authorize({
                scope: 'scope.deviceMotion',
                success: () => {
                    this._gyroPermissionGranted = true;
                    console.log('[PlatformBridge] 陀螺仪权限已获取');

                    if (this.onPermissionResult) {
                        this.onPermissionResult({
                            granted: true,
                            scope: 'scope.deviceMotion',
                        });
                    }
                },
                fail: (err: any) => {
                    this._gyroPermissionGranted = false;
                    console.warn('[PlatformBridge] 陀螺仪权限被拒绝:', err);

                    if (this.onPermissionResult) {
                        this.onPermissionResult({
                            granted: false,
                            scope: 'scope.deviceMotion',
                            error: String(err),
                        });
                    }
                }
            });
        } catch (e) {
            console.warn('[PlatformBridge] 授权请求失败:', e);

            if (this.onPermissionResult) {
                this.onPermissionResult({
                    granted: false,
                    scope: 'scope.deviceMotion',
                    error: String(e),
                });
            }
        }
    }
}