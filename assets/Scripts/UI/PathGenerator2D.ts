/**
 * PathGenerator2D - DFS一笔画路径生成器 (2D版 - 卡片网格风格)
 * 
 * 职责（整合原 PathGenerator + PatternLineRenderer + PatternLinker）：
 * 1. 在 NxN 网格上生成一笔画连通路径（DFS 算法）
 * 2. 将路径渲染为卡片式网格 + 复杂细线（Graphics 组件）
 * 3. 处理玩家触摸连线输入，判定是否与生成路径匹配
 * 4. 连线完成回调 → 触发蓄力爆发
 * 5. 连线失败时显示红色错误闪烁效果
 * 
 * 视觉风格：
 * - 圆角矩形网格底座（深灰色卡片感）
 * - 路径经过的格子：紫色/绿色填充 + 内发光
 * - 连线：细线双轨 + 菱形节点装饰 + 方向箭头
 * - 起点：空心环 / 终点：实心光点
 * - 错误状态：线条变红 #FF4D4D，0.5 秒后自动恢复
 * 
 * 2D 适配：
 * - 使用 cc.Graphics 2D 折线
 * - 触摸坐标通过 getLocation() + convertToNodeSpaceAR() 转换为本地坐标
 * - 节点使用 Vec2 而非 Vec3
 * 
 * 手机触摸适配：
 * - 使用 TOUCH_START / TOUCH_MOVE / TOUCH_END 事件
 * - 通过 event.getLocation() 获取屏幕坐标
 * - 通过 UITransform.convertToNodeSpaceAR() 转换为节点本地坐标
 * - 不吞没触摸事件，确保下层节点也能接收触摸信号
 */

import { _decorator, Component, Graphics, Vec2, Vec3, Color, Node, UITransform, EventTouch, Camera, Canvas, tween, Tween } from 'cc';
const { ccclass, property } = _decorator;

/** 网格节点 */
export interface GridNode {
    row: number;
    col: number;
    /** 节点在画布空间的中心坐标 */
    pos: Vec2;
    /** 是否已被路径经过 */
    visited: boolean;
}

/** 路径生成结果 */
export interface PathResult {
    /** 有序节点列表 */
    nodes: GridNode[];
    /** 路径总长度（曼哈顿距离） */
    length: number;
}

/** 连线判定结果 */
export enum LinkResult {
    /** 未完成 */
    Incomplete = 0,
    /** 完成且匹配 */
    Success = 1,
    /** 完成但不匹配 */
    Failed = 2,
}

/** 错误恢复回调类型 */
export type ErrorRecoveryCallback = () => void;

@ccclass('PathGenerator2D')
export class PathGenerator2D extends Component {

    // ─── 网格属性 ───────────────────────────────────────────
    @property({ tooltip: '网格行数', min: 2, max: 6 })
    public gridRows: number = 4;

    @property({ tooltip: '网格列数', min: 2, max: 6 })
    public gridCols: number = 4;

    @property({ tooltip: '节点间距 (px)', min: 20 })
    public nodeSpacing: number = 80;

    @property({ tooltip: '触摸判定半径 (px)', min: 5 })
    public nodeRadius: number = 20;

    // ─── 卡片格子样式 ───────────────────────────────────────
    @property({ tooltip: '格子尺寸 (px)', min: 30, max: 120 })
    public cellSize: number = 68;

    @property({ tooltip: '格子圆角半径', min: 0, max: 20 })
    public cellCornerRadius: number = 8;

    @property({ tooltip: '底座格子颜色' })
    public cellBaseColor: Color = new Color(46, 46, 56, 255);

    @property({ tooltip: '路径格子填充色' })
    public cellPathColor: Color = new Color(80, 60, 140, 180);

    @property({ tooltip: '已访问格子填充色' })
    public cellVisitedColor: Color = new Color(80, 220, 120, 230);

