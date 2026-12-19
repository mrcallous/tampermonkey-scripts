// ==UserScript==
// @name         B站暂停逐帧查看
// @namespace    local.bilibili.frame-step
// @version      1.0.1
// @description  暂停时按逗号后退、句号前进；在油猴菜单中设置视频帧率。
// @match        https://www.bilibili.com/*
// @match        https://player.bilibili.com/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @updateURL    https://raw.githubusercontent.com/mrcallous/tampermonkey-scripts/main/bilibili-frame-step.user.js
// @downloadURL  https://raw.githubusercontent.com/mrcallous/tampermonkey-scripts/main/bilibili-frame-step.user.js
// ==/UserScript==

(() => {
  'use strict';

  // 按视频实际帧率设置。此脚本通过时间跳转近似逐帧，不自动猜测帧率。
  const validFPS = n => Number.isFinite(n) && n >= 1 && n <= 240;
  const stored = Number(GM_getValue('fps', 30));
  let fps = validFPS(stored) ? stored : 30;
  const queues = new WeakMap();

  function setFPS(value) {
    fps = value;
    GM_setValue('fps', fps);
    alert(`逐帧帧率已设为 ${fps} FPS，立即生效。`);
  }

  GM_registerMenuCommand('查看 / 自定义帧率', () => {
    const input = prompt('填写视频实际帧率，例如 24、25、30、60：', String(fps));
    if (input === null) return;
    const value = Number(input);
    if (validFPS(value)) setFPS(value);
    else alert('请输入 1 到 240 之间的帧率。');
  });
  for (const value of [24, 25, 30, 60]) {
    GM_registerMenuCommand(`设置为 ${value} FPS`, () => setFPS(value));
  }

  function findVideo() {
    const root = document.fullscreenElement || document;
    return [...root.querySelectorAll('video, bwp-video')]
      .filter(v => v.readyState >= 1 && Number.isFinite(v.duration) && v.duration > 0)
      .map(v => ({ video: v, rect: v.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width > 0 && rect.height > 0)
      .sort((a, b) => b.rect.width * b.rect.height - a.rect.width * a.rect.height)[0]?.video;
  }

  function seek(video, target) {
    return new Promise(resolve => {
      if (Math.abs(video.currentTime - target) < 1e-7) return resolve(true);
      const finish = ok => {
        clearTimeout(timer);
        video.removeEventListener('seeked', onSeeked);
        resolve(ok);
      };
      const onSeeked = () => finish(true);
      // 超时则丢弃剩余按键，避免缓冲结束后突然跳过很多帧。
      const timer = setTimeout(() => finish(false), 2000);
      video.addEventListener('seeked', onSeeked);
      try { video.currentTime = target; }
      catch (error) {
        console.warn('[B站逐帧] 跳转失败', error);
        finish(false);
      }
    });
  }

  async function step(video, direction) {
    let state = queues.get(video);
    if (!state) {
      state = { busy: false, pending: [] };
      queues.set(video, state);
    }
    if (state.pending.length >= 120) return;
    state.pending.push(direction / fps);
    if (state.busy) return;
    state.busy = true;
    const source = video.currentSrc;
    try {
      while (state.pending.length && video.paused && video.isConnected && video.currentSrc === source) {
        const delta = state.pending.shift();
        let start = 0;
        let end = Math.max(0, video.duration - 0.000001);
        // 对尚未完整缓冲的媒体，遵循播放器给出的可跳转区间。
        if (video.seekable?.length) {
          const ranges = video.seekable;
          const index = Array.from({ length: ranges.length }, (_, i) => i)
            .find(i => video.currentTime >= ranges.start(i) && video.currentTime <= ranges.end(i));
          if (index === undefined) break;
          start = ranges.start(index);
          end = Math.min(end, Math.max(start, ranges.end(index) - 0.000001));
        }
        const target = Math.max(start, Math.min(end, video.currentTime + delta));
        if (!await seek(video, target)) break;
      }
    } finally {
      state.pending.length = 0;
      state.busy = false;
    }
  }

  window.addEventListener('keydown', event => {
    if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const path = event.composedPath?.() || [event.target];
    if (path.some(el => el?.isContentEditable || el?.closest?.(
      'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]'
    ))) return;
    const direction = event.code === 'Period' ? 1 : event.code === 'Comma' ? -1 : 0;
    if (!direction) return;
    const video = findVideo();
    if (!video?.paused) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void step(video, direction).catch(error => console.warn('[B站逐帧]', error));
  }, true);
})();
