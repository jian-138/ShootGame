/**
 * MainMenuManager - 主菜单界面管理器（方案 B 零配置架构）
 * 
 * 职责：
 * 1. 使用 Graphics API 绘制糖果风主菜单 UI（直接绘制在 UIMainMenu 节点上）
 * 2. 紫色渐变背景 + 远景糖果山脉装饰
 * 3. 黄色"挑战模式"按钮 + 蓝色"闯关模式"按钮
 * 4. 左侧边栏菜单（每日奖励、首充礼包、排行榜、更多游戏）
 * 5. 顶部 100px 安全区域适配
 * 6. 抖音平台 tt.vibrateShort 震动反馈
 * 7. 零配置：自动查找 AutoGameMaster 和 GameLayer，无需编辑器拖拽 @property
 * 
 * 设计规范（来自 mainscreen.md）：
 * - 背景：径向渐变 中心 #7D5FFF -> 边缘 #2F3542
 * - 黄色按钮：填充线性渐变 #FFD900 -> #FFB200；描边 4px 白色；阴影 offset Y:8 #E67E22
 * - 蓝色按钮：填充线性渐变 #3498DB -> #2980B9；阴影 offset Y:8 #2471A3
 * - 字体描边：2px 亮紫色 #9B59B6
 * - SafeArea 顶部预留 100px
 */

import {
    _decorator, Component, Node, Graphics, Color, UITransform,
    view, Widget, Vec2, Label, Sprite, SpriteFrame, Size,
    Button, sys, tween, Vec3, UIOpacity,
} from 'cc';
import { AutoGameMaster } from '../AutoGameMaster';

const { ccclass, property } = _decorator;

// ─── 颜色常量 ──────────────────────────────────────────

const COL_BG_CENTER    = new Color(0x7D, 0x5F, 0xFF, 0xFF); // #7D5FFF
const COL_BG_EDGE      = new Color(0x2F, 0x35, 0x42, 0xFF); // #2F3542
const COL_BTN_YELLOW_A = new Color(0xFF, 0xD9, 0x00, 0xFF); // #FFD900
const COL_BTN_YELLOW_B = new Color(0xFF, 0xB2, 0x00, 0xFF); // #FFB200
const COL_BTN_BLUE_A   = new Color(0x34, 0x98, 0xDB, 0xFF); // #3498DB
const COL_BTN_BLUE_B   = new Color(0x29, 0x80, 0xB9, 0xFF); // #2980B9
const COL_WHITE        = new Color(0xFF, 0xFF, 0xFF, 0xFF);
const COL_SHADOW_ORANGE = new Color(0xE6, 0x7E, 0x22, 0xFF); // #E67E22
const COL_SHADOW_BLUE  = new Color(0x24, 0x71, 0xA3, 0xFF); // #2471A3
const COL_SIDEBAR_BG   = new Color(0x00, 0x00, 0x00, 0x40); // 半透明黑
const COL_STROKE_PURPLE = new Color(0x9B, 0x59, 0xB6, 0xFF); // #9B59B6
const COL_MOUNTAIN_A   = new Color(0xA0, 0x8E, 0xFF, 0x60); // 半透紫
const COL_MOUNTAIN_B   = new Color(0x6C, 0x4F, 0xE0, 0x40); // 半透深紫

// ─── 节点名称常量 ──────────────────────────────────────────

const N_SIDEBAR         = 'Sidebar';
const N_HEADER          = 'Header';
const N_CENTER          = 'CenterArea';
const N_FOOTER          = 'Footer';
const N_TITLE           = 'TitleLogo';
const N_BG_GRAPHICS     = 'BgGraphics';
const N_MOUNTAINS       = 'Mountains';

const N_BTN_CHALLENGE   = 'BtnChallenge';
const N_BTN_LEVEL       = 'BtnLevel';
const N_LABEL_LEVEL     = 'LevelLabel';

// ─── 按钮配置 ──────────────────────────────────────────

interface ButtonConfig {
    bgColorTop: Color;
    bgColorBottom: Color;
    shadowColor: Color;
    strokeColor: Color;
    text: string;
}