    @property({ tooltip: '格子边框颜色' })
    public cellBorderColor: Color = new Color(70, 70, 85, 255);

    // ─── 连线样式 ───────────────────────────────────────────
    @property({ tooltip: '路径线条宽度', min: 0.5, max: 4, step: 0.5 })
    public lineWidth: number = 1.5;

    @property({ tooltip: '生成路径的颜色' })
    public pathColor: Color = new Color(255, 200, 50, 180);

    @property({ tooltip: '玩家连线颜色' })
    public playerLineColor: Color = new Color(50, 200, 255, 220);

    @property({ tooltip: '连线错误颜色 (#FF4D4D)' })
    public errorColor: Color = new Color(255, 77, 77, 220);

    @property({ tooltip: '错误闪烁持续时间 (秒)', min: 0.1, max: 2.0 })
    public errorDuration: number = 0.5;

    @property({ tooltip: '最少路径长度（节点数）', min: 3 })
    public minPathLength: number = 6;

    @property({ tooltip: '是否允许触摸输入' })
    public touchEnabled: boolean = true;

    // ─── 内部状态 ────────────────────────────────────────────
    /** 网格数据 */
    private _grid: GridNode[][] = [];

    /** 生成的目标路径 */
    private _targetPath: GridNode[] = [];

    /** 玩家连线路径（节点索引列表） */
    private _playerPath: number[] = [];

    /** Graphics 组件引用 */
    private _graphics: Graphics | null = null;

    /** 网格左下角偏移（居中对齐用） */
    private _gridOffset: Vec2 = new Vec2();

    /** 连线完成回调 */
    private _onComplete: ((result: LinkResult) => void) | null = null;

    /** 错误恢复回调 */
    private _onErrorRecovery: ErrorRecoveryCallback | null = null;

    /** 当前是否可交互 */
    private _interactive: boolean = false;

    /** 触摸按下中 */
    private _touching: boolean = false;

    /** 当前触摸位置 */
    private _touchPos: Vec2 = new Vec2();

    /** 缓存的 UI 摄像机引用 */
    private _uiCamera: Camera | null = null;

    /** 预分配 Vec3 用于坐标转换（避免每帧 new） */
    private static _tmpVec3: Vec3 = new Vec3();

    /** 是否处于错误状态 */
    private _isError: boolean = false;

    /** 错误颜色当前是否显示 */
    private _errorShowing: boolean = false;

    // ─── 生命周期 ─────────────────────────────────────────

    onLoad(): void {
        this._graphics = this.node.getComponent(Graphics);
        if (!this._graphics) {
            this._graphics = this.node.addComponent(Graphics);
        }

        if (this.touchEnabled) {
            // 使用 TOUCH_START / TOUCH_MOVE / TOUCH_END 确保手机端兼容
            this.node.on(Node.EventType.TOUCH_START, this._onTouchStart, this);
            this.node.on(Node.EventType.TOUCH_MOVE, this._onTouchMove, this);
            this.node.on(Node.EventType.TOUCH_END, this._onTouchEnd, this);
            this.node.on(Node.EventType.TOUCH_CANCEL, this._onTouchEnd, this);
        }

        // 缓存 UI Camera 引用
        this._cacheUICamera();
    }

    onDestroy(): void {
        this.node.off(Node.EventType.TOUCH_START, this._onTouchStart, this);
        this.node.off(Node.EventType.TOUCH_MOVE, this._onTouchMove, this);
        this.node.off(Node.EventType.TOUCH_END, this._onTouchEnd, this);
        this.node.off(Node.EventType.TOUCH_CANCEL, this._onTouchEnd, this);

        // 停止所有 tween
        Tween.stopAllByTarget(this);
    }

    // ─── 公开接口 ─────────────────────────────────────────

