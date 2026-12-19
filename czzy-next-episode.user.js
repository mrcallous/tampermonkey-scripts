// ==UserScript==
// @name         厂长资源 · 下一集
// @namespace    local.czzy.next-episode
// @version      1.2.0
// @description  在播放键右边加「下一集」，支持跳过片头和片尾。X 下一集，F 切换原生视频全屏。
// @match        *://*.cz01.tv/v_play/*
// @match        *://*.4kcz.com/v_play/*
// @match        *://*.czzy.top/v_play/*
// @match        *://*.cz4k.com/v_play/*
// @match        *://*.czzyv.com/v_play/*
// @match        *://*.py1080p.com/*
// @match        *://159.75.162.215/*
// @match        *://*/player/*.php*
// @run-at       document-end
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @updateURL    https://raw.githubusercontent.com/mrcallous/tampermonkey-scripts/main/czzy-next-episode.user.js
// @downloadURL  https://raw.githubusercontent.com/mrcallous/tampermonkey-scripts/main/czzy-next-episode.user.js
// ==/UserScript==

(() => {
    'use strict';

    const sites = ['cz01.tv', '4kcz.com', 'czzy.top', 'cz4k.com', 'czzyv.com'];
    const playPage = /^\/v_play\/[^/]+\.html$/i;
    const channel = 'czzy-next-episode/v1';
    const buttonClass = 'czzy-next-episode-button';
    const frameSelector = 'iframe.viframe, .viframe iframe, iframe#viframe';
    const activeSelector = '.pbplay, [aria-current="page"], [aria-current="true"]';
    const ping = (win, origin, type, state = {}) => win.postMessage({ ...state, channel, type }, origin);
    const toURL = (value, base) => {
        try { return new URL(value, base); } catch { return null; }
    };
    const isSite = (url) => url && /^https?:$/.test(url.protocol) &&
        sites.some((site) => url.hostname === site || url.hostname.endsWith('.' + site));
    const labelOf = (link) => (link.textContent.trim() || link.title || '').trim();
    const episodeNumber = (label) => {
        const match = /^(?:第\s*)?(\d{1,4})(?:\s*[集话話期])?$|^EP\s*0*(\d{1,4})$/i.exec(label);
        return match ? Number(match[1] || match[2]) : null;
    };

    const skipOptions = { intro: '片头', outro: '片尾' };
    const skipKey = (part) => 'skip-' + part + '-seconds';
    const validSeconds = (value) => Number.isFinite(value) && value >= 0;

    function readSkipSettings() {
        const settings = {};
        for (const part of Object.keys(skipOptions)) {
            const seconds = GM_getValue(skipKey(part), 0);
            settings[part] = validSeconds(seconds) ? seconds : 0;
        }
        return settings;
    }

    function registerSkipSettings(settings, refresh) {
        for (const [part, label] of Object.entries(skipOptions)) {
            GM_registerMenuCommand('设置' + label + '跳过时长', () => {
                const input = window.prompt(label + '跳过时长（秒，0 为关闭）', String(settings[part]));
                if (input === null) return;
                const seconds = Number(input);
                if (!input.trim() || !validSeconds(seconds)) {
                    window.alert('请输入大于或等于 0 的秒数。');
                    return;
                }
                GM_setValue(skipKey(part), seconds);
                settings[part] = seconds;
                refresh();
            });
        }
    }

    function bindPlaybackSkips(getSettings, moveNext) {
        const playback = new WeakMap();
        // 媒体事件不冒泡。用捕获监听处理动态插入及复用的视频元素。
        document.addEventListener('emptied', (event) => playback.delete(event.target), true);
        document.addEventListener('timeupdate', (event) => {
            const video = event.target;
            if (!(video instanceof HTMLVideoElement) || !video.closest('.art-video-player') ||
                video.paused || video.seeking || video.ended) return;

            const settings = getSettings();
            const { currentSrc, currentTime, duration } = video;
            if (!settings || !Number.isFinite(duration) || duration <= 0) return;

            const page = location.pathname + location.search;
            let handled = playback.get(video);
            if (!handled || handled.source !== currentSrc || handled.page !== page) {
                handled = { source: currentSrc, page, intro: false, outro: false };
                playback.set(video, handled);
            }

            const { intro, outro } = settings;
            if (!handled.intro && intro > 0 && intro < duration) {
                handled.intro = true;
                if (currentTime < intro) {
                    video.currentTime = intro;
                    return;
                }
            }
            if (!handled.outro && outro > 0 && outro < duration &&
                currentTime >= duration - outro && currentTime < duration) {
                handled.outro = true;
                if (!moveNext()) video.currentTime = duration;
            }
        }, true);
    }

    function pickNext() {
        const entries = [...document.querySelectorAll('.juji_list a[href]')].flatMap((link) => {
            const url = toURL(link.href);
            if (!url || url.origin !== location.origin || !playPage.test(url.pathname)) return [];
            return [{ link, url, label: labelOf(link), list: link.closest('.juji_list') }];
        });
        const atPath = entries.filter(({ url }) => url.pathname === location.pathname);
        const marked = entries.filter(({ link }) => link.matches(activeSelector) || link.parentElement?.matches(activeSelector));
        const current = atPath.find((entry) => marked.includes(entry)) || atPath[0] ||
            (marked.length === 1 ? marked[0] : null);
        if (!current) return null;

        const sameLine = entries.filter(({ list }) => list === current.list);
        const others = sameLine.filter(({ url }) => url.pathname !== current.url.pathname);
        const number = episodeNumber(current.label);
        if (number !== null) {
            // 同时兼容正序和倒序选集；不跳到另一条线路，也不由末集回到第 1 集。
            let best = null;
            for (const entry of others) {
                const candidate = episodeNumber(entry.label);
                if (candidate !== null && candidate > number && (!best || candidate < best.number)) {
                    best = { entry, number: candidate };
                }
            }
            return best?.entry || null;
        }
        const next = sameLine[sameLine.indexOf(current) + 1];
        return next && others.includes(next) ? next : null;
    }

    function watch(callback, options = {}) {
        let pending = false;
        const schedule = () => {
            if (pending) return;
            pending = true;
            requestAnimationFrame(() => { pending = false; callback(); });
        };
        new MutationObserver(schedule).observe(document.documentElement, {
            childList: true, subtree: true, ...options,
        });
        callback();
        return schedule;
    }

    function bindShortcuts(next, fullscreen) {
        window.addEventListener('keydown', (event) => {
            const key = event.key.toLowerCase();
            if ((key !== 'x' && key !== 'f') || event.ctrlKey || event.altKey || event.metaKey ||
                event.isComposing || event.composedPath().some((node) => node instanceof HTMLElement &&
                    (node.isContentEditable || node.matches('input, textarea, select, [role="textbox"]')))) return;
            // 按住不连跳；也别把 F 交给播放器的另一套快捷键。
            if (event.repeat || (key === 'x' ? next() : fullscreen())) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        }, true);
    }

    function exitNativeFullscreen() {
        document.exitFullscreen().catch(() => {});
        return true;
    }

    function enterNativeFullscreen(target) {
        if (!document.fullscreenEnabled || !target?.requestFullscreen) return false;
        target.requestFullscreen().catch(() => {});
        return true;
    }

    function toggleLocalPlayerFullscreen() {
        if (document.fullscreenElement) return exitNativeFullscreen();
        // 直接调用浏览器 Fullscreen API，不触发 Artplayer 的网页全屏。
        return enterNativeFullscreen(document.querySelector('.art-video-player'));
    }

    function render(state, onClick) {
        const label = state.enabled
            ? (state.label ? '下一集 · ' + state.label : '下一集')
            : '没有下一集';
        for (const bar of document.querySelectorAll('.art-controls-left')) {
            const play = bar.querySelector('.art-control-playAndPause, .art-control-play-and-pause');
            if (!play || !play.parentElement) continue;
            let button = bar.querySelector('.' + buttonClass);
            if (bar.querySelector('.cz-history-next-episode')) {
                button?.remove();
                continue;
            }
            if (!button) {
                button = document.createElement('button');
                button.type = 'button';
                button.className = 'art-control ' + buttonClass;
                button.setAttribute('aria-keyshortcuts', 'X');
                button.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;align-self:stretch;min-width:36px;padding:0 8px;border:0;background:transparent;color:inherit';
                button.innerHTML = '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M5 4.75v14.5L16 12 5 4.75ZM18 5h2v14h-2z"/></svg>';
                // 别让播放器把这个点击当成播放／暂停。
                button.addEventListener('click', (event) => {
                    event.stopPropagation();
                    if (!button.disabled) onClick();
                });
            }
            if (play.nextElementSibling !== button) play.after(button);
            if (button.disabled !== !state.enabled) button.disabled = !state.enabled;
            const title = state.enabled ? label + '（X）' : label;
            if (button.title !== title) {
                button.title = title;
                button.setAttribute('aria-label', label);
                button.style.cursor = state.enabled ? 'pointer' : 'not-allowed';
                button.style.opacity = state.enabled ? '1' : '0.35';
            }
        }
    }

    if (window === window.top) {
        if (!isSite(location) || !playPage.test(location.pathname)) return;
        const children = new Map();
        const skipSettings = readSkipSettings();
        const moveNext = () => {
            const next = pickNext();
            if (!next) return false;
            location.assign(next.url.href);
            return true;
        };
        bindShortcuts(moveNext, () => {
            if (document.fullscreenElement) return exitNativeFullscreen();
            const frame = document.querySelector(frameSelector);
            // 焦点在父页面时，跨域消息不能传递用户激活。原生全屏 iframe 本身。
            return frame ? enterNativeFullscreen(frame) : toggleLocalPlayerFullscreen();
        });
        bindPlaybackSkips(() => skipSettings, moveNext);
        const stateOf = () => {
            const next = pickNext();
            return {
                enabled: Boolean(next), label: next?.label || '',
                parentFullscreen: Boolean(document.fullscreenElement?.matches(frameSelector)),
                skipSettings,
            };
        };
        const playerFrame = (source, origin) => [...document.querySelectorAll(frameSelector)]
            .some((frame) => frame.contentWindow === source &&
                toURL(frame.getAttribute('src'), location.href)?.origin === origin);

        window.addEventListener('message', (event) => {
            if (event.data?.channel !== channel || !playerFrame(event.source, event.origin)) return;
            if (event.data.type === 'ready') {
                children.set(event.source, event.origin);
                ping(event.source, event.origin, 'state', stateOf());
            } else if (event.data.type === 'next' && children.get(event.source) === event.origin) {
                moveNext();
            } else if (event.data.type === 'exitFullscreen' && children.get(event.source) === event.origin &&
                document.fullscreenElement?.contentWindow === event.source) {
                exitNativeFullscreen();
            }
        });
        let previous = '';
        const schedule = watch(() => {
            const state = stateOf();
            render(state, moveNext);
            const key = JSON.stringify(state);
            for (const [child, origin] of children) {
                if (!playerFrame(child, origin)) children.delete(child);
                else if (key !== previous) ping(child, origin, 'state', state);
            }
            previous = key;
        }, { attributes: true, attributeFilter: ['class', 'href', 'aria-current', 'src'], characterData: true });
        registerSkipSettings(skipSettings, schedule);
        window.addEventListener('popstate', schedule);
        document.addEventListener('fullscreenchange', schedule);
        return;
    }

    // 播放器可能是跨域 iframe。只接受已知厂长站点的直属父页面；不碰视频源。
    const parentUrl = toURL(location.ancestorOrigins?.[0] || document.referrer);
    if (window.parent !== window.top || !isSite(parentUrl)) return;
    const origin = parentUrl.origin;
    let state = null;
    let timer;
    const moveNext = () => {
        if (!state?.enabled) return false;
        ping(window.parent, origin, 'next');
        return true;
    };
    bindShortcuts(moveNext, () => {
        if (document.fullscreenElement) return exitNativeFullscreen();
        if (state?.parentFullscreen) {
            ping(window.parent, origin, 'exitFullscreen');
            return true;
        }
        return toggleLocalPlayerFullscreen();
    });
    bindPlaybackSkips(() => state?.skipSettings, moveNext);
    const refresh = watch(() => {
        if (state) render(state, moveNext);
    });
    window.addEventListener('message', (event) => {
        if (event.source !== window.parent || event.origin !== origin ||
            event.data?.channel !== channel || event.data.type !== 'state') return;
        const { intro, outro } = event.data.skipSettings || {};
        state = {
            enabled: event.data.enabled === true, label: String(event.data.label || ''),
            parentFullscreen: event.data.parentFullscreen === true,
            skipSettings: {
                intro: validSeconds(intro) ? intro : 0,
                outro: validSeconds(outro) ? outro : 0,
            },
        };
        clearInterval(timer);
        refresh();
    });
    let attempts = 0;
    const ready = () => {
        ping(window.parent, origin, 'ready');
        if (++attempts >= 30) clearInterval(timer);
    };
    timer = setInterval(ready, 500);
    ready();
})();