const CFG_CHALLENGE: ButtonConfig = {
    bgColorTop: COL_BTN_YELLOW_A,
    bgColorBottom: COL_BTN_YELLOW_B,
    shadowColor: COL_SHADOW_ORANGE,
    strokeColor: COL_WHITE,
    text: '挑战模式',
};

const CFG_LEVEL: ButtonConfig = {
    bgColorTop: COL_BTN_BLUE_A,
    bgColorBottom: COL_BTN_BLUE_B,
    shadowColor: COL_SHADOW_BLUE,
    strokeColor: COL_WHITE,
    text: '闯关模式',
};

interface SidebarItemConfig {
    label: string;
    iconChar: string; // 使用 Unicode 符号作为简易图标
}

const SIDEBAR_ITEMS_DATA: SidebarItemConfig[] = [
    { label: '每日奖励', iconChar: '🎁' },
    { label: '首充礼包', iconChar: '💎' },
    { label: '排行榜',   iconChar: '🏆' },
    { label: '更多游戏', iconChar: '📦' },
];

// ─── 安全区域 ──────────────────────────────────────────

const SAFE_AREA_TOP = 100;
const SIDEBAR_WIDTH = 160;
const SIDEBAR_ITEM_HEIGHT = 80;
const SIDEBAR_ITEM_GAP = 12;
const BTN_WIDTH = 320;
const BTN_HEIGHT = 80;
const BTN_GAP = 24;

@ccclass('MainMenuManager')
export class MainMenuManager extends Component {

    // ─── 自动查找的引用（零配置：拖入编辑器即可用） ─────

    private _autoGameMaster: AutoGameMaster | null = null;
    private _gameLayerNode: Node | null = null;

    // ─── 生命周期 ─────────────────────────────────────────

    onLoad(): void {
        // 自动查找 AutoGameMaster（挂载在 Canvas 上）
        this._autoGameMaster = this.node.parent?.getComponent(AutoGameMaster) ?? null;
        if (!this._autoGameMaster) {
            console.warn('[MainMenuManager] 未找到 AutoGameMaster，请确保 AutoGameMaster 挂载在 Canvas 节点上');
        }

        // 自动查找 GameLayer
        this._gameLayerNode = this.node.parent?.getChildByName('GameLayer') ?? null;
        if (!this._gameLayerNode) {
            console.warn('[MainMenuManager] 未找到 GameLayer 节点');
        }

        this._buildUI();
    }

    // ═══════════════════════════════════════════════════════
    //  构建 UI（直接绘制在 this.node 上）
    // ═══════════════════════════════════════════════════════

    private _buildUI(): void {
        const w = view.getVisibleSize().width;
        const h = view.getVisibleSize().height;

        // 确保节点没有被重复创建
        if (this.node.getChildByName(N_BG_GRAPHICS)) return;

        // this.node 就是 UIMainMenu，Widget 已由 AutoGameMaster 添加
        // 只需确保 UITransform 尺寸正确
        let ut = this.node.getComponent(UITransform);
        if (!ut) {
            ut = this.node.addComponent(UITransform);
        }
        ut.setContentSize(w, h);

        // ── 1. 背景绘制 ──
        this._drawBackground(this.node, w, h);

        // ── 2. 远景糖果山脉 ──
        this._drawMountains(this.node, w, h);

        // ── 3. Header ──
        this._buildHeader(this.node, w, h);

        // ── 4. 侧边栏 ──
        this._buildSidebar(this.node, w, h);

        // ── 5. 中间区域 ──
        this._buildCenter(this.node, w, h);

        // ── 6. 底部按钮 ──
        this._buildFooter(this.node, w, h);

        // ── 7. 关卡进度 ──
        this._buildLevelLabel(this.node, w, h);
    }

    // ═══════════════════════════════════════════════════════
    //  1. 背景：径向渐变紫色背景
    // ═══════════════════════════════════════════════════════