    /**
     * 按难度级别生成路径（2d.md 规范，网格上限 6×6）
     * @param level 难度等级
     *   1-3次射击：简单（4x4网格，长度6-10）
     *   4次及以后：简单20%、中等（5x5，长度10-16）50%、困难（6x6，长度14-24）30%
     */
    public generateLevel(level: number): PathResult {
        if (level <= 3) {
            // 简单难度
            this.gridRows = 4;
            this.gridCols = 4;
            this.minPathLength = 6 + Math.floor(Math.random() * 5); // 6-10
        } else {
            // 随机抽取难度
            const roll = Math.random();
            if (roll < 0.2) {
                // 简单 20%
                this.gridRows = 4;
                this.gridCols = 4;
                this.minPathLength = 6 + Math.floor(Math.random() * 5);
            } else if (roll < 0.7) {
                // 中等 50%
                this.gridRows = 5;
                this.gridCols = 5;
                this.minPathLength = 10 + Math.floor(Math.random() * 7); // 10-16
            } else {
                // 困难 30%（上限 6×6）
                this.gridRows = 6;
                this.gridCols = 6;
                this.minPathLength = 14 + Math.floor(Math.random() * 11); // 14-24
            }
        }

        // 每次生成随机颜色
        this.pathColor = new Color(
            50 + Math.floor(Math.random() * 206),
            50 + Math.floor(Math.random() * 206),
            50 + Math.floor(Math.random() * 206),
            180
        );

        return this.generatePath();
    }

    /**
     * 生成新的一笔画路径
     * @returns 生成的路径结果
     */
    public generatePath(): PathResult {
        this._initGrid();
        this._targetPath = [];
        this._playerPath = [];
        this._isError = false;
        this._errorShowing = false;

        // DFS 生成路径
        const startRow = Math.floor(Math.random() * this.gridRows);
        const startCol = Math.floor(Math.random() * this.gridCols);
        const startNode = this._grid[startRow][startCol];
        startNode.visited = true;

        this._dfs(startRow, startCol, [startNode]);

        // 计算路径长度
        let length = 0;
        for (let i = 1; i < this._targetPath.length; i++) {
            length += Math.abs(this._targetPath[i].row - this._targetPath[i - 1].row) +
                      Math.abs(this._targetPath[i].col - this._targetPath[i - 1].col);
        }

        this._interactive = true;
        this._drawAll();

        return { nodes: this._targetPath, length };
    }

    /**
     * 设置连线完成回调
     */
    public setOnComplete(callback: (result: LinkResult) => void): void {
        this._onComplete = callback;
    }

    /**
     * 设置错误恢复回调
     */
    public setOnErrorRecovery(callback: ErrorRecoveryCallback): void {
        this._onErrorRecovery = callback;
    }

    /**
     * 显示连线错误效果
     * 将所有线条颜色变为红色 (#FF4D4D)，持续 errorDuration 秒后自动恢复
     */
    public showError(): void {
        this._isError = true;
        this._interactive = false;
        this._drawAllWithError(true);

        // 0.5 秒后恢复
        tween(this)
            .delay(this.errorDuration)
            .call(() => {
                this._isError = false;
                this._errorShowing = false;
                this.resetPlayerPath();
                this._interactive = true;
                if (this._onErrorRecovery) {
                    this._onErrorRecovery();
                }
            })
            .start();
    }

    /** 判断玩家是否已完成所有节点的连线 */
    public get isPathComplete(): boolean {
        if (this._targetPath.length === 0) return false;
        return this._playerPath.length >= this._targetPath.length;
    }

    /** 获取目标路径 */
    public getTargetPath(): ReadonlyArray<GridNode> {
        return this._targetPath;
    }

    /** 获取玩家当前连线路径 */
    public getPlayerPath(): ReadonlyArray<number> {
        return this._playerPath;
    }

    /** 设置是否可交互 */
    public setInteractive(interactive: boolean): void {
        this._interactive = interactive;
    }

