// ==UserScript==
// @name         视频提取器
// @namespace   https://github.com/example/video-extractor
// @version      1.6.2
// @description  提取页面中的视频到独立播放器中播放，支持直链/HLS/DASH 与 blob 直播流浮层、MediaStream（LIVE+/WebRTC）直播流、快退/快进按钮及下拉菜单、音量增强 100%~300%、网页全屏含 iframe 撑满整页、新标签页播放器滚轮缩放/拖拽平移、快捷键，支持 open Shadow DOM
// @author       Reasonix
// @match        *://*/*
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM_addStyle
// @run-at       document-end
// @license MIT
// @downloadURL https://update.greasyfork.org/scripts/589313/%E8%A7%86%E9%A2%91%E6%8F%90%E5%8F%96%E5%99%A8.user.js
// @updateURL https://update.greasyfork.org/scripts/589313/%E8%A7%86%E9%A2%91%E6%8F%90%E5%8F%96%E5%99%A8.meta.js
// ==/UserScript==

(function () {
    'use strict';

    // ========== 开关管理 ==========
    const STORAGE_KEY = 'videoExtractor_enabled';
    function isEnabled() { return localStorage.getItem(STORAGE_KEY) === 'true'; }
    function setEnabled(val) { localStorage.setItem(STORAGE_KEY, val ? 'true' : 'false'); }

    let menuCommandId = null;

    function isTopWindow() {
        try { return window.top === window; } catch (e) { return false; }
    }

    function unregisterMenuCommand() {
        try {
            if (menuCommandId !== null && typeof GM_unregisterMenuCommand === 'function') {
                GM_unregisterMenuCommand(menuCommandId);
            }
        } catch (e) {
            console.error('注销菜单失败：', e);
        }
        menuCommandId = null;
    }

    function updateMenuCommand() {
        // 只在顶层窗口注册：本脚本会被注入到页面里的每个 iframe（@match 没加 @noframes），
        // 每个 frame 各注册一条会让 Tampermonkey 菜单出现多条「当前状态」；
        // 而且子 frame 的 localStorage 与顶层不同源时，两条还会显示相反的状态。
        if (!isTopWindow()) {
            unregisterMenuCommand();
            return;
        }
        // 先注销旧菜单项，再按当前状态重新注册，保证始终只有一条
        unregisterMenuCommand();
        const label = isEnabled() ? '当前状态：开，点击关闭' : '当前状态：关，点击开启';
        try {
            menuCommandId = GM_registerMenuCommand(label, toggleEnabled);
        } catch (e) {
            console.error('菜单注册失败：', e);
            menuCommandId = null;
        }
    }

    function toggleEnabled() {
        const next = !isEnabled();
        setEnabled(next);
        if (next) {
            removeAllIcons();
            scanAndInject();
        } else {
            removeAllIcons();
        }
        updateMenuCommand();
        showToast('视频提取器：已' + (next ? '开启' : '关闭'));
    }

    // 菜单统一在 init() 里注册一次（避免脚本执行时先注册、init 时又注销重注册）

    // ========== 全局 CSS ==========
    const CSS = `
.video-extractor-icon {
    position: fixed !important;
    width: 36px !important;
    height: 36px !important;
    border-radius: 50% !important;
    background: rgba(0,0,0,0.55) !important;
    color: #fff !important;
    font-size: 18px !important;
    cursor: pointer !important;
    z-index: 2147483647 !important;
    border: 2px solid rgba(255,255,255,0.5) !important;
    transition: background 0.2s, transform 0.2s !important;
    user-select: none !important;
    -webkit-user-select: none !important;
    pointer-events: auto !important;
    overflow: hidden !important;
    line-height: normal !important;
}
.video-extractor-icon:hover {
    background: rgba(0,0,0,0.8) !important;
    transform: scale(1.15) !important;
    border-color: rgba(255,255,255,0.9) !important;
}
.video-extractor-icon svg {
    position: absolute !important;
    top: 50% !important;
    left: 50% !important;
    transform: translate(-50%, -50%) !important;
    width: 20px !important;
    height: 20px !important;
    margin: 0 !important;
    vertical-align: baseline !important;
    display: block !important;
}

.ve-overlay { position: fixed; top:0; left:0; right:0; bottom:0; background: rgba(0,0,0,0.8); z-index: 999999; display: flex; align-items: center; justify-content: center; }
.ve-player-container { position: relative; width: 80%; height: 80%; min-width: 320px; min-height: 240px; background: #000; border-radius: 8px; box-shadow: 0 0 30px rgba(0,0,0,0.7); overflow: hidden; resize: both; transition: width 0.3s, height 0.3s, border-radius 0.3s; }
.ve-video-holder { position: absolute; top:0; left:0; width:100%; height:100%; display: flex; align-items: center; justify-content: center; transform-origin: center center; will-change: transform; }
.ve-video-holder video { width:100%; height:100%; object-fit: contain; display: block; }
.ve-btn { position: absolute; top: 10px; width: 40px; height: 40px; border-radius: 50%; background: rgba(0,0,0,0.7); color: #fff; font-size: 20px; line-height: 40px; text-align: center; cursor: pointer; z-index: 1000; border: 2px solid rgba(255,255,255,0.5); transition: background 0.2s, transform 0.2s; user-select: none; padding: 0; }
.ve-btn:hover { background: rgba(255,255,255,0.3); transform: scale(1.1); }
.ve-close-btn { right: 10px; }
.ve-close-btn:hover { background: rgba(255,0,0,0.8); }
.ve-fullscreen-btn { right: 60px; }
.ve-webfullscreen-btn { right: 110px; }

.ve-custom-controls { position: absolute; bottom: 0; left: 0; right: 0; height: 50px; background: linear-gradient(to top, rgba(0,0,0,0.9), rgba(0,0,0,0.3)); display: flex; align-items: center; padding: 0 15px; z-index: 1001; opacity: 0; transform: translateY(100%); transition: opacity 0.3s ease, transform 0.3s ease; pointer-events: none; }
.ve-custom-controls.active { opacity: 1; transform: translateY(0); pointer-events: auto; }
.ve-custom-controls button { background: none; border: none; color: #fff; font-size: 18px; cursor: pointer; margin-right: 10px; padding: 5px; flex: none; }
.ve-time { color: #fff; font-size: 13px; margin: 0 8px; white-space: nowrap; flex: none; }
.ve-progress-container { display: flex; align-items: center; flex: 3; min-width: 0; }
.ve-volume-container { display: flex; align-items: center; flex: 1; min-width: 0; }
.ve-progress-slider { -webkit-appearance: none; appearance: none; background: rgba(255,255,255,0.3); height: 4px; border-radius: 2px; outline: none; cursor: pointer; flex: 1; margin: 0 5px; }
.ve-progress-slider::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 14px; height: 14px; border-radius: 50%; background: #fff; cursor: pointer; }
.ve-volume-icon { font-size: 18px; margin: 0 5px; flex: none; cursor: pointer; }

.ve-toast { position: fixed; right: 24px; bottom: 24px; z-index: 2147483647; max-width: 360px; padding: 10px 16px; border-radius: 8px; background: rgba(0,0,0,0.85); color: #fff; font-size: 13px; line-height: 1.5; box-shadow: 0 4px 16px rgba(0,0,0,0.4); opacity: 0; transform: translateY(10px); transition: opacity 0.25s, transform 0.25s; pointer-events: none; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
.ve-toast.show { opacity: 1; transform: translateY(0); }

/* ===== 控制栏内的快退 / 快进（暂停键左右） ===== */
.ve-custom-controls .ve-seek-wrap { position: relative; flex: none; margin-right: 2px; }
.ve-custom-controls .ve-seek-forward { margin-right: 10px; }
.ve-custom-controls .ve-seek-btn { position: relative; width: 32px; height: 32px; margin: 0; padding: 0; border: none; border-radius: 4px; background: none; color: #fff; cursor: pointer; display: flex; align-items: center; justify-content: center; flex: none; }
.ve-custom-controls .ve-seek-btn:hover { background: rgba(255,255,255,0.18); }
.ve-custom-controls .ve-seek-btn svg { width: 18px; height: 18px; display: block; }
.ve-seek-badge { position: absolute; right: -3px; bottom: -3px; padding: 0 2px; min-width: 10px; box-sizing: border-box; border-radius: 5px; background: rgba(0,0,0,0.88); color: #fff; font-size: 9px; line-height: 11px; font-weight: 600; text-align: center; pointer-events: none; }
.ve-seek-wrap.disabled .ve-seek-btn { opacity: 0.35; cursor: default; }
.ve-seek-wrap.disabled .ve-seek-btn:hover { background: none; }
.ve-seek-wrap.disabled .ve-seek-badge { display: none; }
.ve-custom-controls .ve-play-btn { position: relative; width: 32px; height: 32px; margin: 0 2px; padding: 0; border-radius: 4px; display: flex; align-items: center; justify-content: center; line-height: 1; flex: none; }
.ve-custom-controls .ve-play-btn svg { width: 18px; height: 18px; display: block; }
.ve-seek-menu { position: absolute; bottom: calc(100% + 8px); left: 50%; transform: translateX(-50%); display: none; flex-direction: column; min-width: 70px; padding: 4px; border-radius: 8px; background: rgba(0,0,0,0.88); border: 1px solid rgba(255,255,255,0.18); box-shadow: 0 6px 18px rgba(0,0,0,0.5); z-index: 2147483647; }
.ve-seek-wrap.open .ve-seek-menu { display: flex; }
.ve-seek-menu button { background: none; border: none; color: #fff; font-size: 13px; font-family: inherit; padding: 7px 10px; margin: 0; border-radius: 5px; cursor: pointer; white-space: nowrap; text-align: center; line-height: 1.2; }
.ve-seek-menu button:hover { background: rgba(255,255,255,0.22); }
.ve-seek-tip { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); padding: 10px 18px; border-radius: 8px; background: rgba(0,0,0,0.7); color: #fff; font-size: 15px; line-height: 1.4; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; opacity: 0; transition: opacity 0.2s; pointer-events: none; z-index: 1003; }
.ve-seek-tip.show { opacity: 1; }
`;

    /* 音量控件样式：同时注入到用户脚本（浮层）和新标签页播放器页面 */
    const VOLUME_CSS = `
.ve-volume-wrap { position: relative; flex: 1; min-width: 0; display: flex; align-items: center; height: 100%; }
.ve-volume-slider { -webkit-appearance: none; appearance: none; width: 100%; height: 4px; margin: 0; border-radius: 2px; outline: none; cursor: pointer; background: linear-gradient(to right, rgba(255,255,255,0.30) 0 50%, rgba(255,138,128,0.85) 50% 100%); }
.ve-volume-wrap.no-boost .ve-volume-slider { background: rgba(255,255,255,0.30); }
.ve-volume-slider::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 14px; height: 14px; border-radius: 50%; background: #fff; cursor: pointer; }
.ve-volume-mark { position: absolute; top: 50%; width: 2px; height: 6px; margin-top: -3px; transform: translateX(-50%); background: #fff; pointer-events: none; z-index: 2; }
.ve-volume-wrap.no-boost .ve-volume-mark { display: none; }
.ve-volume-mark::after { content: attr(data-label); position: absolute; left: 50%; bottom: calc(100% + 4px); transform: translateX(-50%); padding: 2px 5px; border-radius: 4px; background: rgba(0,0,0,0.85); color: #fff; font-size: 11px; line-height: 1.4; white-space: nowrap; opacity: 0; pointer-events: none; transition: opacity 0.12s; }
.ve-volume-mark.active::after { opacity: 1; }
.ve-volume-wrap.ve-volume-tip-active .ve-volume-mark::after { opacity: 0; }
.ve-volume-bubble { position: absolute; top: 50%; transform: translate(-50%, -100%); margin-top: -12px; padding: 2px 6px; border-radius: 4px; background: rgba(0,0,0,0.85); color: #fff; font-size: 11px; line-height: 1.4; white-space: nowrap; opacity: 0; pointer-events: none; transition: opacity 0.12s; z-index: 3; }
.ve-volume-bubble.show { opacity: 1; }
`;

    try {
        GM_addStyle(CSS + VOLUME_CSS);
    } catch (e) {
        console.error('添加样式失败：', e);
    }

    // ========== 工具函数 ==========
    function isProcessed(video) { return video.dataset.videoExtractorProcessed === '1'; }
    function markProcessed(video) { video.dataset.videoExtractorProcessed = '1'; delete video.dataset.vePending; }
    function unmarkProcessed(video) { delete video.dataset.videoExtractorProcessed; delete video.dataset.vePending; }
    function isPending(video) { return video.dataset.vePending === '1'; }
    function markPending(video) { video.dataset.vePending = '1'; }

    // ========== 轻提示（替代阻塞式 alert） ==========
    let toastEl = null;
    let toastTimer = null;

    function showToast(message, duration) {
        if (!document.body) return;
        if (!toastEl) {
            toastEl = document.createElement('div');
            toastEl.className = 've-toast';
            document.body.appendChild(toastEl);
        }
        toastEl.textContent = message;
        // 强制回流，保证连续提示时入场动画能重播
        void toastEl.offsetWidth;
        toastEl.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            if (!toastEl) return;
            toastEl.classList.remove('show');
            setTimeout(() => {
                if (toastEl && !toastEl.classList.contains('show')) {
                    toastEl.remove();
                    toastEl = null;
                }
            }, 300);
        }, duration || 3000);
    }

    // ========== 跨 frame 的网页全屏 ==========
    // 视频在 iframe 里时，100vw/100vh 只能撑满 iframe。这里把祖先 iframe 本身撑满上级视口：
    // 同源直接改样式；跨域则 postMessage 请父页面帮忙（父页面同样注入本脚本）。
    const FRAME_FULLSCREEN_MSG = 'videoExtractor:frame-fullscreen';
    const FRAME_STYLE_ATTR = 'data-ve-frame-original-style';
    let frameMessageBound = false;

    function applyFrameFullscreen(fe, full) {
        if (!fe) return;
        if (full) {
            // 原始样式存在 iframe 自己身上：父子两个脚本实例都改同一元素时也不会互相覆盖
            if (!fe.hasAttribute(FRAME_STYLE_ATTR)) {
                fe.setAttribute(FRAME_STYLE_ATTR, fe.getAttribute('style') || '');
            }
            fe.style.position = 'fixed';
            fe.style.top = '0';
            fe.style.left = '0';
            fe.style.width = '100vw';
            fe.style.height = '100vh';
            fe.style.margin = '0';
            fe.style.border = '0';
            fe.style.zIndex = '2147483647';
            fe.style.background = '#000';
            return;
        }
        if (!fe.hasAttribute(FRAME_STYLE_ATTR)) return;
        const original = fe.getAttribute(FRAME_STYLE_ATTR);
        if (original) fe.setAttribute('style', original);
        else fe.removeAttribute('style');
        fe.removeAttribute(FRAME_STYLE_ATTR);
    }

    /** 撑大本窗口的同源祖先 iframe；跨域祖先则逐级请父页面代做 */
    function requestAncestorFullscreen(full) {
        try {
            let win = window;
            while (win !== win.top) {
                const fe = win.frameElement;
                if (!fe) break;
                applyFrameFullscreen(fe, full);
                win = win.parent;
            }
        } catch (e) {
            // 遇到跨域祖先就停，改由消息代劳
        }
        if (window !== window.top) {
            try {
                window.parent.postMessage({ __veFrame: FRAME_FULLSCREEN_MSG, action: full ? 'expand' : 'restore' }, '*');
            } catch (e) { /* 忽略 */ }
        }
    }

    /** 父页面收到子 frame 的请求：把对应 iframe 撑大/还原，并继续向上接力 */
    function onFrameFullscreenMessage(event) {
        const data = event && event.data;
        if (!data || typeof data !== 'object' || data.__veFrame !== FRAME_FULLSCREEN_MSG) return;
        const sender = event.source;
        if (!sender) return;
        let child = null;
        try {
            const frames = document.querySelectorAll('iframe, frame');
            for (let i = 0; i < frames.length; i++) {
                if (frames[i].contentWindow === sender) {
                    child = frames[i];
                    break;
                }
            }
        } catch (e) { /* 忽略 */ }
        if (!child) return;
        const full = data.action === 'expand';
        applyFrameFullscreen(child, full);
        if (window !== window.top) requestAncestorFullscreen(full);
    }

    function getVideoSources(video) {
        const sources = [];
        const add = (url, type) => {
            if (!url || (!url.startsWith('http') && !url.startsWith('blob:'))) return;
            if (sources.some(s => s.url === url)) return;
            sources.push({ url: url, type: type || guessMimeByUrl(url) });
        };
        try {
            if (video.src) add(video.src, video.getAttribute('type'));
            // 有些播放器只更新 currentSrc，不保留 src 属性
            if (video.currentSrc) add(video.currentSrc, video.getAttribute('type'));
            video.querySelectorAll('source').forEach(src => {
                add(src.src, src.type);
            });
        } catch (e) {
            console.error('获取视频源失败：', e);
        }
        return sources;
    }
    function guessMimeByUrl(url) {
        const lower = url.toLowerCase();
        // 注意不能用 endsWith：带 ?token=... 的地址结尾不是扩展名
        if (/\.m3u8(\?|#|$)/.test(lower)) return 'application/x-mpegURL';
        if (/\.mpd(\?|#|$)/.test(lower)) return 'application/dash+xml';
        if (/\.mp4(\?|#|$)/.test(lower)) return 'video/mp4';
        if (/\.webm(\?|#|$)/.test(lower)) return 'video/webm';
        if (/\.og[gv](\?|#|$)/.test(lower)) return 'video/ogg';
        if (/\.ts(\?|#|$)/.test(lower)) return 'video/mp2t';
        return '';
    }
    function isHlsSource(s) {
        return s.type === 'application/x-mpegURL' || /\.m3u8(\?|#|$)/i.test(s.url);
    }
    function isDashSource(s) {
        return s.type === 'application/dash+xml' || /\.mpd(\?|#|$)/i.test(s.url);
    }
    function getBestSource(sources) {
        if (sources.length === 0) return null;
        // 优先直链，其次 HLS，最后 DASH
        const direct = sources.find(s => !isHlsSource(s) && !isDashSource(s));
        if (direct) return direct;
        const hls = sources.find(isHlsSource);
        if (hls) return hls;
        const dash = sources.find(isDashSource);
        return dash || sources[0];
    }

    // ========== SVG 图标 ==========
    const ICON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"></polygon><rect x="2" y="1" width="20" height="22" rx="2" ry="2" stroke="rgba(255,255,255,0.3)" fill="none" stroke-width="1"/></svg>';
    function createIconSVG() {
        const div = document.createElement('div');
        div.innerHTML = ICON_SVG;
        return div.firstElementChild;
    }

    // 快退 / 快进图标（多处复用：浮层播放器 + 新标签页播放器）
    const SEEK_ICON_REWIND = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="11,4 2,12 11,20"/><polygon points="22,4 13,12 22,20"/></svg>';
    const SEEK_ICON_FORWARD = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="13,4 22,12 13,20"/><polygon points="2,4 11,12 2,20"/></svg>';

    // 播放 / 暂停图标：与快进/快退相同的 24×24 画布，图形垂直范围统一为 4~20，保证三者中心对齐
    const PLAY_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="7,4 20,12 7,20"/></svg>';
    const PAUSE_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';

    // ========== 快退 / 快进下拉菜单（插入控制栏，分列暂停键两侧） ==========
    const SEEK_STEPS = [5, 30, 60];

    /**
     * 创建一对「快退 / 快进」按钮（含秒数下拉菜单），由调用方插入控制栏，
     * 分别放在暂停键的左右两侧。
     * @param {(delta:number, seconds:number)=>void} onSeek 回调，delta 为负表示快退
     * @returns {{rewindEl:HTMLElement, forwardEl:HTMLElement, closeAll:Function, onOutsidePointerDown:Function, destroy:Function}}
     */
    function createSeekButtons(onSeek) {
        const groups = [];
        let step = SEEK_STEPS[0];      // 两个按钮共享的「上一次秒数」，默认 5
        let enabled = true;

        function closeAll() {
            groups.forEach((g) => g.close());
        }
        function onOutsidePointerDown(e) {
            const target = e && e.target;
            if (target && groups.some((g) => g.el.contains(target))) return;
            closeAll();
        }
        function syncLabels() {
            groups.forEach((g) => {
                const label = (g.dir < 0 ? '快退 ' : '快进 ') + step + ' 秒（点击执行，悬停选择秒数）';
                g.btn.title = label;
                g.btn.setAttribute('aria-label', label);
                if (g.badge) g.badge.textContent = String(step);
            });
        }
        function setStep(sec) {
            if (SEEK_STEPS.indexOf(sec) < 0) return;
            step = sec;
            syncLabels();
        }
        function setEnabled(value) {
            enabled = !!value;
            groups.forEach((g) => {
                g.el.classList.toggle('disabled', !enabled);
                g.btn.disabled = !enabled;
                if (!enabled) g.close();
            });
        }
        function runSeek(dir, sec) {
            try {
                onSeek(dir * sec, sec);
            } catch (err) {
                console.error('快进/快退失败：', err);
            }
        }

        function build(dir) {
            const wrap = document.createElement('div');
            wrap.className = 've-seek-wrap ' + (dir < 0 ? 've-seek-rewind' : 've-seek-forward');

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 've-seek-btn';
            btn.innerHTML = (dir < 0 ? SEEK_ICON_REWIND : SEEK_ICON_FORWARD) + '<span class="ve-seek-badge"></span>';
            btn.setAttribute('aria-haspopup', 'true');
            btn.setAttribute('aria-expanded', 'false');

            const menu = document.createElement('div');
            menu.className = 've-seek-menu';
            menu.setAttribute('role', 'menu');

            let closeTimer = 0;

            function setOpen(open) {
                wrap.classList.toggle('open', open);
                btn.setAttribute('aria-expanded', open ? 'true' : 'false');
            }
            function open() {
                if (!enabled) return;
                clearTimeout(closeTimer);
                closeTimer = 0;
                // 展开时顺手收起另一个按钮的菜单，避免两个菜单同时展开
                groups.forEach((g) => { if (g.close !== close) g.close(); });
                setOpen(true);
            }
            function close() {
                clearTimeout(closeTimer);
                closeTimer = 0;
                setOpen(false);
            }
            // 指针从按钮移到菜单之间会经过几像素的空隙，留一点宽限时间；
            // 指针真正移开后就收起（点击秒数不会主动关闭菜单）
            function scheduleClose(delay) {
                clearTimeout(closeTimer);
                closeTimer = setTimeout(() => {
                    closeTimer = 0;
                    setOpen(false);
                }, delay == null ? 220 : delay);
            }

            SEEK_STEPS.forEach((sec) => {
                const item = document.createElement('button');
                item.type = 'button';
                item.setAttribute('role', 'menuitem');
                item.dataset.sec = String(sec);
                item.textContent = sec + ' 秒';
                item.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    // 记住这次选择的秒数（两个按钮共享），菜单保持展开直到指针移开
                    setStep(sec);
                    runSeek(dir, sec);
                });
                menu.appendChild(item);
            });

            wrap.addEventListener('mouseenter', open);
            wrap.addEventListener('mouseleave', () => scheduleClose(220));
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                // 直接点击 = 执行上一次的秒数（默认 5 秒）；菜单只由悬停展开
                if (!enabled) return;
                runSeek(dir, step);
            });

            wrap.appendChild(btn);
            wrap.appendChild(menu);
            groups.push({ el: wrap, btn: btn, badge: btn.querySelector('.ve-seek-badge'), dir: dir, close: close });
            return wrap;
        }

        const rewindEl = build(-1);
        const forwardEl = build(1);
        syncLabels();

        return {
            rewindEl: rewindEl,
            forwardEl: forwardEl,
            closeAll: closeAll,
            onOutsidePointerDown: onOutsidePointerDown,
            setStep: setStep,
            getStep: function () { return step; },
            setEnabled: setEnabled,
            destroy: function () {
                closeAll();
                rewindEl.remove();
                forwardEl.remove();
            }
        };
    }

    // ========== 音量控制（0–100% 普通区 + 100–300% 增强区） ==========
    /** 每页共用的音频图缓存：video -> { ctx, source, gain, limiter, volumeBefore } */
    const volumeAudioCache = new WeakMap();

    /**
     * 创建音量控制器。
     *
     * 音量条在显示上是一条，但逻辑上分两段：
     *   - 前一半：0–100%，沿用默认的白色轨道，直接调 video.volume；
     *   - 后一半：100–300%，浅红色轨道，用 Web Audio 的 GainNode 放大。
     * 100% 和 200% 各有一个小方块节点，悬停显示刻度；拖动/点击时在滑块上方显示当前值。
     *
     * 注意：这个函数会被 toString() 序列化后嵌进「新标签页播放器」页面，
     *      必须完全自包含，不能引用用户脚本作用域里的其它变量。
     *
     * @param {{video:HTMLVideoElement, container:HTMLElement, audioCache?:WeakMap, onToast?:Function}} opts
     */
    function createVolumeControl(opts) {
        var video = opts.video;
        var container = opts.container;
        var audioCache = opts.audioCache || new WeakMap();
        var onToast = opts.onToast || function () {};

        var MAX_PCT = 300;
        var BOOST_FROM = 100;
        var UNITS_MAX = 200;   // 0–100 单位 → 0–100%；100–200 单位 → 100–300%
        var THUMB_W = 14;

        var pct = Math.max(0, Math.min(BOOST_FROM, Math.round((video.volume || 0) * 100)));
        var boostable = true;
        var destroyed = false;
        var bubbleTimer = 0;
        var ctx = null;

        function pctToUnits(p) {
            return p <= BOOST_FROM ? p : BOOST_FROM + (p - BOOST_FROM) / 2;
        }
        function unitsToPct(u) {
            return u <= BOOST_FROM ? u : BOOST_FROM + (u - BOOST_FROM) * 2;
        }
        function clampPct(p) {
            return Math.max(0, Math.min(MAX_PCT, Math.round(p)));
        }

        // ---------- DOM ----------
        var wrap = document.createElement('div');
        wrap.className = 've-volume-wrap';

        var slider = document.createElement('input');
        slider.type = 'range';
        slider.className = 've-volume-slider';
        slider.min = '0';
        slider.max = String(UNITS_MAX);
        slider.step = '0.5';
        slider.value = String(pctToUnits(pct));
        slider.setAttribute('aria-label', '音量');

        var bubble = document.createElement('span');
        bubble.className = 've-volume-bubble';

        var marks = [];
        wrap.appendChild(slider);
        [100, 200].forEach(function (value) {
            var mark = document.createElement('span');
            mark.className = 've-volume-mark';
            mark.setAttribute('data-label', value + '%');
            mark.style.left = markLeft(value);
            wrap.appendChild(mark);
            marks.push({ el: mark, f: pctToUnits(value) / UNITS_MAX });
        });
        wrap.appendChild(bubble);
        container.appendChild(wrap);

        function markLeft(value) {
            var f = pctToUnits(value) / UNITS_MAX;
            // 拇指中心位置 = t/2 + f*(W-t)，换算成百分比后要补 (0.5-f)*t 的像素偏移
            var offset = (0.5 - f) * THUMB_W;
            return 'calc(' + (f * 100).toFixed(2) + '% + ' + offset.toFixed(2) + 'px)';
        }

        // ---------- 音频图 ----------
        function canBoost() {
            if (!video || video.mediaKeys) return false;   // DRM
            try {
                // LIVE+ / WebRTC 的 MediaStream（以及 MSE 的 srcObject）不经过跨域请求，没有污染问题
                if (video.srcObject && (
                    (typeof MediaStream !== 'undefined' && video.srcObject instanceof MediaStream) ||
                    (typeof MediaSource !== 'undefined' && video.srcObject instanceof MediaSource))) {
                    return true;
                }
            } catch (e) { /* 忽略 */ }
            var src = video.currentSrc || video.src || '';
            if (!src) return false;
            if (/^(blob|data|mediastream):/i.test(src)) return true;
            try {
                if (new URL(src, location.href).origin === location.origin) return true;
            } catch (e) {
                return false;
            }
            return !!video.crossOrigin;   // 跨域：仅当声明并成功走了 CORS
        }

        function getContext() {
            if (ctx) return ctx;
            var Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return null;
            try {
                ctx = new Ctx();
            } catch (e) {
                ctx = null;
            }
            return ctx;
        }

        function buildChain(context) {
            var source = context.createMediaElementSource(video);
            var gain = context.createGain();
            gain.gain.value = 1;
            var limiter = context.createDynamicsCompressor();
            limiter.threshold.value = -1;
            limiter.knee.value = 0;
            limiter.ratio.value = 1;        // 未增强时透明
            limiter.attack.value = 0.001;
            limiter.release.value = 0.25;
            source.connect(gain);
            gain.connect(limiter);
            limiter.connect(context.destination);
            var chain = { ctx: context, source: source, gain: gain, limiter: limiter };
            audioCache.set(video, chain);
            return chain;
        }

        /** @returns {{status:string, chain?:Object}} status: ok / pending / unsupported */
        function ensureBoostChain() {
            var chain = audioCache.get(video);
            if (chain) {
                if (chain.ctx.state !== 'running') {
                    try { chain.ctx.resume(); } catch (e) { /* 忽略 */ }
                    if (chain.ctx.state !== 'running') return { status: 'pending' };
                }
                return { status: 'ok', chain: chain };
            }
            var context = getContext();
            if (!context) return { status: 'unsupported' };
            if (context.state !== 'running') {
                var resumePromise = null;
                try { resumePromise = context.resume(); } catch (e) { /* 忽略 */ }
                if (resumePromise && resumePromise.then) {
                    resumePromise.then(function () {
                        // 手势恢复后补一次，避免用户停在增强区却一直没生效
                        if (!destroyed && pct > BOOST_FROM && context.state === 'running') applyPct(pct);
                    }).catch(function () {});
                }
                if (context.state !== 'running') return { status: 'pending' };
            }
            try {
                chain = buildChain(context);
            } catch (e) {
                return { status: 'unsupported' };   // 多半是元素已被站点自己的脚本接管
            }
            return { status: 'ok', chain: chain };
        }

        function applyPct(p) {
            p = clampPct(p);
            var chain = audioCache.get(video);
            if (p <= BOOST_FROM) {
                if (chain) {
                    chain.gain.gain.value = 1;
                    chain.limiter.ratio.value = 1;
                }
                video.volume = p / 100;
                pct = p;
                return 'ok';
            }
            if (!canBoost()) return 'unsupported';
            var res = ensureBoostChain();
            if (res.status === 'pending') {
                pct = p;
                return 'pending';
            }
            if (res.status !== 'ok') return 'unsupported';
            video.volume = 1;
            res.chain.gain.gain.value = p / 100;
            res.chain.limiter.ratio.value = 20;
            pct = p;
            return 'ok';
        }

        // ---------- UI ----------
        function syncSlider() {
            var value = boostable ? pct : Math.min(BOOST_FROM, pct);
            slider.max = boostable ? String(UNITS_MAX) : String(BOOST_FROM);
            slider.value = String(pctToUnits(value));
        }

        function showBubble() {
            bubble.textContent = Math.round(pct) + '%';
            bubble.classList.add('show');
            wrap.classList.add('ve-volume-tip-active');   // 同时隐藏节点气泡，避免两个数字叠在一起
            var width = slider.clientWidth || wrap.clientWidth || 0;
            if (width > 0) {
                var f = boostable ? (pctToUnits(pct) / UNITS_MAX) : (pct / 100);
                var x = THUMB_W / 2 + f * (width - THUMB_W);
                bubble.style.left = Math.max(10, Math.min(width - 10, x)) + 'px';
            }
            clearTimeout(bubbleTimer);
            bubbleTimer = setTimeout(function () {
                bubble.classList.remove('show');
                wrap.classList.remove('ve-volume-tip-active');
            }, 800);
        }

        function updateBoostable() {
            var ok = canBoost();
            if (!ok && pct > BOOST_FROM) {
                // 源不支持增强：增益归 1，回落到 100%
                var chain = audioCache.get(video);
                if (chain) {
                    chain.gain.gain.value = 1;
                    chain.limiter.ratio.value = 1;
                }
                video.volume = 1;
                pct = BOOST_FROM;
            }
            boostable = ok;
            wrap.classList.toggle('no-boost', !ok);
            syncSlider();
        }

        function setPercent(p, showValue) {
            p = clampPct(p);
            var status = applyPct(p);
            if (status === 'unsupported') {
                pct = Math.min(BOOST_FROM, pct);
                onToast('当前视频源不支持音量增强（可能受跨域限制）');
                syncSlider();
                if (showValue) showBubble();
                return pct;
            }
            syncSlider();
            if (showValue) showBubble();
            return pct;
        }

        function getPercent() {
            return pct;
        }

        function refresh() {
            var chain = audioCache.get(video);
            var current = (chain && chain.gain.gain.value > 1)
                ? Math.round(chain.gain.gain.value * 100)
                : Math.round((video.volume || 0) * 100);
            pct = clampPct(current);
            syncSlider();
        }

        function destroy() {
            destroyed = true;
            clearTimeout(bubbleTimer);
            var chain = audioCache.get(video);
            if (chain) {
                // 不能断开/关闭 AudioContext（会永久静音），只把增益归位；
                // 音量保留用户最后在 0–100% 区间里选的值，避免关闭后突然变响
                chain.gain.gain.value = 1;
                chain.limiter.ratio.value = 1;
                video.volume = Math.min(1, Math.max(0, pct / 100));
            }
            video.removeEventListener('loadedmetadata', updateBoostable);
            video.removeEventListener('emptied', updateBoostable);
            video.removeEventListener('error', updateBoostable);
            wrap.remove();
        }

        // ---------- 事件 ----------
        video.addEventListener('loadedmetadata', updateBoostable);
        video.addEventListener('emptied', updateBoostable);
        video.addEventListener('error', updateBoostable);

        slider.addEventListener('pointerdown', function () {
            showBubble();
        });
        slider.addEventListener('input', function () {
            var units = parseFloat(slider.value);
            if (!isFinite(units)) return;
            setPercent(unitsToPct(units), true);
        });

        // 小方块只有 2px 宽、且压在轨道上，无法直接命中：
        // 指针靠近刻度（±5px）时点亮对应节点，拖拽时由当前值气泡接管
        function clearMarkHover() {
            marks.forEach(function (m) { m.el.classList.remove('active'); });
        }
        wrap.addEventListener('mousemove', function (e) {
            clearMarkHover();
            if (!boostable || wrap.classList.contains('ve-volume-tip-active')) return;
            var rect = slider.getBoundingClientRect();
            if (!rect.width) return;
            if (e.clientY < rect.top - 8 || e.clientY > rect.bottom + 8) return;
            var x = e.clientX - rect.left;
            for (var i = 0; i < marks.length; i++) {
                var mx = THUMB_W / 2 + marks[i].f * (rect.width - THUMB_W);
                if (Math.abs(x - mx) <= 5) {
                    marks[i].el.classList.add('active');
                    return;
                }
            }
        });
        wrap.addEventListener('mouseleave', clearMarkHover);

        updateBoostable();
        syncSlider();

        return {
            setPercent: setPercent,
            getPercent: getPercent,
            refresh: refresh,
            isBoostable: function () { return boostable; },
            destroy: destroy
        };
    }

    // ========== 按钮管理（独立固定定位） ==========
    const buttonRegistry = new Map(); // video -> icon element
    const visibilityMap = new WeakMap(); // video -> 是否在视口内（未记录时按可见处理）
    const disconnectSince = new Map(); // video -> 首次发现脱离文档的时间戳
    const mediaBound = new WeakSet();  // 已绑定媒体事件的 video，避免重复绑定
    const DISCONNECT_GRACE = 10000;    // 脱离文档超过该时长才真正清理按钮
    let visibilityObserver = null;
    let rafId = 0;

    function getVisibilityObserver() {
        if (visibilityObserver) return visibilityObserver;
        visibilityObserver = new IntersectionObserver((entries) => {
            let needUpdate = false;
            entries.forEach((entry) => {
                const video = entry.target;
                visibilityMap.set(video, entry.isIntersecting);
                const icon = buttonRegistry.get(video);
                if (!icon) return;
                if (!entry.isIntersecting) {
                    icon.style.display = 'none';
                } else {
                    needUpdate = true;
                }
            });
            if (needUpdate) scheduleUpdate();
        }, { rootMargin: '100px' });
        return visibilityObserver;
    }

    function positionIcon(icon, video) {
        if (visibilityMap.get(video) === false) {
            icon.style.display = 'none';
            return;
        }
        const rect = video.getBoundingClientRect();
        if ((rect.width === 0 && rect.height === 0) || rect.bottom < 0 || rect.top > window.innerHeight) {
            icon.style.display = 'none';
            return;
        }
        icon.style.display = 'block';
        icon.style.left = (rect.right - 40) + 'px';
        icon.style.top = (rect.top + 8) + 'px';
    }

    function updateAllButtonPositions() {
        const now = Date.now();
        buttonRegistry.forEach((icon, video) => {
            // 切集/换源时播放器常把 video 移出文档再插回，先隐藏并计时，超时才真正清理
            if (!video.isConnected) {
                icon.style.display = 'none';
                if (!disconnectSince.has(video)) disconnectSince.set(video, now);
                else if (now - disconnectSince.get(video) > DISCONNECT_GRACE) removeButtonForVideo(video);
                return;
            }
            disconnectSince.delete(video);
            // video 已经被搬进浮层（或浮层内的网页全屏），按钮不该浮在播放器上方
            if (typeof video.closest === 'function' && video.closest('.ve-player-container')) {
                icon.style.display = 'none';
                return;
            }
            positionIcon(icon, video);
        });
    }

    /** 用 rAF 合并同一帧内的多次刷新请求 */
    function scheduleUpdate() {
        if (rafId) return;
        rafId = requestAnimationFrame(() => {
            rafId = 0;
            updateAllButtonPositions();
        });
    }

    window.addEventListener('scroll', scheduleUpdate, { capture: true, passive: true });
    window.addEventListener('resize', scheduleUpdate);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleUpdate(); });
    // 兜底轮询：应对 transform / 动画 / 站点手动改样式导致的位移
    setInterval(() => {
        if (document.hidden || buttonRegistry.size === 0) return;
        scheduleUpdate();
    }, 2000);

    function addButtonForVideo(video) {
        if (buttonRegistry.has(video) || !document.body) return;
        const icon = document.createElement('span');
        icon.className = 'video-extractor-icon';
        icon.title = '提取视频到独立播放器';
        icon.appendChild(createIconSVG());
        icon.style.position = 'fixed';
        icon.style.zIndex = '2147483647';

        let busy = false;
        icon.addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();
            if (busy) return;
            busy = true;
            // 按钮常驻：切集时站点会复用同一个 <video>，按钮一旦移除就再也回不来
            icon.style.pointerEvents = 'none';
            icon.style.opacity = '0.4';
            extractVideo(video);
            setTimeout(() => {
                busy = false;
                icon.style.pointerEvents = '';
                icon.style.opacity = '';
            }, 800);
        });

        document.body.appendChild(icon);
        buttonRegistry.set(video, icon);
        disconnectSince.delete(video);
        bindMediaEvents(video);
        try {
            getVisibilityObserver().observe(video);
        } catch (e) {
            console.error('观察视频可见性失败：', e);
        }
        positionIcon(icon, video);
    }

    function removeButtonForVideo(video) {
        const icon = buttonRegistry.get(video);
        if (icon) icon.remove();
        buttonRegistry.delete(video);
        disconnectSince.delete(video);
        if (visibilityObserver) {
            try { visibilityObserver.unobserve(video); } catch (e) { /* 忽略 */ }
        }
    }

    /**
     * 确保按钮存在。用于媒体源变化（换集/换源）后的恢复，
     * 绕过 isProcessed 标记——正常扫描仍然遵守该标记。
     */
    function ensureButton(video) {
        if (!isEnabled() || !video.isConnected || !document.body) return;
        disconnectSince.delete(video);
        if (!buttonRegistry.has(video)) addButtonForVideo(video);
        markProcessed(video);
        scheduleUpdate();
    }

    /** 每个 video 只绑一次：切集时浏览器会触发 loadstart / emptied */
    function bindMediaEvents(video) {
        if (mediaBound.has(video)) return;
        mediaBound.add(video);
        video.addEventListener('loadstart', () => ensureButton(video));
        video.addEventListener('emptied', () => ensureButton(video));
    }

    // ========== 注入逻辑（不要求源存在，只要视频元素可见或潜在可见） ==========
    function wrapVideo(video) {
        if (isProcessed(video)) return true;
        addButtonForVideo(video);
        markProcessed(video);
        return true;
    }

    function removeAllIcons() {
        buttonRegistry.forEach((icon, video) => {
            icon.remove();
            if (visibilityObserver) {
                try { visibilityObserver.unobserve(video); } catch (e) { /* 忽略 */ }
            }
        });
        buttonRegistry.clear();
        disconnectSince.clear();
        // 一并清理 shadow root 内的标记，否则重新开启后这些视频不会重新注入
        const found = new Set();
        scanRoot(document, found);
        found.forEach(v => unmarkProcessed(v));
    }

    function tryWrapVideo(video) {
        if (isProcessed(video)) return;
        wrapVideo(video);
    }

    // ========== 视频提取 ==========
    /** @returns {boolean} 是否成功发起提取 */
    function extractVideo(video) {
        // LIVE+ / WebRTC 等场景：流挂在 video.srcObject 上（MediaStream / MediaSource），没有 URL。
        // 这类流没法传给新标签页，直接走同页浮层播放器（它搬的是原 <video> 元素，srcObject 不会丢）。
        const srcObject = video.srcObject;
        if (srcObject) {
            let isStream = false;
            let isMediaSource = false;
            try {
                isStream = typeof MediaStream !== 'undefined' && srcObject instanceof MediaStream;
                isMediaSource = typeof MediaSource !== 'undefined' && srcObject instanceof MediaSource;
            } catch (e) { /* 忽略跨 realm 判断异常 */ }
            if (isStream) {
                let hasLiveVideo = false;
                try {
                    const tracks = typeof srcObject.getVideoTracks === 'function' ? srcObject.getVideoTracks() : [];
                    hasLiveVideo = tracks.some(t => t.readyState === 'live');
                } catch (e) { /* 忽略 */ }
                if (!hasLiveVideo || srcObject.active === false) {
                    showToast('视频源尚未就绪，请稍后重试');
                    return false;
                }
                return extractBlobVideo(video);
            }
            if (isMediaSource) {
                return extractBlobVideo(video);
            }
        }
        const sources = getVideoSources(video);
        if (sources.length === 0) {
            showToast('视频源尚未就绪，请稍后重试');
            return false;
        }
        const bestSource = getBestSource(sources);
        if (bestSource.url.startsWith('blob:')) {
            return extractBlobVideo(video);
        }
        const html = buildPlayerHTML(bestSource);
        const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const newWindow = window.open(url, '_blank');
        if (!newWindow) {
            showToast('浏览器拦截了新窗口，请允许弹窗后重试');
            URL.revokeObjectURL(url);
            return false;
        }
        // 60 秒后回收，避免弱网下播放器还没解析完就被释放
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        return true;
    }

    // ========== 浮层播放器（blob） ==========
    function extractBlobVideo(video) {
        if (!video.isConnected || !video.ownerDocument || !video.parentNode) {
            showToast('视频元素已失效，请刷新页面后重试');
            return false;
        }

        // 记录原始内联样式，退出时原样还原
        const originStyle = {
            width: video.style.width,
            height: video.style.height,
            objectFit: video.style.objectFit
        };
        const originalState = {
            paused: video.paused,
            controls: video.controls
        };

        // 用注释节点占位，比记录 nextSibling 更稳
        const placeholder = document.createComment('ve-placeholder');
        video.parentNode.replaceChild(placeholder, video);

        const overlay = document.createElement('div');
        overlay.className = 've-overlay';
        const playerContainer = document.createElement('div');
        playerContainer.className = 've-player-container';
        const videoHolder = document.createElement('div');
        videoHolder.className = 've-video-holder';
        videoHolder.appendChild(video);
        playerContainer.appendChild(videoHolder);

        const actualVideo = video;
        let closed = false;
        let webFullscreenActive = false;
        let scale = 1, translateX = 0, translateY = 0;
        let isDragging = false, dragStartX = 0, dragStartY = 0;
        let startTranslateX = 0, startTranslateY = 0;
        let suppressClick = false;

        // 统一管理挂在 document 上的监听，关闭时一次性摘除，避免泄漏
        const docListeners = [];
        function bindDocument(type, handler, options) {
            const opts = options || {};
            document.addEventListener(type, handler, opts);
            docListeners.push({ type: type, handler: handler, opts: opts });
        }
        function unbindDocumentAll() {
            while (docListeners.length) {
                const item = docListeners.pop();
                document.removeEventListener(item.type, item.handler, item.opts);
            }
        }

        function updateVideoTransform() {
            videoHolder.style.transform = 'translate(' + translateX + 'px, ' + translateY + 'px) scale(' + scale + ')';
        }
        function clearTransform() {
            videoHolder.style.transform = '';
            scale = 1; translateX = 0; translateY = 0;
        }

        // 原生控件关闭：普通模式与网页全屏统一使用自制控制栏（快退 | 暂停 | 快进 …）
        actualVideo.controls = false;

        function togglePlay() {
            if (actualVideo.paused) {
                const p = actualVideo.play();
                if (p && typeof p.catch === 'function') p.catch(() => {});
            } else {
                actualVideo.pause();
            }
        }
        function seekBy(seconds) {
            const duration = actualVideo.duration;
            let target = actualVideo.currentTime + seconds;
            if (isFinite(duration) && duration > 0) target = Math.min(duration, target);
            target = Math.max(0, target);
            try { actualVideo.currentTime = target; } catch (e) { /* 直播流可能不支持 */ }
        }
        /** @param {number} deltaPct 百分比步进，例如 +5 / -5 */
        function changeVolume(deltaPct) {
            actualVideo.muted = false;
            const max = volumeControl.isBoostable() ? 300 : 100;
            const next = Math.max(0, Math.min(max, volumeControl.getPercent() + deltaPct));
            volumeControl.setPercent(next);
            updateVolumeIcon();
        }

        function toggleBrowserFullscreen() {
            try {
                if (!document.fullscreenElement) {
                    const p = playerContainer.requestFullscreen();
                    if (p && typeof p.catch === 'function') p.catch(() => showToast('进入浏览器全屏失败'));
                } else {
                    document.exitFullscreen();
                }
            } catch (e) {
                showToast('进入浏览器全屏失败');
            }
        }

        const closeBtn = document.createElement('button');
        closeBtn.className = 've-btn ve-close-btn';
        closeBtn.innerHTML = '✕';
        closeBtn.title = '关闭（Esc）';
        closeBtn.addEventListener('click', () => closeOverlay());

        const fullscreenBtn = document.createElement('button');
        fullscreenBtn.className = 've-btn ve-fullscreen-btn';
        fullscreenBtn.innerHTML = '⛶';
        fullscreenBtn.title = '浏览器全屏（F）';
        fullscreenBtn.addEventListener('click', toggleBrowserFullscreen);

        const webFullscreenBtn = document.createElement('button');
        webFullscreenBtn.className = 've-btn ve-webfullscreen-btn';
        webFullscreenBtn.innerHTML = '⤢';
        webFullscreenBtn.title = '网页全屏';
        webFullscreenBtn.addEventListener('click', toggleWebFullscreen);

        function updateWebFullscreenBtn() {
            webFullscreenBtn.innerHTML = webFullscreenActive ? '⤡' : '⤢';
            webFullscreenBtn.title = webFullscreenActive ? '退出网页全屏' : '网页全屏';
        }

        function toggleWebFullscreen() {
            if (!webFullscreenActive) enterWebFullscreen();
            else exitWebFullscreen();
            updateWebFullscreenBtn();
        }

        // ===== 快进 / 快退（悬停或点击展开 5/30/60 秒） =====
        const seekTip = document.createElement('div');
        seekTip.className = 've-seek-tip';
        let seekTipTimer = 0;
        function showSeekTip(text) {
            seekTip.textContent = text;
            seekTip.classList.add('show');
            clearTimeout(seekTipTimer);
            seekTipTimer = setTimeout(() => seekTip.classList.remove('show'), 900);
        }

        const seekButtons = createSeekButtons((delta, sec) => {
            seekBy(delta);
            const after = actualVideo.currentTime;
            showSeekTip((delta < 0 ? '快退 ' : '快进 ') + sec + ' 秒' +
                (isFinite(after) ? ' · ' + formatTime(after) : ''));
        });
        // 直播流（MediaStream / HLS 直播）duration 为 Infinity，不能跳转 → 禁用快退/快进按钮
        function updateSeekEnabled() {
            const d = actualVideo.duration;
            seekButtons.setEnabled(isFinite(d) && d > 0);
        }
        updateSeekEnabled();

        // 自定义控制栏（普通模式与网页全屏都使用它，原生控件关闭）
        const customControls = document.createElement('div');
        customControls.className = 've-custom-controls active';

        const playPauseBtn = document.createElement('button');
        playPauseBtn.className = 've-play-btn';
        playPauseBtn.innerHTML = actualVideo.paused ? PLAY_ICON : PAUSE_ICON;
        playPauseBtn.title = '播放/暂停';
        playPauseBtn.addEventListener('click', togglePlay);

        const progressContainer = document.createElement('div');
        progressContainer.className = 've-progress-container';
        const currentTimeSpan = document.createElement('span');
        currentTimeSpan.className = 've-time';
        currentTimeSpan.textContent = '0:00';
        const progressSlider = document.createElement('input');
        progressSlider.type = 'range';
        progressSlider.className = 've-progress-slider';
        progressSlider.min = 0; progressSlider.max = 100; progressSlider.value = 0; progressSlider.step = 0.1;
        progressSlider.addEventListener('input', () => {
            const duration = actualVideo.duration;
            if (duration && isFinite(duration)) actualVideo.currentTime = (progressSlider.value / 100) * duration;
        });
        const durationSpan = document.createElement('span');
        durationSpan.className = 've-time';
        durationSpan.textContent = '0:00';
        progressContainer.appendChild(currentTimeSpan);
        progressContainer.appendChild(progressSlider);
        progressContainer.appendChild(durationSpan);

        const volumeContainer = document.createElement('div');
        volumeContainer.className = 've-volume-container';
        const volumeIcon = document.createElement('span');
        volumeIcon.className = 've-volume-icon';
        volumeIcon.textContent = '🔊';
        volumeIcon.title = '静音/取消静音';
        volumeIcon.addEventListener('click', () => {
            actualVideo.muted = !actualVideo.muted;
            syncVolumeUI();
        });
        volumeContainer.appendChild(volumeIcon);

        // 0–100% 普通区 + 100–300% 增强区（自制音量条，替代原生 range）
        const volumeControl = createVolumeControl({
            video: actualVideo,
            container: volumeContainer,
            audioCache: volumeAudioCache,
            onToast: showToast
        });

        function updateVolumeIcon() {
            if (actualVideo.muted || actualVideo.volume === 0) volumeIcon.textContent = '🔇';
            else if (actualVideo.volume < 0.5) volumeIcon.textContent = '🔉';
            else volumeIcon.textContent = '🔊';
        }
        function syncVolumeUI() {
            updateVolumeIcon();
            volumeControl.refresh();
        }
        updateVolumeIcon();
        // 顺序：快退 | 暂停 | 快进 | 进度 | 音量
        customControls.appendChild(seekButtons.rewindEl);
        customControls.appendChild(playPauseBtn);
        customControls.appendChild(seekButtons.forwardEl);
        customControls.appendChild(progressContainer);
        customControls.appendChild(volumeContainer);

        function formatTime(seconds) {
            if (!isFinite(seconds) || seconds < 0) return '0:00';
            const hrs = Math.floor(seconds / 3600);
            const mins = Math.floor((seconds % 3600) / 60);
            const secs = Math.floor(seconds % 60);
            return hrs > 0 ? hrs + ':' + String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0') : mins + ':' + String(secs).padStart(2, '0');
        }

        function onTimeUpdate() {
            if (actualVideo.duration) {
                progressSlider.value = (actualVideo.currentTime / actualVideo.duration) * 100;
                currentTimeSpan.textContent = formatTime(actualVideo.currentTime);
            }
        }
        function onLoadedMetadata() {
            durationSpan.textContent = formatTime(actualVideo.duration);
            progressSlider.value = 0;
        }
        function onPlay() { playPauseBtn.innerHTML = PAUSE_ICON; }
        function onPause() { playPauseBtn.innerHTML = PLAY_ICON; }

        actualVideo.addEventListener('timeupdate', onTimeUpdate);
        actualVideo.addEventListener('loadedmetadata', onLoadedMetadata);
        actualVideo.addEventListener('loadedmetadata', updateSeekEnabled);
        actualVideo.addEventListener('durationchange', updateSeekEnabled);
        actualVideo.addEventListener('emptied', updateSeekEnabled);
        actualVideo.addEventListener('play', onPlay);
        actualVideo.addEventListener('pause', onPause);
        actualVideo.addEventListener('volumechange', updateVolumeIcon);

        // ===== 键盘快捷键 =====
        function onKeyDown(e) {
            if (closed) return;
            const t = e.target;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;

            const key = e.key;
            if (key === 'Escape' || key === 'Esc') {
                e.preventDefault(); e.stopPropagation();
                if (webFullscreenActive) { exitWebFullscreen(); updateWebFullscreenBtn(); }
                else closeOverlay();
            } else if (key === ' ' || key === 'Spacebar' || key === 'Space') {
                e.preventDefault(); e.stopPropagation(); togglePlay();
            } else if (key === 'ArrowLeft') {
                e.preventDefault(); e.stopPropagation(); seekBy(-5);
            } else if (key === 'ArrowRight') {
                e.preventDefault(); e.stopPropagation(); seekBy(5);
            } else if (key === 'ArrowUp') {
                e.preventDefault(); e.stopPropagation(); changeVolume(5);
            } else if (key === 'ArrowDown') {
                e.preventDefault(); e.stopPropagation(); changeVolume(-5);
            } else if (key === 'm' || key === 'M') {
                e.preventDefault(); e.stopPropagation();
                actualVideo.muted = !actualVideo.muted;
                syncVolumeUI();
            } else if (key === 'f' || key === 'F') {
                e.preventDefault(); e.stopPropagation(); toggleBrowserFullscreen();
            }
        }

        // ===== 拖拽与缩放 =====
        videoHolder.addEventListener('mousedown', (e) => {
            if (!webFullscreenActive) return;
            if (e.button !== 0) return;
            isDragging = true;
            dragStartX = e.clientX; dragStartY = e.clientY;
            startTranslateX = translateX; startTranslateY = translateY;
            suppressClick = false;
            e.preventDefault();
            videoHolder.style.cursor = 'grabbing';
        });

        function onDocumentMouseMove(e) {
            if (!webFullscreenActive || !isDragging) return;
            const dx = e.clientX - dragStartX;
            const dy = e.clientY - dragStartY;
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) suppressClick = true;
            translateX = startTranslateX + dx;
            translateY = startTranslateY + dy;
            updateVideoTransform();
        }

        function onDocumentMouseUp() {
            if (isDragging) {
                isDragging = false;
                videoHolder.style.cursor = 'grab';
                if (suppressClick) setTimeout(() => { suppressClick = false; }, 0);
            }
            // 松开鼠标后重新计时控制栏隐藏
            if (webFullscreenActive) scheduleHideControls();
        }

        videoHolder.addEventListener('click', (e) => {
            if (webFullscreenActive && suppressClick) {
                e.preventDefault();
                e.stopPropagation();
                suppressClick = false;
                return;
            }
            // 原生控件已关闭，点击画面切换播放/暂停
            if (!closed) togglePlay();
        }, { capture: true });

        videoHolder.addEventListener('wheel', (e) => {
            if (!webFullscreenActive) return;
            e.preventDefault();
            const delta = e.deltaY > 0 ? -0.1 : 0.1;
            scale = Math.min(3, Math.max(0.5, scale + delta));
            updateVideoTransform();
        }, { passive: false });

        // ===== 控制栏自动隐藏逻辑 =====
        let controlsHideTimer = null;
        const CONTROLS_HIDE_DELAY = 5000;   // 无操作 5 秒后隐藏
        const CONTROLS_SHOW_ZONE = 70;      // 指针进入底部该区域(px)时显示

        function clearControlsTimer() {
            if (controlsHideTimer) {
                clearTimeout(controlsHideTimer);
                controlsHideTimer = null;
            }
        }

        function scheduleHideControls() {
            clearControlsTimer();
            controlsHideTimer = setTimeout(() => {
                controlsHideTimer = null;
                if (!webFullscreenActive) return;
                // 指针还在控制栏上就不隐藏，续期
                if (customControls.matches(':hover')) {
                    scheduleHideControls();
                    return;
                }
                customControls.classList.remove('active');
            }, CONTROLS_HIDE_DELAY);
        }

        function showControls() {
            if (!webFullscreenActive) return;
            customControls.classList.add('active');
            scheduleHideControls();
        }

        // 指针移动到播放器底部区域 → 显示控制栏
        playerContainer.addEventListener('mousemove', (e) => {
            if (!webFullscreenActive) return;
            const rect = playerContainer.getBoundingClientRect();
            if (e.clientY >= rect.bottom - CONTROLS_SHOW_ZONE) {
                showControls();
            }
        });

        // 指针停留在控制栏上 → 保持显示
        customControls.addEventListener('mousemove', () => {
            if (!webFullscreenActive) return;
            scheduleHideControls();
        });
        customControls.addEventListener('mouseenter', () => {
            if (!webFullscreenActive) return;
            clearControlsTimer();
            customControls.classList.add('active');
        });
        customControls.addEventListener('mouseleave', () => {
            if (!webFullscreenActive) return;
            scheduleHideControls();
        });
        // 拖动进度条/音量条时不要隐藏
        customControls.addEventListener('mousedown', () => {
            clearControlsTimer();
        });

        // 指针移出播放器（离开窗口）→ 立即隐藏
        playerContainer.addEventListener('mouseleave', () => {
            if (!webFullscreenActive) return;
            clearControlsTimer();
            customControls.classList.remove('active');
        });

        function enterWebFullscreen() {
            try {
                webFullscreenActive = true;
                document.body.appendChild(playerContainer);
                playerContainer.style.position = 'fixed';
                playerContainer.style.top = '0';
                playerContainer.style.left = '0';
                playerContainer.style.width = '100vw';
                playerContainer.style.height = '100vh';
                playerContainer.style.margin = '0';
                playerContainer.style.borderRadius = '0';
                playerContainer.style.resize = 'none';
                playerContainer.style.zIndex = '999999';
                playerContainer.style.boxShadow = 'none';
                videoHolder.style.width = '100%';
                videoHolder.style.height = '100%';
                actualVideo.style.width = '100%';
                actualVideo.style.height = '100%';
                actualVideo.style.objectFit = 'contain';
                actualVideo.controls = false;
                customControls.style.display = 'flex';
                showControls();   // 显示并启动 5 秒自动隐藏计时
                clearTransform();
                videoHolder.style.cursor = 'grab';
                syncVolumeUI();
                // 视频在 iframe 里时，把 iframe 本身也撑满上级页面
                requestAncestorFullscreen(true);
            } catch (e) {
                console.error('进入网页全屏失败：', e);
                showToast('进入网页全屏失败，请查看控制台');
            }
        }

        function exitWebFullscreen() {
            try {
                webFullscreenActive = false;
                overlay.appendChild(playerContainer);
                playerContainer.style.position = '';
                playerContainer.style.top = '';
                playerContainer.style.left = '';
                playerContainer.style.width = '';
                playerContainer.style.height = '';
                playerContainer.style.margin = '';
                playerContainer.style.borderRadius = '';
                playerContainer.style.resize = '';
                playerContainer.style.zIndex = '';
                playerContainer.style.boxShadow = '';
                videoHolder.style.width = '';
                videoHolder.style.height = '';
                actualVideo.style.width = originStyle.width;
                actualVideo.style.height = originStyle.height;
                actualVideo.style.objectFit = originStyle.objectFit;
                // 回到浮层普通模式：原生控件继续保持关闭，控制栏常显
                actualVideo.controls = false;
                clearControlsTimer();
                customControls.style.display = 'flex';
                customControls.classList.add('active');
                clearTransform();
                videoHolder.style.cursor = '';
                isDragging = false;
                // 还原被撑大的 iframe
                requestAncestorFullscreen(false);
            } catch (e) {
                console.error('退出网页全屏失败：', e);
            }
        }

        // ===== 还原视频 =====
        function restoreVideo() {
            clearTransform();
            actualVideo.controls = originalState.controls;
            actualVideo.style.width = originStyle.width;
            actualVideo.style.height = originStyle.height;
            actualVideo.style.objectFit = originStyle.objectFit;

            if (placeholder.parentNode) {
                placeholder.parentNode.replaceChild(actualVideo, placeholder);
            } else if (document.body) {
                // 原位置已不存在，兜底挂到 body，避免元素丢失
                if (actualVideo.parentNode) actualVideo.parentNode.removeChild(actualVideo);
                document.body.appendChild(actualVideo);
                actualVideo.pause();
            }
            // 原本是暂停状态就保持暂停，避免离开浮层后自己播起来
            if (originalState.paused) actualVideo.pause();
        }

        function closeOverlay() {
            if (closed) return;
            closed = true;
            if (webFullscreenActive) exitWebFullscreen();
            clearControlsTimer();
            clearTimeout(seekTipTimer);
            seekButtons.destroy();
            volumeControl.destroy();
            unbindDocumentAll();
            restoreVideo();
            overlay.remove();
            scheduleUpdate();
        }

        playerContainer.appendChild(closeBtn);
        playerContainer.appendChild(fullscreenBtn);
        playerContainer.appendChild(webFullscreenBtn);
        playerContainer.appendChild(seekTip);
        playerContainer.appendChild(customControls);
        overlay.appendChild(playerContainer);
        document.body.appendChild(overlay);
        // video 已进入浮层，立即让对应按钮隐藏
        scheduleUpdate();

        bindDocument('keydown', onKeyDown, { capture: true });
        bindDocument('pointerdown', seekButtons.onOutsidePointerDown, { capture: true });
        bindDocument('mousemove', onDocumentMouseMove);
        bindDocument('mouseup', onDocumentMouseUp);

        if (actualVideo.paused) {
            const p = actualVideo.play();
            if (p && typeof p.catch === 'function') p.catch(() => {});
        }
        return true;
    }

    // ========== 构建新标签页播放器 HTML（极简版） ==========
    const HLS_CDN = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js';
    const DASH_CDN = 'https://cdn.jsdelivr.net/npm/dashjs@4.7.4/dist/dash.all.min.js';

    /** 属性值转义：用于 src / title 等 HTML 属性 */
    function escapeAttr(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    /**
     * 生成播放器页面。
     * 注意：URL 只出现在 HTML 属性里，脚本内一律从 DOM 读回，
     * 避免 query 里的 & 被当成实体、或 URL 含引号/</script> 时破版。
     */
    function buildPlayerHTML(bestSource) {
        const title = escapeAttr(document.title || '视频播放器');
        const src = escapeAttr(bestSource.url);
        const type = escapeAttr(bestSource.type || '');
        // 音量控制器是自包含函数，直接序列化进新页面，避免维护两份实现
        const volumeControlSource = createVolumeControl.toString();
        return [
            '<!DOCTYPE html>',
            '<html lang="zh-CN"><head><meta charset="UTF-8">',
            '<meta name="viewport" content="width=device-width, initial-scale=1">',
            '<title>', title, ' — 视频提取器</title>',
            '<style>',
            'html,body{margin:0;height:100%;background:#000;overflow:hidden}',
            '#wrap{display:flex;align-items:center;justify-content:center;height:calc(100% - 56px);overflow:hidden;cursor:grab;user-select:none;-webkit-user-select:none}',
            '#wrap.dragging{cursor:grabbing}',
            'video{max-width:100%;max-height:100%;outline:none;background:#000;transform-origin:center center;will-change:transform}',
            '#tip{position:fixed;left:50%;bottom:70px;transform:translateX(-50%);color:rgba(255,255,255,.65);font:13px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:center;display:none}',
            /* 底部控制栏：快退 | 暂停 | 快进 | 时间/进度 | 音量 | 全屏 */
            '#controls{position:fixed;left:0;right:0;bottom:0;height:56px;box-sizing:border-box;display:flex;align-items:center;padding:0 14px;background:linear-gradient(to top,rgba(0,0,0,.92),rgba(0,0,0,.45));z-index:2147483647;font:13px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;color:#fff;user-select:none}',
            '#controls .ve-time{flex:none;margin:0 6px;font-variant-numeric:tabular-nums;white-space:nowrap}',
            '#playBtn{flex:none;width:32px;height:32px;margin:0 2px;padding:0;border:none;border-radius:4px;background:none;color:#fff;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center}',
            '#playBtn:hover{background:rgba(255,255,255,.18)}',
            '#playBtn svg{width:18px;height:18px;display:block}',
            '.ve-seek-wrap{position:relative;flex:none;margin-right:2px}',
            '.ve-seek-wrap.ve-seek-forward{margin-right:10px}',
            '.ve-seek-btn{position:relative;width:32px;height:32px;margin:0;padding:0;border:none;border-radius:4px;background:none;color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;flex:none}',
            '.ve-seek-btn:hover{background:rgba(255,255,255,.18)}',
            '.ve-seek-btn svg{width:18px;height:18px;display:block}',
            '.ve-seek-badge{position:absolute;right:-3px;bottom:-3px;padding:0 2px;min-width:10px;box-sizing:border-box;border-radius:5px;background:rgba(0,0,0,.88);color:#fff;font-size:9px;line-height:11px;font-weight:600;text-align:center;pointer-events:none}',
            '.ve-seek-wrap.disabled .ve-seek-btn{opacity:.35;cursor:default}',
            '.ve-seek-wrap.disabled .ve-seek-btn:hover{background:none}',
            '.ve-seek-wrap.disabled .ve-seek-badge{display:none}',
            '.ve-seek-menu{position:absolute;bottom:calc(100% + 8px);left:50%;transform:translateX(-50%);display:none;flex-direction:column;min-width:70px;padding:4px;border-radius:8px;background:rgba(0,0,0,.9);border:1px solid rgba(255,255,255,.18);box-shadow:0 6px 18px rgba(0,0,0,.5)}',
            '.ve-seek-wrap.open .ve-seek-menu{display:flex}',
            '.ve-seek-menu button{background:none;border:none;color:#fff;font:13px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;padding:7px 10px;border-radius:5px;cursor:pointer;white-space:nowrap;text-align:center}',
            '.ve-seek-menu button:hover{background:rgba(255,255,255,.22)}',
            '#progress{flex:1;min-width:0;margin:0 6px;-webkit-appearance:none;appearance:none;background:rgba(255,255,255,.3);height:4px;border-radius:2px;outline:none;cursor:pointer}',
            '#progress::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:14px;height:14px;border-radius:50%;background:#fff;cursor:pointer}',
            '#volWrap{flex:none;width:120px;margin:0 6px;display:flex;align-items:center;height:40px}',
            '#volIcon{flex:none;width:22px;text-align:center;cursor:pointer;font-size:15px}',
            '#fsBtn{flex:none;width:32px;height:32px;margin-left:6px;padding:0;border:none;border-radius:4px;background:none;color:#fff;font-size:17px;cursor:pointer}',
            '#fsBtn:hover{background:rgba(255,255,255,.18)}',
            '#resetBtn{flex:none;width:32px;height:32px;margin-left:6px;padding:0;border:none;border-radius:4px;background:none;color:#fff;font-size:16px;cursor:pointer}',
            '#resetBtn:hover{background:rgba(255,255,255,.18)}',
            '#resetBtn:disabled{opacity:.35;cursor:default}',
            '#resetBtn:disabled:hover{background:none}',
            VOLUME_CSS,
            '#seekTip{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);padding:10px 18px;border-radius:8px;background:rgba(0,0,0,.7);color:#fff;font:15px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;opacity:0;transition:opacity .2s;pointer-events:none;z-index:2147483647}',
            '#seekTip.show{opacity:1}',
            '</style></head><body>',
            '<div id="wrap"><video id="player" data-src="', src, '" data-type="', type, '" autoplay playsinline></video></div>',
            '<div id="tip"></div>',
            '<div id="controls">',
            '  <div class="ve-seek-wrap ve-seek-rewind">',
            '    <button type="button" class="ve-seek-btn" title="快退 5 秒（点击执行，悬停选择秒数）" aria-label="快退 5 秒（点击执行，悬停选择秒数）" aria-haspopup="true" aria-expanded="false">', SEEK_ICON_REWIND, '<span class="ve-seek-badge">5</span></button>',
            '    <div class="ve-seek-menu" role="menu">',
            '      <button type="button" role="menuitem" data-sec="5">5 秒</button>',
            '      <button type="button" role="menuitem" data-sec="30">30 秒</button>',
            '      <button type="button" role="menuitem" data-sec="60">60 秒</button>',
            '    </div>',
            '  </div>',
            '  <button type="button" id="playBtn" title="播放/暂停">', PLAY_ICON, '</button>',
            '  <div class="ve-seek-wrap ve-seek-forward">',
            '    <button type="button" class="ve-seek-btn" title="快进 5 秒（点击执行，悬停选择秒数）" aria-label="快进 5 秒（点击执行，悬停选择秒数）" aria-haspopup="true" aria-expanded="false">', SEEK_ICON_FORWARD, '<span class="ve-seek-badge">5</span></button>',
            '    <div class="ve-seek-menu" role="menu">',
            '      <button type="button" role="menuitem" data-sec="5">5 秒</button>',
            '      <button type="button" role="menuitem" data-sec="30">30 秒</button>',
            '      <button type="button" role="menuitem" data-sec="60">60 秒</button>',
            '    </div>',
            '  </div>',
            '  <span class="ve-time" id="curTime">0:00</span>',
            '  <input type="range" id="progress" min="0" max="1000" step="1" value="0">',
            '  <span class="ve-time" id="durTime">0:00</span>',
            '  <span id="volIcon" title="静音/取消静音">🔊</span>',
            '  <div id="volWrap"></div>',
            '  <button type="button" id="resetBtn" title="重置缩放与位置" disabled>⟲</button>',
            '  <button type="button" id="fsBtn" title="全屏">⛶</button>',
            '</div>',
            '<div id="seekTip"></div>',
            '<script src="', HLS_CDN, '"><\/script>',
            '<script src="', DASH_CDN, '"><\/script>',
            '<script>',
            '(function(){',
            'var createVolumeControl=(', volumeControlSource, ');',
            'var v=document.getElementById("player");',
            'var tip=document.getElementById("tip");',
            'var seekTip=document.getElementById("seekTip");',
            'function show(m){tip.textContent=m;tip.style.display="block";}',
            /* 快进 / 快退 */
            'var seekTipTimer=0;',
            'function fmt(s){if(!isFinite(s)||s<0){return "0:00";}var h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=Math.floor(s%60);return h>0?h+":"+(m<10?"0":"")+m+":"+(x<10?"0":"")+x:m+":"+(x<10?"0":"")+x;}',
            'function showSeekTip(m){if(!seekTip){return;}seekTip.textContent=m;seekTip.className="show";clearTimeout(seekTipTimer);seekTipTimer=setTimeout(function(){seekTip.className="";},900);}',
            'function seekBy(delta){var d=v.duration,t=v.currentTime+delta;if(isFinite(d)&&d>0){t=Math.min(d,t);}t=Math.max(0,t);var ok=true;try{v.currentTime=t;}catch(err){ok=false;}showSeekTip((delta<0?"快退 ":"快进 ")+Math.abs(delta)+" 秒"+(isFinite(t)&&ok?" · "+fmt(t):""));}',
            'var bar=document.getElementById("controls");',
            'var lastSeekSec=5;',
            'var seekWraps=bar?bar.querySelectorAll(".ve-seek-wrap"):[];',
            'var seekCloseAll=function(){};',
            'function syncSeekUI(){',
            '  if(!bar){return;}',
            '  var dis=!(isFinite(v.duration)&&v.duration>0);',
            '  Array.prototype.forEach.call(seekWraps,function(w){w.classList.toggle("disabled",dis);var b=w.querySelector(".ve-seek-btn");if(b){b.disabled=dis;}});',
            '  if(dis){seekCloseAll();}',
            '  Array.prototype.forEach.call(bar.querySelectorAll(".ve-seek-btn"),function(b){',
            '    var isRewind=!!b.closest(".ve-seek-rewind");',
            '    var title=(isRewind?"快退 ":"快进 ")+lastSeekSec+" 秒（点击执行，悬停选择秒数）";',
            '    b.title=title;b.setAttribute("aria-label",title);',
            '    var bd=b.querySelector(".ve-seek-badge");if(bd){bd.textContent=String(lastSeekSec);}',
            '  });',
            '}',
            'if(bar){',
            '  var wraps=bar.querySelectorAll(".ve-seek-wrap"),closeFns=[];',
            '  function closeAll(except){for(var i=0;i<closeFns.length;i++){if(closeFns[i]!==except){closeFns[i]();}}}',
            '  seekCloseAll=closeAll;',
            '  Array.prototype.forEach.call(wraps,function(w,idx){',
            '    var dir=idx===0?-1:1,btn=w.querySelector(".ve-seek-btn"),timer=0;',
            '    function open(){if(w.classList.contains("disabled")){return;}clearTimeout(timer);timer=0;closeAll(close);w.classList.add("open");btn.setAttribute("aria-expanded","true");}',
            '    function close(){clearTimeout(timer);timer=0;w.classList.remove("open");btn.setAttribute("aria-expanded","false");}',
            '    function schedule(){clearTimeout(timer);timer=setTimeout(function(){timer=0;w.classList.remove("open");btn.setAttribute("aria-expanded","false");},220);}',
            '    closeFns.push(close);',
            '    w.addEventListener("mouseenter",open);',
            '    w.addEventListener("mouseleave",schedule);',
            '    btn.addEventListener("click",function(e){e.preventDefault();e.stopPropagation();if(w.classList.contains("disabled")){return;}seekBy(dir*lastSeekSec);});',
            '    Array.prototype.forEach.call(w.querySelectorAll(".ve-seek-menu button"),function(it){it.addEventListener("click",function(e){e.preventDefault();e.stopPropagation();var sec=parseInt(it.getAttribute("data-sec"),10);if(!isFinite(sec)){return;}lastSeekSec=sec;syncSeekUI();seekBy(dir*sec);});});',
            '  });',
            '  document.addEventListener("pointerdown",function(e){if(bar.contains(e.target)){return;}closeAll();},true);',
            '}',
            'syncSeekUI();',
            /* 播放/暂停、进度、音量、全屏 */
            'var playBtn=document.getElementById("playBtn"),curTimeEl=document.getElementById("curTime"),durTimeEl=document.getElementById("durTime"),progressEl=document.getElementById("progress"),volIcon=document.getElementById("volIcon"),fsBtn=document.getElementById("fsBtn");',
            'function togglePlay(){if(v.paused){var pr=v.play();if(pr&&pr.catch){pr.catch(function(){});}}else{v.pause();}}',
            'playBtn.addEventListener("click",function(e){e.preventDefault();togglePlay();});',
            'v.addEventListener("play",function(){playBtn.innerHTML=', JSON.stringify(PAUSE_ICON), ';},false);',
            'v.addEventListener("pause",function(){playBtn.innerHTML=', JSON.stringify(PLAY_ICON), ';},false);',
            'function syncProgress(){curTimeEl.textContent=fmt(v.currentTime);durTimeEl.textContent=(isFinite(v.duration)&&v.duration>0)?fmt(v.duration):"--:--";if(isFinite(v.duration)&&v.duration>0){progressEl.value=(v.currentTime/v.duration)*1000;progressEl.disabled=false;}else{progressEl.disabled=true;}}',
            'v.addEventListener("timeupdate",syncProgress,false);',
            'v.addEventListener("loadedmetadata",syncProgress,false);',
            'v.addEventListener("durationchange",syncProgress,false);',
            'v.addEventListener("durationchange",syncSeekUI,false);',
            'v.addEventListener("loadedmetadata",syncSeekUI,false);',
            'v.addEventListener("emptied",syncSeekUI,false);',
            'progressEl.addEventListener("input",function(){if(isFinite(v.duration)&&v.duration>0){try{v.currentTime=(progressEl.value/1000)*v.duration;}catch(err){}}});',
            'function updateVolIcon(){volIcon.textContent=(v.muted||v.volume===0)?"🔇":(v.volume<0.5?"🔉":"🔊");}',
            'var volumeCtl=createVolumeControl({video:v,container:document.getElementById("volWrap"),onToast:function(m){showSeekTip(m);}});',
            'function syncVolume(){updateVolIcon();volumeCtl.refresh();}',
            'function nudgeVolume(d){var max=volumeCtl.isBoostable()?300:100;var next=Math.max(0,Math.min(max,volumeCtl.getPercent()+d));volumeCtl.setPercent(next);updateVolIcon();}',
            'volIcon.addEventListener("click",function(){v.muted=!v.muted;syncVolume();});',
            'v.addEventListener("volumechange",updateVolIcon,false);',
            'fsBtn.addEventListener("click",function(){try{if(!document.fullscreenElement){var fr=document.documentElement.requestFullscreen();if(fr&&fr.catch){fr.catch(function(){});}}else{document.exitFullscreen();}}catch(err){}});',
            /* 缩放 + 拖拽：滚轮 0.5×~3×，左键拖动平移，⟲ 按钮复位 */
            'var vScale=1,vTx=0,vTy=0,vDragging=false,vDragMoved=false,vDragStartX=0,vDragStartY=0,vStartTx=0,vStartTy=0,vWrap=document.getElementById("wrap"),resetBtn=document.getElementById("resetBtn");',
            'function applyView(){v.style.transform=(vScale===1&&vTx===0&&vTy===0)?"":"translate("+vTx+"px,"+vTy+"px) scale("+vScale+")";if(resetBtn){resetBtn.disabled=(vScale===1&&vTx===0&&vTy===0);}}',
            'function resetView(){vScale=1;vTx=0;vTy=0;applyView();}',
            'vWrap.addEventListener("wheel",function(e){e.preventDefault();var d=e.deltaY>0?-0.1:0.1;vScale=Math.min(3,Math.max(0.5,Math.round((vScale+d)*100)/100));applyView();},{passive:false});',
            'vWrap.addEventListener("mousedown",function(e){if(e.button!==0){return;}vDragging=true;vDragMoved=false;vDragStartX=e.clientX;vDragStartY=e.clientY;vStartTx=vTx;vStartTy=vTy;vWrap.classList.add("dragging");e.preventDefault();});',
            'document.addEventListener("mousemove",function(e){if(!vDragging){return;}var dx=e.clientX-vDragStartX,dy=e.clientY-vDragStartY;if(Math.abs(dx)>3||Math.abs(dy)>3){vDragMoved=true;}vTx=vStartTx+dx;vTy=vStartTy+dy;applyView();});',
            'document.addEventListener("mouseup",function(){if(!vDragging){return;}vDragging=false;vWrap.classList.remove("dragging");if(vDragMoved){setTimeout(function(){vDragMoved=false;},0);}});',
            'resetBtn.addEventListener("click",function(e){e.preventDefault();resetView();});',
            'v.addEventListener("click",function(){if(vDragMoved){vDragMoved=false;return;}togglePlay();},false);',
            'resetView();',
            'document.addEventListener("keydown",function(e){var tag=e.target&&e.target.tagName;if(tag==="INPUT"||tag==="TEXTAREA"||tag==="SELECT"){return;}var k=e.key;if(k===" "||k==="Spacebar"||k==="Space"){e.preventDefault();togglePlay();}else if(k==="ArrowLeft"){e.preventDefault();seekBy(-5);}else if(k==="ArrowRight"){e.preventDefault();seekBy(5);}else if(k==="ArrowUp"){e.preventDefault();v.muted=false;nudgeVolume(5);}else if(k==="ArrowDown"){e.preventDefault();v.muted=false;nudgeVolume(-5);}else if(k==="f"||k==="F"){fsBtn.click();}else if(k==="m"||k==="M"){v.muted=!v.muted;syncVolume();}},false);',
            'playBtn.innerHTML=v.paused?', JSON.stringify(PLAY_ICON), ':', JSON.stringify(PAUSE_ICON), ';',
            'syncVolume();syncProgress();',
            'var u=v.getAttribute("data-src")||v.currentSrc||v.src||"";',
            'var t=(v.getAttribute("data-type")||"").toLowerCase();',
            'var isHls=t.indexOf("mpegurl")>-1||/\\.m3u8(\\?|#|$)/i.test(u);',
            'var isDash=t.indexOf("dash")>-1||/\\.mpd(\\?|#|$)/i.test(u);',
            'v.addEventListener("playing",function(){tip.style.display="none";},false);',
            'v.addEventListener("error",function(){if(!v.currentSrc)show("视频加载失败，可能源已失效或存在跨域限制");},false);',
            'if(isHls){',
            '  if(window.Hls&&Hls.isSupported()){var h=new Hls();h.on(Hls.Events.ERROR,function(e,d){if(d&&d.fatal)show("HLS 播放失败："+(d.type||"")+"/"+(d.details||""));});h.loadSource(u);h.attachMedia(v);}',
            '  else if(v.canPlayType("application/vnd.apple.mpegurl")){v.src=u;var p1=v.play();if(p1&&p1.catch)p1.catch(function(){});}',
            '  else{show("当前浏览器不支持 HLS 播放");}',
            '}else if(isDash){',
            '  if(window.dashjs){var p=dashjs.MediaPlayer().create();p.on(dashjs.MediaPlayer.events.ERROR,function(){show("DASH 播放失败");});p.initialize(v,u,true);}',
            '  else{show("当前浏览器不支持 DASH 播放");}',
            '}else{',
            '  v.src=u;',
            '  var p2=v.play();if(p2&&p2.catch)p2.catch(function(){});',
            '}',
            '})();',
            '<\/script>',
            '</body></html>'
        ].join('');
    }

    // ========== 扫描与观察（含 open Shadow DOM） ==========
    const observedRoots = new WeakSet();
    let observer = null;

    /** 让 MutationObserver 覆盖 document 或某个 shadow root（幂等） */
    function watchRoot(root) {
        if (!observer || observedRoots.has(root)) return;
        let target = null;
        try {
            target = root === document ? (document.body || document.documentElement) : root;
        } catch (e) {
            return;
        }
        if (!target) return;
        observedRoots.add(root);
        try {
            observer.observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
        } catch (e) {
            console.error('监听节点失败：', e);
        }
    }

    /** 递归收集 root 及内部所有 open shadow root 里的 video */
    function scanRoot(root, out) {
        if (!root) return;
        let videos;
        try {
            videos = root.querySelectorAll('video');
        } catch (e) {
            return;
        }
        videos.forEach((v) => out.add(v));

        let all;
        try {
            all = root.querySelectorAll('*');
        } catch (e) {
            return;
        }
        for (let i = 0; i < all.length; i++) {
            const shadow = all[i].shadowRoot;
            if (shadow) {
                watchRoot(shadow);
                scanRoot(shadow, out);
            }
        }
    }

    /** 处理 MutationObserver 新增节点（可能带 shadow root） */
    function collectFromNode(node, out) {
        if (!node || node.nodeType !== Node.ELEMENT_NODE) return;
        if (node.tagName === 'VIDEO') out.add(node);
        if (node.shadowRoot) {
            watchRoot(node.shadowRoot);
            scanRoot(node.shadowRoot, out);
        }
        if (node.querySelectorAll) {
            node.querySelectorAll('video').forEach((v) => out.add(v));
            const all = node.querySelectorAll('*');
            for (let i = 0; i < all.length; i++) {
                const shadow = all[i].shadowRoot;
                if (shadow) {
                    watchRoot(shadow);
                    scanRoot(shadow, out);
                }
            }
        }
    }

    function scanAndInject() {
        if (!isEnabled()) return;
        const found = new Set();
        watchRoot(document);
        scanRoot(document, found);
        found.forEach(tryWrapVideo);
    }

    function startObserver() {
        if (observer) return;
        observer = new MutationObserver((mutations) => {
            if (!isEnabled()) return;
            const found = new Set();
            for (const mutation of mutations) {
                if (mutation.type === 'attributes') {
                    // src 变化（换集/换源）：直接恢复按钮，不受 isProcessed 阻挡
                    const target = mutation.target;
                    if (target.tagName === 'VIDEO') {
                        ensureButton(target);
                    } else if (target.tagName === 'SOURCE' && target.parentNode && target.parentNode.tagName === 'VIDEO') {
                        ensureButton(target.parentNode);
                    }
                    continue;
                }
                for (const node of mutation.addedNodes) {
                    collectFromNode(node, found);
                }
            }
            if (found.size) found.forEach(tryWrapVideo);
        });
        watchRoot(document);
    }

    // ========== 初始化 ==========
    function init() {
        startObserver();
        // 父页面需要随时响应子 frame 的「撑大 iframe」请求，即使本页 UI 没开启
        if (!frameMessageBound) {
            frameMessageBound = true;
            window.addEventListener('message', onFrameFullscreenMessage);
        }
        // 每次页面加载时，按当前 localStorage 状态同步菜单文字
        updateMenuCommand();
        if (isEnabled()) {
            removeAllIcons();
            scanAndInject();
            setTimeout(scanAndInject, 500);
            setTimeout(scanAndInject, 1000);
            setTimeout(scanAndInject, 3000);
        }
        // 低频兜底：覆盖运行时才 attachShadow 的组件，以及动态挂载的视频
        setInterval(() => {
            if (!isEnabled() || document.hidden) return;
            scanAndInject();
        }, 10000);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})();