    private _drawBackground(parent: Node, w: number, h: number): void {
        const bgNode = new Node(N_BG_GRAPHICS);
        parent.addChild(bgNode);

        const ut = bgNode.addComponent(UITransform);
        ut.setContentSize(w, h);

        const g = bgNode.addComponent(Graphics);

        // 使用多层矩形模拟径向渐变
        const steps = 60;
        const maxRadius = Math.sqrt(w * w + h * h) / 2;
        const cx = w / 2;
        const cy = h / 2;

        for (let i = steps; i >= 0; i--) {
            const t = i / steps; // 1.0 → 0.0 (从外到内)
            const r = (t * maxRadius);
            const c = new Color(
                Math.round(COL_BG_EDGE.r + (COL_BG_CENTER.r - COL_BG_EDGE.r) * (1 - t)),
                Math.round(COL_BG_EDGE.g + (COL_BG_CENTER.g - COL_BG_EDGE.g) * (1 - t)),
                Math.round(COL_BG_EDGE.b + (COL_BG_CENTER.b - COL_BG_EDGE.b) * (1 - t)),
                0xFF
            );

            g.fillColor = c;
            g.strokeColor = c;

            // 绘制从外到内的同心矩形
            const shrink = (1 - t) * maxRadius * 0.8;
            const lx = cx - r + shrink;
            const ly = cy - r + shrink;
            const rx = cx + r - shrink;
            const ry = cy + r - shrink;

            g.rect(lx, ly, rx - lx, ry - ly);
            g.fill();
            g.stroke();
        }

        bgNode.setSiblingIndex(0);
    }

    // ═══════════════════════════════════════════════════════
    //  2. 远景糖果山脉装饰
    // ═══════════════════════════════════════════════════════

    private _drawMountains(parent: Node, w: number, h: number): void {
        const mtNode = new Node(N_MOUNTAINS);
        parent.addChild(mtNode);

        const ut = mtNode.addComponent(UITransform);
        ut.setContentSize(w, h);

        const g = mtNode.addComponent(Graphics);

        // 远处山脉 - 使用半圆形/弧形
        this._drawMountainArc(g, w * 0.15, h * 0.55, w * 0.25, h * 0.35, COL_MOUNTAIN_A);
        this._drawMountainArc(g, w * 0.65, h * 0.58, w * 0.32, h * 0.30, COL_MOUNTAIN_B);
        this._drawMountainArc(g, w * 0.40, h * 0.62, w * 0.20, h * 0.25, COL_MOUNTAIN_A);
        this._drawMountainArc(g, w * 0.82, h * 0.52, w * 0.28, h * 0.38, COL_MOUNTAIN_B);

        // 糖果小点装饰
        g.fillColor = new Color(0xFF, 0xFF, 0xFF, 0x30);
        const dotPositions = [
            [w * 0.30, h * 0.45], [w * 0.55, h * 0.42], [w * 0.72, h * 0.38],
            [w * 0.18, h * 0.50], [w * 0.88, h * 0.44],
        ];
        for (const [dx, dy] of dotPositions) {
            g.circle(dx, dy, 6);
            g.fill();
        }

        mtNode.setSiblingIndex(1);
    }

    private _drawMountainArc(
        g: Graphics, cx: number, cy: number,
        w: number, h: number, color: Color,
    ): void {
        g.fillColor = color;
        g.strokeColor = color;

        const segments = 20;
        const startAngle = Math.PI;
        const endAngle = 0;

        g.moveTo(cx - w / 2, cy);
        for (let i = 0; i <= segments; i++) {
            const angle = startAngle + (endAngle - startAngle) * (i / segments);
            const x = cx + Math.cos(angle) * (w / 2);
            const y = cy + Math.sin(angle) * h;
            g.lineTo(x, y);
        }
        g.lineTo(cx + w / 2, cy);
        g.close();
        g.fill();
        g.stroke();
    }

    // ═══════════════════════════════════════════════════════
    //  3. Header（顶部信息栏）
    // ═══════════════════════════════════════════════════════