    /**
     * 重置玩家连线（不清除目标路径）
     */
    public resetPlayerPath(): void {
        this._playerPath = [];
        this._isError = false;
        this._errorShowing = false;
        this._drawAll();
    }

    /**
     * 清除所有（路径 + 网格）
     */
    public clearAll(): void {
        this._targetPath = [];
        this._playerPath = [];
        this._grid = [];
        this._interactive = false;
        this._isError = false;
        this._errorShowing = false;
        Tween.stopAllByTarget(this);
        if (this._graphics) {
            this._graphics.clear();
        }
    }

    /** 获取路径完成进度 [0, 1] */
    public get progress(): number {
        if (this._targetPath.length <= 1) return 0;
        return this._playerPath.length / (this._targetPath.length - 1);
    }

    // ─── DFS 路径生成 ─────────────────────────────────────

    /**
     * 深度优先搜索生成一笔画路径
     * 回溯逻辑：当路径长度 ≥ minPathLength 时记录并返回 true；
     * 若无路可走但长度接近目标（差 2 以内），也记录为备选路径
     */
    private _dfs(row: number, col: number, path: GridNode[]): boolean {
        // 路径足够长，记录并返回
        if (path.length >= this.minPathLength) {
            this._targetPath = [...path];
            return true;
        }

        // 四方向随机排列
        const dirs = this._shuffleArray([
            [-1, 0], [1, 0], [0, -1], [0, 1]
        ]);

        for (const [dr, dc] of dirs) {
            const nr = row + dr;
            const nc = col + dc;

            // 边界检查
            if (nr < 0 || nr >= this.gridRows || nc < 0 || nc >= this.gridCols) continue;
            // 已访问检查（非重叠规则：严禁经过已访问节点）
            if (this._grid[nr][nc].visited) continue;

            // 标记访问
            this._grid[nr][nc].visited = true;
            path.push(this._grid[nr][nc]);

            if (this._dfs(nr, nc, path)) return true;

            // 回溯：撤销访问标记，弹出路径
            path.pop();
            this._grid[nr][nc].visited = false;
        }

        // 即使没达到最小长度，如果无路可走也记录（容差 2 步）
        if (path.length >= this.minPathLength - 2 && this._targetPath.length === 0) {
            this._targetPath = [...path];
        }

        return false;
    }

    // ─── 网格初始化 ────────────────────────────────────────

    private _initGrid(): void {
        this._grid = [];
        const totalWidth = (this.gridCols - 1) * this.nodeSpacing;
        const totalHeight = (this.gridRows - 1) * this.nodeSpacing;
        Vec2.set(this._gridOffset, -totalWidth * 0.5, -totalHeight * 0.5);

        for (let r = 0; r < this.gridRows; r++) {
            this._grid[r] = [];
            for (let c = 0; c < this.gridCols; c++) {
                this._grid[r][c] = {
                    row: r,
                    col: c,
                    pos: new Vec2(
                        this._gridOffset.x + c * this.nodeSpacing,
                        this._gridOffset.y + r * this.nodeSpacing
                    ),
                    visited: false,
                };
            }
        }
    }

    // ─── 触摸处理（手机端兼容） ─────────────────────────────

    private _onTouchStart(e: EventTouch): void {
        if (!this._interactive || this._isError) return;
        this._touching = true;
        const pos = this._touchToLocal(e);
        Vec2.copy(this._touchPos, pos);
        this._tryLinkNode(pos);
        // 不调用 e.propagationStopped = true，确保触摸事件可以继续传递到下层节点
    }

    private _onTouchMove(e: EventTouch): void {
        if (!this._interactive || !this._touching || this._isError) return;
        const pos = this._touchToLocal(e);
        Vec2.copy(this._touchPos, pos);
        this._tryLinkNode(pos);
        this._drawAll();
        // 不调用 e.propagationStopped = true，确保触摸事件可以继续传递到下层节点
    }

