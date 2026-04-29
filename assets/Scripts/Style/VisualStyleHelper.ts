/**
 * VisualStyleHelper - 极简视觉风格系统总控
 * 
 * 职责：
 * 1. 统一极简主义视觉表现：高灰阶配色、极细线条、发光效果
 * 2. 管理全局视觉参数（线条粗细、颜色主题、动画速度）
 * 3. 协调子UI组件的视觉一致性
 * 4. 提供全局风格切换接口
 * 
 * 风格规范：
 * - 线条宽度：0.5px ~ 2px（极细）
 * - 配色：高灰阶 (200-240) + 单色强调色
 * - 发光：Bloom 后处理 / 半透明叠加
 * - 动效：快速过渡 (0.1~0.3s)，ease-out
 */

import { _decorator, Component, Color, Vec2 } from 'cc';
const { ccclass, property } = _decorator;

// ─── 风格主题 ──────────────────────────────────────────

/** 视觉风格主题预设 */
export enum VisualTheme {
    Minimal = 0,      // 极简白 (默认)
    Dark = 1,         // 暗夜黑
    Neon = 2,         // 霓虹色
    Military = 3      // 军事绿
}

/** 主题配色方案 */
export interface ThemeColors {
    /** 背景色 */
    background: Color;
    /** 前景/文字色 */
    foreground: Color;
    /** 主强调色 */
    accent: Color;
    /** 次强调色 */
    accentSecondary: Color;
    /** 警告色 */
    warning: Color;
    /** 成功色 */
    success: Color;
    /** 危险色 */
    danger: Color;
    /** 线条默认色 */
    line: Color;
    /** 线条发光色 */
    lineGlow: Color;
    /** 未激活色 */
    inactive: Color;
}

// ─── 预设主题配色 ──────────────────────────────────────

const THEME_PRESETS: Map<VisualTheme, ThemeColors> = new Map([
    [VisualTheme.Minimal, {
        background: new Color(240, 240, 245, 255),
        foreground: new Color(30, 30, 40, 255),
        accent: new Color(100, 150, 255, 255),
        accentSecondary: new Color(160, 120, 255, 255),
        warning: new Color(255, 200, 50, 255),
        success: new Color(80, 220, 120, 255),
        danger: new Color(255, 70, 70, 255),
        line: new Color(180, 180, 200, 255),
        lineGlow: new Color(120, 160, 255, 100),
        inactive: new Color(200, 200, 210, 150),
    }],
    [VisualTheme.Dark, {
        background: new Color(20, 20, 30, 255),
        foreground: new Color(220, 220, 230, 255),
        accent: new Color(80, 200, 255, 255),
        accentSecondary: new Color(180, 100, 255, 255),
        warning: new Color(255, 180, 40, 255),
        success: new Color(60, 230, 140, 255),
        danger: new Color(255, 60, 80, 255),
        line: new Color(100, 100, 120, 255),
        lineGlow: new Color(80, 150, 255, 80),
        inactive: new Color(60, 60, 80, 150),
    }],
    [VisualTheme.Neon, {
        background: new Color(10, 10, 20, 255),
        foreground: new Color(240, 240, 255, 255),
        accent: new Color(0, 255, 200, 255),
        accentSecondary: new Color(255, 0, 200, 255),
        warning: new Color(255, 255, 0, 255),
        success: new Color(0, 255, 100, 255),
        danger: new Color(255, 50, 50, 255),
        line: new Color(0, 200, 180, 200),
        lineGlow: new Color(0, 255, 200, 120),
        inactive: new Color(40, 60, 80, 150),
    }],
    [VisualTheme.Military, {
        background: new Color(30, 35, 25, 255),
        foreground: new Color(180, 200, 160, 255),
        accent: new Color(120, 200, 80, 255),
        accentSecondary: new Color(200, 180, 60, 255),
        warning: new Color(230, 200, 50, 255),
        success: new Color(80, 200, 60, 255),
        danger: new Color(220, 80, 50, 255),
        line: new Color(100, 120, 80, 200),
        lineGlow: new Color(120, 200, 80, 80),
        inactive: new Color(80, 90, 70, 150),
    }],
]);

@ccclass('VisualStyleHelper')
export class VisualStyleHelper extends Component {

    // ─── 属性 ───────────────────────────────────────────

    @property({ tooltip: '当前视觉主题', enum: VisualTheme })
    public theme: VisualTheme = VisualTheme.Minimal;

    @property({ tooltip: '全局线条宽度', min: 0.5, max: 6, step: 0.5 })
    public lineWidth: number = 1.5;

    @property({ tooltip: '发光线条宽度', min: 0.5, max: 10, step: 0.5 })
    public glowLineWidth: number = 4;