    private _buildHeader(parent: Node, w: number, h: number): void {
        const header = new Node(N_HEADER);
        parent.addChild(header);

        const ut = header.addComponent(UITransform);
        ut.setContentSize(w, SAFE_AREA_TOP);

        // Widget: 顶部对齐，预留安全区域
        const widget = header.addComponent(Widget);
        widget.isAlignTop = true;
        widget.isAlignLeft = true;
        widget.isAlignRight = true;
        widget.top = 0;
        widget.left = 0;
        widget.right = 0;
        widget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        ut.setContentSize(w, SAFE_AREA_TOP);

        // 左侧玩家信息
        const playerInfo = new Node('PlayerInfo');
        header.addChild(playerInfo);
        const pLabel = playerInfo.addComponent(Label);
        pLabel.string = '👤 玩家昵称';
        pLabel.fontSize = 24;
        pLabel.color = COL_WHITE;

        const pUt = playerInfo.addComponent(UITransform);
        pUt.setContentSize(200, 40);
        const pWidget = playerInfo.addComponent(Widget);
        pWidget.isAlignLeft = true;
        pWidget.isAlignTop = true;
        pWidget.left = 24;
        pWidget.top = 30;

        // 右侧设置按钮
        const settingsNode = new Node('SettingsBtn');
        header.addChild(settingsNode);
        const sLabel = settingsNode.addComponent(Label);
        sLabel.string = '⚙️';
        sLabel.fontSize = 32;
        const sUt = settingsNode.addComponent(UITransform);
        sUt.setContentSize(50, 50);
        const sWidget = settingsNode.addComponent(Widget);
        sWidget.isAlignRight = true;
        sWidget.isAlignTop = true;
        sWidget.right = 24;
        sWidget.top = 25;

        header.setSiblingIndex(2);
    }

    // ═══════════════════════════════════════════════════════
    //  4. 侧边栏
    // ═══════════════════════════════════════════════════════

    private _buildSidebar(parent: Node, w: number, h: number): void {
        const sidebar = new Node(N_SIDEBAR);
        parent.addChild(sidebar);

        const ut = sidebar.addComponent(UITransform);
        ut.setContentSize(SIDEBAR_WIDTH, h - SAFE_AREA_TOP);

        const widget = sidebar.addComponent(Widget);
        widget.isAlignLeft = true;
        widget.isAlignTop = true;
        widget.isAlignBottom = true;
        widget.left = 0;
        widget.top = SAFE_AREA_TOP;
        widget.bottom = 0;
        widget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;

        // 半透明背景
        const bgG = sidebar.addComponent(Graphics);
        bgG.fillColor = COL_SIDEBAR_BG;
        bgG.rect(0, 0, SIDEBAR_WIDTH, h - SAFE_AREA_TOP);
        bgG.fill();

        // 菜单项
        const totalHeight = SIDEBAR_ITEMS_DATA.length * SIDEBAR_ITEM_HEIGHT
            + (SIDEBAR_ITEMS_DATA.length - 1) * SIDEBAR_ITEM_GAP;
        let startY = (h - SAFE_AREA_TOP - totalHeight) / 2 + totalHeight;

        for (const item of SIDEBAR_ITEMS_DATA) {
            startY -= SIDEBAR_ITEM_HEIGHT;

            const itemNode = new Node(item.label);
            sidebar.addChild(itemNode);

            const iUt = itemNode.addComponent(UITransform);
            iUt.setContentSize(SIDEBAR_WIDTH, SIDEBAR_ITEM_HEIGHT);

            const iWidget = itemNode.addComponent(Widget);
            iWidget.isAlignTop = true;
            iWidget.isAlignLeft = true;
            iWidget.top = (h - SAFE_AREA_TOP) - startY;
            iWidget.left = 0;
            iWidget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;

            // 图标
            if (item.iconChar) {
                const iconNode = new Node('Icon');
                itemNode.addChild(iconNode);
                const iconLabel = iconNode.addComponent(Label);
                iconLabel.string = item.iconChar;
                iconLabel.fontSize = 28;
                const iconWidget = iconNode.addComponent(Widget);
                iconWidget.isAlignTop = true;
                iconWidget.isAlignHorizontalCenter = true;
                iconWidget.top = 8;
            }

            // 文字
            const textNode = new Node('Label');
            itemNode.addChild(textNode);
            const textLabel = textNode.addComponent(Label);
            textLabel.string = item.label;
            textLabel.fontSize = 18;
            textLabel.color = COL_WHITE;
            textLabel.lineHeight = 22;
            const textWidget = textNode.addComponent(Widget);
            textWidget.isAlignBottom = true;
            textWidget.isAlignHorizontalCenter = true;
            textWidget.bottom = 8;

            // 触摸事件
            itemNode.on(Node.EventType.TOUCH_END, () => {
                this._onSidebarItemClick(item.label);
            });

            // 分隔线（底下）
            const lineG = itemNode.addComponent(Graphics);
            lineG.strokeColor = new Color(0xFF, 0xFF, 0xFF, 0x20);
            lineG.moveTo(20, 0);
            lineG.lineTo(SIDEBAR_WIDTH - 20, 0);
            lineG.stroke();

            startY -= SIDEBAR_ITEM_GAP;
        }

        sidebar.setSiblingIndex(3);
    }