    private _onTouchEnd(e: EventTouch): void {
        if (!this._touching) return;
        this._touching = false;

        // TOUCH_END 时触发全局判定
        // 如果连线完成且没有错误，才触发成功回调
        if (this._interactive && !this._isError && this.isPathComplete) {
            this._interactive = false;
            if (this._onComplete) {
                this._onComplete(LinkResult.Success);
            }
        }
    }

    /**
     * 将触摸屏幕坐标转换为节点本地坐标
     * 
     * 手机适配关键步骤：
     * 1. e.getLocation() 获取屏幕像素坐标
     * 2. 通过 UI Camera 将屏幕坐标转换为世界坐标
     * 3. 通过 UITransform.convertToNodeSpaceAR() 将世界坐标转换为节点本地坐标
     */
    private _touchToLocal(e: EventTouch): Vec2 {
        const uiTransform = this.node.getComponent(UITransform);
        if (uiTransform) {
            // 步骤1：获取屏幕坐标
            const screenPos = e.getLocation();

            // 步骤2：屏幕坐标 → 世界坐标
            const tmpV3 = PathGenerator2D._tmpVec3;
            tmpV3.set(screenPos.x, screenPos.y, 0);

            const camera = this._getUICamera();
            if (camera) {
                camera.screenToWorld(tmpV3, tmpV3);
            }

            // 步骤3：世界坐标 → 节点本地坐标
            const localPos = uiTransform.convertToNodeSpaceAR(tmpV3);
            return new Vec2(localPos.x, localPos.y);
        }

        // fallback：直接使用屏幕坐标
        const loc = e.getLocation();
        return new Vec2(loc.x, loc.y);
    }

    /**
     * 获取 UI 摄像机
     * 优先从缓存获取，否则通过 Canvas 组件查找
     */
    private _getUICamera(): Camera | null {
        if (this._uiCamera && this._uiCamera.isValid) {
            return this._uiCamera;
        }
        this._cacheUICamera();
        return this._uiCamera;
    }

    /** 缓存 UI Camera 引用 */
    private _cacheUICamera(): void {
        // 方法1：通过当前节点的 Canvas 组件获取关联的 Camera
        const canvas = this.node.scene.getComponentInChildren(Canvas);
        if (canvas && canvas.cameraComponent) {
            this._uiCamera = canvas.cameraComponent;
            return;
        }

        // 方法2：遍历所有 Camera，查找 UI 类型摄像机
        const cameras = this.node.scene.getComponentsInChildren(Camera);
        for (const cam of cameras) {
            // UI Camera 通常有正交投影
            if (cam.projection === Camera.ProjectionType.ORTHO) {
                this._uiCamera = cam;
                return;
            }
        }

        console.warn('[PathGenerator2D] 未找到 UI Camera，触摸坐标转换可能不准确');
    }

    /** 尝试连接最近节点 */
    private _tryLinkNode(pos: Vec2): void {
        if (this._targetPath.length === 0) return;

        // 查找最近的节点
        let minDist = Infinity;
        let nearestIdx = -1;

        for (let i = 0; i < this._targetPath.length; i++) {
            const node = this._targetPath[i];
            const dist = Vec2.distance(pos, node.pos);
            if (dist < this.nodeRadius * 2 && dist < minDist) {
                // 只能连下一个预期节点或已连节点
                const nextExpected = this._playerPath.length;
                if (i === nextExpected || (i < nextExpected)) {
                    minDist = dist;
                    nearestIdx = i;
                }
            }
        }

        if (nearestIdx === this._playerPath.length) {
            // 正确的下一个节点
            this._playerPath.push(nearestIdx);
        }
    }

    // ═══════════════════════════════════════════════════════
    //  绘制系统（卡片网格 + 复杂细线）
    // ═══════════════════════════════════════════════════════

