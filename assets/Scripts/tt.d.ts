/**
 * 抖音小游戏 SDK 类型声明 (tt)
 * 仅包含本项目使用的 API 子集
 * 完整 API 参考: https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/server/api
 */

declare namespace tt {
    // ─── 设备运动 ────────────────────────────────────────
    interface DeviceMotionData {
        alpha: number; // Z 轴旋转 [0, 360)
        beta: number;  // X 轴旋转 [-180, 180)
        gamma: number; // Y 轴旋转 [-90, 90)
    }

    interface DeviceMotionOption {
        interval?: 'game' | 'ui' | 'normal';
    }

    function onDeviceMotionChange(callback: (res: DeviceMotionData) => void): void;
    function offDeviceMotionChange(callback: (res: DeviceMotionData) => void): void;
    function startDeviceMotionListening(option?: DeviceMotionOption): void;
    function stopDeviceMotionListening(): void;

    // ─── 权限 ────────────────────────────────────────────
    interface AuthorizeOption {
        scope: string;
        success?: () => void;
        fail?: (err: any) => void;
        complete?: () => void;
    }

    function authorize(option: AuthorizeOption): void;

    // ─── 振动 ────────────────────────────────────────────
    interface VibrateOption {
        success?: () => void;
        fail?: (err: any) => void;
        complete?: () => void;
    }

    function vibrateShort(option?: VibrateOption): void;
    function vibrateLong(option?: VibrateOption): void;

    // ─── 录屏 ────────────────────────────────────────────
    interface GameRecorder {
        start(option?: any): void;
        stop(option?: any): void;
        onStop(callback: (res: any) => void): void;
    }

    function getGameRecorderManager(): GameRecorder;

    // ─── 分享 ────────────────────────────────────────────
    interface ShareOption {
        title?: string;
        imageUrl?: string;
        query?: string;
        success?: () => void;
        fail?: (err: any) => void;
        complete?: () => void;
    }

    function shareAppMessage(option?: ShareOption): void;
}