// ==UserScript==
// @name         超链接直接在当前页面打开
// @namespace    EtfB2XVPmbThEv39bdxQR2hzid30iMF9
// @version      0.4
// @description  bilibili超链接不新开标签页直接在当前页面打开，外加移除下载app的广告条
// @author       bowen
// @include      http*://*.bilibili.com*
// @include      http*://*.ithome.com*
// @include      http*://*.goofish.com*
// @include      http*://*.qq.com*
// @grant        none
// @updateURL    https://raw.githubusercontent.com/mrcallous/tampermonkey-scripts/main/current-tab-links.user.js
// @downloadURL  https://raw.githubusercontent.com/mrcallous/tampermonkey-scripts/main/current-tab-links.user.js
// ==/UserScript==

(function () {
    'use strict';

    document.addEventListener('click', function (e) {
        const a = e.target.closest('a[href]');
        if (a && a.target === '_blank') {
            e.preventDefault();
            e.stopImmediatePropagation();
            window.location.href = a.href;
        }
    }, true);

    new MutationObserver(() => {
        document.querySelector(
            '#fixed_app_download, .app-download, .bili-app-download-banner'
        )?.remove();
    }).observe(document.documentElement, { childList: true, subtree: true });

})();