    private _drawAll(): void {
        if (!this._graphics) return;
        const g = this._graphics;
        g.clear();

        this._drawGridCells(g);
        this._drawTargetPathHint(g);
        this._drawPlayerPath(g, false);
        this._drawNodeDecorations(g, false);
        this._drawTouchGuide(g);
    }

    /** 以错误颜色（红色）重绘 */
    private _drawAllWithError(showError: boolean): void {
        if (!this._graphics) return;
        const g = this._graphics;
        g.clear();

        this._drawGridCells(g);
        this._drawTargetPathHint(g);
        this._drawPlayerPath(g, showError);
        this._drawNodeDecorations(g, showError);
        this._drawTouchGuide(g);

        this._errorShowing = showError;
    }

    // ─── Layer 1: 卡片式网格底座 ────────────────────────────

    private _drawGridCells(g: Graphics): void {
        const hs = this.cellSize * 0.5;
        const cr = this.cellCornerRadius;
        const inset = 3; // 内缩像素，制造卡片间距感

        for (let r = 0; r < this.gridRows; r++) {
            for (let c = 0; c < this.gridCols; c++) {
                const node = this._grid[r]?.[c];
                if (!node || !node.pos) continue;

                const x = node.pos.x;
                const y = node.pos.y;

                const isOnTargetPath = this._targetPath.includes(node);
                const isVisitedByPlayer = this._playerPath.some(idx => this._targetPath[idx] === node);

                // ① 底座圆角矩形
                g.fillColor = this.cellBaseColor;
                g.roundRect(x - hs, y - hs, this.cellSize, this.cellSize, cr);
                g.fill();

                // ② 细边框
                g.strokeColor = this.cellBorderColor;
                g.lineWidth = 1;
                g.roundRect(x - hs, y - hs, this.cellSize, this.cellSize, cr);
                g.stroke();

                // ③ 路径格子填充（暗色提示）
                if (isOnTargetPath && !isVisitedByPlayer) {
                    g.fillColor = this.cellPathColor;
                    g.roundRect(x - hs + inset, y - hs + inset,
                        this.cellSize - inset * 2, this.cellSize - inset * 2,
                        Math.max(0, cr - 1));
                    g.fill();
                }

                // ④ 已访问格子填充（亮色 + 内发光）
                if (isVisitedByPlayer) {
                    g.fillColor = this.cellVisitedColor;
                    g.roundRect(x - hs + inset, y - hs + inset,
                        this.cellSize - inset * 2, this.cellSize - inset * 2,
                        Math.max(0, cr - 1));
                    g.fill();

                    // 内发光：中心半透明亮斑
                    g.fillColor = new Color(
                        Math.min(255, this.cellVisitedColor.r + 60),
                        Math.min(255, this.cellVisitedColor.g + 60),
                        Math.min(255, this.cellVisitedColor.b + 60),
                        40
                    );
                    g.circle(x, y, this.cellSize * 0.25);
                    g.fill();
                }
            }
        }
    }

    // ─── Layer 2: 目标路径提示线（半透明虚线） ────────────────

    private _drawTargetPathHint(g: Graphics): void {
        if (this._targetPath.length < 2) return;

        // 宽底衬线
        g.strokeColor = new Color(this.pathColor.r, this.pathColor.g, this.pathColor.b, 20);
        g.lineWidth = 4;
        g.moveTo(this._targetPath[0].pos.x, this._targetPath[0].pos.y);
        for (let i = 1; i < this._targetPath.length; i++) {
            g.lineTo(this._targetPath[i].pos.x, this._targetPath[i].pos.y);
        }
        g.stroke();

        // 虚线提示
        g.strokeColor = new Color(this.pathColor.r, this.pathColor.g, this.pathColor.b, 45);
        g.lineWidth = 1;
        for (let i = 1; i < this._targetPath.length; i++) {
            const p1 = this._targetPath[i - 1].pos;
            const p2 = this._targetPath[i].pos;
            this._drawDashedLine(g, p1.x, p1.y, p2.x, p2.y, 6, 4);
        }
    }