    // ═══════════════════════════════════════════════════════
    //  5. 中间区域（Logo + 核心插画）
    // ═══════════════════════════════════════════════════════

    private _buildCenter(parent: Node, w: number, h: number): void {
        const center = new Node(N_CENTER);
        parent.addChild(center);

        const ut = center.addComponent(UITransform);
        ut.setContentSize(w, h);

        const widget = center.addComponent(Widget);
        widget.isAlignTop = true;
        widget.isAlignBottom = true;
        widget.isAlignLeft = true;
        widget.isAlignRight = true;
        widget.top = SAFE_AREA_TOP;
        widget.bottom = 160; // 给底部按钮留空间
        widget.left = SIDEBAR_WIDTH;
        widget.right = 0;
        widget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;

        // Logo 文字 - "一笔连线大挑战"
        const logoNode = new Node(N_TITLE);
        center.addChild(logoNode);

        const logoLabel = logoNode.addComponent(Label);
        logoLabel.string = '一笔连线大挑战';
        logoLabel.fontSize = 56;
        logoLabel.color = COL_WHITE;
        logoLabel.lineHeight = 64;

        const logoWidget = logoNode.addComponent(Widget);
        logoWidget.isAlignTop = true;
        logoWidget.isAlignHorizontalCenter = true;
        logoWidget.top = 40;

        // Logo 的紫色描边效果（用副本来模拟描边）
        const strokeNode = new Node('TitleStroke');
        center.addChild(strokeNode);
        const strokeLabel = strokeNode.addComponent(Label);
        strokeLabel.string = '一笔连线大挑战';
        strokeLabel.fontSize = 58;
        strokeLabel.color = COL_STROKE_PURPLE;
        strokeLabel.lineHeight = 66;
        const strokeWidget = strokeNode.addComponent(Widget);
        strokeWidget.isAlignTop = true;
        strokeWidget.isAlignHorizontalCenter = true;
        strokeWidget.top = 39;
        strokeLabel.useSystemFont = false;
        strokeNode.setSiblingIndex(0); // 放在白色文字下面

        // 核心插画区域（简易图形装饰）
        const decorNode = new Node('DecorGraphics');
        center.addChild(decorNode);
        const dUt = decorNode.addComponent(UITransform);
        dUt.setContentSize(280, 280);
        const dWidget = decorNode.addComponent(Widget);
        dWidget.isAlignHorizontalCenter = true;
        dWidget.isAlignVerticalCenter = true;
        dWidget.horizontalCenter = 0;
        dWidget.verticalCenter = 30;

        this._drawDecorCircle(decorNode, 140, 140, 120, new Color(0xFF, 0xD9, 0x00, 0x20));
        this._drawDecorCircle(decorNode, 140, 140, 80, new Color(0x34, 0x98, 0xDB, 0x30));
        this._drawDecorCircle(decorNode, 140, 140, 40, new Color(0xFF, 0xFF, 0xFF, 0x20));

        center.setSiblingIndex(4);
    }

    private _drawDecorCircle(
        parent: Node, cx: number, cy: number,
        radius: number, color: Color,
    ): void {
        const g = parent.addComponent(Graphics);
        g.fillColor = color;
        g.strokeColor = color;
        g.circle(cx, cy, radius);
        g.fill();
        g.stroke();
    }

    // ═══════════════════════════════════════════════════════
    //  6. 底部按钮（挑战模式 + 闯关模式）
    // ═══════════════════════════════════════════════════════

