// ==UserScript==
// @name         LIBVIO · 下一集与全屏快捷键
// @namespace    local.libvio.player-keys
// @version      1.0.0
// @description  下一集按钮；X 跳到当前线路的下一集，F 切换播放器原生全屏。
// @match        *://*.libvio.host/*
// @match        *://*.libvio.to/*
// @match        *://*.libviobd.com/*
// @match        *://*.libvio.pw/*
// @match        *://*.libviohd.com/*
// @match        *://*/vid/*
// @match        *://*/player/*
// @run-at       document-end
// @grant        none
// @updateURL    https://raw.githubusercontent.com/mrcallous/tampermonkey-scripts/main/libvio-player-keys.user.js
// @downloadURL  https://raw.githubusercontent.com/mrcallous/tampermonkey-scripts/main/libvio-player-keys.user.js
// ==/UserScript==

(() => {
    'use strict';

    const hosts = ['libvio.host', 'libvio.to', 'libviobd.com', 'libvio.pw', 'libviohd.com'];
    const topic = 'libvio-player-keys/v1';
    const playPath = /^\/(?:w|play)\/([\w-]+)-(\d+)-(\d+)\.html$/i;
    const buttonId = 'libvio-player-next-episode';
    const frameSelector = [
        'iframe#playiframe', 'iframe#playeriframe', '.MacPlayer iframe', '.mac_player iframe',
        '.stui-player iframe', '.stui-player__video iframe', '.stui-player__item iframe',
        '#player iframe', 'iframe[src*="/vid/"]',
    ].join(',');
    const players = '.plyr, .dplayer, .art-video-player, .video-js, .xgplayer, .jwplayer';
    const playControls = [
        ['.plyr__controls [data-plyr="play"]', 'plyr__control'],
        ['.dplayer-controller .dplayer-play-icon', 'dplayer-icon'],
        ['.art-controls-left .art-control-playAndPause', 'art-control'],
        ['.vjs-control-bar .vjs-play-control', 'vjs-control vjs-button'],
        ['.xgplayer-controls .xgplayer-play, .xgplayer-controls xg-play', 'xgplayer-icon'],
        ['.jw-button-container .jw-icon-playback', 'jw-icon jw-icon-inline jw-button-color'],
    ];
    const urlOf = (value, base = location.href) => {
        if (!value) return null;
        try { return new URL(value, base); } catch { return null; }
    };
    const isSite = (url) => url && /^https?:$/.test(url.protocol) &&
        hosts.some((host) => url.hostname === host || url.hostname.endsWith('.' + host));
    const send = (win, origin, type, extra = {}) => win.postMessage({ ...extra, topic, type }, origin);

    function nextEpisode() {
        const current = playPath.exec(location.pathname);
        if (!current) return null;
        const [, id, line, episode] = current;
        let best = null;
        for (const a of document.querySelectorAll('a[href*="/w/"], a[href*="/play/"], a[href$=".html"]')) {
            const url = urlOf(a.href);
            if (!url || url.origin !== location.origin) continue;
            const candidate = playPath.exec(url.pathname);
            if (!candidate || candidate[1] !== id || Number(candidate[2]) !== Number(line)) continue;
            const number = Number(candidate[3]);
            if (number <= Number(episode) || (best && number >= best.number)) continue;
            best = { url, number, label: a.textContent.trim() || a.title || `第 ${number} 集` };
        }
        return best;
    }

    function watch(update) {
        let queued = false;
        const refresh = () => {
            if (queued) return;
            queued = true;
            requestAnimationFrame(() => { queued = false; update(); });
        };
        new MutationObserver(refresh).observe(document.documentElement, {
            childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'href'],
        });
        refresh();
        return refresh;
    }

    function bindKeys(next, fullscreen) {
        window.addEventListener('keydown', (event) => {
            const key = event.key.toLowerCase();
            if ((key !== 'x' && key !== 'f') || event.ctrlKey || event.metaKey || event.altKey ||
                event.isComposing || event.composedPath().some((node) => node instanceof HTMLElement &&
                (node.isContentEditable || node.matches('input,textarea,select,[role="textbox"]')))) return;
            if (event.repeat || (key === 'x' ? next() : fullscreen())) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        }, true);
    }

    function nativeFullscreen(target) {
        if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
            return true;
        }
        if (!document.fullscreenEnabled || !target?.requestFullscreen) return false;
        target.requestFullscreen().catch(() => {});
        return true;
    }

    const playerElement = () => document.querySelector(players) || document.querySelector('video');

    function configure(button, state) {
        const hint = state.enabled ? `下一集 · ${state.label}（X）` : '没有下一集';
        if (button.title !== hint) {
            button.title = hint;
            button.setAttribute('aria-label', state.enabled ? `下一集 · ${state.label}` : hint);
        }
        if (button.disabled !== !state.enabled) button.disabled = !state.enabled;
        const opacity = state.enabled ? '1' : '0.35';
        if (button.style.opacity !== opacity) button.style.opacity = opacity;
    }

    function makeButton(id, onNext, className = '', text = false) {
        const button = document.createElement('button');
        button.id = id;
        button.type = 'button';
        button.className = className;
        button.setAttribute('aria-keyshortcuts', 'X');
        button.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;flex:none;min-width:34px;cursor:pointer;';
        if (text) {
            button.style.cssText += 'gap:4px;padding:4px 10px;background:#24272b;color:#fff;border:1px solid #52575d;border-radius:5px;';
        } else {
            button.style.cssText += 'padding:0 6px;background:transparent;color:inherit;border:0;';
        }
        button.innerHTML = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" style="pointer-events:none"><path d="M5 4.75v14.5L16 12 5 4.75ZM18 5h2v14h-2z"/></svg>' + (text ? '下一集' : '');
        button.addEventListener('click', (event) => {
            event.stopPropagation();
            if (!button.disabled) onNext();
        });
        return button;
    }

    function mountControl(state, onNext) {
        for (const [selector, className] of playControls) {
            const play = document.querySelector(selector);
            if (!play?.parentElement) continue;
            let button = document.getElementById(buttonId);
            if (!button) button = makeButton(buttonId, onNext, className);
            if (button.className !== className) button.className = className;
            if (play.nextElementSibling !== button) play.after(button);
            configure(button, state);
            return true;
        }
        return false;
    }

    if (window === window.top) {
        if (!isSite(location) || !playPath.test(location.pathname)) return;

        const sessions = new Map();
        const candidates = () => [...document.querySelectorAll(frameSelector)];
        const mainFrame = () => {
            const visible = candidates().filter((f) => f.offsetWidth >= 200 && f.offsetHeight >= 100);
            return visible.find((f) => sessions.has(f.contentWindow)) || visible[0] || null;
        };
        const checkFrame = (source, origin) => candidates().find((f) => {
            const expected = urlOf(f.getAttribute('src'))?.origin || location.origin;
            return f.contentWindow === source && origin === expected;
        });
        const move = () => {
            const next = nextEpisode();
            if (!next) return false;
            location.assign(next.url.href);
            return true;
        };
        const stateOf = (child) => {
            const next = nextEpisode();
            return { enabled: !!next, label: next?.label || '', outerFullscreen: !!child &&
                document.fullscreenElement?.contentWindow === child };
        };
        bindKeys(move, () => nativeFullscreen(mainFrame() || playerElement()));

        const fallback = makeButton(buttonId + '-fallback', move, '', true);
        let refresh = () => {};
        window.addEventListener('message', (event) => {
            if (event.data?.topic !== topic || !checkFrame(event.source, event.origin)) return;
            const session = sessions.get(event.source);
            if (event.data.type === 'ready') {
                sessions.set(event.source, { origin: event.origin, controls: session?.controls || false, key: '' });
                refresh();
                return;
            }
            if (session?.origin !== event.origin) return;
            if (event.data.type === 'controls') {
                session.controls = event.data.present === true;
                refresh();
            } else if (event.data.type === 'next') {
                move();
            } else if (event.data.type === 'exit' && document.fullscreenElement?.contentWindow === event.source) {
                nativeFullscreen();
            } else if (event.data.type === 'enter' && navigator.userActivation?.isActive && !document.fullscreenElement) {
                nativeFullscreen(checkFrame(event.source, event.origin));
            }
        });

        refresh = watch(() => {
            const localState = stateOf();
            const inControls = mountControl(localState, move);
            for (const [child, session] of sessions) {
                if (!checkFrame(child, session.origin)) {
                    sessions.delete(child);
                    continue;
                }
                const state = stateOf(child);
                const key = JSON.stringify(state);
                if (key !== session.key) {
                    session.key = key;
                    send(child, session.origin, 'state', state);
                }
            }
            const frame = mainFrame();
            const remoteControls = frame && sessions.get(frame.contentWindow)?.controls;
            const raw = playerElement();
            const anchor = frame?.closest('.stui-player__video, .MacPlayer, .mac_player') || frame || raw;
            if (inControls || remoteControls || !anchor?.parentElement) {
                if (fallback.isConnected) fallback.remove();
            } else {
                if (anchor.nextElementSibling !== fallback) anchor.after(fallback);
                configure(fallback, localState);
            }
        });
        document.addEventListener('fullscreenchange', refresh);
        window.addEventListener('popstate', refresh);
        return;
    }

    // 不在其它站点上启用。跨域播放器只能请求父页执行固定动作，不能传跳转地址。
    const embedder = urlOf(location.ancestorOrigins?.[0] || document.referrer);
    if (window.parent !== window.top || !isSite(embedder)) return;
    let state = null;
    let reported = null;
    const tellParent = (type, extra) => send(window.parent, embedder.origin, type, extra);
    const move = () => {
        if (!state?.enabled) return false;
        tellParent('next');
        return true;
    };
    bindKeys(move, () => {
        if (document.fullscreenElement) return nativeFullscreen();
        if (state?.outerFullscreen) {
            tellParent('exit');
            return true;
        }
        const player = playerElement();
        if (nativeFullscreen(player)) return true;
        if (!state || !player) return false;
        tellParent('enter');
        return true;
    });
    const refresh = watch(() => {
        if (!state) return;
        const present = mountControl(state, move);
        if (present !== reported) { reported = present; tellParent('controls', { present }); }
    });
    let retries = 0;
    const timer = setInterval(() => {
        tellParent('ready');
        if (++retries >= 24) clearInterval(timer);
    }, 500);
    window.addEventListener('message', (event) => {
        if (event.source !== window.parent || event.origin !== embedder.origin ||
            event.data?.topic !== topic || event.data.type !== 'state') return;
        state = { enabled: event.data.enabled === true, label: String(event.data.label || ''),
            outerFullscreen: event.data.outerFullscreen === true };
        clearInterval(timer);
        refresh();
    });
    tellParent('ready');
})();