    // ─── Layer 3: 玩家连线路径（复杂细线） ────────────────────

    private _drawPlayerPath(g: Graphics, useErrorColor: boolean): void {
        if (this._playerPath.length < 2) return;

        const color = useErrorColor ? this.errorColor : this.playerLineColor;
        const alpha = useErrorColor ? 255 : 255;

        for (let i = 1; i < this._playerPath.length; i++) {
            const p1 = this._targetPath[this._playerPath[i - 1]].pos;
            const p2 = this._targetPath[this._playerPath[i]].pos;
            this._drawComplexSegment(g, p1.x, p1.y, p2.x, p2.y, color, alpha);
        }
    }

    // ─── Layer 4: 节点装饰（菱形/环/光点） ────────────────────

    private _drawNodeDecorations(g: Graphics, useErrorColor: boolean): void {
        const color = useErrorColor ? this.errorColor : this.playerLineColor;
        const pathLen = this._playerPath.length;

        for (let i = 0; i < this._playerPath.length; i++) {
            const node = this._targetPath[this._playerPath[i]];
            const x = node.pos.x;
            const y = node.pos.y;
            const isStart = (i === 0);
            const isEnd = (i === pathLen - 1 && pathLen >= 2);

            if (isStart) {
                // 起点：空心环 + 光晕
                g.strokeColor = new Color(color.r, color.g, color.b, 50);
                g.lineWidth = 3;
                g.circle(x, y, 12);
                g.stroke();

                g.strokeColor = new Color(color.r, color.g, color.b, 200);
                g.lineWidth = 1.5;
                g.circle(x, y, 9);
                g.stroke();

                // 中心小点
                g.fillColor = new Color(color.r, color.g, color.b, 150);
                g.circle(x, y, 2);
                g.fill();
            } else if (isEnd) {
                // 终点：实心光点 + 多层光晕
                g.fillColor = new Color(color.r, color.g, color.b, 30);
                g.circle(x, y, 16);
                g.fill();

                g.fillColor = new Color(color.r, color.g, color.b, 70);
                g.circle(x, y, 9);
                g.fill();

                g.fillColor = new Color(color.r, color.g, color.b, 200);
                g.circle(x, y, 4);
                g.fill();
            } else {
                // 中间节点：菱形装饰
                const d = 5;
                g.fillColor = new Color(color.r, color.g, color.b, 200);
                g.moveTo(x, y - d);
                g.lineTo(x + d, y);
                g.lineTo(x, y + d);
                g.lineTo(x - d, y);
                g.close();
                g.fill();

                // 菱形外框（更大一圈，半透明）
                const d2 = d + 2.5;
                g.strokeColor = new Color(color.r, color.g, color.b, 70);
                g.lineWidth = 0.5;
                g.moveTo(x, y - d2);
                g.lineTo(x + d2, y);
                g.lineTo(x, y + d2);
                g.lineTo(x - d2, y);
                g.close();
                g.stroke();
            }
        }
    }

    // ─── Layer 5: 触摸引导线 ────────────────────────────────

    private _drawTouchGuide(g: Graphics): void {
        if (!this._touching || this._playerPath.length === 0 ||
            this._playerPath.length >= this._targetPath.length ||
            this._isError) return;

        const lastNode = this._targetPath[this._playerPath[this._playerPath.length - 1]];
        const color = this.playerLineColor;

        // 虚线引导
        g.strokeColor = new Color(color.r, color.g, color.b, 70);
        g.lineWidth = 1;
        this._drawDashedLine(g, lastNode.pos.x, lastNode.pos.y,
            this._touchPos.x, this._touchPos.y, 4, 6);

        // 触摸点小圆
        g.fillColor = new Color(color.r, color.g, color.b, 40);
        g.circle(this._touchPos.x, this._touchPos.y, 6);
        g.fill();
    }