    private _buildFooter(parent: Node, w: number, h: number): void {
        const footer = new Node(N_FOOTER);
        parent.addChild(footer);

        const ut = footer.addComponent(UITransform);
        ut.setContentSize(w, 200);

        const widget = footer.addComponent(Widget);
        widget.isAlignBottom = true;
        widget.isAlignLeft = true;
        widget.isAlignRight = true;
        widget.bottom = 30;
        widget.left = 0;
        widget.right = 0;
        widget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        ut.setContentSize(w, 200);

        // 挑战模式按钮（黄色）
        this._buildCapsuleButton(footer, N_BTN_CHALLENGE, CFG_CHALLENGE,
            w / 2 - BTN_WIDTH - BTN_GAP / 2,
            100 + BTN_HEIGHT / 2,
            () => this._onChallengeClicked(),
        );

        // 闯关模式按钮（蓝色）
        this._buildCapsuleButton(footer, N_BTN_LEVEL, CFG_LEVEL,
            w / 2 + BTN_GAP / 2,
            100 + BTN_HEIGHT / 2,
            () => this._onLevelModeClicked(),
        );

        footer.setSiblingIndex(5);
    }

    /**
     * 绘制一个胶囊按钮
     */
    private _buildCapsuleButton(
        parent: Node, name: string, cfg: ButtonConfig,
        cx: number, cy: number, callback: () => void,
    ): void {
        const btnNode = new Node(name);
        parent.addChild(btnNode);

        const ut = btnNode.addComponent(UITransform);
        ut.setContentSize(BTN_WIDTH, BTN_HEIGHT);
        btnNode.setPosition(cx, cy, 0);

        const g = btnNode.addComponent(Graphics);

        // 阴影
        const shadowOffset = 8;
        g.fillColor = cfg.shadowColor;
        g.strokeColor = cfg.shadowColor;
        this._roundRect(g, -BTN_WIDTH / 2 + 4, -BTN_HEIGHT / 2 - shadowOffset + 4,
            BTN_WIDTH, BTN_HEIGHT, BTN_HEIGHT / 2);
        g.fill();
        g.stroke();

        // 按钮主体 - 使用渐变模拟（分层绘制）
        const layers = 20;
        for (let i = 0; i < layers; i++) {
            const t = i / (layers - 1);
            const c = new Color(
                Math.round(cfg.bgColorTop.r + (cfg.bgColorBottom.r - cfg.bgColorTop.r) * t),
                Math.round(cfg.bgColorTop.g + (cfg.bgColorBottom.g - cfg.bgColorTop.g) * t),
                Math.round(cfg.bgColorTop.b + (cfg.bgColorBottom.b - cfg.bgColorTop.b) * t),
                0xFF,
            );
            g.fillColor = c;
            g.strokeColor = c;
            const layerH = BTN_HEIGHT / layers;
            const layerY = -BTN_HEIGHT / 2 + i * layerH;
            this._roundRect(g, -BTN_WIDTH / 2, layerY, BTN_WIDTH, layerH + 1, BTN_HEIGHT / 2);
            g.fill();
            g.stroke();
        }

        // 白色描边
        g.strokeColor = cfg.strokeColor;
        g.lineWidth = 4;
        this._roundRect(g, -BTN_WIDTH / 2, -BTN_HEIGHT / 2, BTN_WIDTH, BTN_HEIGHT, BTN_HEIGHT / 2);
        g.stroke();

        // 文字
        const textNode = new Node('Label');
        btnNode.addChild(textNode);
        const label = textNode.addComponent(Label);
        label.string = cfg.text;
        label.fontSize = 32;
        label.color = COL_WHITE;
        label.lineHeight = 40;
        const tUt = textNode.addComponent(UITransform);
        tUt.setContentSize(BTN_WIDTH, BTN_HEIGHT);
        const tWidget = textNode.addComponent(Widget);
        tWidget.isAlignHorizontalCenter = true;
        tWidget.isAlignVerticalCenter = true;
        tWidget.horizontalCenter = 0;
        tWidget.verticalCenter = 0;

        // 点击缩放反馈
        btnNode.on(Node.EventType.TOUCH_START, () => {
            tween(btnNode)
                .to(0.1, { scale: new Vec3(0.92, 0.92, 1) })
                .start();
        });
        btnNode.on(Node.EventType.TOUCH_END, () => {
            tween(btnNode)
                .to(0.1, { scale: new Vec3(1, 1, 1) })
                .start();
            callback();
        });
        btnNode.on(Node.EventType.TOUCH_CANCEL, () => {
            tween(btnNode)
                .to(0.1, { scale: new Vec3(1, 1, 1) })
                .start();
        });
    }

