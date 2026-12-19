// ==UserScript==
// @name         本地视频跳过片头片尾
// @namespace    local.video.skipper
// @version      1.0.0
// @description  按页面规则跳过视频片头、片尾或按快捷键快进
// @match        *://*/*
// @run-at       document-idle
// @grant        none
// @updateURL    https://raw.githubusercontent.com/mrcallous/tampermonkey-scripts/main/local-video-skipper.user.js
// @downloadURL  https://raw.githubusercontent.com/mrcallous/tampermonkey-scripts/main/local-video-skipper.user.js
// ==/UserScript==

(() => {
    'use strict';

    // Rules are tried in order. Durations and fast-forward amounts are in seconds.
    // Add a rule here to enable the skipper on another page.
    const rules = [
        {
            url: /^https?:\/\/(?:www\.)?bilibili\.com\/bangumi\/play\/ep\d+(?=[/?#]|$)/,
            intro: 95,
            outro: 0,
            forward: 80,
            key: 'KeyK',
        },
    ];

    const playback = new WeakMap();

    function getSettings() {
        return rules.find(rule => rule.url.test(location.href));
    }

    function getPlayback(video) {
        let state = playback.get(video);
        const source = video.currentSrc;
        const page = location.origin + location.pathname;

        if (!state || state.source !== source || state.page !== page) {
            state = { source, page, introHandled: false, outroHandled: false };
            playback.set(video, state);
        }
        return state;
    }

    function onTimeUpdate(event) {
        const video = event.target;
        if (!(video instanceof HTMLVideoElement) || video.paused || video.seeking) return;

        const settings = getSettings();
        const { currentTime, duration } = video;
        if (!settings || !Number.isFinite(duration) || duration <= 0) return;

        const state = getPlayback(video);
        if (!state.introHandled) {
            state.introHandled = true;
            if (settings.intro > 0 && settings.intro < duration && currentTime < settings.intro) {
                video.currentTime = settings.intro;
                return;
            }
        }

        if (!state.outroHandled && settings.outro > 0 && settings.outro < duration &&
            currentTime < duration && currentTime >= duration - settings.outro) {
            state.outroHandled = true;
            video.currentTime = duration;
        }
    }

    function findVideo() {
        const videos = [...document.querySelectorAll('video')].filter(video =>
            Number.isFinite(video.duration) && video.duration > 0);
        const fullscreenVideo = videos.find(video => document.fullscreenElement?.contains(video));
        return fullscreenVideo ?? videos.find(video => !video.paused && !video.ended) ?? videos[0];
    }

    function onKeydown(event) {
        const settings = getSettings();
        if (!settings || event.code !== settings.key || settings.forward <= 0 ||
            event.defaultPrevented || event.repeat || event.isComposing ||
            event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.composedPath().some(node =>
            node instanceof HTMLElement &&
            (node.isContentEditable || node.matches('input, textarea, select, button, [role="textbox"]')))) return;

        const video = findVideo();
        if (!video) return;

        event.preventDefault();
        event.stopPropagation();
        video.currentTime = Math.min(video.duration, video.currentTime + settings.forward);
    }

    // Media events do not bubble. Capture also handles players inserted after page load.
    document.addEventListener('emptied', event => playback.delete(event.target), true);
    document.addEventListener('timeupdate', onTimeUpdate, true);
    document.addEventListener('keydown', onKeydown, true);
})();