    // ═══════════════════════════════════════════════════════
    //  绘制辅助方法
    // ═══════════════════════════════════════════════════════

    /**
     * 绘制复杂线段：双轨平行线 + 方向箭头 + 底衬
     * 线条保持细线（不加粗），通过多层叠加增加复杂度
     */
    private _drawComplexSegment(g: Graphics, x1: number, y1: number,
                                 x2: number, y2: number,
                                 color: Color, alpha: number): void {
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len < 1) return;

        const dirX = dx / len;
        const dirY = dy / len;
        const perpX = -dirY;
        const perpY = dirX;

        // ① 半透明底衬线（深度感）
        g.strokeColor = new Color(color.r, color.g, color.b, alpha * 0.2);
        g.lineWidth = 5;
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.stroke();

        // ② 主线
        g.strokeColor = new Color(color.r, color.g, color.b, alpha);
        g.lineWidth = this.lineWidth;
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.stroke();

        // ③ 双轨平行细线（3px 偏移，增加线条复杂度）
        g.strokeColor = new Color(color.r, color.g, color.b, alpha * 0.3);
        g.lineWidth = 0.5;
        const offset = 3;
        g.moveTo(x1 + perpX * offset, y1 + perpY * offset);
        g.lineTo(x2 + perpX * offset, y2 + perpY * offset);
        g.stroke();
        g.moveTo(x1 - perpX * offset, y1 - perpY * offset);
        g.lineTo(x2 - perpX * offset, y2 - perpY * offset);
        g.stroke();

        // ④ 方向箭头（中点处小 chevron）
        const mx = (x1 + x2) * 0.5;
        const my = (y1 + y2) * 0.5;
        const cs = 4;
        g.strokeColor = new Color(color.r, color.g, color.b, alpha * 0.55);
        g.lineWidth = 1;
        g.moveTo(mx - dirX * cs + perpX * cs * 0.5, my - dirY * cs + perpY * cs * 0.5);
        g.lineTo(mx, my);
        g.lineTo(mx - dirX * cs - perpX * cs * 0.5, my - dirY * cs - perpY * cs * 0.5);
        g.stroke();

        // ⑤ 路径拐角装饰：线段两端小十字标记
        const tickLen = 3;
        g.strokeColor = new Color(color.r, color.g, color.b, alpha * 0.4);
        g.lineWidth = 0.5;
        // 起点
        g.moveTo(x1 + perpX * tickLen, y1 + perpY * tickLen);
        g.lineTo(x1 - perpX * tickLen, y1 - perpY * tickLen);
        g.stroke();
        // 终点
        g.moveTo(x2 + perpX * tickLen, y2 + perpY * tickLen);
        g.lineTo(x2 - perpX * tickLen, y2 - perpY * tickLen);
        g.stroke();
    }

    /** 绘制虚线（调用前需设置 strokeColor 和 lineWidth） */
    private _drawDashedLine(g: Graphics, x1: number, y1: number,
                             x2: number, y2: number,
                             dashLen: number, gapLen: number): void {
        const dx = x2 - x1;
        const dy = y2 - y1;
        const totalLen = Math.sqrt(dx * dx + dy * dy);
        if (totalLen < 1) return;

        const dirX = dx / totalLen;
        const dirY = dy / totalLen;

        let pos = 0;
        while (pos < totalLen) {
            const endPos = Math.min(pos + dashLen, totalLen);
            g.moveTo(x1 + dirX * pos, y1 + dirY * pos);
            g.lineTo(x1 + dirX * endPos, y1 + dirY * endPos);
            pos = endPos + gapLen;
        }
        g.stroke();
    }

    // ─── 工具方法 ──────────────────────────────────────────

    /** 随机打乱数组 (Fisher-Yates) */
    private _shuffleArray<T>(arr: T[]): T[] {
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    }
}