    /** 绘制圆角矩形路径 */
    private _roundRect(
        g: Graphics, x: number, y: number,
        w: number, h: number, r: number,
    ): void {
        r = Math.min(r, w / 2, h / 2);
        g.moveTo(x + r, y);
        g.lineTo(x + w - r, y);
        g.quadraticCurveTo(x + w, y, x + w, y + r);
        g.lineTo(x + w, y + h - r);
        g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        g.lineTo(x + r, y + h);
        g.quadraticCurveTo(x, y + h, x, y + h - r);
        g.lineTo(x, y + r);
        g.quadraticCurveTo(x, y, x + r, y);
        g.close();
    }

    // ═══════════════════════════════════════════════════════
    //  7. 关卡进度标签
    // ═══════════════════════════════════════════════════════

    private _buildLevelLabel(parent: Node, w: number, h: number): void {
        const labelNode = new Node(N_LABEL_LEVEL);
        parent.addChild(labelNode);

        const label = labelNode.addComponent(Label);
        label.string = '关卡进度 0/300';
        label.fontSize = 22;
        label.color = new Color(0xFF, 0xFF, 0xFF, 0xCC);

        const widget = labelNode.addComponent(Widget);
        widget.isAlignTop = true;
        widget.isAlignRight = true;
        widget.top = SAFE_AREA_TOP + 20;
        widget.right = 30;
        widget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;

        labelNode.setSiblingIndex(6);
    }

    // ═══════════════════════════════════════════════════════
    //  交互事件
    // ═══════════════════════════════════════════════════════

    /** 挑战模式按钮点击 */
    private _onChallengeClicked(): void {
        this._playClickEffect();
        console.log('[MainMenuManager] 挑战模式点击');
        // TODO: 进入每日挑战场景
    }

    /** 闯关模式按钮点击 */
    private _onLevelModeClicked(): void {
        this._playClickEffect();
        console.log('[MainMenuManager] 闯关模式点击');
        this._startGame();
    }

    /** 侧边栏菜单项点击 */
    private _onSidebarItemClick(label: string): void {
        this._playClickEffect();
        console.log(`[MainMenuManager] 侧边栏点击: ${label}`);
    }

    /** 开始游戏：隐藏主菜单，激活 GameLayer，通知 AutoGameMaster */
    private _startGame(): void {
        // 1. 震动反馈
        this._playClickEffect();

        // 2. 获取 UIOpacity 组件（由 AutoGameMaster 添加到 UIMainMenu 节点）
        let uiOpacity = this.node.getComponent(UIOpacity);
        if (!uiOpacity) {
            uiOpacity = this.node.addComponent(UIOpacity);
        }
        uiOpacity.opacity = 255;

        // 记录起始位置用于滑动动画
        const startPos = this.node.getPosition();

        // 3. 淡出 + 上滑动画
        tween(uiOpacity)
            .to(0.2, { opacity: 0 })
            .call(() => {
                // 4. 隐藏主菜单
                this.node.active = false;

                // 5. 激活 GameLayer
                if (this._gameLayerNode) {
                    this._gameLayerNode.active = true;
                }

                // 6. 通知 AutoGameMaster 开始游戏（初始化状态机、陀螺仪、触摸）
                if (this._autoGameMaster) {
                    this._autoGameMaster.startGame();
                }

                console.log('[MainMenuManager] 游戏开始 - 进入 PRE_LINK 状态');
            })
            .start();
    }

    // ═══════════════════════════════════════════════════════
    //  震动反馈
    // ═══════════════════════════════════════════════════════

    private _playClickEffect(): void {
        // 抖音小游戏震动
        if (sys.platform === (sys as any).Platform.BYTEDANCE_MINIGAME) {
            try {
                (window as any).tt?.vibrateShort?.({ type: 'light' });
            } catch (_) { /* noop */ }
        }
    }

    // ═══════════════════════════════════════════════════════
    //  公开接口
    // ═══════════════════════════════════════════════════════

    /** 更新关卡进度 */
    public updateLevelProgress(current: number, total: number): void {
        const labelNode = this.node.getChildByName(N_LABEL_LEVEL);
        if (!labelNode) return;
        const label = labelNode.getComponent(Label);
        if (label) {
            label.string = `关卡进度 ${current}/${total}`;
        }
    }
}