    @property({ tooltip: '动画过渡速度 (秒)', min: 0.05, max: 1.0 })
    public transitionDuration: number = 0.2;

    @property({ tooltip: '极细线宽 (0.5px风格)', min: 0.5, max: 2, step: 0.1 })
    public hairlineWidth: number = 0.5;

    @property({ tooltip: '标准线宽', min: 1, max: 4, step: 0.5 })
    public standardWidth: number = 2;

    @property({ tooltip: '强调线宽', min: 2, max: 8, step: 0.5 })
    public emphasisWidth: number = 3;

    @property({ tooltip: '点阵默认半径', min: 3, max: 20 })
    public dotRadius: number = 8;

    @property({ tooltip: '点阵激活半径', min: 5, max: 30 })
    public dotActiveRadius: number = 12;

    // ─── 运行时状态 ──────────────────────────────────────

    private _currentTheme: VisualTheme = VisualTheme.Minimal;
    private _colors: ThemeColors = THEME_PRESETS.get(VisualTheme.Minimal)!;

    // ─── 回调 ────────────────────────────────────────────

    /** 主题切换回调 */
    public onThemeChanged: ((newTheme: VisualTheme, colors: ThemeColors) => void) | null = null;

    // ─── 生命周期 ─────────────────────────────────────────

    onLoad(): void {
        this._currentTheme = this.theme;
        this._colors = { ...THEME_PRESETS.get(this.theme)! };
    }

    // ─── 公开接口 ─────────────────────────────────────────

    /** 切换视觉主题 */
    public setTheme(theme: VisualTheme): void {
        if (theme === this._currentTheme) return;

        this._currentTheme = theme;
        const preset = THEME_PRESETS.get(theme);
        if (preset) {
            this._colors = { ...preset };
        }

        if (this.onThemeChanged) {
            this.onThemeChanged(theme, this._colors);
        }
    }

    /** 获取当前主题配色 */
    public get colors(): ThemeColors {
        return this._colors;
    }

    /** 获取当前主题枚举 */
    public get currentTheme(): VisualTheme {
        return this._currentTheme;
    }

    /**
     * 获取指定主题的配色（不切换当前主题）
     */
    public static getThemeColors(theme: VisualTheme): ThemeColors | undefined {
        return THEME_PRESETS.get(theme);
    }

    /**
     * 创建半透明版本的颜色
     * @param color 原始颜色
     * @param alpha 透明度 (0~255)
     */
    public static withAlpha(color: Color, alpha: number): Color {
        return new Color(color.r, color.g, color.b, alpha);
    }

    /**
     * 创建颜色插值
     * @param a 颜色A
     * @param b 颜色B
     * @param t 插值 (0~1)
     */
    public static lerpColor(a: Color, b: Color, t: number): Color {
        return new Color(
            a.r + (b.r - a.r) * t,
            a.g + (b.g - a.g) * t,
            a.b + (b.b - a.b) * t,
            a.a + (b.a - a.a) * t
        );
    }

    /**
     * 随机生成一个亮色调颜色（用于一笔画连线颜色）
     * 保证在深色和浅色背景上都有较好可见度
     */
    public static randomBrightColor(): Color {
        // HSV 方式生成：色相随机，饱和度 70-100%，明度 70-100%
        const hue = Math.random() * 360;
        const sat = 0.7 + Math.random() * 0.3;
        const val = 0.7 + Math.random() * 0.3;
        return VisualStyleHelper.hsvToRgb(hue, sat, val);
    }

    /**
     * HSV 转 RGB Color
     * @param h 色相 (0~360)
     * @param s 饱和度 (0~1)
     * @param v 明度 (0~1)
     */
    public static hsvToRgb(h: number, s: number, v: number): Color {
        const c = v * s;
        const x = c * (1 - Math.abs((h / 60) % 2 - 1));
        const m = v - c;

        let r = 0, g = 0, b = 0;
        if (h < 60) { r = c; g = x; }
        else if (h < 120) { r = x; g = c; }
        else if (h < 180) { g = c; b = x; }
        else if (h < 240) { g = x; b = c; }
        else if (h < 300) { r = x; b = c; }
        else { r = c; b = x; }

        return new Color(
            Math.round((r + m) * 255),
            Math.round((g + m) * 255),
            Math.round((b + m) * 255),
            255
        );
    }

    /**
     * Color 转 16 进制字符串
     */
    public static colorToHex(color: Color): string {
        const r = color.r.toString(16).padStart(2, '0');
        const g = color.g.toString(16).padStart(2, '0');
        const b = color.b.toString(16).padStart(2, '0');
        return `#${r}${g}${b}`;
    }
}