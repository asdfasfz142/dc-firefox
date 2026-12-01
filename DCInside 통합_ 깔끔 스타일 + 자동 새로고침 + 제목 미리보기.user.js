// ==UserScript==
// @name         DCInside 통합: 깔끔 스타일 + 자동 새로고침 + 제목 미리보기
// @namespace    dc-all-in-one
// @version      5.4.217
// @description  깔끔 스타일(전체/개념글 즉시 전환, 부드러운 순환 스와이프, 상단 UI 정리, 플로팅 바) + 저요청 자동 새로고침 + 최근/고정 갤러리 + 제목 미리보기(읽음 표시·본문 미디어·댓글 작성/삭제) 통합판
// @match        *://*.dcinside.com/*
// @run-at       document-start
// @noframes
// @grant        GM_registerMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      m.dcinside.com
// @connect      gall.dcinside.com
// @connect      dcinside.com
// @connect      gallog.dcinside.com
// @connect      dccon.dcinside.com
// @connect      json2.dcinside.com
// @connect      nstatic.dcinside.com
// @connect      dcimg5.dcinside.com
// @downloadURL https://update.greasyfork.org/scripts/608410/DCInside%20%ED%86%B5%ED%95%A9%3A%20%EA%B9%94%EB%81%94%20%EC%8A%A4%ED%83%80%EC%9D%BC%20%2B%20%EC%9E%90%EB%8F%99%20%EC%83%88%EB%A1%9C%EA%B3%A0%EC%B9%A8%20%2B%20%EC%A0%9C%EB%AA%A9%20%EB%AF%B8%EB%A6%AC%EB%B3%B4%EA%B8%B0.user.js
// @updateURL https://update.greasyfork.org/scripts/608410/DCInside%20%ED%86%B5%ED%95%A9%3A%20%EA%B9%94%EB%81%94%20%EC%8A%A4%ED%83%80%EC%9D%BC%20%2B%20%EC%9E%90%EB%8F%99%20%EC%83%88%EB%A1%9C%EA%B3%A0%EC%B9%A8%20%2B%20%EC%A0%9C%EB%AA%A9%20%EB%AF%B8%EB%A6%AC%EB%B3%B4%EA%B8%B0.meta.js
// ==/UserScript==

(function () {
  'use strict';

  // 세 모듈 사이의 연결고리: 스와이프 전환 중에는 자동 새로고침이 목록을 건드리지 않는다.
  const DCC_BRIDGE = {
    swipeBusy: () => false,     // 슬라이드 전환 중인가 (스타일 모듈이 채움)
    cacheAge: () => Infinity,   // 해당 URL의 탭 캐시를 받은 지 몇 ms 됐는가 (스타일 모듈이 채움)
    markFresh: () => {},        // 자동 새로고침이 현재 목록을 방금 확인했음을 알림 (스타일 모듈이 채움)
    lastSwipeAt: 0,             // 마지막 좌우 스와이프 종료 시각 (스타일 모듈이 채움)
    swipedRecently: () => Date.now() - DCC_BRIDGE.lastSwipeAt < 350,
    previewOpen: () => false,   // 제목 미리보기 창이 열려 있는가 (미리보기 모듈이 채움)
    pvHistoryBusy: () => false, // 미리보기가 history 항목을 쌓거나 되돌리는 중인가 — 그때 오는 popstate 는 탭 전환이 아니다 (미리보기 모듈이 채움)
    rateLimitMs: () => 0,       // 서버 요청 제한(429)으로 쉬어야 하는 남은 시간 (미리보기 모듈이 채움)
    noteRateLimit: () => {},    // 어느 모듈이든 429를 받으면 모두가 함께 쉬도록 알림 (미리보기 모듈이 채움)
    glassPulse: (rest) => {},       // 네이티브 스크롤 중 유리를 매 프레임 다시 그리게 한다 (스타일 모듈이 채움)
    glassHold: () => {},        // 스와이프 동안 리퀴드글래스를 가볍게 (스타일 모듈이 채움)
    glassBright: () => null,    // 목록 안에서 '배경보다 튀는 것'(야간=더 밝은 것, 주간=더 어두운 것)이 실제로 있는 사각형들(못 찾으면 null) — 유리 조각 뒤가 정말 비었는지 가릴 때 쓴다 (스타일 모듈이 채움)
    glassContent: () => null,   // 지금 '내용이 있는' 목록·페이지줄 사각형들(없으면 null) — 유리 조각 뒤가 빈 배경인지 가릴 때 쓴다 (스타일 모듈이 채움)
    closeFloating: () => {},    // 알림창/갤러리 메뉴 등 떠 있는 UI 닫기 (각 모듈이 체인으로 확장)
    canPreview: () => false,    // 이 URL을 제목 미리보기로 열 수 있는가 (미리보기 모듈이 채움)
    openPreview: () => false,   // URL을 미리보기로 연다. 열었으면 true (미리보기 모듈이 채움)
    previewClosed: () => {}     // 미리보기가 닫힌 직후 호출 (알림 모듈이 체인으로 확장: 알림 목록 복귀)
  };

  // 저장소: 스크립트 전용 GM 저장소를 우선 쓰고(사이트 스크립트가 읽을 수 없다), 없을 때만 localStorage 를 쓴다.
  const dualSet = (key, value) => {
    try { if (typeof GM_setValue === 'function') { GM_setValue(key, value); return; } } catch (_) {}
    try { localStorage.setItem(key, value); } catch (_) {}
  };
  const dualGet = (key) => {
    let raw = '';
    try { if (typeof GM_getValue === 'function') raw = GM_getValue(key, '') || ''; } catch (_) {}
    if (!raw) { try { raw = localStorage.getItem(key) || ''; } catch (_) {} }
    return raw;
  };

  // ════════════════════════════════════════════════
  // 모듈 1: 깔끔 스타일 (스와이프/탭 전환/플로팅 바)
  // ════════════════════════════════════════════════
(function () {
  'use strict';

  // ── 설정 ──
  const THEME = 'auto';
  const REPAINT = true;
  const HIDE_JUNK_ROWS = true;
  const HIDE_JUNK_BLOCKS = true;
  const HIDE_TOP_NAV = true;
  const MASK_TOP = true;   // 새로고침 때 상단(제목·광고·말머리)이 원본 모양으로 보였다가 바뀌는 것을 첫 처리가 끝날 때까지 가린다
  const UNIFY_TOP = true;
  const HIGHLIGHT_NEW = true;
  const NEW_MINUTES = 1;
  const PREFETCH_TABS = true;
  const SWIPE_PINNED_GALLERIES = true;
  const SWIPE_THRESHOLD_PX = 64;
  const SWIPE_VELOCITY_PX_MS = 0.34;
  const EXTRA_HIDE = [];
  // 글 목록 배경의 빗살무늬: 확장프로그램(Tampermonkey 등) 메뉴의 '빗살무늬 끄기/켜기'로 바꾼다 (기본: 켜짐)
  let SHOW_HATCH = true;
  try { if (typeof GM_getValue === 'function') SHOW_HATCH = GM_getValue('dcc_hatch', true) !== false; } catch (_) {}
  try {
    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('빗살무늬 ' + (SHOW_HATCH ? '끄기' : '켜기'), () => {
        try { GM_setValue('dcc_hatch', !SHOW_HATCH); } catch (_) {}
        location.reload();
      });
    }
  } catch (_) {}

  // ── 요청/부하 관련 튜닝 ──
  const REVALIDATE_MS = 60000;   // 캐시가 이보다 신선하면 재검증 요청 생략 (이후엔 자동 새로고침이 계속 확인)
  const FORCE_MIN_MS = 10000;    // 강제 재요청 최소 간격(연타 방지)
  const CACHE_MAX = 16;          // 탭 캐시 최대 개수
  const PREFETCH_DELAY_MS = 1200; // 프리페치 디바운스 (연속 스와이프 중엔 모아서 한 번만)

  const KEY = 'dcc_on_v3';
  const MODE_KEY = 'dcc_mode_v3';
  const PINNED_STORAGE_KEY = 'dcar_pinned_galls_v31';

  // ── 갤러리 목록 페이지 판별 ──
  const isMobile = location.hostname === 'm.dcinside.com';
  const path = (location.pathname || '/').replace(/\/+$/, '') || '/';
  const isViewPage = /\/(?:board|mgallery|mini|person)\/[^/]+\/\d+$/.test(path) ||
    /[?&](?:no|board_no)=\d+/.test(location.search);
  const isList = !isViewPage && (
    isMobile
      ? /^\/(?:board|mgallery|mini|person)(?:\/board\/lists|\/[^/?#]+)?$/.test(path)
      : /^\/(?:board|mgallery|mini|person)\/board\/lists$/.test(path)
  );

  if (!isList) return;

  // 페이지를 확장(더보기)하면 주소가 ?page=N 으로 바뀌어 있어, 수동 새로고침을 하면 그 페이지로 고정돼 열렸다.
  // 같은 방식으로 말머리 선택(headid)도 걷어 새로고침하면 말머리 '전체'로 열린다.
  // 새로고침(reload)으로 열린 목록이 2페이지 이상이면 page 를 뺀 주소(1페이지)로 바꿔 다시 연다.
  // 링크·페이지 번호로 연 경우(navigate)와 뒤로가기(back_forward)는 건드리지 않는다.
  const redirectedToFirstPage = (function () {
    try {
      const nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
      const isReload = nav ? nav.type === 'reload' : (performance.navigation && performance.navigation.type === 1);
      if (!isReload) return false;
      const u = new URL(location.href);
      const before = u.toString();
      u.searchParams.delete('page');
      // 새로고침하면 말머리 탭은 '전체'로: 고른 말머리(headid·search_head)를 주소에서 뺀다 (개념글·공지 탭, 검색어는 그대로)
      u.searchParams.delete('headid');
      u.searchParams.delete('search_head');
      if (u.toString() === before) return false;
      location.replace(u.toString());
      return true;
    } catch (_) { return false; }
  })();
  if (redirectedToFirstPage) return;

  let fabExtra = null;   // 확장으로 붙은 첫 목록(2페이지 시작). 글작성 ↔ 맨 위로 버튼 전환의 기준

  const root = document.documentElement;

  let on = true;
  try { on = localStorage.getItem(KEY) !== '0'; } catch (_) {}

  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('깔끔 스타일 ON/OFF', () => {
      try { localStorage.setItem(KEY, on ? '0' : '1'); } catch (_) {}
      location.reload();
    });
  }

  if (!on) return;

  // 사이트 스타일시트가 받아지지 못하면(네트워크 끊김·요청 제한 등) 화면이 브라우저 기본 모양(링크 밑줄·불릿·들여쓰기)으로 남는다.
  // 실패했거나 로드 뒤에도 적용되지 않은 <link rel=stylesheet> 를 몇 번 다시 받아 붙인다.
  {
    const tries = new Map();
    const retry = (l) => {
      try {
        const href = l.href;
        if (!href) return;
        const n = (tries.get(href) || 0) + 1;
        if (n > 3) return;
        tries.set(href, n);
        setTimeout(() => {
          try {
            const nl = document.createElement('link');
            nl.rel = 'stylesheet';
            nl.href = href;
            if (l.crossOrigin) nl.crossOrigin = l.crossOrigin;
            if (l.media && l.media !== 'all') nl.media = l.media;
            nl.addEventListener('load', () => { try { l.remove(); } catch (_) {} }, { once: true });
            l.insertAdjacentElement('afterend', nl);
          } catch (_) {}
        }, 400 * n);
      } catch (_) {}
    };
    const isCss = (el) => el && el.tagName === 'LINK' && /stylesheet/i.test(el.rel || '');
    document.addEventListener('error', (e) => { if (isCss(e.target)) retry(e.target); }, true);
    window.addEventListener('load', () => {
      setTimeout(() => {
        for (const l of document.querySelectorAll('link[rel~="stylesheet"][href]')) {
          if (!l.sheet && !l.disabled && l.media !== 'print') retry(l);
        }
      }, 1200);
    }, { once: true });
  }

  // 상단 개념글 줄은 숨기는 줄인데, 사이트가 페이지를 연 뒤 서버에서 그 내용을 받아 채운다.
  // 사이트 스크립트가 부르기 전에(DOMContentLoaded 에서 jQuery ready 보다 먼저) 그 함수를 빈 함수로 바꿔 요청 자체를 없앤다.
  // 페이지 쪽 컨텍스트에서 실행해야 하므로 <script> 로 넣는다. 줄 자체는 위 CSS 가 숨긴다.
  const SKIP_PAGE_FETCH = ['recommend_content'];
  const skipPageFetch = () => {
    try {
      const sc = document.createElement('script');
      sc.textContent = '(function(n){for(var i=0;i<n.length;i++){try{if(typeof window[n[i]]==="function")window[n[i]]=function(){};}catch(e){}}})(' + JSON.stringify(SKIP_PAGE_FETCH) + ');';
      (document.head || root).appendChild(sc);
      sc.remove();
    } catch (_) {}
  };
  if (isMobile && HIDE_JUNK_BLOCKS) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', skipPageFetch, { once: true });
    else skipPageFetch();
  }

  let mode = THEME;
  if (mode === 'auto') {
    try { mode = localStorage.getItem(MODE_KEY); } catch (_) { mode = null; }
    if (mode !== 'dark' && mode !== 'light') {
      mode = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
  }

  // ── 스타일 ──
  const css = `
html.dcc {
  --dcc-bot:calc(16px + env(safe-area-inset-bottom));
  --dcc-h:40px;
  --dcc-pad:3px;                                              /* 플로팅 바 안쪽 여백: 상하좌우 동일 */
  --dcc-in:calc(var(--dcc-h) - 2px - var(--dcc-pad) * 2);     /* 바 테두리(1px×2)와 여백을 뺀 버튼·물방울 높이 */
}

html.dcc[data-dcc-theme="dark"] {
  --bg:#141417; --hdr:#1a1a1d; --card:#202024; --box:#222226;   /* 목록 안쪽 배경 #18181b → #202024 (조금 밝게) · 바깥 배경 #0f0f11 → #141417 (라이트 #e9e9ee → #eeeef2) */
  --line:rgba(255,255,255,.07); --press:rgba(255,255,255,.05);
  --tx:#ececf0; --tx2:#8e8e98; --acc:#4a5fc2; --acc-tx:#b8c5f8;
  --acc-bg:rgba(130,150,235,.22);
  --drop-bg:radial-gradient(circle at 35% 25%,rgba(175,192,255,.46),rgba(115,138,235,.24) 70%);
  --drop-border:rgba(185,200,255,.34);
  --drop-glow:0 2px 10px rgba(95,120,230,.30),inset 0 1px 1px rgba(255,255,255,.30);
  --pill-all:rgba(255,255,255,.08); --pill-all-bd:rgba(255,255,255,.12);   /* 전체 탭: 흰색 대신 투명에 가깝게 */
  --pill-rec:rgba(28,48,130,.26); --pill-rec-bd:rgba(110,140,225,.26);       /* 개념글 탭: 더 투명한 남색 */
  --glass-bg:rgba(24,24,28,.18); --glass-border:rgba(255,255,255,.08);
  --glass-shadow:0 2px 10px rgba(0,0,0,.14);
  /* 비눗방울 물방울 색: 가운데는 거의 투명 → 가장자리로 갈수록 청록, 테두리는 밝은 빛. 개념글 탭은 푸른 보라 쪽 */
  --bub-c0:rgba(255,255,255,.035); --bub-c1:rgba(130,225,250,.06); --bub-c2:rgba(90,200,232,.17); --bub-c3:rgba(205,248,255,.40);
  --bub-rim:rgba(236,248,255,.30); --bub-glow:rgba(90,220,250,.26); --bub-hi:.8;
  --hatch:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='52' height='52' viewBox='0 0 52 52'%3E%3Cg fill='none' stroke='white' stroke-opacity='.07' stroke-width='1.4' stroke-linecap='round'%3E%3Cpath d='M5 18L13 10M28.5 13L36.5 5M40 31L48 23M15.5 41.5L23.5 33.5M31 49.5L38 42.5'/%3E%3C/g%3E%3C/svg%3E");   /* 목록 안쪽(카드) 배경 빗금 타일 — 글자가 얹히는 자리라 옅게 · 빗금을 살짝(약 1.3배) 길게 */
  color-scheme:dark;
}

html.dcc[data-dcc-theme="light"] {
  --bg:#eeeef2; --hdr:#2b2c31; --card:#fff; --box:#dcdce3;   /* 라이트: 배경을 살짝 어둡게 해 흰 카드와 구분 */
  --line:rgba(0,0,0,.13); --press:rgba(0,0,0,.07);
  --tx:#111114; --tx2:#4f4f59; --acc:#3f55b8; --acc-tx:#2a3d9c;
  --acc-bg:rgba(63,85,184,.16);
  --drop-bg:radial-gradient(circle at 35% 25%,rgba(255,255,255,.88),rgba(92,118,225,.26) 75%);
  --drop-border:rgba(255,255,255,.78);
  --drop-glow:0 2px 10px rgba(63,85,184,.22),inset 0 1px 1px rgba(255,255,255,.92);
  --pill-all:rgba(60,70,95,.07); --pill-all-bd:rgba(0,0,0,.06);
  --pill-rec:rgba(28,52,150,.15); --pill-rec-bd:rgba(28,52,150,.20);
  --glass-bg:rgba(250,250,252,.22); --glass-border:rgba(0,0,0,.06);
  --glass-shadow:0 2px 10px rgba(20,20,30,.08);
  --bub-c0:rgba(255,255,255,.10); --bub-c1:rgba(50,170,210,.06); --bub-c2:rgba(30,145,200,.15); --bub-c3:rgba(255,255,255,.75);
  --bub-rim:rgba(18,64,100,.30); --bub-glow:rgba(40,185,230,.24); --bub-hi:.9;
  --hatch:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='52' height='52' viewBox='0 0 52 52'%3E%3Cg fill='none' stroke='black' stroke-opacity='.08' stroke-width='1.4' stroke-linecap='round'%3E%3Cpath d='M5 18L13 10M28.5 13L36.5 5M40 31L48 23M15.5 41.5L23.5 33.5M31 49.5L38 42.5'/%3E%3C/g%3E%3C/svg%3E");
  color-scheme:light;
}

html.dcc, html.dcc body { background:var(--bg)!important; -webkit-tap-highlight-color:transparent; overflow-x:clip; }
html.dcc body { color:var(--tx); font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans KR","Apple SD Gothic Neo",sans-serif!important; }
html.dcc.dcc-floating-active body { padding-bottom:calc(70px + env(safe-area-inset-bottom))!important; }

html.dcc [data-dcc~="t"] { background-color:transparent!important; }
html.dcc [data-dcc~="h"] { background-color:var(--hdr)!important; }
html.dcc [data-dcc~="p"] { background-color:var(--bg)!important; }
html.dcc [data-dcc~="s"] { background-color:var(--box)!important; }
html.dcc [data-dcc~="a"] { background-color:var(--acc)!important; color:#fff!important; }
html.dcc [data-dcc~="r"] { border-radius:10px!important; }
html.dcc [data-dcc~="lt"] { border-top-color:var(--line)!important; }
html.dcc [data-dcc~="lr"] { border-right-color:transparent!important; }
html.dcc [data-dcc~="lb"] { border-bottom-color:var(--line)!important; }
html.dcc [data-dcc~="ll"] { border-left-color:var(--line)!important; }
html.dcc [data-dcc~="at"] { border-top-color:var(--acc-tx)!important; }
html.dcc [data-dcc~="ar"] { border-right-color:transparent!important; }
html.dcc [data-dcc~="ab"] { border-bottom-color:transparent!important; }
html.dcc [data-dcc~="al"] { border-left-color:var(--acc-tx)!important; }

html.dcc [data-dcc-hide], html.dcc [data-dcc-top-hide] { display:none!important; }
/* 전환으로 접힌 확장 목록: 사이트가 쓰는 요소라 지우지 않고 숨긴다 */
html.dcc .onemore[data-dcc-busy] { opacity:.5; }
html.dcc ul.gall-detail-lst[data-dcc-collapsed], html.dcc table.gall_list tbody[data-dcc-collapsed], html.dcc [data-dcc-collapsed] { display:none!important; }
html.dcc [data-dcc-toast-dismissed] { display:none!important; }
html.dcc[data-dcc-notice]:has(#notice_list) ul.gall-detail-lst { display:none!important; }
html.dcc [data-dcc-alarm-hide] { opacity:0!important; pointer-events:none!important; }
/* 알림 목록을 몰래 열어 읽는 동안에는 보이지 않게 한다 */
html[data-dcc-alarm-silent] #alarm_bundle_ly, html[data-dcc-alarm-silent] #alarm_bundle_dim { opacity:0!important; pointer-events:none!important; transition:none!important; animation:none!important; }

/* 공지/설문/뉴스/상단 개념글 줄 렌더링 전 즉시 차단 */
${HIDE_JUNK_ROWS ? `
html.dcc:not([data-dcc-notice]) ul.gall-detail-lst>li[data-type="notice"],
html.dcc:not([data-dcc-notice]) ul.gall-detail-lst>li[data-type="survey"],
html.dcc:not([data-dcc-notice]) ul.gall-detail-lst>li[data-type="news"],
html.dcc:not([data-dcc-notice]) ul.gall-detail-lst>li[class*="notice"],
html.dcc:not([data-dcc-notice]) ul.gall-detail-lst>li[class*="survey"],
html.dcc:not([data-dcc-notice]) ul.gall-detail-lst>li[class*="news"],
html.dcc:not([data-dcc-notice]) ul.gall-detail-lst>li:has([class*="notice"],[class*="survey"],[class*="news"]),
html.dcc:not([data-dcc-notice]) table.gall_list tbody tr[data-type="notice"],
html.dcc:not([data-dcc-notice]) table.gall_list tbody tr[data-type="survey"],
html.dcc:not([data-dcc-notice]) table.gall_list tbody tr[data-type="news"],
html.dcc:not([data-dcc-notice]) table.gall_list tbody tr[class*="notice"],
html.dcc:not([data-dcc-notice]) table.gall_list tbody tr[class*="survey"],
html.dcc:not([data-dcc-notice]) table.gall_list tbody tr[class*="news"] {
  display:none!important;
}
` : ''}
${HIDE_JUNK_BLOCKS ? `
html.dcc [class*="survey"]:not(#dcc-floating-nav):not(#dcc-floating-nav *):not(ul.gall-detail-lst):not(ul.gall-detail-lst *):not(#dc-preview-overlay *):not(#dc-preview-lightbox *):not(:has(ul.gall-detail-lst,table.gall_list)),
html.dcc [class*="poll"]:not(#dcc-floating-nav):not(#dcc-floating-nav *):not(ul.gall-detail-lst):not(ul.gall-detail-lst *):not(#dc-preview-overlay *):not(#dc-preview-lightbox *):not(:has(ul.gall-detail-lst,table.gall_list)),
html.dcc:not([data-dcc-notice]) [class*="notice"]:not(#dcc-floating-nav):not(#dcc-floating-nav *):not(ul.gall-detail-lst):not(ul.gall-detail-lst *):not(#dc-preview-overlay *):not(#dc-preview-lightbox *):not(:has(ul.gall-detail-lst,table.gall_list)),
html.dcc [id*="survey"]:not(#dcc-floating-nav):not(#dcc-floating-nav *):not(ul.gall-detail-lst):not(ul.gall-detail-lst *):not(#dc-preview-overlay *):not(#dc-preview-lightbox *):not(:has(ul.gall-detail-lst,table.gall_list)),
html.dcc:not([data-dcc-notice]) [id*="notice"]:not(#dcc-floating-nav):not(#dcc-floating-nav *):not(ul.gall-detail-lst):not(ul.gall-detail-lst *):not(#dc-preview-overlay *):not(#dc-preview-lightbox *):not(:has(ul.gall-detail-lst,table.gall_list)),
html.dcc .concept-top,
html.dcc .concept_top,
html.dcc .gall-concept-top,
html.dcc .recom-top,
html.dcc #recom_box1,
html.dcc #recom_box2,
html.dcc [class*="concept_top"],
html.dcc [class*="concept-top"] {
  display:none!important;
}
` : ''}

${MASK_TOP ? `
/* 첫 처리(data-dcc-ready)가 끝날 때까지 헤더 아래 페이지 전체를 투명하게 둔다. 자리는 그대로라 JS 측정에 영향이 없다. */
html.dcc:not([data-dcc-ready]) body > :not(header):not(script):not(style):not(link):not(noscript) { opacity:0!important; }
/* 헤더는 원본이 파란색이라, 스크립트가 색을 바꾸기 전에 보이면 파란색이 번쩍인다. 색을 바꾼 뒤(data-dcc-hdr)에 보인다. */
html.dcc:not([data-dcc-ready]):not([data-dcc-hdr]) header.header { opacity:0!important; }
` : ''}

/* 목록 영역 좌우 바깥 여백 12px → 6px (--dcc-list-gap 한 곳에서 조절, 옆 칸 카드도 같이 따라감) */
/* 글 목록은 사이트 원문 모양 그대로 두고 둥근 모서리만 준다 (줄·제목·글쓴이 줄·댓글 수의 모양은 건드리지 않는다) */
html.dcc ul.gall-detail-lst { margin:2px var(--dcc-list-gap,6px) 8px!important; border-radius:18px!important; overflow:hidden!important; }
html.dcc ul.gall-detail-lst>li { touch-action:pan-y; }
/* 목록 안쪽 배경 + 빗금 복구. 줄·링크의 배경만 비워 빗금이 비치게 하고, 모양(여백·글자 크기·위치)은 원문 그대로 둔다 */
html.dcc ul.gall-detail-lst {
  background:var(--card)!important;
  background-image:var(--hatch)!important; background-size:52px 52px!important; background-repeat:repeat!important; background-attachment:fixed!important;   /* 빗금은 화면에 고정(스크롤해도 안 움직임) */
}
html.dcc ul.gall-detail-lst>li, html.dcc ul.gall-detail-lst .gall-detail-lnktb, html.dcc ul.gall-detail-lst .lt { background:transparent!important; }
/* 어두운 배경에서 원문의 어두운 글자가 안 보이므로, 다크 모드에서만 글자 색을 밝게 한다(읽은 글은 흐리게) */
html.dcc[data-dcc-theme="dark"] ul.gall-detail-lst .subjectin { color:var(--tx)!important; }
html.dcc[data-dcc-theme="dark"] ul.gall-detail-lst .ginfo, html.dcc[data-dcc-theme="dark"] ul.gall-detail-lst .ginfo li { color:var(--tx2)!important; }
/* 새 글 강조 재작성. → 줄의 크기·여백은 그대로 두고, 줄 안쪽을 ::after 한 장이 같은 둥근 모서리로 테두리+옅은 배경까지 한 번에 감싼다. 위·아래 구분선은 색만 투명하게(높이는 유지해서 줄이 1px 밀리지 않게). 눌림·글자·댓글 수 위치는 건드리지 않는다(pointer-events:none). */
html.dcc ul.gall-detail-lst>li[data-dcc-new] { position:relative; border-bottom-color:transparent!important; }
html.dcc ul.gall-detail-lst>li:has(+li[data-dcc-new]) { border-bottom-color:transparent!important; }
html.dcc ul.gall-detail-lst>li[data-dcc-new]::after {
  content:""; position:absolute; inset:2px 6px; box-sizing:border-box; z-index:1; pointer-events:none;
  border:1.5px solid rgba(255,77,79,.55); border-radius:12px; background:rgba(255,77,79,.05);
}

/* 좌우 스와이프: 브라우저 네이티브 scroll-snap. 가운데 칸은 진짜 목록, 양옆 칸은 갤러리 이름 + 스켈레톤만 있는 빈 자리 */
html.dcc #dcc-snap {
  display:flex; width:100%; box-sizing:border-box; overflow-x:auto; overflow-y:hidden;
  scroll-snap-type:x mandatory; overscroll-behavior-x:contain; -webkit-overflow-scrolling:touch;
  scrollbar-width:none; scroll-behavior:auto;
}
html.dcc #dcc-snap::-webkit-scrollbar { display:none; }
html.dcc #dcc-snap.dcc-busy { overflow-x:hidden; }
/* 스와이프 중 이웃 갤러리의 제목·말머리 복사본 */
html.dcc .dcc-ghost { pointer-events:none!important; user-select:none; -webkit-user-select:none; will-change:transform; }
html.dcc #dcc-snap>.dcc-sp { flex:0 0 100%; min-width:0; box-sizing:border-box; scroll-snap-align:center; scroll-snap-stop:always; }
html.dcc #dcc-snap>.dcc-ph { padding:2px var(--dcc-list-gap,6px) 8px; pointer-events:none; user-select:none; -webkit-user-select:none; }
html.dcc #dcc-snap .dcc-ph-card { height:100%; box-sizing:border-box; border-radius:18px; overflow:hidden; background:var(--card)!important; background-image:var(--hatch)!important; background-size:52px 52px!important; background-attachment:fixed!important; }   /* 목록과 같은 타일·고정 · 옆 칸도 진짜 글목록과 같은 카드 배경(투명이면 밀 때 빈 화면처럼 보였다) */
html.dcc[data-dcc-theme="light"] #dcc-snap .dcc-ph-card { box-shadow:none; outline:1px solid rgba(0,0,0,.09); outline-offset:-1px; }   /* 블러 번지는 그림자 대신 윤곽선(라이트 전용 래스터 비용 제거) */
html.dcc #dcc-snap .dcc-ph-name { padding:16px 16px 10px; font-size:15px; font-weight:700; opacity:.88; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
html.dcc #dcc-snap .dcc-ph-row { height:58px; padding:12px 16px; box-sizing:border-box; border-top:1px solid var(--line); }
html.dcc #dcc-snap .dcc-ph-row i { display:block; height:11px; border-radius:6px; background:var(--press); margin-bottom:9px; animation:dcc-ph-pulse 1.3s ease-in-out infinite; }
html.dcc #dcc-snap .dcc-ph-row i+i { width:42%; height:9px; margin-bottom:0; }
html.dcc #dcc-snap .dcc-ph-row:nth-child(3n) i:first-child { width:78%; }
@keyframes dcc-ph-pulse { 0%,100% { opacity:.55; } 50% { opacity:1; } }
html.dcc #dcc-snap ul.gall-detail-lst>li { touch-action:pan-x pan-y; }
/* 목록 위쪽 메뉴 영역: 테두리 프레임 제거 */
html.dcc [data-dcc-top], html.dcc [data-dcc-top] * {
  background:transparent!important; background-image:none!important;
  border:0 none!important; border-radius:0!important;
  box-shadow:none!important; text-shadow:none!important; outline:none!important;
}
html.dcc [data-dcc-top] {
  box-sizing:border-box!important; width:auto!important; max-width:none!important;
  margin:4px 12px 0!important; padding:2px 4px!important; color:var(--tx)!important;
}
html.dcc [data-dcc-top] * { color:var(--tx)!important; }
html.dcc [data-dcc-top] *::before, html.dcc [data-dcc-top] *::after { content:none!important; display:none!important; }
html.dcc [data-dcc-top] :is(small,em,time,[class*="cnt"],[class*="count"],[class*="date"]) { color:var(--tx2)!important; }
html.dcc [data-dcc-top] :is(h1,h2,h3,.tit) { font-weight:700!important; letter-spacing:-.02em; }
html.dcc [data-dcc-top] [data-dcc~="a"][data-dcc~="a"] { color:var(--acc-tx)!important; }

/* 광고 */
html.dcc .dcad, html.dcc [id^="div-gpt-ad"], html.dcc ins.adsbygoogle { display:none!important; }

/* 플로팅 바 */
html.dcc #dcc-floating-nav {
  position:fixed!important; z-index:2147483000!important; left:50%!important;
  right:auto!important; top:auto!important; bottom:var(--dcc-bot)!important;
  transform:translateX(-50%)!important; display:inline-flex!important;
  flex-direction:row!important; flex-wrap:nowrap!important; align-items:center!important;
  justify-content:center!important; gap:2px!important; width:auto!important;
  max-width:calc(100vw - 192px)!important; height:var(--dcc-h)!important;
  min-height:var(--dcc-h)!important; box-sizing:border-box!important;
  padding:var(--dcc-pad)!important; margin:0!important; border:1px solid var(--glass-border)!important;
  border-radius:999px!important; background:var(--glass-bg)!important; background-image:none!important;
  -webkit-backdrop-filter:blur(4px) saturate(1.15)!important; backdrop-filter:blur(4px) saturate(1.15)!important;
  box-shadow:var(--glass-shadow)!important; overflow:visible!important; isolation:isolate!important;   /* 물방울은 잘리지 않게 visible 유지 — 유리는 clipFit(clip-path)이 안쪽 테두리까지만 자른다 */
}
/* 물방울: SVG 로 그린다(늘어나며 허리가 잘록해지는 모양 + 윤기). 모양은 JS(dropRender), 색은 data-tone 으로 서서히 전환. 질감은 맑은 물 한 방울(거의 투명한 몸 + 윗면 어두운 테두리 + 아랫면 집광 + 그림자 + 창문 반사) */
html.dcc #dcc-floating-nav .dcc-nav-droplet {
  position:absolute!important; z-index:0!important; left:0!important; top:0!important;
  display:block!important; width:100%!important; height:100%!important; margin:0!important; padding:0!important;
  overflow:visible!important; pointer-events:none!important; opacity:0; transition:opacity .2s ease;
}
html.dcc #dcc-floating-nav .dcc-nav-droplet[data-ready="1"] { opacity:1; }
html.dcc #dcc-floating-nav .dcc-drop-body {
  fill:#eaf7ff; fill-opacity:.03; stroke:var(--bub-rim); stroke-width:.6; filter:url(#dcc-bub-fx-dk);   /* 맑은 물 한 방울: 몸은 거의 투명(필터가 몸 모양을 알아보는 데 최소 알파 .03×40≥1만 남김), 질감은 필터(어두운 윗테두리·아랫면 집광·그림자)와 반사점 2개 */
  transition:stroke .34s ease;
}
html.dcc[data-dcc-theme="light"] #dcc-floating-nav .dcc-drop-body { filter:url(#dcc-bub-fx-lt); }
html.dcc #dcc-floating-nav .dcc-drop-glint { display:block; fill:url(#dcc-water-hi); fill-opacity:.92; }   /* 윗면 창문 반사: 또렷한 흰 점 */
html.dcc #dcc-floating-nav .dcc-drop-glint2 { display:block; fill:url(#dcc-water-hi); fill-opacity:.5; }   /* 아랫면 반대쪽 보조 반사 */
html.dcc[data-dcc-theme="light"] #dcc-floating-nav .dcc-drop-glint { fill-opacity:1; }
html.dcc[data-dcc-theme="light"] #dcc-floating-nav .dcc-drop-glint2 { fill-opacity:.7; }
/* 개념글 탭: 청록 → 푸른 보라 (색만 서서히 바뀐다) */
html.dcc #dcc-floating-nav[data-tone="rec"] {
  --bub-c0:rgba(255,255,255,.035); --bub-c1:rgba(130,150,255,.07); --bub-c2:rgba(105,125,250,.19); --bub-c3:rgba(210,218,255,.42);
  --bub-rim:rgba(226,232,255,.32); --bub-glow:rgba(120,140,255,.28);
}
html.dcc[data-dcc-theme="light"] #dcc-floating-nav[data-tone="rec"] {
  --bub-c0:rgba(255,255,255,.10); --bub-c1:rgba(70,100,230,.06); --bub-c2:rgba(50,80,215,.15); --bub-c3:rgba(255,255,255,.75);
  --bub-rim:rgba(30,50,150,.30); --bub-glow:rgba(70,100,235,.24);
}

html.dcc #dcc-floating-nav .dcc-nav-btn,
html.dcc #dcc-floating-nav .dcc-nav-select-wrap {
  position:relative!important; z-index:1!important; display:inline-flex!important;
  align-items:center!important; justify-content:center!important; flex:0 0 auto!important;
  height:var(--dcc-in)!important; min-height:var(--dcc-in)!important;
  box-sizing:border-box!important; margin:0!important; border:0!important; border-radius:999px!important;
  background:transparent!important; color:var(--tx)!important; font-family:inherit!important;
  font-size:12px!important; font-weight:600!important; line-height:1!important;
  letter-spacing:-.02em!important; white-space:nowrap!important;
  text-shadow:0 1px 2px rgba(0,0,0,.45)!important;
  -webkit-tap-highlight-color:transparent!important; touch-action:manipulation!important;
}
html.dcc[data-dcc-theme="light"] #dcc-floating-nav .dcc-nav-btn,
html.dcc[data-dcc-theme="light"] #dcc-floating-nav .dcc-nav-select-wrap {
  text-shadow:0 1px 2px rgba(255,255,255,.65)!important;
}
html.dcc #dcc-floating-nav .dcc-nav-btn {
  padding:0 9px!important; cursor:pointer!important; opacity:.84!important;
  transition:transform .24s cubic-bezier(0.22, 1.38, 0.36, 1), color .34s ease, opacity .2s ease!important;
}
html.dcc #dcc-floating-nav .dcc-nav-btn:active { transform:scale(.94)!important; }
html.dcc #dcc-floating-nav .dcc-nav-btn[data-active="1"] { font-weight:700!important; opacity:1!important; }
html.dcc #dcc-floating-nav .dcc-nav-btn[data-under="1"][data-nav-label] { color:var(--tx)!important; opacity:1!important; }
html.dcc #dcc-floating-nav[data-tone="rec"] .dcc-nav-btn[data-under="1"][data-nav-label] { color:var(--acc-tx)!important; }

html.dcc #dcc-floating-nav .dcc-nav-alarm-btn { width:28px!important; padding:0!important; opacity:.42!important; }
html.dcc #dcc-floating-nav .dcc-nav-alarm-btn[data-has-alarm="1"] { opacity:1!important; }
html.dcc #dcc-floating-nav .dcc-nav-alarm-btn svg { width:13px!important; height:13px!important; stroke:currentColor!important; fill:none!important; }
html.dcc #dcc-floating-nav .dcc-alarm-dot {
  display:none!important; position:absolute!important; top:5px!important; right:5px!important;
  width:6px!important; height:6px!important; border-radius:999px!important; background:#ff4d4f!important;
  box-shadow:0 0 0 1.5px rgba(20,20,24,.55)!important; pointer-events:none!important;
}
html.dcc #dcc-floating-nav .dcc-nav-alarm-btn[data-has-alarm="1"] .dcc-alarm-dot { display:block!important; }

/* 알림 창: 플로팅 바와 같은 유리 질감·알약 모양·물방울 강조 */
html.dcc #dcc-alarm-popover {
  --pop-ts:0 1px 2px rgba(0,0,0,.45);
  display:none; position:fixed!important; z-index:2147483001!important; left:50%!important;
  bottom:calc(var(--dcc-bot) + var(--dcc-h) + 8px)!important; transform:translateX(-50%)!important;
  width:min(360px,calc(100vw - 24px))!important; max-height:min(440px,62vh)!important;
  box-sizing:border-box!important; padding:0!important; border:1px solid var(--glass-border)!important;
  border-radius:24px!important; background:var(--glass-bg)!important; background-image:none!important; color:var(--tx)!important;
  box-shadow:var(--glass-shadow)!important; overflow:hidden!important;
  -webkit-backdrop-filter:blur(4px) saturate(1.15)!important; backdrop-filter:blur(4px) saturate(1.15)!important;
  font-family:inherit; text-shadow:var(--pop-ts);
}
html.dcc[data-dcc-theme="light"] #dcc-alarm-popover { --pop-ts:0 1px 2px rgba(255,255,255,.65); }
html.dcc #dcc-alarm-popover[data-open="1"] { display:flex!important; flex-direction:column; animation:dcc-alarm-in .18s ease-out; }
@keyframes dcc-alarm-in { from { opacity:0; } to { opacity:1; } }
html.dcc #dcc-alarm-popover .dcc-alarm-head {
  flex:none; display:flex; align-items:center; gap:6px; padding:10px 10px 8px 16px;
  border-bottom:1px solid var(--line); font-size:13px; font-weight:700; letter-spacing:-.02em;
}
html.dcc #dcc-alarm-popover .dcc-alarm-count {
  min-width:18px; padding:1px 7px; border-radius:999px; background:transparent; border:0; color:var(--acc-tx);
  font-size:11px; font-weight:700; line-height:1.5; text-align:center; text-shadow:none;
}
html.dcc #dcc-alarm-popover .dcc-alarm-count:empty { display:none; }
html.dcc #dcc-alarm-popover .dcc-alarm-spacer { flex:1 1 auto; }
html.dcc #dcc-alarm-popover .dcc-alarm-head button {
  flex:none; height:26px; border:0; background:transparent; color:var(--tx); opacity:.84; font-size:12px; font-weight:600;
  line-height:1; letter-spacing:-.02em; font-family:inherit; text-shadow:var(--pop-ts);
  cursor:pointer; padding:0 10px; border-radius:999px; -webkit-tap-highlight-color:transparent; touch-action:manipulation;
  transition:transform .24s cubic-bezier(0.22, 1.38, 0.36, 1), background .2s ease, opacity .2s ease;
}
html.dcc #dcc-alarm-popover .dcc-alarm-head button:active { background:var(--press); transform:scale(.94); }
html.dcc #dcc-alarm-popover .dcc-alarm-head .dcc-alarm-clear[disabled] { opacity:.35; pointer-events:none; }
html.dcc #dcc-alarm-popover .dcc-alarm-list {
  flex:1 1 auto; min-height:0; overflow-y:auto; overscroll-behavior:contain; -webkit-overflow-scrolling:touch;
  display:flex; flex-direction:column; gap:4px; padding:6px 8px 8px;
}
html.dcc #dcc-alarm-popover .dcc-alarm-item {
  position:relative; display:flex; align-items:flex-start; gap:10px; flex:none; padding:10px 14px 10px 20px;   /* 왼쪽 여백 14→20px: 초록 점과 종류 태그 사이 간격 확보(읽은 알림도 같은 여백이라 줄이 어긋나지 않음) */
  border:1px solid transparent; border-radius:18px; background:transparent; color:var(--tx)!important; text-decoration:none!important;
  -webkit-tap-highlight-color:transparent; touch-action:manipulation;
  transition:transform .24s cubic-bezier(0.22, 1.38, 0.36, 1), background .2s ease;
}
html.dcc #dcc-alarm-popover a.dcc-alarm-item:active { background:var(--press); transform:scale(.98); }
/* 안 읽은 알림·개수 배지: 플로팅 바 물방울과 같은 SVG(dcc-drop-body / dcc-drop-glint + 같은 dropFx 필터·윤기 그라디언트)를 그대로 깐다 */
html.dcc #dcc-alarm-popover .dcc-glass-svg {
  position:absolute!important; z-index:-1!important; left:0!important; top:0!important; width:100%!important; height:100%!important;
  margin:0!important; padding:0!important; overflow:visible!important; pointer-events:none!important; display:block!important;
}
html.dcc #dcc-alarm-popover .dcc-glass-svg .dcc-drop-body {
  fill:var(--pill-rec); stroke:var(--pill-rec-bd); stroke-width:.5; filter:url(#dcc-drop-fx-dk);
}
html.dcc[data-dcc-theme="light"] #dcc-alarm-popover .dcc-glass-svg .dcc-drop-body { filter:url(#dcc-drop-fx-lt); }
html.dcc #dcc-alarm-popover .dcc-glass-svg .dcc-drop-glint { fill:url(#dcc-drop-glint-grad); fill-opacity:.1; }
html.dcc[data-dcc-theme="light"] #dcc-alarm-popover .dcc-glass-svg .dcc-drop-glint { fill-opacity:.25; }
html.dcc #dcc-alarm-popover .dcc-alarm-count { position:relative; isolation:isolate; }
html.dcc #dcc-alarm-popover .dcc-alarm-list { padding:10px 12px 12px; }
html.dcc #dcc-alarm-popover .dcc-alarm-item[data-new="1"]::before {
  /* 안 읽은 알림 표시: 테두리 대신 ON/OFF 버튼의 초록 점(8px, #34c759, 같은 빛번짐)을 그대로 쓴다. 세로 위치는 종류 태그(.dcc-alarm-badge)의 가운데: 위 여백 10px + 태그 margin-top 1px + 태그 높이(10.5px*1.45 + 위아래 padding 4px)/2 - 점 반지름 4px */
  content:""; position:absolute; top:calc(10px + 1px + (10.5px * 1.45 + 4px) / 2 - 4px); left:5px; width:8px; height:8px; border-radius:50%;
  background:#34c759; box-shadow:0 0 6px #34c759, 0 0 2px rgba(0,0,0,.9); pointer-events:none;
}
html.dcc #dcc-alarm-popover .dcc-alarm-item { overflow:hidden; max-height:400px; }
html.dcc #dcc-alarm-popover .dcc-alarm-item[data-removing="1"] {
  opacity:0; transform:translateX(24px); max-height:0; padding-top:0; padding-bottom:0; margin-top:-4px; border-width:0; pointer-events:none;
  transition:opacity .16s ease, transform .18s ease, max-height .2s ease .02s, padding .2s ease .02s, margin .2s ease .02s;
}
html.dcc #dcc-alarm-popover .dcc-alarm-del {
  flex:none; align-self:center; width:28px; height:28px; margin:-4px -8px -4px 0; padding:0; border:0; border-radius:999px;
  background:transparent; color:var(--tx2); font-family:inherit; font-size:16px; line-height:1; opacity:.7; cursor:pointer;
  display:inline-flex; align-items:center; justify-content:center; text-shadow:none;
  -webkit-tap-highlight-color:transparent; touch-action:manipulation;
  transition:transform .24s cubic-bezier(0.22, 1.38, 0.36, 1), background .2s ease, opacity .2s ease;
}
html.dcc #dcc-alarm-popover .dcc-alarm-del:active { background:var(--press); transform:scale(.88); opacity:1; }
html.dcc #dcc-alarm-popover .dcc-alarm-badge {
  flex:none; margin-top:1px; padding:2px 8px; border-radius:999px; background:var(--press); color:var(--tx2);
  font-size:10.5px; font-weight:700; line-height:1.45; letter-spacing:-.01em; text-shadow:none;
}
html.dcc #dcc-alarm-popover .dcc-alarm-item[data-kind="comment"] .dcc-alarm-badge,
html.dcc #dcc-alarm-popover .dcc-alarm-item[data-kind="reply"] .dcc-alarm-badge { background:var(--acc-bg); color:var(--acc-tx); }
html.dcc #dcc-alarm-popover .dcc-alarm-main { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:3px; }
html.dcc #dcc-alarm-popover .dcc-alarm-text {
  font-size:12.5px; line-height:1.45; font-weight:600; letter-spacing:-.02em; overflow:hidden; word-break:keep-all; overflow-wrap:anywhere;
  display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2;
}
html.dcc #dcc-alarm-popover .dcc-alarm-con { display:block; align-self:flex-start; width:auto; height:auto; max-width:96px; max-height:96px; object-fit:contain; margin:2px 0; }
html.dcc #dcc-alarm-popover .dcc-alarm-meta { font-size:11px; line-height:1.3; color:var(--tx2); }
html.dcc #dcc-alarm-popover .dcc-alarm-chev { flex:none; align-self:center; color:var(--tx2); font-size:16px; line-height:1; opacity:.6; }
html.dcc #dcc-alarm-popover .dcc-alarm-empty { padding:28px 8px; text-align:center; font-size:12.5px; font-weight:600; color:var(--tx2); }

/* 목록 위 말머리(카테고리) 탭: 갤러리를 넘기면 내용이 통째로 교체된다 */
html.dcc [data-dcc-cate] { overflow-x:auto; -webkit-overflow-scrolling:touch; scrollbar-width:none; }
html.dcc [data-dcc-cate]::-webkit-scrollbar { display:none; }
html.dcc [data-dcc-cate-off] { display:none!important; }
html.dcc ul.gall-detail-lst > li { cursor:pointer; -webkit-tap-highlight-color:transparent; }

html.dcc #dcc-floating-nav .dcc-nav-select-wrap {
  padding:0 6px 0 8px!important; background:rgba(128,128,128,.05)!important;
}
html.dcc #dcc-floating-nav select.dcc-nav-select {
  appearance:none!important; -webkit-appearance:none!important; border:0!important;
  background:transparent!important; color:var(--tx)!important; font-family:inherit!important;
  font-size:12px!important; font-weight:600!important; line-height:var(--dcc-in)!important;
  height:var(--dcc-in)!important; padding:0 14px 0 2px!important;
  margin:0!important; cursor:pointer!important; outline:none!important;
}
html.dcc #dcc-floating-nav .dcc-nav-select-wrap::after {
  content:"▾"!important; position:absolute!important; right:6px!important; top:50%!important;
  transform:translateY(-52%)!important; font-size:10px!important; color:var(--tx2)!important; pointer-events:none!important;
}

/* 글작성 버튼 */
html.dcc #dcc-write-fab { overflow:hidden!important;
  position:fixed!important; z-index:2147483000!important; right:12px!important;
  left:auto!important; top:auto!important; bottom:var(--dcc-bot)!important;
  display:inline-flex!important; align-items:center!important; justify-content:center!important;
  gap:5px!important; width:auto!important; height:var(--dcc-h)!important; min-height:var(--dcc-h)!important;
  padding:0 11px!important; margin:0!important; box-sizing:border-box!important;
  border:1px solid var(--glass-border)!important; border-radius:999px!important;
  background:var(--glass-bg)!important; background-image:none!important;
  -webkit-backdrop-filter:blur(4px) saturate(1.15)!important; backdrop-filter:blur(4px) saturate(1.15)!important;
  box-shadow:var(--glass-shadow)!important; color:var(--tx)!important; font-family:inherit!important;
  font-size:12px!important; font-weight:600!important; line-height:1!important;
  letter-spacing:-.02em!important; white-space:nowrap!important;
  text-shadow:0 1px 2px rgba(0,0,0,.45)!important; text-decoration:none!important;
  cursor:pointer!important; -webkit-tap-highlight-color:transparent!important; touch-action:manipulation!important;
  transition:transform .22s cubic-bezier(0.22, 1.38, 0.36, 1), opacity .2s ease!important;
}
html.dcc[data-dcc-theme="light"] #dcc-write-fab { text-shadow:0 1px 2px rgba(255,255,255,.65)!important; }
html.dcc #dcc-write-fab:active { transform:scale(.94)!important; }
html.dcc #dcc-write-fab > svg { width:18px!important; height:18px!important; flex:0 0 auto!important; stroke:currentColor!important; fill:none!important; filter:drop-shadow(0 0 1px rgba(0,0,0,.9)) drop-shadow(0 1px 2px rgba(0,0,0,.7)) drop-shadow(0 0 4px rgba(0,0,0,.45))!important; }
html.dcc[data-dcc-theme="light"] #dcc-write-fab > svg { stroke-width:2!important; filter:drop-shadow(0 0 1px rgba(0,0,0,.95)) drop-shadow(0 1px 2px rgba(0,0,0,.8)) drop-shadow(0 0 4px rgba(0,0,0,.6))!important; }
/* 페이지를 확장한 상태에서는 글작성 아이콘 대신 맨 위로 올리기 아이콘 */
html.dcc #dcc-write-fab[data-dcc-top] > svg.dcc-fab-pen { display:none!important; }
html.dcc #dcc-write-fab:not([data-dcc-top]) > svg.dcc-fab-up { display:none!important; }

html.dcc [data-dcc-write-hide] {
  display:none!important; visibility:hidden!important; opacity:0!important;
  pointer-events:none!important; width:0!important; height:0!important; overflow:hidden!important;
}

/* 라이트 모드 가시성 보강 */

/* 플로팅 바·글쓰기 버튼을 좌측 ON/OFF 버튼과 같은 유리 질감으로 통일 (라이트/다크 공통) */
html.dcc[data-dcc-theme] #dcc-floating-nav, html.dcc[data-dcc-theme] #dcc-write-fab {
  background:rgba(0,0,0,.06)!important; background-image:none!important;
  -webkit-backdrop-filter:blur(3px)!important; backdrop-filter:blur(3px)!important;
  border:1px solid rgba(128,128,128,.24)!important; box-shadow:none!important;
  color:#fff!important; text-shadow:0 1px 2px rgba(0,0,0,.95),0 0 4px rgba(0,0,0,.85)!important;
}
html.dcc[data-dcc-theme] #dcc-write-fab { width:var(--dcc-h)!important; padding:0!important; gap:0!important; font:700 13px/1 -apple-system,BlinkMacSystemFont,"Noto Sans KR",sans-serif!important; letter-spacing:normal!important; }
html.dcc[data-dcc-theme] #dcc-floating-nav .dcc-nav-btn, html.dcc[data-dcc-theme] #dcc-floating-nav .dcc-nav-select-wrap, html.dcc[data-dcc-theme] #dcc-floating-nav select.dcc-nav-select,
html.dcc[data-dcc-theme] #dcc-floating-nav .dcc-nav-btn[data-under="1"][data-nav-label] {
  color:#fff!important; text-shadow:0 1px 2px rgba(0,0,0,.95),0 0 4px rgba(0,0,0,.85)!important;
}
html.dcc[data-dcc-theme] #dcc-floating-nav[data-tone="rec"] .dcc-nav-btn[data-under="1"][data-nav-label] { color:#b8c5f8!important; }
html.dcc[data-dcc-theme] #dcc-floating-nav .dcc-nav-select-wrap::after { color:rgba(255,255,255,.75)!important; }

/* 리퀴드글래스: 파이어폭스 -moz-element() 로 뒤 화면을 실시간 복제 → SVG 변위 필터로 굴절 */
.dcc-glass { position:absolute; z-index:-1; margin:0; padding:0; border:0; overflow:hidden; pointer-events:none;
  isolation:isolate; box-shadow:none; contain:paint; }   /* 바깥 그림자 제거: 알림창(overflow:hidden)은 이 그림자가 잘려 원래 없었다 → 모든 창을 알림창 기준으로 통일 */
.dcc-glass .dcc-glass-img { position:absolute; margin:0; padding:0; border:0; background-repeat:no-repeat; background-color:transparent; pointer-events:none; }
.dcc-glass .dcc-glass-tint { position:absolute; left:0; top:0; right:0; bottom:0; border-radius:inherit; pointer-events:none;
  background:none; box-shadow:none; }   /* 덧칠 없음 */
/* 투과광: 유리 뒤 화면(색·디테일은 그대로)이 안쪽에서 빛을 받아 은은히 밝아진다. 위에 뭘 깔지 않고 뒤 화면 자체를 밝히며(backdrop-filter),
   마스크로 왼쪽 위 광원에서 멀어질수록 빛이 옅어지게 한다. 어두운 배경도 살짝 떠 보이게 contrast 를 낮춰 검정을 조금 들어 올린다. */
.dcc-glass .dcc-glass-light { position:absolute; left:0; top:0; right:0; bottom:0; border-radius:inherit; pointer-events:none;
  -webkit-backdrop-filter:brightness(2.3) contrast(.72) saturate(1.2); backdrop-filter:brightness(2.3) contrast(.72) saturate(1.2);
  -webkit-mask-image:radial-gradient(ellipse 95% 150% at 20% -10%, #000 0%, rgba(0,0,0,.94) 45%, rgba(0,0,0,.75) 100%);
  mask-image:radial-gradient(ellipse 95% 150% at 20% -10%, #000 0%, rgba(0,0,0,.94) 45%, rgba(0,0,0,.75) 100%); }
/* 덧칠한 테두리(림)는 쓰지 않는다. 입체감은 굴절(변위 지도)만으로 낸다 — interiorPx 참고. .dcc-glass-rim 은 JS 가 참조하므로 DOM 만 남기고 그리지 않는다. */
.dcc-glass .dcc-glass-rim { display:none!important; }
.dcc-glass .dcc-glass-rimg { background:none!important; }
html.dcc.dcc-lg[data-dcc-theme] #dcc-floating-nav,
html.dcc.dcc-lg[data-dcc-theme] #dcc-write-fab,
html.dcc.dcc-lg[data-dcc-theme] [data-dcc-lgt] {
  background-color:transparent!important; background-image:none!important;
  -webkit-backdrop-filter:none!important; backdrop-filter:none!important;
  border-color:transparent!important; box-shadow:none!important;
}
/* 플로팅 바 글꼴을 ON/OFF 버튼과 똑같이 맞춘다 (700 13px, 같은 글꼴 목록, 자간 기본) */
html.dcc[data-dcc-theme] #dcc-floating-nav,
html.dcc[data-dcc-theme] #dcc-floating-nav .dcc-nav-btn,
html.dcc[data-dcc-theme] #dcc-floating-nav .dcc-nav-select-wrap,
html.dcc[data-dcc-theme] #dcc-floating-nav select.dcc-nav-select {
  font-family:-apple-system,BlinkMacSystemFont,"Noto Sans KR",sans-serif!important;
  font-size:13px!important; font-weight:500!important; letter-spacing:normal!important;
}
html.dcc[data-dcc-theme] #dcc-floating-nav .dcc-nav-btn[data-active="1"] { font-weight:600!important; }

/* 알림 목록창을 플로팅 바와 똑같이: 같은 반투명 유리·테두리·흰 글자+그림자·글꼴 (리퀴드글래스는 LG.mount 가 붙인다) */
html.dcc[data-dcc-theme] #dcc-alarm-popover {
  --pop-ts:0 0 1px rgba(0,0,0,.95),0 1px 2px rgba(0,0,0,.95),0 0 4px rgba(0,0,0,.85),.5px .5px 0 rgba(0,0,0,.55),-.5px -.5px 0 rgba(0,0,0,.55),.5px -.5px 0 rgba(0,0,0,.55),-.5px .5px 0 rgba(0,0,0,.55);
  background:rgba(0,0,0,.015)!important; background-image:none!important;
  -webkit-backdrop-filter:blur(2px) saturate(1.1)!important; backdrop-filter:blur(2px) saturate(1.1)!important;
  border:1px solid rgba(128,128,128,.2)!important; box-shadow:inset 0 1px 0 rgba(255,255,255,.1)!important;   /* 확장패널은 굴절 없이 최대한 투명한 반투명 유리 */
  color:#fff!important; text-shadow:0 0 1px rgba(0,0,0,.95),0 1px 2px rgba(0,0,0,.95),0 0 4px rgba(0,0,0,.85),.5px .5px 0 rgba(0,0,0,.55),-.5px -.5px 0 rgba(0,0,0,.55),.5px -.5px 0 rgba(0,0,0,.55),-.5px .5px 0 rgba(0,0,0,.55)!important;
  font-family:-apple-system,BlinkMacSystemFont,"Noto Sans KR",sans-serif!important;
}
/* 알림창은 더 이상 리퀴드글래스(굴절)를 쓰지 않으므로 .dcc-lg 에서 배경·블러를 걷던 규칙을 뺐다 */
html.dcc[data-dcc-theme] #dcc-alarm-popover .dcc-alarm-head,
html.dcc[data-dcc-theme] #dcc-alarm-popover .dcc-alarm-title,
html.dcc[data-dcc-theme] #dcc-alarm-popover .dcc-alarm-head button,
html.dcc[data-dcc-theme] #dcc-alarm-popover .dcc-alarm-item,
html.dcc[data-dcc-theme] #dcc-alarm-popover .dcc-alarm-text,
html.dcc[data-dcc-theme] #dcc-alarm-popover .dcc-alarm-del {
  color:#fff!important; text-shadow:0 0 1px rgba(0,0,0,.95),0 1px 2px rgba(0,0,0,.95),0 0 4px rgba(0,0,0,.85),.5px .5px 0 rgba(0,0,0,.55),-.5px -.5px 0 rgba(0,0,0,.55),.5px -.5px 0 rgba(0,0,0,.55),-.5px .5px 0 rgba(0,0,0,.55)!important;
}
html.dcc[data-dcc-theme] #dcc-alarm-popover .dcc-alarm-meta,
html.dcc[data-dcc-theme] #dcc-alarm-popover .dcc-alarm-chev,
html.dcc[data-dcc-theme] #dcc-alarm-popover .dcc-alarm-empty {
  color:rgba(255,255,255,.86)!important; text-shadow:0 0 1px rgba(0,0,0,.95),0 1px 2px rgba(0,0,0,.95),0 0 4px rgba(0,0,0,.85),.5px .5px 0 rgba(0,0,0,.55),-.5px -.5px 0 rgba(0,0,0,.55),.5px -.5px 0 rgba(0,0,0,.55),-.5px .5px 0 rgba(0,0,0,.55)!important;
}
html.dcc[data-dcc-theme] #dcc-alarm-popover .dcc-alarm-head { border-bottom-color:rgba(128,128,128,.24)!important; }

/* 라이트 모드: 밝은 유리 위의 흰 글자 — 외곽선에 넓은 후광을 더해 시인성 확보 */
html.dcc[data-dcc-theme="light"] #dcc-alarm-popover,
html.dcc[data-dcc-theme="light"] #dcc-alarm-popover .dcc-alarm-head,
html.dcc[data-dcc-theme="light"] #dcc-alarm-popover .dcc-alarm-title,
html.dcc[data-dcc-theme="light"] #dcc-alarm-popover .dcc-alarm-head button,
html.dcc[data-dcc-theme="light"] #dcc-alarm-popover .dcc-alarm-item,
html.dcc[data-dcc-theme="light"] #dcc-alarm-popover .dcc-alarm-text,
html.dcc[data-dcc-theme="light"] #dcc-alarm-popover .dcc-alarm-del,
html.dcc[data-dcc-theme="light"] #dcc-alarm-popover .dcc-alarm-meta,
html.dcc[data-dcc-theme="light"] #dcc-alarm-popover .dcc-alarm-chev,
html.dcc[data-dcc-theme="light"] #dcc-alarm-popover .dcc-alarm-empty {
  text-shadow:0 0 1px rgba(0,0,0,.95),0 1px 2px rgba(0,0,0,.95),0 0 4px rgba(0,0,0,.85),.5px .5px 0 rgba(0,0,0,.55),-.5px -.5px 0 rgba(0,0,0,.55),.5px -.5px 0 rgba(0,0,0,.55),-.5px .5px 0 rgba(0,0,0,.55),0 0 8px rgba(0,0,0,.45)!important;
}

/* 라이트 모드 알림 종 아이콘: 흰 선이 밝은 배경에 묻히던 것을 진하게 + 어두운 윤곽 */
html.dcc[data-dcc-theme="light"] #dcc-floating-nav .dcc-nav-alarm-btn { opacity:.8!important; }
html.dcc[data-dcc-theme="light"] #dcc-floating-nav .dcc-nav-alarm-btn[data-has-alarm="1"] { opacity:1!important; }
html.dcc[data-dcc-theme="light"] #dcc-floating-nav .dcc-nav-alarm-btn svg { stroke-width:2.4!important; filter:drop-shadow(0 0 1px rgba(0,0,0,.95)) drop-shadow(0 1px 2px rgba(0,0,0,.75)) drop-shadow(0 0 3px rgba(0,0,0,.5))!important; }
html.dcc[data-dcc-theme="light"] #dcc-floating-nav .dcc-alarm-dot { box-shadow:0 0 0 1.5px rgba(255,255,255,.9)!important; }

/* 사이트 하단 페이지 이동 버튼: 면마다 테두리가 투명/불일치하던 것을 한 가지 색으로 통일 */
html.dcc[data-dcc-theme] :is(.bottom_paging_box,[class*="paging"],[class*="pagination"],[class*="page_box"],[class*="pagebox"]):not(#dcc-floating-nav):not(#dc-preview-overlay *):not(#dc-preview-comment-pager) :is(a,button,em,strong,span,li)[data-dcc],
html.dcc[data-dcc-theme] :is(.bottom_paging_box,[class*="paging"],[class*="pagination"],[class*="page_box"],[class*="pagebox"]):not(#dcc-floating-nav):not(#dc-preview-overlay *):not(#dc-preview-comment-pager)[data-dcc] {
  border-color:var(--line)!important;
}

/* 하단 바 위치: 좌측 ON/OFF 버튼의 실제 오른쪽 끝 ~ 우측 글쓰기 버튼의 실제 왼쪽 끝 사이 구간의 가운데 (--dcc-nav-l/-r 은 JS 가 두 버튼을 재서 채운다) */
html.dcc[data-dcc-theme] #dcc-floating-nav {
  left:calc(var(--dcc-nav-l, 84px) + 8px)!important; right:calc(var(--dcc-nav-r, 52px) + 8px)!important; transform:none!important;
  margin:0 auto!important; width:fit-content!important; max-width:calc(100vw - var(--dcc-nav-l, 84px) - var(--dcc-nav-r, 52px) - 16px)!important;
}

/* 플로팅 버튼 간격: 가운데 바가 좌측 ON/OFF·우측 글쓰기 버튼과 겹치지 않게 좁은 화면에서는 버튼 안쪽 여백을 줄인다 */
@media (max-width:430px) {
  html.dcc #dcc-floating-nav .dcc-nav-btn:not(.dcc-nav-alarm-btn) { padding:0 6px!important; }
}

/* 리퀴드글래스를 껐을 때(.dcc-lg 없음): 플로팅 버튼(하단 바·글쓰기·ON/OFF)의 테두리를 없앤다 (두께는 그대로 두고 투명 처리해 크기가 변하지 않게) */
html.dcc:not(.dcc-lg)[data-dcc-theme] #dcc-floating-nav,
html.dcc:not(.dcc-lg)[data-dcc-theme] #dcc-write-fab,
html.dcc:not(.dcc-lg)[data-dcc-theme] [data-dcar="1"] { border-color:transparent!important; }

${SHOW_HATCH ? '' : 'html.dcc[data-dcc-theme] { --hatch:none; }'}

${EXTRA_HIDE.length ? 'html.dcc ' + EXTRA_HIDE.join(',html.dcc ') + '{display:none!important}' : ''}
`;

  const style = document.createElement('style');
  style.id = 'dcc-main-style';
  style.textContent = css;
  root.appendChild(style);
  root.setAttribute('data-dcc-theme', mode);
  root.classList.add('dcc');

  // 새로고침 때 상단이 잠깐 원본으로 보였다가 JS 가 늦게 바꾸던 문제.
  // (1) JS(hideTopMenuBar)가 어차피 숨기는 두 줄(상단 메뉴 nav.nav, 전체/개념글/공지 탭 .tab-basic)은 파싱되는 즉시 같은 표시(data-dcc-top-hide)를 붙인다.
  // 최종 결과는 같고, 전체/개념글 버튼 탐색도 이 표시 안의 요소를 그대로 받아들인다.
  // (2) 숨기지 않고 모양만 바꾸는 줄(제목·광고·말머리)은 위 CSS 가 첫 처리(data-dcc-ready)가 끝날 때까지 투명하게 둔다.
  let earlyObs = null;
  const stopEarly = () => { try { earlyObs?.disconnect(); } catch (_) {} earlyObs = null; };
  const markReady = () => { if (!root.hasAttribute('data-dcc-ready')) root.setAttribute('data-dcc-ready', ''); stopEarly(); };
  const EARLY_HIDE_SEL = (isMobile && HIDE_TOP_NAV) ? 'nav.nav, .gall-lst-group > .tab-basic' : '';
  if (EARLY_HIDE_SEL) {
    const sweep = (n) => {
      if (!n || n.nodeType !== 1) return;
      try {
        if (n.matches(EARLY_HIDE_SEL)) n.setAttribute('data-dcc-top-hide', '');
        for (const d of n.querySelectorAll(EARLY_HIDE_SEL)) d.setAttribute('data-dcc-top-hide', '');
      } catch (_) {}
    };
    // 헤더(파란색 줄)의 색 바꾸기를 DOMContentLoaded 를 기다리지 않고, 헤더가 다 파싱되는 즉시 한다.
    // 스타일시트가 늦게 도착하면 그때 다시 한다. 색을 바꾸고 나면(data-dcc-hdr) 위 CSS 가 헤더를 보이게 한다.
    let hdrPainted = false;
    const earlyPaintHeader = () => {
      if (hdrPainted || root.hasAttribute('data-dcc-ready') || !document.body) return;
      try {
        const h = document.querySelector('header.header');
        if (!h || !h.nextElementSibling) return;   // 아직 헤더가 다 파싱되지 않았다
        paint([h]);
        if (h.querySelector('[data-dcc]')) { hdrPainted = true; root.setAttribute('data-dcc-hdr', ''); }
      } catch (_) {}
    };
    sweep(root);
    earlyObs = new MutationObserver((recs) => { for (const r of recs) r.addedNodes.forEach(sweep); earlyPaintHeader(); });
    earlyObs.observe(root, { childList: true, subtree: true });
    document.addEventListener('load', (e) => { if (e.target && e.target.tagName === 'LINK') earlyPaintHeader(); }, true);
  }
  setTimeout(markReady, 2500);   // 안전장치: 어떤 이유로 첫 처리가 늦어도 2.5초 뒤엔 반드시 보이게 한다

  // ── 유틸 & 색 도우미 ──
  const normText = (s) => (s || '').replace(/\s+/g, '').trim();
  const FLOAT_SEL = '#dcc-floating-nav,#dcc-alarm-popover,#dc-preview-overlay,#dc-preview-lightbox,#dc-cmt-menu,#dc-nick-pop,[data-dcar],[data-dcar-menu],#dcc-write-fab';
  const isFloatingUi = (el) =>
    !!el?.closest?.('#dcc-floating-nav,#dcc-alarm-popover,#dc-preview-overlay,#dc-preview-lightbox,#dc-cmt-menu,#dc-nick-pop,[data-dcar],[data-dcar-menu],.dcc-ghost') ||
    el?.id === 'dcc-write-fab';
  const saveData = () => { const c = navigator.connection; return !!(c && (c.saveData || /2g$/.test(c.effectiveType || ''))); };

  function walkUp(el, stopFn, maxDepth = 6) {
    let cur = el;
    for (let i = 0; cur?.parentElement && cur.parentElement !== document.body && i < maxDepth; i++) {
      const p = cur.parentElement;
      if (stopFn(p)) break;
      cur = p;
    }
    return cur;
  }

  function applyThemeColor() {
    if (!document.head) return;
    let m = document.querySelector('meta[name="theme-color"]');
    if (!m) {
      m = document.createElement('meta');
      m.name = 'theme-color';
      document.head.appendChild(m);
    }
    m.content = root.getAttribute('data-dcc-theme') === 'dark' ? '#1a1a1d' : '#2b2c31';
  }

  const parse = (s) => {
    const m = /rgba?\(([^)]+)\)/.exec(s || '');
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
    return p.length >= 3 ? { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 } : null;
  };

  const hsl = ({ r, g, b }) => {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
    let h = 0, s = 0;
    if (d) {
      s = d / (1 - Math.abs(2 * l - 1));
      h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h = (h * 60 + 360) % 360;
    }
    return { h, s, l };
  };

  const isBlue = (c) => c.s >= 0.22 && c.h >= 195 && c.h <= 280 && c.l > 0.05;
  const near = (a, b) => Math.abs(a.r - b.r) < 9 && Math.abs(a.g - b.g) < 9 && Math.abs(a.b - b.b) < 9;

  const LIST_SEL = 'ul.gall-detail-lst, table.gall_list tbody';
  const findBox = () => document.querySelector(LIST_SEL);
  // 스와이프로 미는 목록: 공지 탭에서는 글 목록이 접혀 있으므로 공지 줄(#notice_list)을 민다
  const swipeBox = () => {
    if (root.hasAttribute('data-dcc-notice')) {
      const nl = document.getElementById('notice_list');
      if (nl && nl.children.length) return nl;
    }
    return findBox();
  };
  const orig = new WeakMap();

  function detectMode() {
    if (THEME !== 'auto' || !document.body) return;
    const saved = root.getAttribute('data-dcc-theme');
    root.classList.remove('dcc');

    let lum = null;
    for (const el of [document.body, root, ...Array.from(document.body.children).slice(0, 6)]) {
      const c = parse(getComputedStyle(el).backgroundColor);
      if (c && c.a > 0.5) {
        orig.set(el, c);
        if (lum === null) lum = hsl(c).l;
      }
    }

    root.classList.add('dcc');
    const next = lum === null ? saved : lum < 0.5 ? 'dark' : 'light';
    root.setAttribute('data-dcc-theme', next);
    try { localStorage.setItem(MODE_KEY, next); } catch (_) {}
    applyThemeColor();
  }

  // ── 목록 꾸미기 & 잡음 정리 ──
  const JUNK_NUM = /^(공지|설문|뉴스|AD|광고)$/i;
  const JUNK_CLS = /notice|survey|news/i;
  const FUZZY = '[class*="survey"],[class*="poll"],[class*="news"],[class*="notice"],[id*="survey"],[id*="news"],[id*="notice"]';
  const mark = (el) => el?.setAttribute?.('data-dcc-hide', '');
  const put = (el, name, val) => {
    if (val === null) el.hasAttribute(name) && el.removeAttribute(name);
    else if (el.getAttribute(name) !== val) el.setAttribute(name, val);
  };

  function isJunkRow(row) {
    if (JUNK_CLS.test(`${row.getAttribute('data-type') || ''} ${row.className || ''}`)) return true;
    if (row.querySelector('[class*="notice"],[class*="survey"],[class*="news"]')) return true;
    const num = row.querySelector('.gall_num');
    return !!(num && JUNK_NUM.test(num.textContent.trim()));
  }

  function isFresh(row) {
    const now = Date.now() + 9 * 3600e3;
    const dt = row.querySelector('.gall_date[title]');
    if (dt) {
      const m = /(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)/.exec(dt.getAttribute('title') || '');
      if (m) {
        const age = now - Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
        return age >= -60e3 && age <= NEW_MINUTES * 60e3;
      }
    }
    for (const li of row.querySelectorAll('.ginfo li')) {
      const m = /^(\d{1,2}):(\d\d)$/.exec(li.textContent.trim());
      if (m) {
        const d = new Date(now);
        const diff = d.getUTCHours() * 60 + d.getUTCMinutes() - (+m[1] * 60 + +m[2]);
        return diff >= 0 && diff <= NEW_MINUTES;
      }
    }
    return false;
  }

  function decorateRow(row) {
    if (row.hasAttribute('data-dcc-hide')) return;
    if (HIDE_JUNK_ROWS && !root.hasAttribute('data-dcc-notice') && isJunkRow(row)) { mark(row); return; }
    const n = row.querySelector('.ct')?.textContent.replace(/[^\d+]/g, '') || '';
    put(row, 'data-cc', n && n !== '0' ? n : null);
    put(row, 'data-dcc-new', HIGHLIGHT_NEW && isFresh(row) ? '' : null);
  }

  function decorateRows() {
    // 아래 화살표로 확장된 페이지의 줄은 첫 목록이 아닌 곳에 붙을 수 있어, 페이지의 모든 목록을 처리한다
    const boxes = document.querySelectorAll(LIST_SEL);
    for (const box of boxes) {
      for (const row of box.children) decorateRow(row);
    }
  }

  // 관찰자에서 몰려오는 행 변경을 한 번에 처리
  let decorateTimer = 0;
  function scheduleDecorate() {
    if (decorateTimer) return;
    decorateTimer = setTimeout(() => { decorateTimer = 0; decorateRows(); refreshWriteFabExtras(); }, 40);
  }

  function tidyBlocks() {
    if (!HIDE_JUNK_BLOCKS) return;
    const box = findBox();
    if (!box) return;
    const inNotice = root.hasAttribute('data-dcc-notice');
    const NOTICE_BLK = '[class*="notice"],[id*="notice"]';
    if (inNotice) { for (const el of document.querySelectorAll('[data-dcc-hide]')) if (el.matches(NOTICE_BLK) && !el.matches('li,tr')) el.removeAttribute('data-dcc-hide'); }
    for (const el of document.querySelectorAll(FUZZY)) {
      if (el.hasAttribute('data-dcc-hide') || el.contains(box) || box.contains(el) || isFloatingUi(el)) continue;
      if (inNotice && el.matches(NOTICE_BLK)) continue;
      mark(el);
    }
  }

  let contactsTarget = null;

  // 읽기(레이아웃 측정)를 모두 끝낸 뒤 한 번에 쓰기 → 레이아웃 스래싱 방지
  function hideTopMenuBar() {
    if (!document.body) return;
    const box = findBox();
    const boxRect = box?.getBoundingClientRect();
    const targets = [];
    const covered = (el) => targets.some((t) => t === el || t.contains(el));

    if (HIDE_TOP_NAV) {
      const candidates = [];
      for (const el of document.body.querySelectorAll('div,section,ul,nav')) {
        if (el.childElementCount > 24) continue;
        if (isFloatingUi(el) || el.closest('ul.gall-detail-lst,[data-dcc-top-hide],[data-dcc-cate]') || el.querySelector('[data-dcc-cate]') || (box && (el.contains(box) || box.contains(el)))) continue;
        const txt = normText(el.textContent);
        if (!txt || txt.length > 70 || /일반|질문|정보|후기|핫딜|거래|살거/.test(txt)) continue;
        if (!txt.includes('전체') || (!txt.includes('개념글') && !txt.includes('공지'))) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || r.height > 90 || (boxRect && r.top > boxRect.top + 10)) continue;
        candidates.push({ el, area: r.width * r.height });
      }
      candidates.sort((a, b) => a.area - b.area);
      for (const { el } of candidates) {
        if (el.closest('[data-dcc-top-hide]') || covered(el)) continue;
        targets.push(walkUp(el, (p) => {
          if (box && p.contains(box)) return true;
          const pr = p.getBoundingClientRect();
          return !(pr.height > 0 && pr.height <= 90 && normText(p.textContent).length <= 75);
        }));
      }
    }

    for (const el of document.body.querySelectorAll('div,section,p,li')) {
      if (el.childElementCount > 12) continue;
      if (isFloatingUi(el) || el.closest('ul.gall-detail-lst,[data-dcc-top-hide],[data-dcc-cate]') || el.querySelector('[data-dcc-cate]') || covered(el)) continue;
      const txt = normText(el.textContent);
      if (txt.startsWith('개념') && txt.length > 2 && txt.length <= 60 && !txt.includes('전체') && !txt.includes('일반')) {
        targets.push(walkUp(el, (p) => {
          if (box && p.contains(box)) return true;
          const pr = p.getBoundingClientRect();
          return !(pr.height > 0 && pr.height <= 60);
        }));
      }
    }

    // 광고문의 영역은 한 번 찾으면 연결돼 있는 동안 다시 찾지 않음
    if (!(contactsTarget && contactsTarget.isConnected)) {
      contactsTarget = null;
      let best = null, bestLen = Infinity;
      for (const el of document.body.querySelectorAll('div,section,li,p,span')) {
        if (el.childElementCount > 30 || isFloatingUi(el) || el.closest('ul.gall-detail-lst')) continue;
        const t = normText(el.textContent);
        if (t.length <= 90 && t.length < bestLen && t.includes('디시콘') && t.includes('광고문의')) { best = el; bestLen = t.length; }
      }
      if (best) {
        const target = walkUp(best, (p) => {
          const t = normText(p.textContent);
          return !(t.includes('디시콘') && t.includes('광고문의') && t.length <= 110);
        });
        if (target !== document.body) { targets.push(target); contactsTarget = target; }
      }
    }

    for (const t of targets) t.setAttribute('data-dcc-top-hide', '');
  }

  const TOP_SKIP_TAG = /^(SCRIPT|STYLE|LINK|META|NOSCRIPT|HEADER|FOOTER|IFRAME|SVG)$/i;
  const TOP_SKIP_NAME = /(?:^|[\s_-])(?:head|header|hd|gnb|lnb|logo|footer|ft|topmenu)(?:$|[\s_-])/i;

  function styleTopArea() {
    if (!UNIFY_TOP || !document.body) return;
    const box = findBox();
    if (!box) return;
    const vw = root.clientWidth || window.innerWidth;
    const marks = [];

    let node = box;
    for (let depth = 0; node && node !== document.body && depth < 6; depth++, node = node.parentElement) {
      for (let s = node.previousElementSibling; s; s = s.previousElementSibling) {
        if (s.hasAttribute('data-dcc-top') || s.classList.contains('dcc-sp') || TOP_SKIP_TAG.test(s.tagName) || isFloatingUi(s) || s.closest('[data-dcc-hide],[data-dcc-top-hide]')) continue;
        const name = `${s.id || ''} ${typeof s.className === 'string' ? s.className : ''}`;
        if (TOP_SKIP_NAME.test(name) || s.querySelector('iframe,[class*="logo"],[id*="logo"]')) continue;
        if (!(s.textContent || '').trim() && !s.querySelector('input,img,select,button')) continue;
        const cs = getComputedStyle(s);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed' || cs.position === 'sticky') continue;
        const r = s.getBoundingClientRect();
        if (r.height >= 24 && r.height <= 260 && r.width >= vw * 0.6) marks.push(s);
      }
    }
    for (const s of marks) s.setAttribute('data-dcc-top', '');
  }

  // ── 전체/개념글 전환 & 플로팅 UI ──
  const NAV_ITEMS = ['전체', '개념글'];            // 스와이프 순환에 쓰는 탭
  const TAB_ITEMS = ['전체', '개념글', '공지'];     // 하단 바에 보이는 탭 (공지는 터치 전용)
  const NAV_SELECTOR = 'a,button,[role="button"],li,span,input[type="button"],input[type="submit"]';
  const ALARM_CANDIDATE_SEL = '[class*="alarm"],[class*="noti"],[class*="toast"],[class*="snackbar"],[id*="alarm"],[id*="noti"],[id*="toast"]';

  const tabCache = new Map();
  const tabInflight = new Map();
  // 갤러리 슬라이드 전환 준비: 말머리를 찾느라 받은 응답 글자(파싱 전)를 잠깐 들고 있다가, 이동이 끝난 뒤 글목록을 받을 때 그대로 써서 요청을 두 번 하지 않는다
  const htmlHold = new Map();
  const HOLD_MS = 20000;
  const metaInflight = new Map();
  const boundControls = {};
  let boundThirty = null;
  let observer = null;
  let navToken = 0;
  let lastSwitchAt = 0;
  let findTries = 0;
  let switched = false;
  let shownLabel = null;
  let activeGallTitle = '';
  let listStamp = Date.now();
  let previewing = false;
  let enterAnim = null;
  let dimAnim = null;
  let isTransitioning = false;
  DCC_BRIDGE.swipeBusy = () => isTransitioning;
  let collectedAlarms = [];
  let hasNewAlarm = false;
  // 알림 목록은 필요할 때만 읽는다: 알림창을 열 때, 그리고 알림을 지워서 사이트 쪽 처리가 남아 있을 때.
  const ALARM_AUTO_READ = false;
  let alarmSeenCount = 0;   // 마지막으로 알림창을 열어 확인한 사이트 알림 개수 (점 표시 판단용)
  // 알림이 1개일 때 사이트는 목록(.alarm-lst) 없이 한 줄 토스트(.alarm-popup 의 .ntc-lnk)로 내용을 바로 보여 준다. 그 알림을 여기에 모은다 (이 페이지에서만, 최신이 앞)
  const toastAlarms = [];
  const toastSig = new Map();   // 토스트 요소별로 마지막에 읽은 문구 (같은 문구가 남아 있으면 다시 넣지 않는다)

  const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 300 }) : setTimeout(fn, 40));
  // 프리페치(받기·파싱)는 손가락이 닿거나 스크롤 중일 때 미룬다. 350ms 조용해지면 실행, 최대 4초까지만 기다린다.
  let lastActAt = 0;
  const markAct = () => { lastActAt = Date.now(); };
  for (const ev of ['touchstart', 'touchend', 'scroll']) window.addEventListener(ev, markAct, { passive: true, capture: true });
  const idleQuiet = (fn, maxWait = 4000) => {
    const t0 = Date.now();
    const tick = () => {
      const calm = Date.now() - lastActAt >= 350 && !DCC_BRIDGE.swipeBusy() && Date.now() - DCC_BRIDGE.lastSwipeAt >= 900;   // 스와이프 전환이 끝난 뒤에도 0.9초 쉬었다 파싱한다
      if (calm || Date.now() - t0 >= maxWait) idle(fn);
      else setTimeout(tick, 250);
    };
    tick();
  };
  const keyOf = (u) => {
    try { const x = new URL(u, location.href); x.hash = ''; return x.toString(); }
    catch (_) { return String(u || ''); }
  };
  let shownKey = keyOf(location.href);
  DCC_BRIDGE.cacheAge = (href) => {
    const e = tabCache.get(keyOf(href));
    return e ? Date.now() - e.ts : Infinity;
  };
  DCC_BRIDGE.markFresh = (href) => { if (keyOf(href) === shownKey) listStamp = Date.now(); };

  // 캐시 개수 제한 (현재 화면/방금 넣은 항목은 보존)
  function cacheSet(key, entry) {
    tabCache.delete(key);
    tabCache.set(key, entry);
    if (tabCache.size <= CACHE_MAX) return;
    for (const k of tabCache.keys()) {
      if (tabCache.size <= CACHE_MAX) break;
      if (k !== shownKey && k !== key) tabCache.delete(k);
    }
  }

  // ── 갤러리 ID / 제목 / 목록 정합성 유틸 ──
  function extractGallId(rawUrl) {
    try {
      const u = new URL(rawUrl, location.href);
      const m = u.pathname.match(/^\/(?:board|mgallery|mini|person)\/([^/?#]+)/);
      if (m && m[1] && m[1] !== 'lists' && m[1] !== 'view' && m[1] !== 'board') {
        return m[1];
      }
      return u.searchParams.get('id') || '';
    } catch (_) {
      return '';
    }
  }

  function normalizeGalleryUrl(rawUrl) {
    try {
      const u = new URL(rawUrl, location.href);
      u.hash = '';
      u.searchParams.delete('no');
      u.searchParams.delete('board_no');
      u.searchParams.delete('page');
      u.searchParams.delete('recommend');
      u.searchParams.delete('concept');
      u.searchParams.delete('exception_mode'); u.searchParams.delete('notice');
      const gallId = extractGallId(u.toString());
      if (location.hostname === 'm.dcinside.com') {
        const typeMatch = u.pathname.match(/^\/(board|mgallery|mini|person)\//);
        const gallType = typeMatch ? typeMatch[1] : 'board';
        if (gallId) {
          return `${u.origin}/${gallType}/${gallId}`;
        }
      } else if (gallId && /\/board\/(?:lists|view)/.test(u.pathname)) {
        const listPath = u.pathname.replace(/\/view\/?$/, '/lists/');
        return `${u.origin}${listPath}?id=${gallId}`;
      }
      return u.toString();
    } catch (_) {
      return String(rawUrl || '');
    }
  }

  function formatDisplayGalleryTitle(rawTitle, fallbackId = '') {
    let text = String(rawTitle || '')
      .replace(/(?:\s*[-|·]\s*)?커뮤니티\s*포털\s*디시인사이드.*$/i, '')
      .replace(/(?:\s*[-|·]\s*)?디시인사이드.*$/i, '')
      .replace(/\((?:마이너|미니|인물)\s*갤러리\)/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (text.includes(' - ')) {
      const parts = text.split(' - ').map((s) => s.trim()).filter(Boolean);
      const gallPart = parts.reverse().find((p) => /갤러리$/.test(p));
      if (gallPart) text = gallPart;
    }

    if (!text || text === '디시인사이드' || text === '커뮤니티 포털') {
      return fallbackId ? `${fallbackId} 갤러리` : '';
    }
    return text;
  }

  // 갤러리 제목 후보 셀렉터 (우선순위 순). 문서 파싱용은 앞의 8개, 현재 화면용은 상단 영역 후보까지 합친 한 줄 셀렉터.
  const GALL_TITLE_SELS = [
    '.gall-tit-box .gall-title',
    '.gall-tit-box h2',
    '.gall_tit h2',
    '.gall_tit a',
    '.gall-header .gall-tit',
    '.gall-header h2',
    '.sub-top .gall-tit',
    '.top-tit .gall-tit'
  ];
  const GALL_TITLE_SEL_ALL = GALL_TITLE_SELS.concat(['[data-dcc-top] h1', '[data-dcc-top] h2', '[data-dcc-top] h3', '[data-dcc-top] .tit']).join(',');
  function findGalleryTitleElements() {
    const found = [];
    const seen = new Set();
    for (const el of document.querySelectorAll(GALL_TITLE_SEL_ALL)) {
      if (!el.isConnected || isFloatingUi(el) || el.closest('ul.gall-detail-lst') || seen.has(el)) continue;
      const txt = (el.textContent || '').trim();
      if (!txt || txt.length > 60) continue;
      seen.add(el);
      found.push(el);
    }
    return found;
  }

  function findSwipeTitleTargets() {
    const targets = new Set();
    for (const topEl of document.querySelectorAll('[data-dcc-top]')) {
      if (topEl.isConnected && !isFloatingUi(topEl)) targets.add(topEl);
    }
    const box = findBox();
    for (const titleEl of findGalleryTitleElements()) {
      const container = walkUp(
        titleEl,
        (p) => p === document.body || p.contains(box) || p.querySelectorAll('a,button,select,input').length > 4,
        4
      );
      if (container && container !== document.body && !isFloatingUi(container)) {
        targets.add(container);
      } else {
        targets.add(titleEl);
      }
    }
    // 말머리 탭도 갤러리 제목과 함께 밀려 나가고 들어오게 한다 (숨겨진 상태는 제외)
    const cateBar = document.querySelector('[data-dcc-cate]:not([data-dcc-cate-off])');
    if (cateBar?.isConnected && !isFloatingUi(cateBar)) targets.add(cateBar);

    // 서로 포함 관계인 요소를 같이 움직이면 안쪽 요소가 두 배로 밀리므로, 가장 바깥 요소만 남긴다.
    const all = Array.from(targets);
    return all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
  }

  function applyGalleryTitleText(newTitle) {
    const clean = formatDisplayGalleryTitle(newTitle);
    if (!clean) return;
    activeGallTitle = clean;
    for (const el of findGalleryTitleElements()) {
      const cur = (el.textContent || '').trim();
      // 새로고침했을 때 페이지가 보여 주는 형식(이름만)과 같게: '마이너/미니/인물 갤러리' 꼬리표는 떼고,
      // 원래 제목 요소가 '갤러리'로 끝나는 경우에만 ' 갤러리'를 붙인다.
      const base = clean.replace(/\s*(?:마이너|미니|인물)?\s*갤러리\s*$/, '').trim() || clean;
      const next = /갤러리$/.test(cur) ? `${base} 갤러리` : base;
      if (el.textContent !== next) {
        el.textContent = next;
      }
    }
  }

  function extractGalleryTitleFromDoc(doc, fallbackTitle = '') {
    for (const sel of GALL_TITLE_SELS) {
      const el = doc.querySelector(sel);
      const t = (el?.textContent || '').trim();
      if (t) return formatDisplayGalleryTitle(t, fallbackTitle);
    }
    const raw = doc.querySelector('meta[property="og:title"]')?.getAttribute('content') || doc.title || '';
    return formatDisplayGalleryTitle(raw, fallbackTitle);
  }

  function verifyParsedGalleryId(doc, targetUrl, expectedGallId) {
    if (!expectedGallId) return true;
    const canonHref = doc.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
    const ogUrl = doc.querySelector('meta[property="og:url"]')?.getAttribute('content') || '';
    const docId = extractGallId(canonHref) || extractGallId(ogUrl);
    if (docId && docId !== expectedGallId) return false;

    const firstLink = doc.querySelector(`${LIST_SEL} a[href]`)?.getAttribute('href') || '';
    if (firstLink) {
      const rowGallId = extractGallId(firstLink);
      if (rowGallId && rowGallId !== expectedGallId) return false;
    }
    return extractGallId(targetUrl) === expectedGallId;
  }

  // ── 고정 갤러리 목록 연동(순환 시퀀스 생성) ──
  let pinnedCache = null;
  let pinnedAt = 0;
  const invalidatePinned = () => { pinnedCache = null; };

  function getPinnedGalleries() {
    const now = Date.now();
    if (pinnedCache && now - pinnedAt < 2000) return pinnedCache;

    let rawList = null;
    try {
      const api = (typeof unsafeWindow !== 'undefined' && unsafeWindow.DCAR_PINNED) || window.DCAR_PINNED;
      if (api && typeof api.getAll === 'function') rawList = api.getAll();
    } catch (_) {}

    if (!Array.isArray(rawList)) {
      try {
        const saved = localStorage.getItem(PINNED_STORAGE_KEY);
        if (saved) rawList = JSON.parse(saved);
      } catch (_) {}
    }

    const out = [];
    if (Array.isArray(rawList)) {
      const seen = new Set();
      for (const item of rawList) {
        if (!item || typeof item.url !== 'string') continue;
        const url = normalizeGalleryUrl(item.url);
        const id = item.id || extractGallId(url);
        const dedup = id || url;
        if (!dedup || seen.has(dedup)) continue;
        seen.add(dedup);
        out.push({
          id,
          url,
          title: formatDisplayGalleryTitle(item.title, id) || (id ? `${id} 갤러리` : url)
        });
      }
    }
    pinnedCache = out;
    pinnedAt = now;
    return out;
  }

  function buildGalleryTabUrl(galleryUrl, tabLabel = '전체') {
    const base = new URL(galleryUrl, location.href);
    base.hash = '';
    base.searchParams.delete('page');
    if (tabLabel === '개념글') {
      base.searchParams.set('recommend', '1');
    } else {
      base.searchParams.delete('recommend');
      base.searchParams.delete('concept');
      base.searchParams.delete('exception_mode'); base.searchParams.delete('notice');
    }
    return base.toString();
  }

  // 전체 순환 슬롯 시퀀스 생성:
  // [갤러리1 전체, 갤러리1 개념글, 갤러리2 전체, 갤러리2 개념글, ...]
  function buildSwipeSequence() {
    const curId = extractGallId(location.href);
    const curUrl = normalizeGalleryUrl(location.href);
    const curTitle = activeGallTitle || extractGalleryTitleFromDoc(document, curId);
    const curTab = (() => { const t = shownLabel || getActiveNavLabel(boundControls); return t === '공지' ? '개념글' : t; })();

    let galleries = getPinnedGalleries().slice();

    const curGallIdx = galleries.findIndex((g) =>
      (curId && g.id === curId) || normalizeGalleryUrl(g.url) === curUrl
    );

    if (curGallIdx === -1) {
      galleries = [{ id: curId, url: curUrl, title: curTitle }, ...galleries];
    } else if (curTitle) {
      galleries[curGallIdx] = { ...galleries[curGallIdx], title: curTitle };
    }

    const slots = [];
    for (const g of galleries) {
      for (const tab of NAV_ITEMS) {
        slots.push({
          gallery: g,
          tab,
          url: buildGalleryTabUrl(g.url, tab)
        });
      }
    }

    const currentIndex = slots.findIndex((s) =>
      ((curId && s.gallery.id === curId) || normalizeGalleryUrl(s.gallery.url) === curUrl) &&
      s.tab === curTab
    );

    return {
      slots,
      currentIndex: currentIndex >= 0 ? currentIndex : 0
    };
  }

  // dir = -1 (왼쪽으로 스와이프): 다음 슬롯 (+1)
  // dir = +1 (오른쪽으로 스와이프): 이전 슬롯 (-1)
  function resolveIntegratedSwipeStep(dir, seq = buildSwipeSequence()) {
    const { slots, currentIndex } = seq;
    if (slots.length <= 1) return null;

    const currentSlot = slots[currentIndex];
    // 공지 탭에서 오른쪽으로 밀면 같은 갤러리의 개념글로, 왼쪽으로 밀면 다음 슬롯(다음 갤러리 전체)으로 나간다
    if (root.hasAttribute('data-dcc-notice') && dir > 0) {
      return {
        kind: 'tab',
        tab: '개념글',
        gallery: currentSlot.gallery,
        url: buildTabUrl('개념글', boundControls['개념글']),
        syncGalleryTitle: false
      };
    }
    const delta = dir < 0 ? 1 : -1;
    const nextIndex = (currentIndex + delta + slots.length) % slots.length;
    const nextSlot = slots[nextIndex];
    if (!nextSlot) return null;

    const isSameGallery =
      (currentSlot.gallery.id && currentSlot.gallery.id === nextSlot.gallery.id) ||
      normalizeGalleryUrl(currentSlot.gallery.url) === normalizeGalleryUrl(nextSlot.gallery.url);

    return {
      kind: isSameGallery ? 'tab' : 'gallery',
      tab: nextSlot.tab,
      gallery: nextSlot.gallery,
      // 같은 갤러리의 탭 전환은 하단 바/탭 클릭과 동일한 URL(캐시 키)을 써서 중복 요청 방지
      url: isSameGallery ? buildTabUrl(nextSlot.tab, boundControls[nextSlot.tab]) : nextSlot.url,
      syncGalleryTitle: !isSameGallery
    };
  }

  // 쉬는 동안 좌우 이웃 슬롯의 글목록을 미리 받던 것을 끈다. 다시 켜려면 true
  const PREFETCH_SWIPE_NEIGHBORS = false;
  function prefetchSwipeNeighbors() {
    if (!PREFETCH_SWIPE_NEIGHBORS || !SWIPE_PINNED_GALLERIES || !PREFETCH_TABS) return;
    const seq = buildSwipeSequence();

    for (const dir of [-1, 1]) {
      const step = resolveIntegratedSwipeStep(dir, seq);
      if (!step?.url) continue;
      const k = keyOf(step.url);
      if (k !== shownKey && !tabCache.has(k) && !tabInflight.has(k)) {
        idleQuiet(() => loadTab(step.url, {
          fallbackTitle: step.gallery.title,
          expectedGallId: step.gallery.id
        }));
      }
    }
  }

  function findNavControl(label) {
    const found = [];
    for (const el of document.querySelectorAll(NAV_SELECTOR)) {
      // 말머리 탭의 '전체'를 하단 바의 '전체'로 잘못 잡지 않도록 제외
      if (!el.isConnected || isFloatingUi(el) || el.closest('ul.gall-detail-lst,[data-dcc-cate]')) continue;
      if (normText(el.textContent || el.value) !== label) continue;
      if (el.querySelectorAll('a,button,[role="button"],select').length > 1) continue;
      if (el.closest('[data-dcc-top-hide]')) { found.push({ el, area: 1e9 }); continue; }
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.width <= 260 && r.height <= 120) found.push({ el, area: r.width * r.height });
    }
    found.sort((a, b) => a.area - b.area);
    return found[0]?.el || null;
  }

  function findThirtySelect() {
    for (const sel of document.querySelectorAll('select')) {
      if (sel.closest('#dcc-floating-nav')) continue;
      if (Array.from(sel.options || []).some((o) => normText(o.textContent).includes('30개') || ['30', '30개'].includes(normText(o.value)))) return sel;
    }
    return null;
  }

  // 알림 수집: 알림 영역의 "항목 단위"만 뽑고, 중복/덩어리/조각을 정리한 뒤 이력으로 누적한다.
  const ALARM_NAME_RE = /alarm|noti(?!ce)|toast|snackbar/;
  const ALARM_BADGE_RE = /(?:^|[\s_-])(?:new|on|active|badge|cnt|count|dot)(?:$|[\s_-])/;
  const ALARM_ITEM_RE = /alarm_list|noti_list|alarm_box|noti_box|alarm_item|noti_item/;
  const ALARM_BTN_RE = /alarm_btn|noti_btn|btn_alarm|btn_noti/;
  const ALARM_TIME_RE = /\s*((?:\d+\s*(?:초|분|시간|일)\s*전)|방금(?:\s*전)?|어제|\d{1,2}[./-]\d{1,2}(?:\s+\d{1,2}:\d{2})?)\s*$/;
  const ALARM_HISTORY_MAX = 30;
  // 사이트 알림 항목 안의 닫기 버튼 글자('닫기', ×)가 알림 내용 뒤에 붙어 수집되지 않도록 걸러낸다.
  const ALARM_CLOSE_SEL = 'button,[class*="close"],[class*="btn_x"],[class*="btn-x"],[aria-label*="닫기"],[title*="닫기"]';
  function stripAlarmClose(s) {
    return String(s || '')
      .replace(/\s*(?:닫기|닫음|삭제)\s*/g, ' ')
      .replace(/\s*(?:\d+\s*(?:초|분|시간|일)\s*전|방금(?:\s*전)?|어제)\s*/g, ' ')   // 시간 문구는 목록에 표시하지 않음
      .replace(/(?:\s+(?:close|x|X))+\s*$/, '')
      .replace(/\s*[×✕✖✗]+\s*/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  function alarmNodeText(node) {
    let raw = '';
    try {
      if (node.matches?.('button,[aria-label*="닫기"]')) return '';
      const clone = node.cloneNode(true);
      clone.querySelectorAll(ALARM_CLOSE_SEL).forEach((n) => n.remove());
      raw = clone.textContent || '';
    } catch (_) { raw = node.textContent || ''; }
    return stripAlarmClose(raw);
  }
  const ALARM_STORE_KEY = 'dcc_alarm_hist_v1';
  // "새 글 새 알림 2개"처럼 사이트가 알림 개수를 알려주는 요약 문구는 개별 알림이 아니므로 제외한다.
  const ALARM_SUMMARY_RE = /^(?:새\s*글\s*)?(?:새\s*)?알림\s*\d*\s*개?$/;
  let clearedAlarmKeys = new Set();
  // 우리 알림창에서 확인한 알림의 원문 키(data-key). 원문 삭제 버튼을 누를 때까지만 들고 있는다(저장 안 함).
  const pendingOrigDel = new Set();
  let prevLiveKeys = null;

  // 알림 목록은 저장하지 않는다. 열 때마다 원문(.alarm-lst)을 새로 읽어 그대로 보여 준다. 이 페이지에서 열어 본 알림 표시만 메모리에 둔다(페이지를 넘기면 사라짐).
  const alarmSeenKeys = new Set();
  function loadAlarmStore() {
    try { localStorage.removeItem(ALARM_STORE_KEY); } catch (_) {}
    hasNewAlarm = false;
  }

  // 같은 알림은 "3분 전 → 4분 전"처럼 시간 문구가 바뀌어도 같은 키가 되도록, 시간 문구를 뺀 본문 + 링크로 식별한다.
  // 같은 알림이 쌓이던 문제: 사이트 알림창이 열려 있을 때는 링크(href)가 읽히고 닫혀 있을 때는 안 읽혀서
  // 같은 알림의 키가 '본문|링크' ↔ '본문'으로 번갈아 바뀌며 매번 새 알림으로 추가됐다(비운 알림도 되살아남).
  // → 키는 정리한 본문만으로 만든다. (같은 본문 알림은 원래도 한 번에 하나로 합쳐지고 있었다)
  function alarmKey(body) {
    return String(body || '').replace(/(?:^|\s)(?:NEW|new|N)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // 같은 알림이 두 줄로 쌓이던 문제 2차: 106 에서 링크를 키에서 뺐지만 '이미지 주소'가 아직 키에 들어 있었다. 디시콘 이미지는 읽을 때마다 달라진다(지연 로딩 전엔 빈
  // 값·data:, 로딩 뒤엔 주소 / data-original ↔ src / 서버 번호 dcimg1↔dcimg5 / 크기 검사가 로딩 전후로 다름). 그래서 같은 알림이 '본문' ↔
  // '본문|이미지' 또는 '본문|이미지A' ↔ '본문|이미지B' 로 번갈아 읽혀 매번 새 알림으로 추가됐고, 비운 알림도 되살아났다. → 키 문자열을 그대로 비교하지 않고 '같은
  // 알림인가'로 판정한다: 본문이 같고, 이미지는 (한쪽이 비었거나 / 같거나 / 서버 번호만 다른 같은 파일)이면 같은 알림.
  function alarmImgId(url) {
    try { const u = new URL(url, location.href); return (u.pathname.split('/').pop() || '') + u.search; } catch (_) { return String(url || ''); }
  }
  function sameAlarm(a, b) {   // a, b: { body: alarmKey 로 정리한 본문, img: 주소 또는 '' }
    if (a.body !== b.body) return false;
    if (!a.img || !b.img || a.img === b.img) return true;
    return alarmImgId(a.img) === alarmImgId(b.img);
  }
  const entryAlarm = (x) => ({ body: alarmKey(x.body), img: x.img || '' });
  function splitAlarmKey(k) {   // 저장된 키('본문' 또는 '본문|https://…') → { body, img }
    const i = String(k).indexOf('|http');
    return i < 0 ? { body: String(k), img: '' } : { body: String(k).slice(0, i), img: String(k).slice(i + 1) };
  }

  function alarmTimeFromMeta(meta, now) {
    if (!meta) return 0;
    if (/^방금/.test(meta)) return now;
    const m = meta.match(/(\d+)\s*(초|분|시간|일)\s*전/);
    if (!m) return 0;
    const unit = { '초': 1e3, '분': 60e3, '시간': 3600e3, '일': 86400e3 }[m[2]];
    return now - Number(m[1]) * unit;
  }

  function fmtAlarmAgo(at) {
    const s = Math.max(0, Math.floor((Date.now() - at) / 1000));
    if (s < 45) return '방금';
    if (s < 3600) return `${Math.max(1, Math.round(s / 60))}분 전`;
    if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
    if (s < 86400 * 7) return `${Math.floor(s / 86400)}일 전`;
    const d = new Date(at);
    return `${d.getMonth() + 1}.${d.getDate()}`;
  }

  function alarmKind(body, entry) {
    // 사이트가 붙인 [답글]/[댓글] 태그를 우선 본다 (글 제목에 '댓글'이 들어 있어도 오판하지 않도록)
    const tag = String(body || '').match(/\[\s*(대댓글|답글|댓글)\s*\]/)?.[1];
    if (tag) return tag === '댓글' ? { kind: 'comment', label: '댓글' } : { kind: 'reply', label: '답글' };
    if (/대댓글|답글|답장/.test(body)) return { kind: 'reply', label: '답글' };
    if (/댓글/.test(body)) return { kind: 'comment', label: '댓글' };
    if (/^\s*새\s*글/.test(body)) return { kind: 'post', label: '새 글' };
    // 글자만으로 종류를 알 수 없는 알림(디시콘 등)은 DOM에서 추정한 종류를 쓴다. 디시콘은 댓글/답글에만 달리므로 모르면 답글로 본다.
    if (entry?.hint === 'comment') return { kind: 'comment', label: '댓글' };
    if (entry?.hint === 'reply' || entry?.img) return { kind: 'reply', label: '답글' };
    return { kind: 'etc', label: '알림' };
  }

  // 알림 항목 안의 디시콘 이미지 주소 (없으면 '')
  // 사이트마다 lazy-load 속성이 다르고 디시콘 표시가 class/alt에 없을 수도 있어, 후보 속성을 넓게 보고
  // 디시콘 흔적(dccon / dcimg …/dccon.php)이 없어도 아이콘·UI 이미지가 아니면 이미지 알림으로 인정한다.
  const ALARM_IMG_ATTRS = ['data-original', 'data-src', 'data-lazy-src', 'data-url', 'src'];
  const ALARM_ICON_RE = /(?:^|[\/_.-])(?:ico|icon|btn|blank|loading|spacer|arrow|badge|logo|profile|fix|nick)(?:[\/_.-]|\d|$)|\.svg(?:$|\?)|\/(?:static|nstatic)[^/]*\/.*\/img\//i;
  function alarmConImage(node) {
    const toUrl = (raw) => {
      raw = String(raw || '').trim();
      if (!raw || /^data:/i.test(raw)) return '';
      try { const u = new URL(raw, location.href); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch (_) { return ''; }
    };
    try {
      let fallback = '';
      for (const im of node.querySelectorAll('img')) {
        let url = '';
        for (const a of ALARM_IMG_ATTRS) { url = toUrl(im.getAttribute(a)); if (url) break; }
        if (!url) {
          const ss = (im.getAttribute('srcset') || im.getAttribute('data-srcset') || '').trim().split(/\s+/)[0];
          url = toUrl(ss);
        }
        if (!url) continue;
        const hay = `${url} ${im.className || ''} ${im.getAttribute('alt') || ''} ${im.getAttribute('title') || ''} ${im.parentElement?.className || ''}`;
        if (/dccon/i.test(hay)) return url;
        const w = Number(im.getAttribute('width')) || im.naturalWidth || 0;
        if (!fallback && !ALARM_ICON_RE.test(url) && !(w && w <= 20)) fallback = url;
      }
      if (fallback) return fallback;
      // 배경 이미지로 그린 디시콘
      for (const el of node.querySelectorAll('[class*="dccon"],[style*="background"]')) {
        const m = (el.getAttribute('style') || '').match(/url\((['"]?)(.+?)\1\)/);
        const url = toUrl(m?.[2]);
        if (url && (/dccon/i.test(`${url} ${el.className || ''}`))) return url;
      }
    } catch (_) {}
    return '';
  }

  // 항목/조상 DOM의 class·id·data 속성에서 알림 종류를 추정한다 (글자가 없는 디시콘 알림용)
  function alarmKindHint(node) {
    try {
      let probe = '';
      for (let n = node, i = 0; n && n.nodeType === 1 && i < 4; n = n.parentElement, i++) {
        probe += ` ${n.className?.baseVal ?? n.className ?? ''} ${n.id || ''} ${n.getAttribute('data-type') || ''} ${n.getAttribute('data-kind') || ''}`;
        if (ALARM_NAME_RE.test(probe) && i >= 2) break;
      }
      if (/re[-_]?cmt|re[-_]?reply|reply|recomm|rereply|답글|대댓글/i.test(probe)) return 'reply';
      if (/comment|cmt|댓글/i.test(probe)) return 'comment';
      const href = alarmHref(node);
      if (/#.*(?:reply|re_?cmt)/i.test(href)) return 'reply';
      if (/#.*(?:comment|cmt)/i.test(href)) return 'comment';
    } catch (_) {}
    return '';
  }

  function alarmHref(node) {
    const a = node.matches?.('a[href]') ? node : (node.querySelector?.('a[href]') || node.closest?.('a[href]'));
    const raw = a?.getAttribute('href')?.trim() || '';
    return raw && raw !== '#' && !raw.startsWith('javascript:') && !/notice|공지/i.test(raw) ? raw : '';
  }

  // 확인한 알림은 원문 목록(.alarm-lst)에서 같은 알림(data-key 또는 주소가 같은 항목)의 삭제 버튼(.alarm-bundle-del)을 눌러 사이트가 직접 읽음 처리하게 한다.
  // data-key 를 모르는 알림(기록에 없던 것)도 주소로 찾을 수 있게 둘 다 대기 목록에 넣는다.
  let origDelClicked = false;
  // 스크립트가 사이트 버튼을 대신 누를 때의 클릭이 '바깥 클릭'으로 처리돼 우리 알림창이 닫히던 문제:
  // 대신 누르는 동안에는 바깥 클릭 닫기를 건너뛴다.
  let alarmSynthClick = false;
  function synthClick(el) {
    alarmSynthClick = true;
    try { el.click(); } finally { alarmSynthClick = false; }
  }
  const origHrefId = (h) => { try { const u = new URL(h, location.href); return 'h:' + u.pathname + u.search; } catch (_) { return ''; } };
  // 확인(클릭/삭제/비우기)한 토스트 알림은 사이트 원문 토스트도 닫는다
  function dismissToast(entry) {
    let pops = [];
    if (entry?.pop?.isConnected) pops = [entry.pop];
    else pops = [...document.querySelectorAll('.alarm-popup:not(.alarm-bundle)')].filter((p) => {
      if (isFloatingUi(p)) return false;
      const l = p.querySelector('.ntc-lnk');
      return l && ((entry.dkey && l.getAttribute('data-key') === entry.dkey)
        || (entry.href && origHrefId(alarmHref(l)) === origHrefId(entry.href))
        || (toastSig.get(p) || '').includes(entry.body));
    });
    for (const pop of pops) {
      const lnk = pop.querySelector('.ntc-lnk');
      const closeBtn = [...pop.querySelectorAll(ALARM_CLOSE_SEL)].find((n) => n !== lnk && !(lnk && lnk.contains(n)));
      try { if (closeBtn) synthClick(closeBtn); } catch (_) {}
      pop.setAttribute('data-dcc-toast-dismissed', '');
    }
  }
  function queueOriginalDel(entry, href) {
    if (entry?.toast) { dismissToast(entry); return []; }   // 토스트로만 본 알림은 목록 삭제 버튼이 없으므로 원문 토스트 자체를 닫는다
    const ids = [];
    if (entry?.dkey) ids.push(entry.dkey);
    const h = origHrefId(entry?.href || href || '');
    if (h) ids.push(h);
    ids.forEach((x) => pendingOrigDel.add(x));
    return ids;
  }
  function flushOriginalDel() {
    if (!pendingOrigDel.size) return;
    for (const a of document.querySelectorAll('.alarm-lst a.pp-lnk')) {
      const dk = a.getAttribute('data-key') || '';
      const hid = origHrefId(a.getAttribute('href') || '');
      if (!(dk && pendingOrigDel.has(dk)) && !(hid && pendingOrigDel.has(hid))) continue;
      const btn = a.closest('li')?.querySelector('.alarm-bundle-del');
      if (!btn) continue;
      if (dk) pendingOrigDel.delete(dk);
      if (hid) pendingOrigDel.delete(hid);
      synthClick(btn);
      origDelClicked = true;
    }
  }
  // 사이트 알림 토스트는 숨기기만 하고, 알림 목록은 원문(.alarm-lst)을 읽은 그대로(순서·개수 그대로) 쓴다.
  // 이력 누적·중복 합치기·저장을 하지 않는다. 확인(삭제)한 알림은 원문에서 삭제 버튼을 눌러 사이트가 직접 처리하게 한다.
  function siteAlarmCount() {
    const n = parseInt((document.querySelector('.alarm-popup.alarm-bundle .num')?.textContent || '').trim(), 10);
    return n > 0 ? n : 0;
  }
  function readToastAlarms() {
    for (const pop of document.querySelectorAll('.alarm-popup')) {
      if (pop.classList.contains('alarm-bundle') || isFloatingUi(pop)) continue;   // 여러 개일 때의 묶음 창은 목록 쪽에서 읽는다
      const lnk = pop.querySelector('.ntc-lnk');
      if (!lnk) continue;
      const label = (lnk.querySelector('.ntc')?.textContent || '').replace(/\s+/g, ' ').trim();
      const clone = lnk.cloneNode(true);
      clone.querySelectorAll('.ntc').forEach((n) => n.remove());
      const title = (clone.textContent || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
      const text = `${label ? `[${label}] ` : ''}${title}`.trim();
      if (text.length < 2) { toastSig.delete(pop); pop.removeAttribute('data-dcc-toast-dismissed'); continue; }
      if (toastSig.get(pop) === text) continue;
      toastSig.set(pop, text);
      pop.removeAttribute('data-dcc-toast-dismissed');
      const now = Date.now();
      const m = text.match(ALARM_TIME_RE);
      const hasTime = !!(m && m.index > 1);
      const body = hasTime ? text.slice(0, m.index).trim() : text;
      const meta = hasTime ? m[1] : '';
      if (!body || ALARM_SUMMARY_RE.test(body)) continue;
      let href = alarmHref(lnk);
      if (!href) {   // 링크가 주소 대신 다른 속성이나 클릭 처리기에 들어 있는 경우도 찾아 본다
        const raw = lnk.getAttribute('data-href') || lnk.getAttribute('data-url') || lnk.getAttribute('data-link') || (lnk.getAttribute('onclick') || '').match(/(?:https?:\/\/m\.dcinside\.com)?\/(?:board|mgallery|mini|person)\/[\w-]+\/\d+[^'")\s]*/)?.[0] || '';
        if (raw && !/^javascript:/i.test(raw)) href = raw;
      }
      const key = `t:${alarmKey(body)}`;
      toastAlarms.unshift({ key, body, meta, at: alarmTimeFromMeta(meta, now) || now, href, img: alarmConImage(lnk), hint: /답글/.test(label) ? 'reply' : /댓글/.test(label) ? 'comment' : '', dkey: lnk.getAttribute('data-key') || '', seen: false, toast: true, pop });
      if (toastAlarms.length > ALARM_HISTORY_MAX) toastAlarms.length = ALARM_HISTORY_MAX;
    }
  }
  const sameToastAlarm = (t, e) => (t.dkey && e.dkey && t.dkey === e.dkey)
    || (t.href && e.href && origHrefId(t.href) === origHrefId(e.href))
    || alarmKey(t.body) === alarmKey(e.body);

  function collectNewAlarms() {
    for (const el of document.querySelectorAll(ALARM_CANDIDATE_SEL)) {
      if (isFloatingUi(el) || el.closest('ul.gall-detail-lst,table.gall_list,[data-dcc-hide],[data-dcc-top-hide]')) continue;
      const clsId = `${el.className?.baseVal ?? el.className ?? ''} ${el.id || ''}`.toLowerCase();
      if (!ALARM_NAME_RE.test(clsId) || ALARM_BTN_RE.test(clsId)) continue;
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      const vis = r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity || '1') > 0;
      let fixedAnc = false;
      for (let n = el, i = 0; n && n !== document.body && i < 5; n = n.parentElement, i++) {
        const p = getComputedStyle(n).position;
        if (p === 'fixed' || p === 'sticky') { fixedAnc = true; break; }
      }
      if (vis && fixedAnc && r.height <= 200) el.setAttribute('data-dcc-alarm-hide', '');
    }

    flushOriginalDel();

    const anchors = Array.from(document.querySelectorAll('.alarm-lst a.pp-lnk'));
    if (anchors.length) {
      const now = Date.now(), list = [], liveKeys = new Set(), dup = new Map();
      for (const a of anchors) {
        try {
          const label = (a.querySelector('.ntc')?.textContent || '').replace(/\s+/g, ' ').trim();
          const clone = a.cloneNode(true);
          clone.querySelectorAll('.ntc').forEach((n) => n.remove());
          const title = (clone.textContent || '').replace(/\s+/g, ' ').trim();
          const img = alarmConImage(a);
          let text = `${label ? `[${label}] ` : ''}${title}`.trim();
          if (!title && img) text = `${text} 디시콘`.trim();
          if (text.length < 2) continue;
          const m = text.match(ALARM_TIME_RE);
          const hasTime = !!(m && m.index > 1);
          const body = hasTime ? text.slice(0, m.index).trim() : text;
          const meta = hasTime ? m[1] : '';
          if (!body || ALARM_SUMMARY_RE.test(body)) continue;
          const dkey = a.getAttribute('data-key') || a.closest('li')?.querySelector('.alarm-bundle-del')?.getAttribute('data-key') || '';
          const base = dkey ? `d:${dkey}` : alarmKey(body) + (img ? `|${img}` : '');
          liveKeys.add(base);
          if (clearedAlarmKeys.has(base)) continue;   // 방금 삭제 요청을 보낸 알림이 사이트 목록에서 사라지기 전까지만 가린다(메모리에만 둠)
          const n = dup.get(base) || 0; dup.set(base, n + 1);
          const key = n ? `${base}#${n}` : base;
          list.push({ key, body, meta, at: alarmTimeFromMeta(meta, now) || now, href: alarmHref(a), img, hint: /답글/.test(label) ? 'reply' : /댓글/.test(label) ? 'comment' : '', dkey, seen: alarmSeenKeys.has(key) });
        } catch (_) {}
      }
      for (const k of [...clearedAlarmKeys]) if (!liveKeys.has(k) && !String(k).startsWith('t:')) clearedAlarmKeys.delete(k);   // 토스트 알림(t:)의 삭제 표시는 유지
      collectedAlarms = list;
    } else if (!siteAlarmCount()) {
      collectedAlarms = [];
      for (const k of [...clearedAlarmKeys]) if (!String(k).startsWith('t:')) clearedAlarmKeys.delete(k);
    }

    // 토스트로만 보인 알림(알림이 1개일 때)을 합친다. 사이트 목록에 올라온 알림은 목록 것을 쓴다.
    readToastAlarms();
    if (toastAlarms.length) {
      const live = collectedAlarms.filter((e) => !e.toast);
      for (let i = toastAlarms.length - 1; i >= 0; i--) {
        if (live.some((e) => sameToastAlarm(toastAlarms[i], e))) toastAlarms.splice(i, 1);
      }
      collectedAlarms = [
        ...toastAlarms.filter((t) => !clearedAlarmKeys.has(t.key)).map((t) => ({ ...t, seen: alarmSeenKeys.has(t.key) })),
        ...live
      ];
    }
    if (ALARM_AUTO_READ) hasNewAlarm = collectedAlarms.some((x) => !x.seen);
    else {   // 목록을 읽지 않은 채로도 점이 맞도록 사이트가 보여 주는 알림 개수로 판단한다 (본 개수보다 늘어났을 때만 켠다)
      const sc = siteAlarmCount();
      if (sc < alarmSeenCount) alarmSeenCount = sc;
      hasNewAlarm = sc > alarmSeenCount || collectedAlarms.some((x) => x.toast && !x.seen);   // 토스트로 온 안 본 알림도 점을 켠다
    }
    return hasNewAlarm;
  }

  function syncAlarmIndicator() {
    const alarmBtn = document.querySelector('#dcc-floating-nav .dcc-nav-alarm-btn');
    if (!alarmBtn) return;
    collectNewAlarms();
    setAlarmDot();
    if (ALARM_AUTO_READ || pendingOrigDel.size) silentOpenBundle();   // 자동으로는 읽지 않는다. 지운 알림의 사이트 쪽 삭제 처리가 남았을 때만 목록을 읽는다
  }

  // 사이트의 '새 알림 N개' 창을 숨겨 둔 상태라 사용자가 누를 일이 없다.
  // 그래서 개수가 바뀌면 스크립트가 그 창을 보이지 않게 한 번 열어 목록을 읽고 바로 닫는다.
  let silentBusy = false, lastBundleSig = '', lastBundleAt = 0;
  async function silentOpenBundle(force) {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    if (silentBusy) {
      if (!force) return;
      for (let i = 0; i < 40 && silentBusy; i++) await sleep(100);   // 진행 중인 읽기가 끝나면 이어서 한 번 더 읽는다
      if (silentBusy) return;
    }
    const pop = document.querySelector('.alarm-popup.alarm-bundle');
    const lnk = pop?.querySelector('.ntc-lnk');
    const num = (pop?.querySelector('.num')?.textContent || '').trim();
    if (!lnk || !num || num === '0') { if (force) collectNewAlarms(); return; }
    const ly = document.getElementById('alarm_bundle_ly');
    if (ly && getComputedStyle(ly).display !== 'none') { if (force) collectNewAlarms(); return; }   // 이미 열려 있으면 일반 수집이 읽는다
    if (!force && num === lastBundleSig && Date.now() - lastBundleAt < 60000) return;   // force(알림창을 열 때)는 항상 새로 읽는다
    silentBusy = true; lastBundleSig = num; lastBundleAt = Date.now();
    document.documentElement.setAttribute('data-dcc-alarm-silent', '');
    try {
      // 사이트가 목록을 새로 채우는 것(변화)을 기다린다. 0.6초 안에 변화가 없으면 있는 그대로 읽는다.
      let touched = false;
      const mo = new MutationObserver(() => { touched = true; });
      mo.observe(document.getElementById('alarm_bundle_ly') || document.body, { childList: true, subtree: true, characterData: true });
      synthClick(lnk);
      for (let i = 0; i < 20; i++) {
        await sleep(150);
        if (document.querySelector('.alarm-lst a.pp-lnk') && (touched || i >= 3)) break;
      }
      mo.disconnect();
      collectNewAlarms();
      setAlarmDot();
      flushOriginalDel();
      if (origDelClicked) { origDelClicked = false; await sleep(450); }   // 사이트가 삭제 요청을 보낼 시간
      { const dim = document.getElementById('alarm_bundle_dim'); if (dim) synthClick(dim); }
      await sleep(350);
      const ly2 = document.getElementById('alarm_bundle_ly');
      if (ly2 && getComputedStyle(ly2).display !== 'none') ly2.style.display = 'none';
    } catch (_) {
    } finally {
      await sleep(300);
      document.documentElement.removeAttribute('data-dcc-alarm-silent');
      silentBusy = false;
    }
  }

  // 알림과 무관한 DOM 변경(목록 갱신, 광고 등)마다 비싼 수집을 돌리지 않도록 걸러낸다.
  const ALARM_HINT_RE = /alarm|noti|toast|snackbar/i;
  function looksAlarm(n, deep) {
    if (n?.nodeType !== 1) return false;
    const cls = typeof n.className === 'string' ? n.className : (n.className?.baseVal || '');
    if (ALARM_HINT_RE.test(cls) || ALARM_HINT_RE.test(n.id || '')) return true;
    return !!deep && n.childElementCount < 40 && !!n.querySelector(ALARM_CANDIDATE_SEL);
  }

  let alarmTimer = 0, lastAlarmSyncAt = 0;
  function scheduleAlarmSync() {
    if (alarmTimer) return;
    const wait = Math.max(400, 1200 - (Date.now() - lastAlarmSyncAt));
    alarmTimer = setTimeout(() => { alarmTimer = 0; lastAlarmSyncAt = Date.now(); syncAlarmIndicator(); }, wait);
  }

  let reopenAlarmAfterPreview = false;

  function setAlarmDot() {
    const btn = document.querySelector('#dcc-floating-nav .dcc-nav-alarm-btn');
    if (!btn) return;
    if (hasNewAlarm) btn.setAttribute('data-has-alarm', '1');
    else btn.removeAttribute('data-has-alarm');
  }

  // 알림 문구를 "제목 한 줄 + 보조 정보 한 줄"로 정리한다.
  // 사이트 문구에서 [갤러리], 따옴표로 감싼 글 제목, "~님이 / ~에 댓글이 달렸습니다" 같은 서술을 분리하고,
  // 패턴을 못 찾으면 군더더기만 걷어낸 원문을 그대로 보여 준다.
  const ALARM_JUNK_RE = /(?:^|\s)(?:NEW|new|N|새\s*알림|알림)(?=\s|$)/g;
  function prettifyAlarm(body) {
    let s = String(body || '').replace(ALARM_JUNK_RE, ' ').replace(/\s+/g, ' ').trim();
    let gallery = '', who = '', action = '', title = '';

    // 사이트가 붙이는 "새글" 접두어는 의미 없는 군더더기라 제거
    s = s.replace(/^새\s*글\s*/, '');

    // 앞쪽 [태그]들: [답글]/[댓글]은 종류(배지에 이미 표시되므로 제목에서 제거), 그 외는 갤러리명
    for (let guard = 0; guard < 3; guard++) {
      const g = s.match(/^[\[(]\s*([^\])]{1,30}?)\s*[\])]\s*/);
      if (!g) break;
      if (/^(?:대댓글|답글|댓글)$/.test(g[1])) { s = s.slice(g[0].length); continue; }
      gallery = g[1].replace(/\s*(?:마이너|미니|인물)?\s*갤러리$/, '').trim();
      s = s.slice(g[0].length);
    }

    // ○○님이 / ○○ 님이
    const w = s.match(/^(.{1,24}?)\s*님(?:이|께서)\s+/);
    if (w) { who = w[1].replace(/^['"‘“]|['"’”]$/g, '').trim(); s = s.slice(w[0].length); }

    // 따옴표로 감싼 글 제목
    const q = s.match(/['"‘“「『]\s*(.+?)\s*['"’”」』]/);
    if (q) { title = q[1]; s = (s.slice(0, q.index) + ' ' + s.slice(q.index + q[0].length)).replace(/\s+/g, ' ').trim(); }

    // 서술부: "글에 댓글이 달렸습니다" 등
    const a = s.match(/(?:에|에는|에서)?\s*(?:새로운|새)?\s*(대댓글|답글|댓글)[을를이가]?\s*(?:달았|남겼|작성|달렸|등록)[^\s]*/);
    if (a) { action = a[1] === '댓글' ? '새 댓글' : `새 ${a[1]}`; s = (s.slice(0, a.index) + ' ' + s.slice(a.index + a[0].length)).replace(/\s+/g, ' ').trim(); }

    // 남은 조사/군더더기 정리
    s = s.replace(/^[·\-–—:,\s]+|[·\-–—:,\s]+$/g, '').replace(/\s*(?:글|게시글)?\s*에$/, '').trim();
    if (!title) title = s;
    title = title.replace(/\s*[·\-–—]\s*$/, '').trim();

    // 아무것도 못 풀었으면 원문 사용
    if (!title) title = String(body || '').replace(/\s+/g, ' ').trim();
    return { title, who, action, gallery };
  }

  // 알림 링크의 갤러리 ID로 갤러리 이름을 찾는다: 고정 갤러리 → 최근 갤러리 → (못 찾으면) ID 그대로
  function alarmGalleryName(href) {
    const id = href ? extractGallId(href) : '';
    if (!id) return '';
    const short = (t) => String(t || '').replace(/\s*(?:마이너|미니|인물)?\s*갤러리\s*$/, '').trim();
    try {
      const pin = getPinnedGalleries().find((g) => g.id === id);
      if (pin?.title && short(pin.title) !== id) return short(pin.title);
    } catch (_) {}
    try {
      const recent = JSON.parse(localStorage.getItem('dcar_recent_galls_v31') || '[]');
      const hit = Array.isArray(recent) && recent.find((g) => g && g.id === id);
      if (hit?.title && short(hit.title) !== id) return short(hit.title);
    } catch (_) {}
    return id;
  }

  // 플로팅 바 물방울과 같은 SVG 를 요소 뒤에 깐다 (윤곽은 정지 상태 물방울과 같은 규칙: 몸 = 둥근 사각, 윤기 = 윗면 가까운 작은 타원)
  const GLASS_NS = 'http://www.w3.org/2000/svg';
  let glassRO = null;
  function attachGlass(node, maxR) {
    const svg = document.createElementNS(GLASS_NS, 'svg');
    svg.setAttribute('class', 'dcc-glass-svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.innerHTML = '<rect class="dcc-drop-body"></rect><ellipse class="dcc-drop-glint"></ellipse>';
    node._glassR = maxR;
    node.prepend(svg);
    if (typeof ResizeObserver === 'function') (glassRO || (glassRO = new ResizeObserver((es) => es.forEach((e) => fitGlass(e.target))))).observe(node);
    else requestAnimationFrame(() => fitGlass(node));
  }
  function fitGlass(node) {
    const svg = node.firstElementChild;
    if (!svg || svg.getAttribute('class') !== 'dcc-glass-svg') return;
    const w = node.offsetWidth, h = node.offsetHeight;
    if (!w || !h) return;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const body = svg.firstChild, glint = svg.lastChild, r = Math.min(node._glassR || 999, (h - 1) / 2);
    const set = (el, o) => { for (const k in o) el.setAttribute(k, String(o[k])); };
    set(body, { x: .5, y: .5, width: Math.max(0, w - 1), height: Math.max(0, h - 1), rx: r, ry: r });
    set(glint, { cx: +(w * 0.68).toFixed(1), cy: +(.5 + h * 0.16).toFixed(1), rx: +(Math.max(4, h * 0.28) * 1.1).toFixed(1), ry: +(Math.max(1.1, h * 0.05) * 1.35).toFixed(1) });
  }
  function setAlarmCount(el, n) {
    el.replaceChildren();
    if (!n) return;
    attachGlass(el, 999);
    const t = document.createElement('span');
    t.textContent = String(n);
    el.append(t);
  }

  function renderAlarmList(pop, loading) {
    const listEl = pop.querySelector('.dcc-alarm-list');
    if (loading) {   // 원문 목록을 새로 읽는 동안
      const wait = document.createElement('div');
      wait.className = 'dcc-alarm-empty';
      wait.textContent = '불러오는 중…';
      listEl.replaceChildren(wait);
      listEl.scrollTop = 0;
      setAlarmCount(pop.querySelector('.dcc-alarm-count'), 0);
      pop.querySelector('.dcc-alarm-clear').disabled = true;
      return;
    }
    const frag = document.createDocumentFragment();
    let unread = 0;

    for (const entry of collectedAlarms) {
      const { kind, label } = alarmKind(entry.body, entry);
      const pretty = prettifyAlarm(entry.body);
      const node = document.createElement(entry.href ? 'a' : 'div');
      node.className = 'dcc-alarm-item';
      node.dataset.kind = kind;
      if (!entry.seen) { node.setAttribute('data-new', '1'); unread++; }
      if (entry.href) node.href = entry.href;
      node._alarm = entry;

      const badge = document.createElement('span');
      badge.className = 'dcc-alarm-badge';
      badge.textContent = label;

      const main = document.createElement('span');
      main.className = 'dcc-alarm-main';
      const text = document.createElement('span');
      text.className = 'dcc-alarm-text';
      const gallName = pretty.gallery || alarmGalleryName(entry.href);
      text.textContent = (gallName ? `[${gallName}] ` : '') + pretty.title;
      main.appendChild(text);
      if (entry.img) {
        const con = document.createElement('img');
        con.className = 'dcc-alarm-con';
        con.alt = '디시콘'; con.decoding = 'async'; con.draggable = false;
        con.addEventListener('error', () => con.remove(), { once: true });
        con.src = entry.img;
        main.appendChild(con);
      }
      // 종류는 앞의 배지가 이미 보여 주므로, 같은 말이면 보조 줄에서 뺀다
      const metaParts = [pretty.who ? `${pretty.who}님` : '', pretty.action && !pretty.action.includes(label) ? pretty.action : '', entry.at ? fmtAlarmAgo(entry.at) : '']
        .filter(Boolean);
      if (metaParts.length) {
        const meta = document.createElement('span');
        meta.className = 'dcc-alarm-meta';
        meta.textContent = metaParts.join(' · ');
        main.appendChild(meta);
      }
      node.title = stripAlarmClose(entry.body);
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'dcc-alarm-del';
      del.setAttribute('aria-label', '이 알림 삭제');
      del.title = '삭제';
      del.textContent = '×';
      node.append(badge, main, del);
      frag.appendChild(node);
    }

    if (!collectedAlarms.length) {
      const empty = document.createElement('div');
      empty.className = 'dcc-alarm-empty';
      empty.textContent = '새 알림이 없습니다.';
      frag.appendChild(empty);
    }

    listEl.replaceChildren(frag);
    listEl.scrollTop = 0;
    setAlarmCount(pop.querySelector('.dcc-alarm-count'), unread);
    pop.querySelector('.dcc-alarm-clear').disabled = !collectedAlarms.length;
  }

  function closeAlarmPopover() {
    document.getElementById('dcc-alarm-popover')?.removeAttribute('data-open');
  }

  // 열 때 원문 목록(.alarm-lst)을 지금 있는 그대로 읽어 바로 보여 준다(숨겨서 여닫지 않는다).
  // 사이트 목록이 페이지에 아직 없을 때만(개수는 있는데 목록이 없음) 사이트 목록을 한 번 불러온다.
  let alarmOpenSeq = 0;
  async function openAlarmPopover() {
    const pop = ensureAlarmPopover();
    if (!pop) return;
    const seq = ++alarmOpenSeq;
    collectNewAlarms();
    const sc0 = siteAlarmCount();
    const needLoad = sc0 > 0 && (!document.querySelector('.alarm-lst a.pp-lnk') || (!ALARM_AUTO_READ && String(sc0) !== lastBundleSig));   // 마지막으로 읽은 뒤 개수가 바뀌었으면 다시 읽는다
    renderAlarmList(pop, needLoad);
    pop.setAttribute('data-open', '1');
    window.dispatchEvent(new CustomEvent('dcc-float-open', { detail: 'alarm' }));   // 알림창과 ON/OFF 확장창은 하나만 열려 있게 한다

    if (needLoad) {
      try { await silentOpenBundle(true); } catch (_) {}
      if (seq !== alarmOpenSeq || pop.getAttribute('data-open') !== '1') return;   // 읽는 사이 닫혔거나 다시 열렸다
      collectNewAlarms();
      if (!document.querySelector('.alarm-lst a.pp-lnk')) collectedAlarms = [];
      renderAlarmList(pop);
    }

    // 열어서 본 알림은 읽음 처리(이 페이지에서만) → 점이 다시 켜지지 않음
    for (const x of collectedAlarms) { alarmSeenKeys.add(x.key); x.seen = true; }
    alarmSeenCount = siteAlarmCount();
    hasNewAlarm = false;
    setAlarmDot();
  }

  window.addEventListener('dcc-float-open', (e) => { if (e.detail !== 'alarm') closeAlarmPopover(); });

  function toggleAlarmPopover() {
    const pop = ensureAlarmPopover();
    if (!pop) return;
    if (pop.getAttribute('data-open') === '1') closeAlarmPopover();
    else openAlarmPopover();
  }

  function ensureAlarmPopover() {
    if (!document.body) return null;
    let pop = document.getElementById('dcc-alarm-popover');
    if (pop) return pop;
    pop = document.createElement('div');
    pop.id = 'dcc-alarm-popover';
    pop.setAttribute('data-dcar', '');
    pop.setAttribute('data-dcar-menu', '');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', '알림 목록');
    pop.innerHTML = '<div class="dcc-alarm-head"><span class="dcc-alarm-title">알림</span><span class="dcc-alarm-count"></span><span class="dcc-alarm-spacer"></span><button type="button" class="dcc-alarm-clear">비우기</button><button type="button" class="dcc-alarm-close" aria-label="닫기">닫기</button></div><div class="dcc-alarm-list"></div>';

    pop.addEventListener('click', (e) => {
      if (e.target.closest('.dcc-alarm-close')) { closeAlarmPopover(); return; }

      const delBtn = e.target.closest('.dcc-alarm-del');
      if (delBtn) {
        e.preventDefault();
        e.stopPropagation();
        const row = delBtn.closest('.dcc-alarm-item');
        const entry = row?._alarm;
        if (!row || !entry || row.getAttribute('data-removing') === '1') return;
        clearedAlarmKeys.add(entry.key);   // 원문에서 사라지기 전까지만 가린다(저장 안 함)
        {   // 원문 목록에서도 삭제해 다음에 열 때 되살아나지 않게 한다
          const ids = queueOriginalDel(entry, entry.href);
          flushOriginalDel();
          if (ids.some((x) => pendingOrigDel.has(x))) { lastBundleSig = ''; lastBundleAt = 0; }
          setTimeout(syncAlarmIndicator, 60);
        }
        collectedAlarms = collectedAlarms.filter((x) => x.key !== entry.key);
        hasNewAlarm = collectedAlarms.some((x) => !x.seen);
        setAlarmDot();
        row.setAttribute('data-removing', '1');
        row.setAttribute('aria-hidden', 'true');
        // 바깥 클릭 판정(pop.contains)이 끝난 뒤에 지워야 알림창이 닫히지 않는다
        setTimeout(() => {
          if (pop.getAttribute('data-open') !== '1') return;
          const lst = pop.querySelector('.dcc-alarm-list'), top = lst.scrollTop;
          renderAlarmList(pop);
          lst.scrollTop = top;   // 삭제해도 보던 위치 유지
        }, 240);
        const left = collectedAlarms.length;
        pop.querySelector('.dcc-alarm-clear').disabled = !left;
        setAlarmCount(pop.querySelector('.dcc-alarm-count'), collectedAlarms.filter((x) => !x.seen).length);
        return;
      }

      if (e.target.closest('.dcc-alarm-clear')) {
        let queued = false;
        for (const x of collectedAlarms) {   // 원문 목록에서도 모두 삭제한다
          clearedAlarmKeys.add(x.key);
          if (queueOriginalDel(x, x.href).some((id) => pendingOrigDel.has(id))) queued = true;
        }
        flushOriginalDel();
        if (queued) { lastBundleSig = ''; lastBundleAt = 0; }
        setTimeout(syncAlarmIndicator, 60);
        collectedAlarms = [];
        hasNewAlarm = false;
        setAlarmDot();
        renderAlarmList(pop);
        return;
      }

      const item = e.target.closest('a.dcc-alarm-item');
      // 알림을 눌러 확인하면 목록에서 지운다 (새 탭으로 열어도 확인한 것으로 본다; 가운데 클릭은 auxclick 이라 여기 안 온다)
      if (item && item._alarm && !e.defaultPrevented) {
        const ck = item._alarm.key;
        clearedAlarmKeys.add(ck);
        {   // 원문 알림도 확인 처리: 목록이 닫혀 있으면 몰래 열어서 처리
          const ids = queueOriginalDel(item._alarm, item.getAttribute('href'));
          flushOriginalDel();
          if (ids.some((x) => pendingOrigDel.has(x))) { lastBundleSig = ''; lastBundleAt = 0; }
        }
        collectedAlarms = collectedAlarms.filter((x) => x.key !== ck);
        hasNewAlarm = collectedAlarms.some((x) => !x.seen);
        setAlarmDot();
        setTimeout(syncAlarmIndicator, 60);   // 원문 목록을 읽어(필요하면 몰래 열어) 확인 처리까지 바로 진행
        setTimeout(() => {   // 바깥 클릭 판정이 끝난 뒤 다시 그린다
          if (pop.getAttribute('data-open') !== '1') return;
          const lst = pop.querySelector('.dcc-alarm-list'), top = lst.scrollTop;
          renderAlarmList(pop);
          lst.scrollTop = top;
        }, 0);
      }
      if (!item || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const entry = item._alarm;
      const href = item.href;
      // 글/댓글 알림은 페이지를 떠나지 않고 제목 미리보기로 연다 (댓글 알림이면 댓글 위치로 이동)
      const focusComments = (entry && alarmKind(entry.body, entry).kind !== 'etc') || /#.*(?:comment|cmt|reply)/i.test(href);
      if (DCC_BRIDGE.openPreview(href, { fromAlarm: true, focusComments })) {
        e.preventDefault();
        e.stopPropagation();
        reopenAlarmAfterPreview = false;   // 알림 하나를 확인하면 알림창을 닫고, 미리보기를 닫아도 목록으로 돌아오지 않는다
        closeAlarmPopover();
      } else {
        closeAlarmPopover();   // 미리보기로 열지 않는 알림도 확인하면 알림창을 닫는다
      }
    });

    document.documentElement.appendChild(pop);   // 확장패널(알림창)은 리퀴드글래스 대신 투명한 반투명 유리(CSS)
    return pop;
  }

  // 미리보기를 닫으면, 알림에서 열었던 경우 알림 목록으로 복귀
  { const prev = DCC_BRIDGE.previewClosed; DCC_BRIDGE.previewClosed = () => {
      prev();
      if (!reopenAlarmAfterPreview) return;
      reopenAlarmAfterPreview = false;
      setTimeout(() => { if (!DCC_BRIDGE.previewOpen()) openAlarmPopover(); }, 160);
  }; }

  { const prev = DCC_BRIDGE.closeFloating; DCC_BRIDGE.closeFloating = () => { prev(); reopenAlarmAfterPreview = false; closeAlarmPopover(); }; }

  function buildTabUrl(label, origEl) {
    const url = new URL(location.href);
    url.hash = '';
    url.searchParams.delete('page');
    if (label !== '공지' && (root.hasAttribute('data-dcc-notice') || shownLabel === '공지' || isNoticeUrl(location.href))) {
      const gid = url.searchParams.get('id');
      url.search = '';
      if (gid) url.searchParams.set('id', gid);
    }
    if (label === '전체') {
      url.searchParams.delete('recommend');
      url.searchParams.delete('concept');
      url.searchParams.delete('exception_mode'); url.searchParams.delete('notice');
      return url.toString();
    }
    url.searchParams.delete('recommend');
    url.searchParams.delete('concept');
    url.searchParams.delete('exception_mode'); url.searchParams.delete('notice');
    const curGall = extractGallId(location.href);
    for (const raw of [
      origEl?.tagName === 'A' ? origEl.href : '',
      origEl?.closest?.('a[href]')?.href || '',
      origEl?.querySelector?.('a[href]')?.href || '',
      origEl?.getAttribute?.('data-href') || '',
      origEl?.dataset?.href || origEl?.dataset?.url || ''
    ]) {
      const t = (raw || '').trim();
      if (!t || t.startsWith('javascript:') || /^[#\s]*$/.test(t)) continue;
      try {
        const resolved = new URL(t, location.href);
        // 스와이프로 다른 갤러리로 이동한 뒤에는 원래 페이지의 링크를 쓰지 않음
        if (extractGallId(resolved.toString()) !== curGall) continue;
        if (resolved.pathname !== location.pathname || resolved.search !== location.search) return resolved.toString();
      } catch (_) {}
    }
    if (label === '공지') url.searchParams.set('notice', '1');
    else url.searchParams.set('recommend', '1');
    return url.toString();
  }

  function noticeUrlKey() {
    try {
      const el = boundControls?.['공지'];
      let raw = el?.tagName === 'A' ? el.href : (el?.closest?.('a[href]')?.href || el?.querySelector?.('a[href]')?.href || '');
      if (!raw || raw.startsWith('javascript:') || raw.endsWith('#')) {
        try { raw = sessionStorage.getItem('dcc-notice-url') || ''; } catch (_) { raw = ''; }
        if (raw && extractGallId(raw) !== extractGallId(location.href)) raw = '';
      }
      if (!raw) return '';
      const u = new URL(raw, location.href); u.hash = ''; u.searchParams.delete('page');
      return u.toString();
    } catch (_) { return ''; }
  }
  function storedNoticeKey() {
    try {
      const raw = sessionStorage.getItem('dcc-notice-url') || '';
      if (!raw || extractGallId(raw) !== extractGallId(location.href)) return '';
      const u = new URL(raw, location.href); u.hash = ''; u.searchParams.delete('page');
      return u.toString();
    } catch (_) { return ''; }
  }
  function isNoticeUrl(targetUrl) {
    try {
      const u = new URL(targetUrl || location.href, location.href);
      if (u.searchParams.get('exception_mode') === 'notice' || u.searchParams.get('notice') === '1') return true;
      u.hash = ''; u.searchParams.delete('page');
      const cur = u.toString();
      const nk = noticeUrlKey();
      if (nk && cur === nk) return true;
      const sk = storedNoticeKey();
      return !!sk && cur === sk;
    } catch (_) { return false; }
  }
  // 공지 버튼을 사이트 쪽 동작에 맡겨 이동한 경우: 도착한 주소를 공지 주소로 기억한다
  function adoptPendingNotice() {
    try {
      const p = +sessionStorage.getItem('dcc-notice-pending') || 0;
      if (!p) return;
      sessionStorage.removeItem('dcc-notice-pending');
      if (Date.now() - p < 10000) sessionStorage.setItem('dcc-notice-url', location.href);
    } catch (_) {}
  }
  // 공지 화면으로 확인되면, 그 전에 '쓰레기 줄'로 잘못 숨겨 둔 줄을 되살린다
  function revealNoticeRows() {
    try {
      for (const box of document.querySelectorAll(LIST_SEL)) {
        for (const row of box.children) row.removeAttribute('data-dcc-hide');
      }
    } catch (_) {}
  }

  // 공지 탭에서는 공지 줄이 곧 내용이므로 '쓰레기 줄 숨기기'를 끈다
  function syncNoticeAttr(u) {
    let on = false;
    try { on = isNoticeUrl(u || location.href); } catch (_) {}
    if (on !== root.hasAttribute('data-dcc-notice')) {
      if (on) { root.setAttribute('data-dcc-notice', ''); revealNoticeRows(); } else root.removeAttribute('data-dcc-notice');
    }
    return on;
  }

  function labelFromUrl(targetUrl) {
    try {
      const u = new URL(targetUrl || location.href, location.href);
      const sp = u.searchParams;
      if (isNoticeUrl(u.toString())) return '공지';
      return sp.get('recommend') === '1' || sp.get('concept') === '1' || sp.get('exception_mode') === 'recommend' || /\/recommend(?:\/|$)/i.test(u.pathname)
        ? '개념글' : '전체';
    } catch (_) { return '전체'; }
  }

  function getActiveNavLabel(controls) {
    if (switched || Date.now() - lastSwitchAt < 3500) return shownLabel || labelFromUrl(location.href);
    { const l = labelFromUrl(location.href); if (l === '개념글' || l === '공지') return l; }
    const el = controls['개념글'];
    if (el) {
      const cls = `${el.className || ''} ${el.parentElement?.className || ''}`;
      if (/(?:^|[\s_-])(on|active|selected|current)(?:$|[\s_-])/i.test(cls) ||
          ['true'].includes(el.getAttribute('aria-selected') || el.getAttribute('aria-current') || el.parentElement?.getAttribute('aria-selected') || '')) {
        return '개념글';
      }
    }
    return '전체';
  }

  // ── 말머리(카테고리) 탭: 갤러리마다 다르므로 목록과 함께 캐시하고 스와이프 때 통째로 교체 ──
  function stripDccAttrs(root) {
    for (const n of [root, ...root.querySelectorAll('*')]) {
      for (const a of Array.from(n.attributes)) {
        if (/^data-dcc/.test(a.name) || a.name === 'data-dc-preview-read') n.removeAttribute(a.name);
      }
    }
  }

  // 말머리 링크 규칙이 사이트와 달라도 찾도록: 목록 바로 위쪽에서 '전체'를 포함한 짧은 항목 3개 이상의 줄을 말머리 탭으로 추정
  function guessCateBar(doc, box) {
    if (!box) return null;
    const SKIP = /^(SCRIPT|STYLE|LINK|META|NOSCRIPT|HEADER|FOOTER|IFRAME|SVG)$/i;
    let node = box;
    for (let d = 0; node && node !== doc.body && d < 6; d++, node = node.parentElement) {
      for (let el = node.previousElementSibling; el; el = el.previousElementSibling) {
        if (SKIP.test(el.tagName) || el.classList.contains('dcc-sp') || isFloatingUi(el) || el.contains(box) || el.closest('[data-dcc-cate-off],[data-dcc-top-hide]')) continue;
        const items = Array.from(el.querySelectorAll('a,button,li')).filter((e) => !e.querySelector('a,button,li'));
        const labels = items.map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
        if (labels.length < 3 || labels.length > 60 || labels.join('').length > 260) continue;
        if (labels.some((t) => t.length > 14) || labels.includes('개념글') || labels.includes('공지')) continue;
        if (!labels.includes('전체')) continue;
        return el;
      }
    }
    return null;
  }

  // 말머리 탭: 목록 위쪽의 '전체'를 품은 짧은 항목 줄을 말머리 탭으로 본다 (guessCateBar)
  function findCateBar(doc, box) {
    return guessCateBar(doc, box);
  }

  // 갤러리 ID별 말머리 탭 저장소: 갤러리 제목처럼 갤러리에 묶어 저장해 두고, 갤러리를 넘길 때 함께 바꾼다.
  // (가져온 페이지에 말머리가 없어도, 직접 열어 본 적 있는 갤러리는 저장본으로 바로 교체된다)
  // 말머리를 골라 둔 주소(headid·search_head)인가. 그 화면의 말머리 탭에는 '고른 말머리' 강조가 박혀 있어서,
  // 그대로 갤러리별 저장본으로 남기면 나중에 그 갤러리로 넘어갈 때 '전체'가 아닌 옛 선택 상태로 뜬다.
  // → 말머리를 고른 주소에서는 저장본을 만들지도, 덮어쓰지도 않는다(저장본은 항상 기본 상태 화면에서만 갱신).
  const hasHeadParam = (u) => {
    try {
      const sp = new URL(u || location.href, location.href).searchParams;
      for (const k of ['headid', 'search_head', 'head']) { const v = sp.get(k); if (v && v !== '0' && v !== '-1') return true; }
    } catch (_) {}
    return false;
  };
  const GALL_CATE_KEY = 'dcc_gall_cate_v1';
  let gallCateMap = null;
  function gallCateLoad() {
    if (gallCateMap) return gallCateMap;
    try { gallCateMap = JSON.parse(localStorage.getItem(GALL_CATE_KEY) || '{}') || {}; } catch (_) { gallCateMap = {}; }
    return gallCateMap;
  }
  function gallCateSave(gallId, cate) {
    if (!gallId || !cate?.sig) return;
    const m = gallCateLoad();
    if (m[gallId]?.html === cate.sig && m[gallId]?.className === cate.className) return;
    delete m[gallId];
    m[gallId] = { tag: cate.tag, className: cate.className, html: cate.sig };
    const ids = Object.keys(m);
    while (ids.length > 60) delete m[ids.shift()];
    try { localStorage.setItem(GALL_CATE_KEY, JSON.stringify(m)); } catch (_) {}
  }
  // 말머리가 없어진 갤러리의 옛 말머리 저장본을 지운다(저장본은 한 번 저장되면 계속 쓰여서, 말머리를 없앤 갤러리에도 옛 말머리가 붙었다)
  function gallCateForget(gallId) {
    if (!gallId) return;
    const m = gallCateLoad();
    if (!(gallId in m)) return;
    delete m[gallId];
    try { localStorage.setItem(GALL_CATE_KEY, JSON.stringify(m)); } catch (_) {}
  }
  function gallCateGet(gallId) {
    const v = gallId && gallCateLoad()[gallId];
    if (!v?.html) return null;
    const tpl = document.createElement('div');
    tpl.innerHTML = v.html;
    return { tag: v.tag || 'div', className: v.className || '', nodes: Array.from(tpl.childNodes), sig: v.html };
  }
  // 직접 열어 본 갤러리 페이지의 말머리(진짜 값)를 저장. 스와이프로 바뀐 뒤에는 화면 값이 신뢰 불가라 건너뜀.
  let lastCateCapture = 0;
  function captureCate() {
    if (switched || hasHeadParam(location.href) || Date.now() - lastCateCapture < 3000) return;
    const bar = document.querySelector('[data-dcc-cate]:not([data-dcc-cate-off])');
    if (!bar?.isConnected || !bar.children.length) {
      // 직접 열어 다 불러온 화면에 말머리 줄이 정말 없으면 옛 저장본을 지운다
      const box0 = findBox();
      if (document.readyState === 'complete' && box0 && box0.children.length && !findCateBar(document, box0)) {
        lastCateCapture = Date.now();
        gallCateForget(extractGallId(location.href));
      }
      return;
    }
    lastCateCapture = Date.now();
    gallCateSave(extractGallId(location.href), extractCate(document));
  }

  function extractCate(doc) {
    try {
      const bar = findCateBar(doc, doc.querySelector(LIST_SEL));
      if (!bar) return null;
      const clone = bar.cloneNode(true);
      stripDccAttrs(clone);
      return { tag: bar.tagName.toLowerCase(), className: bar.className || '', nodes: Array.from(clone.childNodes), sig: clone.innerHTML };
    } catch (_) { return null; }
  }

  // 말머리 탭이 몇 겹의 빈 래퍼 안에 있으면 래퍼째로 숨겨서 빈 여백이 남지 않게 한다
  function cateHost(bar) {
    const box = findBox();
    let host = bar;
    for (let i = 0; i < 3; i++) {
      const p = host.parentElement;
      if (!p || p === document.body || p === document.documentElement || p.children.length !== 1 || (box && p.contains(box))) break;
      host = p;
    }
    return host;
  }

  function markCateBar() {
    const cur = document.querySelector('[data-dcc-cate]');
    if (cur?.isConnected) return cur;
    const box = findBox();
    if (!box) return null;
    const bar = findCateBar(document, box);
    if (bar) bar.setAttribute('data-dcc-cate', '');
    return bar;
  }

  // 모바일 말머리 탭은 href 가 javascript:headText_change(번호) 인데, 이 함수는 처음 열린 갤러리 기준으로 이동한다.
  // 갤러리를 넘긴 뒤에는 지금 갤러리 주소로 직접 이동한다 (개념글 화면이면 recommend=1 유지, '전체'는 headid 없이).
  const HEAD_CHANGE_RE = /headText_change\(\s*['"]?(-?\d*)['"]?\s*\)/;
  document.addEventListener('click', (e) => {
    if (!switched || e.defaultPrevented || e.button) return;
    const a = e.target?.closest?.('[data-dcc-cate]:not([data-dcc-cate-off]) a[href*="headText_change"]');
    const m = a && HEAD_CHANGE_RE.exec(a.getAttribute('href') || '');
    if (!m) return;
    try {
      const u = new URL(normalizeGalleryUrl(location.href), location.href);
      if (/[?&]recommend=1(?:&|$)/.test(location.search)) u.searchParams.set('recommend', '1');
      if (m[1] !== '') u.searchParams.set('headid', m[1]);
      e.preventDefault();
      e.stopImmediatePropagation();
      location.assign(u.toString());
    } catch (_) {}
  }, true);

  // 말머리 탭(.mal-sw-wrap)은 사이트가 Swiper(#swiper-headtxt)로 가로 이동을 처리한다.
  // 갤러리를 넘기며 줄 안쪽을 새 노드로 갈아 끼우면 Swiper 가 사라져(옛 인스턴스는 떨어진 노드에 매달림) 밀리지 않았다
  // → 갈아 끼우기 전에 옛 Swiper 를 정리하고, 끼운 뒤 사이트의 headtxt_slide() 로 다시 붙인다.
  const cateWin = () => (typeof unsafeWindow !== 'undefined' && unsafeWindow) || window;
  const swiperOf = (el) => { try { return el ? ((el.wrappedJSObject || el).swiper || null) : null; } catch (_) { return null; } };
  const cateKeyOfRoot = (root) => Array.from(root.querySelectorAll('a')).map((a) =>
    `${a.getAttribute('href') || ''}|${(a.textContent || '').replace(/\s+/g, ' ').trim()}|${a.closest('li')?.classList.contains('on') ? 1 : 0}`).join('\n');
  function cateKeyOfNodes(nodes) {
    const t = document.createElement('div');
    for (const n of nodes) t.appendChild(document.importNode(n, true));
    return cateKeyOfRoot(t);
  }
  function destroyCateSwipers(bar) {
    for (const el of bar.querySelectorAll('.swiper-container')) { try { swiperOf(el)?.destroy?.(true, true); } catch (_) {} }
  }
  function reviveCateSwiper(bar) {
    const run = () => {
      try {
        const el = bar.querySelector('.swiper-container');
        if (!el || !el.isConnected || swiperOf(el)) return;
        const w = cateWin();
        if (typeof w.headtxt_slide === 'function') w.headtxt_slide();   // 사이트가 처음 만들 때 쓰는 함수 그대로
        if (!swiperOf(el) && w.Swiper) {   // 함수가 없거나 만들지 못하면 같은 모양으로 직접
          const on = Array.from(el.querySelectorAll('.swiper-slide')).findIndex((x) => x.classList.contains('on'));
          const opt = { slidesPerView: 'auto', freeMode: true, observer: true, observeParents: true, initialSlide: Math.max(0, on) };
          new w.Swiper(el.wrappedJSObject || el, typeof cloneInto === 'function' ? cloneInto(opt, w) : opt);
        }
      } catch (_) {}
    };
    requestAnimationFrame(() => requestAnimationFrame(run));
    setTimeout(run, 300);   // 레이아웃이 아직 잡히기 전이면 한 번 더
  }

  function applyCateBar(cate) {
    const box = findBox();
    if (!box) return;
    let bar = markCateBar();

    if (!cate) {
      // 이동한 갤러리에 말머리가 없으면 이전 갤러리의 말머리를 비우고 숨긴다
      if (bar && !bar.hasAttribute('data-dcc-cate-off')) {
        cateHost(bar).setAttribute('data-dcc-cate-off', '');
        bar.setAttribute('data-dcc-cate-off', '');
        destroyCateSwipers(bar);
        bar.replaceChildren();
      }
      return;
    }

    if (!bar) {
      bar = document.createElement(cate.tag || 'div');
      bar.setAttribute('data-dcc-cate', '');
      bar.setAttribute('data-dcc-top', '');
      const snapAnchor = box.closest?.('#dcc-snap') || box;   // 스크롤러 안이면 스크롤러 앞에 둔다(말머리가 목록과 함께 옆으로 밀리지 않게)
      (snapAnchor.parentElement || document.body).insertBefore(bar, snapAnchor);
    } else if (!bar.hasAttribute('data-dcc-cate-off')) {
      const cur = bar.cloneNode(true);
      stripDccAttrs(cur);
      if (cur.innerHTML === cate.sig) return;   // 같은 내용이면 건드리지 않음 (깜빡임/불필요한 재도색 방지)
      // Swiper 가 붙으면 줄의 style·class 가 바뀌어 sig 가 달라지므로, 링크·글자·선택 상태로 한 번 더 비교한다
      if (cateKeyOfRoot(bar) === cateKeyOfNodes(cate.nodes)) {
        if (!swiperOf(bar.querySelector('.swiper-container'))) reviveCateSwiper(bar);
        return;
      }
    }

    for (const el of document.querySelectorAll('[data-dcc-cate-off]')) el.removeAttribute('data-dcc-cate-off');
    if (bar.className !== cate.className) bar.className = cate.className;
    destroyCateSwipers(bar);
    const frag = document.createDocumentFragment();
    for (const n of cate.nodes) frag.appendChild(document.importNode(n, true));
    bar.replaceChildren(frag);
    bar.scrollLeft = 0;
    reviveCateSwiper(bar);
  }

  function parseList(html, { fallbackTitle = '', expectedGallId = '', targetUrl = '' } = {}) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (!verifyParsedGalleryId(doc, targetUrl, expectedGallId)) return null;
    const nextBox = doc.querySelector(LIST_SEL);
    const gallTitle = fallbackTitle || extractGalleryTitleFromDoc(doc, expectedGallId);
    if (!nextBox?.children.length) {
      // 공지 화면: 글 목록(ul.gall-detail-lst) 없이 공지 줄(#notice_list > li.notice)만 있다
      const nl = isNoticeUrl(targetUrl) ? doc.getElementById('notice_list') : null;
      const noticeRows = nl ? Array.from(nl.children).filter((li) => li.matches('li.notice')) : [];
      if (!noticeRows.length) return null;
      return {
        notice: true,
        gallId: expectedGallId || extractGallId(targetUrl),
        rows: [],
        noticeRows,
        title: doc.title || '',
        gallTitle,
        cate: undefined,
        paging: null,
        ts: Date.now()
      };
    }
    return {
      gallId: expectedGallId || extractGallId(targetUrl),
      rows: Array.from(nextBox.children),
      title: doc.title || '',
      gallTitle,
      cate: (() => { const c = extractCate(doc); if (c && !hasHeadParam(targetUrl) && (expectedGallId || extractGallId(targetUrl))) gallCateSave(expectedGallId || extractGallId(targetUrl), c); return c; })(),
      paging: extractPaging(doc),
      ts: Date.now()
    };
  }

  // 전체·개념글·공지 탭: 손가락이 닿는 순간 미리 받기 시작한다 (캐시가 없으면 누를 때 서버에서 페이지를 받느라 대기하던 시간을 줄임)
  function warmTab(label, origEl) {
    try {
      if (!document.body || document.hidden || navigator.onLine === false || DCC_BRIDGE.rateLimitMs() > 0) return;
      const u = buildTabUrl(label, origEl);
      if (!u) return;
      const k = keyOf(u);
      if (k === keyOf(location.href) || tabCache.has(k) || tabInflight.has(k)) return;
      loadTab(u, { warm: true, expectedGallId: extractGallId(location.href) });
    } catch (_) {}
  }

  function loadTab(url, { force = false, urgent = false, warm = false, fallbackTitle = '', expectedGallId = '' } = {}) {
    const key = keyOf(url);
    const resolvedGallId = expectedGallId || extractGallId(url);
    const cached = tabCache.get(key);
    const cachedOk = cached && (!resolvedGallId || !cached.gallId || cached.gallId === resolvedGallId);

    if (!force && cachedOk) return Promise.resolve(cached);
    // 강제 재요청이라도 방금 받은 데이터면 서버에 다시 묻지 않음
    if (force && cachedOk && Date.now() - cached.ts < FORCE_MIN_MS) return Promise.resolve(cached);
    if (tabInflight.has(key)) return tabInflight.get(key);

    // 이미 받아 둔 응답(말머리 준비 때)이 있으면 다시 요청하지 않는다
    const held = force ? null : htmlHold.get(key);
    if (held) htmlHold.delete(key);
    const source = held && Date.now() - held.ts < HOLD_MS
      ? Promise.resolve(held.html)
      : fetch(url, {
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
        priority: (urgent || warm) ? 'high' : 'low',   // warm: 밀기 시작과 함께 받는 이웃 슬롯
        ...(force ? { cache: 'no-cache' } : {})
      }).then((res) => {
        if (res.ok) return res.text();
        if (res.status === 429) DCC_BRIDGE.noteRateLimit(30000);
        return Promise.reject(new Error(`HTTP ${res.status}`));
      });
    const req = source
      .then((html) => new Promise((resolve) => {
        const run = () => {
          const entry = parseList(html, {
            fallbackTitle,
            expectedGallId: resolvedGallId,
            targetUrl: url
          });
          if (entry) cacheSet(key, entry);
          resolve(entry);
        };
        // warm 은 손이 닿아 있어도 기다리지 않고 유휴 때 바로 파싱한다(idleQuiet 은 손 뗀 뒤 0.9초까지 미뤄서, 손 떼자마자 바뀔 때 못 쓴다). 파싱 중에 urgent 요청이 오면 같은 약속을 받는다.
        urgent ? run() : warm ? idle(run) : idleQuiet(run);
      }))
      .catch(() => null)
      .finally(() => tabInflight.delete(key));

    tabInflight.set(key, req);
    return req;
  }

  // 갤러리 슬라이드 전환의 '미리 준비': 글목록은 받지 않고 갤러리 제목·말머리 탭만 준비한다.
  // · 제목은 고정 갤러리 목록이 이미 알고 있어 요청이 필요 없다.
  // · 말머리는 ① 받아 둔 목록 캐시 ② 갤러리별 저장본이 있으면 요청 없이 끝나고, 둘 다 없을 때만 페이지를 한 번 받아 말머리만 뽑는다.
  // · 그때 받은 응답은 글목록을 뽑지 않고(파싱 전 글자로) 잠깐 들고 있다가 이동이 끝난 뒤 loadTab 이 이어서 쓴다.
  function holdHtml(key, html) {
    const now = Date.now();
    for (const [k, v] of htmlHold) if (now - v.ts > HOLD_MS) htmlHold.delete(k);
    htmlHold.set(key, { html, ts: now });
    while (htmlHold.size > 2) htmlHold.delete(htmlHold.keys().next().value);
  }

  function ensureGalleryMeta(url, { fallbackTitle = '', expectedGallId = '' } = {}) {
    const key = keyOf(url);
    const gid = expectedGallId || extractGallId(url);
    const hit = tabCache.get(key);
    const base = { gallTitle: fallbackTitle || hit?.gallTitle || '', cate: null };
    if (hit && (!gid || !hit.gallId || hit.gallId === gid) && hit.cate !== undefined) {
      return Promise.resolve({ ...base, cate: hit.cate || gallCateGet(gid) || null });
    }
    const saved = gallCateGet(gid);
    if (saved) return Promise.resolve({ ...base, cate: saved });
    if (metaInflight.has(key)) return metaInflight.get(key);
    if (DCC_BRIDGE.rateLimitMs() > 0 || navigator.onLine === false) return Promise.resolve(base);

    const req = fetch(url, { credentials: 'include', priority: 'high' })   // 말머리가 빠질 수 있는 XHR 머리글은 붙이지 않는다
      .then((res) => {
        if (res.ok) return res.text();
        if (res.status === 429) DCC_BRIDGE.noteRateLimit(30000);
        return Promise.reject(new Error(`HTTP ${res.status}`));
      })
      .then((html) => new Promise((resolve) => idle(() => {
        try {
          const doc = new DOMParser().parseFromString(html, 'text/html');
          if (!verifyParsedGalleryId(doc, url, gid)) { resolve(base); return; }
          holdHtml(key, html);
          const cate = extractCate(doc);
          if (cate && !hasHeadParam(url) && gid) gallCateSave(gid, cate);
          resolve({ gallTitle: base.gallTitle || extractGalleryTitleFromDoc(doc, gid), cate });
        } catch (_) { resolve(base); }
      })))
      .catch(() => base)
      .finally(() => metaInflight.delete(key));
    metaInflight.set(key, req);
    return req;
  }

  const cleanRow = (row) => {
    row.removeAttribute('data-dcc-hide');
    row.removeAttribute('data-cc');
    row.removeAttribute('data-dcc-new');
  };

  function snapshotCurrent() {
    if (root.hasAttribute('data-dcc-notice')) return;   // 공지 화면에선 숨겨 둔 일반 글 목록을 이 주소의 캐시로 남기지 않는다
    const box = findBox();
    if (!box?.children.length) return;
    const k = shownKey || keyOf(location.href);
    // 1페이지가 아니었던 화면(확장했거나 page가 1이 아닌 주소)은 캐시에 남기지 않고 지운다
    if (!isFirstPageView(box)) { tabCache.delete(k); return; }
    // 이미 화면과 같거나 더 새로운 캐시가 있으면 통째로 다시 복제하지 않음
    const ex = tabCache.get(k);
    if (ex && ex.ts >= listStamp) return;
    const curId = extractGallId(location.href);
    cacheSet(k, {
      gallId: curId,
      rows: Array.from(box.children).map((r) => { const c = r.cloneNode(true); cleanRow(c); return c; }),
      title: document.title,
      gallTitle: activeGallTitle || extractGalleryTitleFromDoc(document, curId),
      cate: extractCate(document),
      paging: extractPaging(document),
      ts: listStamp
    });
  }

  const rowSig = (rows) => Array.from(rows, (r) => `${r.querySelector('a[href]')?.getAttribute('href') || ''}|${r.querySelector('.ct')?.textContent.trim() || ''}`).join('\n');

  let prefetchTimer = 0;
  let prefetchRetries = 0;
  function schedulePrefetch(delay = PREFETCH_DELAY_MS) {
    if (!PREFETCH_TABS) return;
    clearTimeout(prefetchTimer);
    prefetchTimer = setTimeout(() => idleQuiet(prefetchAllTabs), delay);
  }

  // 현재 갤러리의 전체/개념글 목록 미리 받기도 끈다(탭을 누르거나 스와이프할 때 받는다). 다시 켜려면 true
  const PREFETCH_TAB_LISTS = false;
  function prefetchAllTabs() {
    if (!PREFETCH_TAB_LISTS || !PREFETCH_TABS || !document.body || document.hidden || saveData() || navigator.onLine === false) return;
    const limited = DCC_BRIDGE.rateLimitMs();
    if (limited > 0) { schedulePrefetch(limited + 500); return; }   // 요청 제한 중엔 프리페치도 쉼
    // 하단 바(탭 링크 확정) 준비 전에는 잠시 대기 → 같은 탭을 다른 URL로 두 번 받는 것 방지
    if (!document.getElementById('dcc-floating-nav') && findTries < 12 && prefetchRetries++ < 5) {
      schedulePrefetch(900);
      return;
    }
    const cur = keyOf(location.href);
    const curId = extractGallId(location.href);
    for (const label of NAV_ITEMS) {
      const u = buildTabUrl(label, boundControls[label]);
      const k = keyOf(u);
      if (u && k !== cur && !tabCache.has(k) && !tabInflight.has(k)) idleQuiet(() => loadTab(u, { expectedGallId: curId }));
    }
    prefetchSwipeNeighbors();
  }

  const undim = () => { if (dimAnim) { try { dimAnim.cancel(); } catch (_) {} dimAnim = null; } };
  const dim = (box) => {
    if (!box?.animate) return;
    undim();
    dimAnim = box.animate([{ opacity: 1 }, { opacity: 0.65 }], { duration: 110, fill: 'forwards' });
  };

  function playEnter(box, dir, startOffset = 28, startOpacity = 0.3) {
    if (!box.animate) return;
    if (enterAnim) { try { enterAnim.cancel(); } catch (_) {} }
    box.style.transform = '';
    box.style.opacity = '';
    enterAnim = box.animate(
      [
        { opacity: startOpacity, transform: `translate3d(${dir * startOffset}px,0,0)` },
        { opacity: 1, transform: 'translate3d(0,0,0)' }
      ],
      { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  }

  function playTitleEnter(titleEls, dir, startOffset = 28, startOpacity = 0.3) {
    for (const el of titleEls) {
      if (!el?.animate) continue;
      el.style.transform = '';
      el.style.opacity = '';
      el.animate(
        [
          { opacity: startOpacity, transform: `translate3d(${dir * startOffset}px,0,0)` },
          { opacity: 1, transform: 'translate3d(0,0,0)' }
        ],
        { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
    }
  }

  // 스와이프 전환: 글목록이 이동이 끝난 뒤에 도착하면 상단 글부터 차례로 짙어지며 나타난다(위는 진하고 아래로 갈수록 옅은 그라데이션이 내려간다).
  // 줄마다 투명도만 움직여서(컴포지터에서 진행) 목록 전체에 마스크를 씌우는 것보다 가볍다.
  const REVEAL = { step: 20, maxRows: 16, dur: 260, pageDelay: 240 };   // 줄 사이 지연(ms) · 지연을 키우는 줄 수(그 아래는 화면 밖) · 줄 하나가 나타나는 시간(ms) · 페이지 번호 줄 지연(ms)
  function playReveal(box, pagingEls) {
    if (enterAnim) { try { enterAnim.cancel(); } catch (_) {} enterAnim = null; }
    box.style.transform = '';
    box.style.opacity = '';
    const rows = box.children;
    const n = Math.min(rows.length, REVEAL.maxRows + 4);   // 화면 밖 줄까지 애니메이션을 걸지 않는다(동시 애니메이션 수 ↓)
    for (let i = 0; i < n; i++) {
      if (!rows[i].animate) break;
      rows[i].animate([{ opacity: 0 }, { opacity: 1 }], { duration: REVEAL.dur, delay: Math.min(i, REVEAL.maxRows) * REVEAL.step, easing: 'ease-out', fill: 'backwards' });
    }
    for (const el of pagingEls) {
      if (el?.animate) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, delay: REVEAL.pageDelay, easing: 'ease-out', fill: 'backwards' });
    }
  }

  // XHR 헤더로 받은 응답에 말머리가 빠져 있을 수 있어, 갤러리를 넘겼는데 말머리를 못 찾았으면
  // 일반 요청으로 한 번만 더 확인한다 (항목당 1회, 요청 제한 중엔 건너뜀).
  const cateRechecked = new Set();
  function recheckCate(entry, url) {
    entry.cateChecked = true;
    const gid = entry.gallId || extractGallId(url);
    if (gid) { if (cateRechecked.has(gid)) return; cateRechecked.add(gid); }
    if (DCC_BRIDGE.rateLimitMs() > 0 || document.hidden) return;
    const k = keyOf(url);
    fetch(url, { credentials: 'include', priority: 'low' })
      .then((res) => (res.ok ? res.text() : ''))
      .then((html) => {
        if (!html) return;
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const cate = extractCate(doc);
        if (!cate) {
          // 일반 요청으로 받은 진짜 화면에 말머리가 없다 → 옛 저장본을 지우고 화면에 남은 옛 말머리도 걷는다
          if (gid && !hasHeadParam(url) && doc.querySelector(LIST_SEL)) {
            gallCateForget(gid);
            entry.cate = null;
            if (shownKey === k) applyCateBar(null);
          }
          return;
        }
        entry.cate = cate;
        if (shownKey === k) applyCateBar(cate);
      })
      .catch(() => {});
  }

  // 목록 아래의 페이지 표기(현재 페이지 번호/화살표)를 전환한 목록(1페이지)에 맞춘다.
  // 페이지 표기는 목록 밖 요소라 행만 바꾸면 이전 페이지 표기가 그대로 남는다.
  const PAGING_SEL = '[class*="paging"],[class*="pagination"],[class*="pageing"],[class*="page_nav"],[class*="page-nav"],[class*="pagenav"],[class*="page_box"],[class*="page-box"],[class*="pagebox"],[class*="page_num"],[class*="page-num"],[class*="pagenum"],[class*="page_info"],[class*="page-info"],[id*="paging"],[id*="pagination"],[id*="page_nav"]';
  // 전환 한 번에 문서 전체 훑기가 서너 번 겹쳐 끊겼다: 같은 목록 상자·같은 요소가 아직 붙어 있으면 1초 동안 결과를 재사용한다
  let pagingMemo = null, pagingMemoAt = 0, pagingMemoBox = null;
  function findPagings(doc) {
    const box = doc.querySelector(LIST_SEL);
    if (!box) return [];
    const live = doc === document;
    if (live && pagingMemo && pagingMemoBox === box && performance.now() - pagingMemoAt < 1000 && pagingMemo.every((el) => el.isConnected)) return pagingMemo.slice();
    const cands = Array.from(doc.querySelectorAll(PAGING_SEL)).filter((el) =>
      !el.contains(box) && !box.contains(el) &&
      (box.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      !(live && (isFloatingUi(el) || el.closest('#dc-preview-overlay,[data-dcc-cate]'))));
    const outer = cands.filter((el) => !cands.some((o) => o !== el && o.contains(el)));
    const found = outer.slice(0, 4);
    if (live) { pagingMemo = found; pagingMemoBox = box; pagingMemoAt = performance.now(); return found.slice(); }
    return found;
  }

  function extractPaging(doc) {
    try {
      const list = findPagings(doc);
      if (!list.length) return null;
      return list.map((el) => { const c = el.cloneNode(true); stripDccAttrs(c); return c; });
    } catch (_) { return null; }
  }

  // 이벤트가 붙은 기존 요소는 유지하고 글자·속성만 맞춘다 (요소를 통째로 바꾸면 화살표 동작이 끊길 수 있다)
  function syncNode(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.replaceWith(b.cloneNode(true)); return; }
    if (a.nodeType === 3 || a.nodeType === 8) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    if (a.nodeType !== 1) return;
    for (const at of Array.from(a.attributes)) {
      if (!b.hasAttribute(at.name) && at.name !== 'style' && !at.name.startsWith('data-dcc')) a.removeAttribute(at.name);
    }
    for (const at of Array.from(b.attributes)) {
      if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
    }
    const ac = Array.from(a.childNodes), bc = Array.from(b.childNodes);
    if (ac.length !== bc.length) { a.replaceChildren(...bc.map((n) => n.cloneNode(true))); return; }
    for (let i = 0; i < ac.length; i++) syncNode(ac[i], bc[i]);
  }

  function syncPagings(fresh) {
    const live = findPagings(document);
    if (!live.length || !fresh?.length || live.length !== fresh.length) return;
    live.forEach((el, i) => syncNode(el, fresh[i]));
  }

  function applyPaging(entry, url) {
    if (entry.paging) { syncPagings(entry.paging); return; }
    // 저장된 표기가 없으면(확장된 상태에서 저장됐거나 응답에 없던 경우) 한 번만 일반 요청으로 받아 맞춘다
    if (entry.pagingChecked || DCC_BRIDGE.rateLimitMs() > 0 || document.hidden) return;
    entry.pagingChecked = true;
    const target = url || location.href;
    const k = keyOf(target);
    fetch(target, { credentials: 'include', priority: 'low' })
      .then((res) => (res.ok ? res.text() : ''))
      .then((html) => {
        if (!html) return;
        const p = extractPaging(new DOMParser().parseFromString(html, 'text/html'));
        if (!p) return;
        entry.paging = p;
        if (shownKey === k) syncPagings(p);
      })
      .catch(() => {});
  }

  // 확장으로 첫 목록 밖에 붙은 목록들 (스와이프 영역·이동 효과·확장 여부 판단에 쓴다)
  function extraBoxes(box) {
    if (!box) return [];
    return Array.from(document.querySelectorAll(LIST_SEL)).filter((el) =>
      el !== box && !el.contains(box) && !box.contains(el) && !el.hasAttribute('data-dcc-collapsed') && !isFloatingUi(el) && !el.closest('#dc-preview-overlay'));
  }

  // 전환할 때 확장된 목록은 새로고침 없이 접는다. 사이트가 쓰는 요소를 지우면 사이트 쪽 동작이 꼬이므로
  // 지우지 않고 숨기고, 숨겨진 목록에 사이트가 새 줄을 채워 넣으면 그때 옛 줄만 걷어내고 다시 보이게 한다.
  function collapseExpanded(box) {
    for (const el of extraBoxes(box)) {
      // 사이트가 붙인 확장 목록도 숨기지 않고 지운다. 지운 뒤에는 사이트의 '더보기' 번호가 어긋나므로 스크립트가 직접 처리한다(expandOwned)
      if (!el.hasAttribute('data-dcc-expanded')) expandOwned = true;
      el.remove();
    }
    refreshWriteFabExtras();   // 접었으니 글작성 버튼으로 되돌린다
  }

  function reviveCollapsed(el) {
    if (!el?.isConnected || !Array.from(el.children).some((c) => !c.hasAttribute('data-dcc-stale'))) return;
    for (const c of Array.from(el.children)) if (c.hasAttribute('data-dcc-stale')) c.remove();
    el.removeAttribute('data-dcc-collapsed');
    scheduleDecorate();
  }

  // 지금 화면이 1페이지 상태인가 (확장했거나 page가 1이 아니면 아님)
  function isFirstPageView(box) {
    if (extraBoxes(box).length) return false;
    try { return Number(new URL(location.href).searchParams.get('page') || 1) <= 1; } catch (_) { return true; }
  }

  // 탭/갤러리를 전환(스크립트가 목록을 교체)한 뒤의 '더보기(확장)' 버튼은 사이트 대신 직접 처리한다.
  // 사이트는 확장한 페이지 번호를 자기 안에 계속 기억해서(2, 3, 4 … 이어서 3·4·5·6·7로 늘어남) 전환 뒤에도 이어 붙는다.
  // 스크립트가 번호를 따로 세어 전환할 때마다 1페이지로 되돌리고, 확장은 항상 2페이지부터 붙인다.
  // 전환하기 전의 첫 확장은 사이트 동작 그대로 둔다.
  const pagingSnap = new Map();   // 페이지 번호 → 그 페이지를 붙였을 때의 하단 페이지 표기. 스택을 접을 때 표기를 되돌리는 데 쓴다 (탭을 전환하면 비운다)
  let expandOwned = false;   // 스택을 접은 뒤에는 사이트가 세던 확장 번호가 어긋나므로, 전환하지 않았어도 '더보기'를 스크립트가 직접 처리한다
  let expandPage = 1, expandBusy = false, expandGen = 0;   // expandGen: 전환할 때마다 올려서 옛 확장 요청이 새 상태를 건드리지 못하게 한다
  const pageOfHref = (href) => {
    try { return Math.max(1, Number(new URL(href, location.href).searchParams.get('page')) || 1); } catch (_) { return 1; }
  };

  // 주소의 ?page=N 을 지금 불러와 있는 페이지(expandPage)에 맞춘다 (사이트가 확장할 때 주소가 바뀌는 것과 같게)
  function syncUrlPage(page) {
    try {
      const u = new URL(location.href);
      if (page > 1) u.searchParams.set('page', String(page)); else u.searchParams.delete('page');
      if (u.toString() !== location.href) history.replaceState(history.state, '', u.toString());
    } catch (_) {}
  }

  // 확장 스택을 붙일 자리. 스와이프 래퍼(#dcc-snap) 안이 아니라 래퍼 바로 뒤에 붙인다. 래퍼는 미리보기를 열 때 해체되는데(snapEnsure), 그 안에 붙어 있던
  // 스택이 함께 버려져 '목록은 접히고 하단 페이지 번호만 그대로'가 됐다.
  const stackSlot = (el) => el?.closest?.('#dcc-snap') || el;

  function onemoreTarget(e) {
    if (!switched && !expandOwned) return null;   // expandOwned: 스택을 접은 뒤
    const btn = e.target?.closest?.('.onemore');
    if (!btn || isFloatingUi(btn) || btn.closest('#dc-preview-overlay,#dccon_wrap,.dccon-lywrap')) return null;
    const box = findBox();
    if (!box || btn.contains(box) || !(box.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING)) return null;   // 목록 아래의 버튼만
    return btn;
  }

  async function expandNextPage(btn) {
    if (expandBusy || DCC_BRIDGE.rateLimitMs() > 0) return;
    const box = findBox();
    if (!box) return;
    const token = navToken, gen = expandGen;
    const nextPage = expandPage + 1;
    const target = new URL(location.href);
    target.hash = '';
    target.searchParams.set('page', String(nextPage));
    expandBusy = true;
    btn.setAttribute('data-dcc-busy', '');
    try {
      const res = await fetch(target.toString(), { credentials: 'include' });
      if (res.status === 429) DCC_BRIDGE.noteRateLimit(30000);
      if (!res.ok) return;
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      if (token !== navToken || gen !== expandGen) return;   // 불러오는 사이에 전환했으면 버린다
      if (!verifyParsedGalleryId(doc, target.toString(), extractGallId(location.href))) return;
      const src = doc.querySelector(LIST_SEL);
      if (!src?.children.length) return;
      const seen = new Set();
      for (const l of document.querySelectorAll(LIST_SEL)) {
        if (l.hasAttribute('data-dcc-collapsed') || l.closest('#dc-preview-overlay') || isFloatingUi(l)) continue;   // 접힌(숨은) 목록의 옛 줄은 중복 판정에서 제외
        for (const r of l.children) {
          if (r.hasAttribute('data-dcc-stale')) continue;
          const h = r.querySelector('a[href]')?.getAttribute('href'); if (h) seen.add(h); }
      }
      const rows = Array.from(src.children)
        .filter((r) => { const h = r.querySelector('a[href]')?.getAttribute('href'); return !h || !seen.has(h); })   // 그사이 밀려 내려온 중복 글은 뺀다
        .map((r) => document.importNode(r, true));
      if (!rows.length) { expandPage = nextPage; syncUrlPage(expandPage); return; }   // 전부 중복이면 번호만 넘겨서 다음 클릭이 다음 페이지를 가져오게 한다 (같은 페이지에서 멈추지 않음)
      const holder = box.cloneNode(false);
      for (const a of Array.from(holder.attributes)) {
        if (a.name === 'id' || a.name === 'style' || a.name.startsWith('data-dcc')) holder.removeAttribute(a.name);
      }
      holder.setAttribute('data-dcc-expanded', '');
      holder.setAttribute('data-dcc-page', String(nextPage));   // 접을 때 어느 페이지까지 불러온 상태였는지 알기 위한 표시
      holder.append(...rows);
      stackSlot([box, ...extraBoxes(box)].pop()).insertAdjacentElement('afterend', holder);
      expandPage = nextPage;
      syncUrlPage(expandPage);
      decorateRows();
      const p = extractPaging(doc);
      if (p) { pagingSnap.set(nextPage, p); syncPagings(p); }   // 하단 페이지 표기도 붙인 페이지로 ( 접을 때 되돌릴 수 있게 저장)
    } catch (_) {
      /* 실패하면 조용히 넘어간다 (다시 누르면 재시도) */
    } finally {
      if (gen === expandGen) expandBusy = false;   // 전환 뒤에 끝난 옛 요청이 새 요청의 잠금을 풀지 않게
      btn.removeAttribute('data-dcc-busy');
    }
  }

  (function setupOnemoreTakeover() {
    let t0 = null, lastTouchAt = -1e9;
    const handle = (e) => {
      const btn = onemoreTarget(e);
      if (!btn) return;
      // 터치(touchstart·touchend)는 stopPropagation 만 쓴다. stopImmediatePropagation 은 같은 document 에 뒤에 등록된 우리 쪽 터치 처리기
      // (당겨서 확장·젤리)까지 끊어서, 스택을 접은 뒤 화살표 버튼을 짚고 움직이면 확장 제스처가 시작도 끝도 못 했다. 사이트 쪽 처리는 여전히 막힌다.
      if (e.type === 'touchstart' || e.type === 'touchend') e.stopPropagation();
      else e.stopImmediatePropagation();   // 사이트 쪽 처리는 막고 스크립트가 처리
      if (e.type === 'touchstart') {
        const p = e.touches?.[0];
        t0 = p ? { x: p.clientX, y: p.clientY, t: e.timeStamp } : null;
      } else if (e.type === 'touchend') {
        e.preventDefault();
        const p = e.changedTouches?.[0];
        if (t0 && p && Math.hypot(p.clientX - t0.x, p.clientY - t0.y) < 12 && e.timeStamp - t0.t < 700) {   // 스크롤이 아닌 탭만
          lastTouchAt = e.timeStamp;
          expandNextPage(btn);
        }
        t0 = null;
      } else if (e.type === 'click') {
        e.preventDefault();
        if (e.timeStamp - lastTouchAt < 800) return;   // 터치로 이미 처리했다
        expandNextPage(btn);
      }
    };
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click']) {
      document.addEventListener(type, handle, { capture: true, passive: false });
    }
  })();

  // 되돌아가는 스크롤로 확장 스택을 하나씩 접는다.
  // 확장한 상태에서 위로 스크롤하다가 맨 아래 스택이 화면 아래로 완전히 벗어나면(윗변이 화면 아래 끝보다 아래) 그 스택을 접는다.
  // 그다음 스택이 또 완전히 벗어나 있으면 이어서 접는다. 아래로 스크롤할 때는 아무것도 하지 않고, 확장하지 않았으면 스크롤 중 비용이 없다.
  // · 스크립트가 붙인 스택도, 사이트가 붙인 스택도 모두 지운다(탭 전환 때 접는 방식과 같음).
  // · 접으면 불러온 마지막 페이지가 하나 줄므로 확장 번호를 맞추고, 이후 '더보기'는 스크립트가 그 번호부터 이어 붙인다(사이트 쪽 번호는 어긋나 있어서).
  // · 사이트가 붙인 스택을 접으면 주소의 ?page=N 도 한 칸 줄여 맞춘다(전부 접으면 1페이지 주소로 돌아가 자동 새로고침도 다시 돈다).
  const pullExpandHook = { available: () => false };   // 당겨서 확장하는 제스처가 쓸 수 있는 상태인가 (젤리가 맨 아래 당김을 양보하는 기준)
  const SCROLL_FOLD = true;        // 끄려면 false
  const SCROLL_FOLD_MARGIN = 8;    // 스택 윗변이 화면 아래 끝보다 이만큼(px) 더 아래로 내려가야 '완전히 벗어남'으로 본다
  (function setupScrollFold() {
    if (!SCROLL_FOLD) return;
    let lastY = window.scrollY, raf = 0;
    const lastStack = (box) => {
      let last = null;
      for (const el of extraBoxes(box)) if (box.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) last = el;
      return last;
    };
    function foldLast(box, el) {
      const own = el.hasAttribute('data-dcc-expanded');
      let top;   // 접기 전에 불러와 있던 마지막 페이지
      if (switched || expandOwned) top = Number(el.getAttribute('data-dcc-page')) || expandPage;
      else top = Math.max(pageOfHref(location.href), extraBoxes(box).length + 1);   // 사이트가 붙인 스택: 주소의 page 가 마지막 페이지
      el.remove();   // 사이트가 붙인 스택도 지운다
      expandOwned = true;
      expandPage = Math.max(1, top - 1);
      expandGen++;   // 날아가는 중이던 확장 요청이 접은 상태를 되살리지 못하게 한다
      syncUrlPage(expandPage);
    }
    // 접은 만큼 하단 페이지 표기도 되돌린다. 저장해 둔 표기가 있으면 그걸 쓰고, 없으면(사이트가 붙인 페이지 등) 그 페이지를 한 번만 받아 맞춘다.
    // 여러 개를 연달아 접어도 멈춘 뒤 한 번만 처리한다(요청 수를 늘리지 않으려고).
    let pgTimer = 0;
    function syncFoldPaging() {
      clearTimeout(pgTimer);
      pgTimer = setTimeout(async () => {
        const page = expandPage, token = navToken;
        const snap = pagingSnap.get(page);
        if (snap) { syncPagings(snap); return; }
        if (document.hidden || DCC_BRIDGE.rateLimitMs() > 0) return;
        try {
          const target = new URL(location.href);
          target.hash = '';
          target.searchParams.set('page', String(page));
          const res = await fetch(target.toString(), { credentials: 'include', priority: 'low' });
          if (res.status === 429) DCC_BRIDGE.noteRateLimit(30000);
          if (!res.ok) return;
          const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
          if (token !== navToken || page !== expandPage || expandBusy) return;   // 그사이 전환·접기·확장이 있었으면 버린다
          if (!verifyParsedGalleryId(doc, target.toString(), extractGallId(location.href))) return;
          const p = extractPaging(doc);
          if (p) { pagingSnap.set(page, p); syncPagings(p); }
        } catch (_) {}
      }, 450);
    }
    function check() {
      raf = 0;
      if (expandBusy || document.hidden || isTransitioning || DCC_BRIDGE.previewOpen()) return;
      const box = findBox();
      if (!box) return;
      const limit = window.innerHeight + SCROLL_FOLD_MARGIN;
      let folded = false;
      for (let i = 0; i < 30; i++) {
        const el = lastStack(box);
        if (!el || el.getBoundingClientRect().top < limit) break;   // 아직 화면에 걸쳐 있다
        foldLast(box, el);
        folded = true;
      }
      if (folded) { refreshWriteFabExtras(); syncFoldPaging(); }   // 글작성 ↔ 맨 위로 버튼 상태와 하단 페이지 표기도 맞춘다
    }
    window.addEventListener('scroll', () => {
      const y = window.scrollY, up = y < lastY;
      lastY = y;
      if (!up || raf) return;
      if (!fabExtra || !fabExtra.isConnected || fabExtra.hasAttribute('data-dcc-collapsed')) return;   // 확장하지 않았으면 비용 없음
      raf = requestAnimationFrame(check);
    }, { passive: true });
  })();

  // 페이지 확장 제스처: 목록 맨 아래 끝에서 위로 당겼다(PULL_EXPAND_PX 이상) 놓으면 다음 페이지를 붙인다.
  // 안내 알약(돌아가는 화살표)을 없애고, 페이지 하단의 아래 화살표(더보기 .onemore) 자체가 늘어난다:
  // 당기는 동안 화살표 주변 배경이 손가락을 따라 저항을 받으며 늘어나고(구간에 들어서면 짧게 진동·살짝 밝아짐),
  // 놓으면 늘어난 채로 붙들려 숨쉬듯 깜박이다가 확장이 끝나면 스프링처럼 원래 크기로 돌아온다. 못 미치게 놓으면 바로 돌아온다.
  // '더보기(.onemore)' 버튼을 대신 눌러 주는 방식이라 전환 뒤(expandNextPage)와 전환 전(사이트 동작) 모두 기존 확장 경로를 그대로 쓴다.
  const PULL_EXPAND = true;       // 끄려면 false
  const PULL_EXPAND_PX = 28;      // 맨 아래에서 이만큼(px) 이상 당겨야 켜진다 (미리보기 REFRESH_PULL 과 같은 값)
  const PULL_STRETCH_MAX = 72;    // 화살표 상자가 늘어나는 최대 높이(px). 당길수록 저항이 커져 이 값에 다가간다
  (function setupPullExpand() {
    if (!PULL_EXPAND) return;
    const CSS = `
.onemore[data-dcc-pull] { box-sizing:border-box !important; display:flex !important; align-items:center; justify-content:center; transition:none; will-change:min-height; }
.onemore[data-dcc-pull="back"] { transition:min-height .32s cubic-bezier(.22,1,.36,1); }
.onemore[data-dcc-pull="busy"] { transition:min-height .2s ease-out; animation:dcc-onemore-pulse .9s ease-in-out infinite; }
.onemore[data-dcc-pull-ready] { filter:brightness(1.12); }
html[data-dcc-theme="light"] .onemore[data-dcc-pull-ready] { filter:brightness(.94); }
@keyframes dcc-onemore-pulse { 0%,100% { opacity:1; } 50% { opacity:.55; } }`;
    let g = null, busy = false, st = null;   // g: 지금 손가락 제스처, st: 늘어난 버튼 상태 { btn, h0, extra, timer }
    const ensureCss = () => {
      if (document.getElementById('dcc-expand-css')) return;
      const el = document.createElement('style');
      el.id = 'dcc-expand-css';
      el.textContent = CSS;
      (document.head || document.documentElement).appendChild(el);
    };
    const findBtn = () => {
      const box = findBox();
      if (!box) return null;
      for (const b of document.querySelectorAll('.onemore')) {
        if (isFloatingUi(b) || b.closest('#dc-preview-overlay,#dccon_wrap,.dccon-lywrap') || b.contains(box)) continue;
        if (!(box.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;   // 목록 아래의 버튼
        const r = b.getBoundingClientRect();
        if (!r.width && !r.height) continue;   // 숨겨진 버튼(더 없음)
        return b;
      }
      return null;
    };
    const atBottom = () => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4;
    const canExpand = () => !busy && !document.hidden && !isTransitioning && !DCC_BRIDGE.previewOpen() && DCC_BRIDGE.rateLimitMs() <= 0 && !((switched || expandOwned) && expandBusy);
    const rowCount = () => { let n = 0; for (const l of document.querySelectorAll(LIST_SEL)) n += l.children.length; return n; };

    const clearNow = (s) => {
      if (!s) return;
      clearTimeout(s.timer);
      const b = s.btn;
      if (b?.isConnected) { b.removeAttribute('data-dcc-pull'); b.removeAttribute('data-dcc-pull-ready'); b.style.removeProperty('min-height'); }
      if (st === s) st = null;
    };
    const setHeight = (s, extra) => { s.extra = extra; s.btn.style.setProperty('min-height', (s.h0 + extra).toFixed(1) + 'px', 'important'); };
    const begin = (btn) => {
      if (st) clearNow(st);   // 돌아오는 중이던 이전 상태는 즉시 걷어 낸다
      const h0 = btn.getBoundingClientRect().height;   // 늘리기 전의 원래 높이
      st = { btn, h0, extra: 0, timer: 0 };
      btn.setAttribute('data-dcc-pull', 'drag');
      return st;
    };
    const release = () => {   // 원래 크기로 스프링처럼 돌아온다
      const s = st;
      if (!s) return;
      const b = s.btn;
      if (!b?.isConnected) { clearNow(s); return; }
      b.setAttribute('data-dcc-pull', 'back');
      b.removeAttribute('data-dcc-pull-ready');
      b.style.setProperty('min-height', s.h0.toFixed(1) + 'px', 'important');   // 길이→길이로 줄어야 전환이 걸린다
      clearTimeout(s.timer);
      s.timer = setTimeout(() => clearNow(s), 380);
    };
    const trigger = () => {
      const s = st, btn = s?.btn;
      if (!btn?.isConnected || btn.hasAttribute('data-dcc-busy') || !canExpand()) { release(); return; }
      busy = true;
      btn.setAttribute('data-dcc-pull', 'busy');
      btn.removeAttribute('data-dcc-pull-ready');
      setHeight(s, Math.max(20, Math.min(s.extra, 40)));   // 확장하는 동안은 늘어난 채로 붙들어 둔다
      let job;
      if (switched || expandOwned) {
        job = Promise.resolve(expandNextPage(btn)).catch(() => {});
      } else {
        const before = rowCount();
        btn.click();
        job = new Promise((res) => {   // 사이트가 줄을 붙일 때까지(최대 8초) 기다린다
          const t0 = Date.now();
          const tick = () => { if (rowCount() !== before || Date.now() - t0 > 8000) res(); else setTimeout(tick, 150); };
          setTimeout(tick, 150);
        });
      }
      job.finally(() => setTimeout(() => { busy = false; release(); }, 300));
    };
    const cancel = () => { const had = g?.pulling; g = null; if (had) release(); };

    pullExpandHook.available = () => !!findBtn();
    document.addEventListener('touchstart', (e) => {
      g = null;
      if (busy || e.touches.length !== 1) return;
      const t = e.target;
      if (!t || isFloatingUi(t) || t.closest?.('#dc-preview-overlay')) return;
      // 맨 아래 검색창(select·input·textarea) 위에서 시작한 당김도 받는다. 대신 탭하다 살짝 움직인 정도로 늘어나지 않게, 입력칸에서 시작한 당김은 10px 넘게
      // 당겨야 시작한다.
      const slop = t.closest?.('select,input,textarea') ? 10 : 0;
      const btn = findBtn();
      if (!btn) return;   // 붙일 다음 페이지가 없으면 제스처를 켜지 않는다
      ensureCss();
      const p = e.touches[0];
      g = { x0: p.clientX, y0: p.clientY, btn, base: atBottom() ? p.clientY : null, pulling: false, ready: false, slop };   // 이미 맨 아래면 시작점부터, 아니면 끝에 닿는 순간부터 당김을 잰다
    }, { passive: true, capture: true });

    document.addEventListener('touchmove', (e) => {
      if (!g) return;
      if (e.touches.length !== 1) { cancel(); return; }
      const p = e.touches[0];
      if (Math.abs(p.clientX - g.x0) > 16 && Math.abs(p.clientX - g.x0) > Math.abs(p.clientY - g.y0) && !g.pulling) { cancel(); return; }   // 좌우 스와이프(갤러리 전환)는 제외
      if (!g.btn.isConnected) { g = null; return; }
      if (g.base === null) {
        if (!atBottom()) return;
        g.base = p.clientY;
      }
      const pull = g.base - p.clientY;   // 위로 당긴 거리(px) — 화살표 상자가 늘어나면 문서가 길어져 '맨 아래' 판정이 풀리므로, 시작한 뒤에는 손가락 이동만 본다
      if (pull <= (g.pulling ? 0 : g.slop)) {   // 입력칸에서 시작했으면 시작 전에는 slop 만큼 더 당겨야 한다
        if (g.pulling && st) { setHeight(st, 0); if (g.ready) { g.ready = false; g.btn.removeAttribute('data-dcc-pull-ready'); } }
        else if (!atBottom()) g.base = null;
        return;
      }
      if (!g.pulling) {
        if (!canExpand()) return;
        begin(g.btn);
        g.pulling = true;
      }
      if (!st) return;
      setHeight(st, PULL_STRETCH_MAX * (1 - Math.exp(-pull / 90)));   // 당길수록 저항이 커진다
      const ready = pull >= PULL_EXPAND_PX && canExpand();
      if (ready !== g.ready) {
        g.ready = ready;
        if (ready) { g.btn.setAttribute('data-dcc-pull-ready', ''); try { navigator.vibrate?.(8); } catch (_) {} }
        else g.btn.removeAttribute('data-dcc-pull-ready');
      }
    }, { passive: true, capture: true });

    document.addEventListener('touchend', () => {
      const s = g;
      g = null;
      if (!s?.pulling) return;
      if (s.ready) trigger(); else release();
    }, { passive: true, capture: true });
    document.addEventListener('touchcancel', cancel, { passive: true, capture: true });
  })();

  const swapPrebuilt = new WeakMap();
  // 캐시에 있는 목록으로 곧 전환할 때: 퇴장 애니메이션(컴포지터에서 진행) 동안 복제·장식을 미리 해 둔다. 교체 순간에는 붙이기만 남는다.
  function prebuildSwap(entry) {
    try {
      if (!entry?.rows || swapPrebuilt.has(entry)) return;
      const frag = document.createDocumentFragment();
      for (const r of entry.rows) frag.appendChild(document.importNode(r, true));
      for (const r of frag.children) decorateRow(r);
      swapPrebuilt.set(entry, { frag, at: performance.now(), notice: root.hasAttribute('data-dcc-notice') });
    } catch (_) {}
  }

  // 공지 탭: 글 목록은 접어 두고 #notice_list 를 받아 온 공지 줄로 채운다 (다른 탭과 같은 제자리 전환)
  function swapNotice(entry, { dir = 0, anim = true, push = false, url = '', scrollTop = false, syncGalleryTitle = false, forcedGallTitle = '' } = {}) {
    const box = findBox();
    if (!box || !entry?.noticeRows?.length) return false;
    undim();
    collapseExpanded(box); pagingSnap.clear(); expandPage = pageOfHref(url || location.href); expandGen++; expandBusy = false;
    syncNoticeAttr(url || location.href);
    let nl = document.getElementById('notice_list');
    if (!nl) {
      nl = document.createElement('ul');
      nl.id = 'notice_list';
      nl.className = 'detail-top-lst';
      box.parentNode.insertBefore(nl, box);
    }
    const frag = document.createDocumentFragment();
    for (const r of entry.noticeRows) frag.appendChild(document.importNode(r, true));
    nl.replaceChildren(frag);
    nl.removeAttribute('data-dcc-hide');
    tidyBlocks();
    if (push && url) {
      try { history.pushState({ dccTab: '공지' }, entry.title || '', url); } catch (_) {}
      switched = true;
      if (scrollTop) window.scrollTo(0, 0);
      else {
        const top = nl.getBoundingClientRect().top + window.scrollY - 56;
        if (window.scrollY > top + 4) window.scrollTo(0, Math.max(0, top));
      }
    }
    const resolvedTitle = forcedGallTitle || entry.gallTitle;
    if (syncGalleryTitle && resolvedTitle) {
      applyGalleryTitleText(resolvedTitle);
      document.title = resolvedTitle.includes('디시인사이드') ? resolvedTitle : `${resolvedTitle} - 디시인사이드`;
    } else if (entry.title) document.title = entry.title;
    shownKey = keyOf(url || location.href);
    listStamp = entry.ts || Date.now();
    observer?.takeRecords();
    if (anim) {
      DCC_BRIDGE.glassHold(420);
      playEnter(nl, dir, 28, 0.3);
    }
    return true;
  }

  function swapRows(entry, { dir = 0, anim = true, push = false, url = '', label = '', scrollTop = false, startOffset = 28, startOpacity = 0.3, syncGalleryTitle = false, forcedGallTitle = '', collapse = true, reveal = false, titleDone = false } = {}) {   // reveal: 줄을 위에서부터 그라데이션으로 · titleDone: 제목·말머리는 이미 들어왔다
    if (entry?.notice) return swapNotice(entry, { dir, anim, push, url, scrollTop, syncGalleryTitle, forcedGallTitle });
    const box = findBox();
    if (!box || !entry) return false;
    undim();
    if (collapse) { collapseExpanded(box); pagingSnap.clear(); expandPage = pageOfHref(url || location.href); expandGen++; expandBusy = false; }   // 진행 중이던 확장 요청은 무효화하고 잠금도 푼다 // 확장된 목록을 접고, 확장 번호를 처음으로

    // 캐시 행은 항상 깨끗한 상태이므로 복제만 수행 조각을 교체 직전이 아니라 퇴장 애니메이션 중에 미리 만들어 둘 수 있다(prebuildSwap).
    syncNoticeAttr(url || location.href);
    tidyBlocks();   // 공지 탭에서만 공지 블록을 보이고, 나올 땐 다시 숨긴다 (교체와 같은 프레임)
    const pre = swapPrebuilt.get(entry);
    swapPrebuilt.delete(entry);
    let frag;
    if (pre && performance.now() - pre.at < 2500 && pre.notice === root.hasAttribute('data-dcc-notice')) frag = pre.frag;
    else {
      frag = document.createDocumentFragment();
      for (const r of entry.rows) frag.appendChild(document.importNode(r, true));
      for (const r of frag.children) decorateRow(r);
    }
    box.replaceChildren(frag);
    if (collapse) {   // 하단 페이지 표기를 1페이지로 ( 화면 아래쪽이라 첫 프레임 뒤로 미룬다. 그 사이 다시 전환했으면 건너뛴다)
      const keyAtPaging = keyOf(url || location.href);
      requestAnimationFrame(() => setTimeout(() => { if (shownKey === keyAtPaging) applyPaging(entry, url); }, 0));
    }

    if (push && url) {
      try { history.pushState({ dccTab: label }, entry.title || '', url); } catch (_) {}
      switched = true;
      if (scrollTop) {
        window.scrollTo(0, 0);
      } else {
        const top = box.getBoundingClientRect().top + window.scrollY - 56;
        if (window.scrollY > top + 4) window.scrollTo(0, Math.max(0, top));
      }
    }

    const resolvedTitle = forcedGallTitle || entry.gallTitle;
    if (syncGalleryTitle && resolvedTitle) {
      applyGalleryTitleText(resolvedTitle);
      document.title = resolvedTitle.includes('디시인사이드') ? resolvedTitle : `${resolvedTitle} - 디시인사이드`;
    } else if (entry.title) {
      document.title = entry.title;
    }

    shownKey = keyOf(url || location.href);
    listStamp = entry.ts || Date.now();
    scheduleDecorate();   // 새 줄은 위에서 붙이기 전에 이미 장식했다. 전체를 다시 훑던 걸 교체 프레임에서 빼고 40ms 뒤 한 번만(값이 같으면 아무것도 안 씀)
    observer?.takeRecords();
    // 말머리 탭 교체는 감시자가 보도록 takeRecords 뒤에 한다 → 새 노드가 정상적으로 재도색/정리됨
    if (entry.cate !== undefined) {
      // 가져온 말머리가 없으면 이 갤러리에 묶어 저장해 둔 말머리를 쓴다
      const cate = entry.cate || gallCateGet(entry.gallId) || null;
      applyCateBar(cate);
      const keyAtSwap = shownKey;
      // 사이트 스크립트가 늦게 말머리를 다시 그려도 이 갤러리 것으로 되돌린다 (같으면 아무것도 안 함)
      setTimeout(() => { if (shownKey === keyAtSwap && cate) applyCateBar(cate); }, 400);
      if (!entry.cate && syncGalleryTitle && !entry.cateChecked) recheckCate(entry, url || location.href);   // 저장본으로 채운 경우도 진짜 화면으로 한 번 확인한다
    }
    if (anim) {
      if (reveal) {
        DCC_BRIDGE.glassHold(REVEAL.step * REVEAL.maxRows + REVEAL.dur + 200);
        playReveal(box, findPagings(document));
      } else {
        DCC_BRIDGE.glassHold(420);   // 탭 전환 등 진입 애니메이션(240ms) 동안
        playEnter(box, dir, startOffset, startOpacity);
        playTitleEnter(findPagings(document), dir, startOffset, startOpacity);   // 페이지 번호 줄도 같이 진입
      }
      if (syncGalleryTitle && !titleDone) playTitleEnter(findSwipeTitleTargets(), dir, startOffset, startOpacity);
    }
    return true;
  }

  function revalidate(url, token, expectedGallId = '') {
    if (document.hidden) return;
    loadTab(url, { force: true, expectedGallId: expectedGallId || extractGallId(url) }).then((fresh) => {
      if (!fresh || fresh.notice || token !== navToken) return;
      const box = findBox();
      if (!box || shownKey !== keyOf(url) || rowSig(box.children) === rowSig(fresh.rows)) return;
      if (window.scrollY > 80 || Date.now() - lastSwitchAt > 3000) return;
      swapRows(fresh, { anim: false, collapse: false });
    });
  }

  // ── 물방울 ──
  // 물은 한 방울이다. 방울의 중심 좌표 하나가 출발 중심에서 도착 중심으로 스프링처럼 움직인다.
  // 움직이기 시작하면 곧바로 하나의 유선형 물방울(둥근 머리 + 뒤로 가늘어지는 꼬리)이 되고,
  // 멈추면 다시 알약 모양으로 돌아온다.
  // 새 움직임: 물방울이 3D 공간에서 포물선을 그리며 튀어(위로 솟고 유리에서 멀어졌다가 다시 다가옴) 유리면에 부딪쳐 납작하게 퍼지고,
  // 천천히 원래 둥근 모양을 되찾는다. 가로는 거의 등속, 세로(y)와 깊이(z)는 포물선이다.
  const DROP_FLY = { base: 230, perPx: 1.4, min: 240, max: 420,   // 비행 시간(ms) = base + perPx·거리, min~max 로 제한
    arc: 0.32, arcMin: 9, arcMax: 24,                           // 솟는 높이(px) = 거리·arc, arcMin~arcMax 로 제한
    depth: 0.18, close: 0.10 };                                  // 깊이: 가장 멀 때 18% 작아졌다가, 부딪치기 직전 10% 커진다(다가오며 크게 보임)
  const DROP_SPLAT = { spread: 0.55, thin: 0.40,                 // 부딪친 순간 가로로 +55% 퍼지고 세로가 -40% 납작해진다(부피는 거의 유지)
    spreadMs: 70, rise: 26,                                      // 퍼지는 데 걸리는 시간(ms)과 빠르기(작을수록 팍 퍼진다)
    w: 0.0042, z: 0.8,                                           // 되돌아오는 스프링(w: 진동수 rad/ms, z: 감쇠비) — 작을수록 천천히 돌아온다
    sag: 0.10, sink: 2.5,                                        // 퍼진 동안 아랫면이 더 두툼하고(흘러내림) 몸이 살짝 가라앉는 정도
    ripple: 0.05, rippleDecay: 650 };                            // 가장자리 출렁임 크기(바 높이 대비)와 가라앉는 시간(ms)
  const DROP_ZOOM_MS = 110;                    // 부딪친 뒤 크기 보정이 사라지는 시간 상수(ms)
  const DROP_LAND_FALL_MS = 150;               // 착지 뒤 꼬리·늘어남이 몸 속으로 합쳐지는 시간 상수(ms)
  const DROP_V0 = 0.04;                        // 이 속도(px/ms)에서 물방울 모양이 거의 완성된다
  const DROP_LEN = 40;                         // 속도(px/ms) → 길어지는 길이(px)
  const DROP_RISE_MS = 60;                     // 움직이면 물방울 모양이 만들어지는 시간 상수(ms)
  const DROP_STRETCH_MS = 120;                 // 늘어나는 길이가 속도를 따라가는 시간 상수(ms). 길이는 한 방향으로만 변하고 되튀지 않는다
  const DROP_SIZE = 1.3;                       // 물방울 크기(반지름 배율): 클수록 부피가 크다
  const DROP_RIPPLE = { gain: 22, decay: 900, speed: 0.011, waves: 1.25 };
  const DROP_BREATH = { w: 0.0075, z: 0.14, gain: 7 };   // 몸통이 두꺼워졌다 얇아졌다 하는 물의 진동(좌우 이동 없음) // 표면 물결: 가속에 반응해 생기고, 천천히 가라앉는다
  // 물방울 단순화: JS 윤곽 계산(≈27µs)은 이미 가벼워서 비용은 SVG 필터와 그 재계산 횟수에 있다.
  const DROP_FX_LITE = true;
  const DROP_FULL_MS = DROP_FX_LITE ? 150 : 450;
  const DROP_TAIL = 0.6;                       // 움직일 때 꼬리가 빠지는 정도(0 이면 항상 구)

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const dropR1 = (n) => Math.round(n * 10) / 10;   // 0.1px 단위면 눈에 안 보이고 path 문자열이 짧아진다

  function dropFxFilter(id, o) {
    // flood+composite(in) 두 단계를 feColorMatrix 한 단계로(색은 고정, 알파만 마스크를 따라간다 = 결과 동일), 윗선·아랫면 안쪽 빛은 합쳐서 한 번만 몸
    // 안으로 자른다.
    const cm = (c, op) => { if (c.length === 4) c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3]; const v = [1, 3, 5].map(i => (parseInt(c.slice(i, i + 2), 16) / 255).toFixed(4)); return `0 0 0 0 ${v[0]} 0 0 0 0 ${v[1]} 0 0 0 0 ${v[2]} 0 0 0 ${op} 0`; };
    return `<filter id="${id}" x="-20%" y="-50%" width="140%" height="200%" color-interpolation-filters="sRGB">` +
      `<feComponentTransfer in="SourceAlpha" result="m"><feFuncA type="linear" slope="40"/></feComponentTransfer>` +
      `<feComponentTransfer in="m" result="inv"><feFuncA type="table" tableValues="1 0"/></feComponentTransfer>` +
      // 바깥 그림자(몸 바깥쪽만)
      `<feOffset in="m" dy="${o.sdy}"/><feGaussianBlur stdDeviation="${o.sblur}"/><feComposite in2="m" operator="out"/>` +
      `<feColorMatrix type="matrix" values="${cm(o.sc, o.so)}" result="shadow"/>` +
      // 윗선 하이라이트 + 아랫면 안쪽 빛
      `<feOffset in="inv" dy="1.3"/>${DROP_FX_LITE ? '' : '<feGaussianBlur stdDeviation=".7"/>'}<feColorMatrix type="matrix" values="${cm('#ffffff', o.hi)}" result="hi"/>` +
      `<feOffset in="inv" dy="-2"/><feGaussianBlur stdDeviation="1.5"/><feColorMatrix type="matrix" values="${cm(o.lc, o.lo)}" result="lo"/>` +
      `<feMerge><feMergeNode in="lo"/><feMergeNode in="hi"/></feMerge><feComposite in2="m" operator="in" result="rim"/>` +
      `<feMerge><feMergeNode in="shadow"/><feMergeNode in="SourceGraphic"/><feMergeNode in="rim"/></feMerge></filter>`;
  }

  // 맑은 물 한 방울 필터. 실제 물방울이 유리 위에서 보이는 모습을 흉내 낸다: ① 바깥 그림자(아래로 살짝 치우친 좁은 그림자) ② 윗면 안쪽의 얇고 어두운 테두리(빛이 바깥으로
  // 꺾임, 번짐 없이 또렷하게) ③ 아랫면 안쪽의 밝은 초승달(방울을 지난 빛이 모이는 집광).
  function waterFxFilter(id, o) {
    const cm = (c, op) => { if (c.length === 4) c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3]; const v = [1, 3, 5].map(i => (parseInt(c.slice(i, i + 2), 16) / 255).toFixed(4)); return `0 0 0 0 ${v[0]} 0 0 0 0 ${v[1]} 0 0 0 0 ${v[2]} 0 0 0 ${op} 0`; };
    return `<filter id="${id}" x="-20%" y="-50%" width="140%" height="200%" color-interpolation-filters="sRGB">` +
      `<feComponentTransfer in="SourceAlpha" result="m"><feFuncA type="linear" slope="40"/></feComponentTransfer>` +
      `<feComponentTransfer in="m" result="inv"><feFuncA type="table" tableValues="1 0"/></feComponentTransfer>` +
      `<feOffset in="m" dy="${o.sdy}"/><feGaussianBlur stdDeviation="${o.sblur}"/><feComposite in2="m" operator="out"/>` +
      `<feColorMatrix type="matrix" values="${cm(o.sc, o.so)}" result="shadow"/>` +
      `<feOffset in="inv" dy="${o.rdy}"/><feColorMatrix type="matrix" values="${cm(o.rc, o.ro)}" result="rim"/>` +
      `<feOffset in="inv" dy="-2.6"/><feGaussianBlur stdDeviation="1.3"/><feColorMatrix type="matrix" values="${cm(o.lc, o.lo)}" result="lo"/>` +
      `<feMerge><feMergeNode in="lo"/><feMergeNode in="rim"/></feMerge><feComposite in2="m" operator="in" result="in"/>` +
      `<feMerge><feMergeNode in="shadow"/><feMergeNode in="SourceGraphic"/><feMergeNode in="in"/></feMerge></filter>`;
  }

  function makeDroplet() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'dcc-nav-droplet');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.innerHTML = '<defs>' +
      dropFxFilter('dcc-drop-fx-dk', { sdy: 2, sblur: 2.2, sc: '#000', so: .28, hi: .32, lc: '#fff', lo: .10 }) +
      dropFxFilter('dcc-drop-fx-lt', { sdy: 2, sblur: 2.2, sc: '#1c2a5a', so: .16, hi: .5, lc: '#2a3f96', lo: .14 }) +
      // 맑은 물 한 방울: 윗면 어두운 테두리 + 아랫면 흰 집광 + 좁은 그림자
      waterFxFilter('dcc-bub-fx-dk', { sdy: 1.6, sblur: 1.8, sc: '#000', so: .32, rdy: 1.3, rc: '#03121f', ro: .42, lc: '#f2fbff', lo: .55 }) +
      waterFxFilter('dcc-bub-fx-lt', { sdy: 2, sblur: 2, sc: '#0b2a44', so: .24, rdy: 1.3, rc: '#143c5a', ro: .34, lc: '#ffffff', lo: .95 }) +
      '<radialGradient id="dcc-drop-glint-grad"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="dcc-water-hi"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>' +
      '</defs><path class="dcc-drop-body"></path><ellipse class="dcc-drop-glint"></ellipse><ellipse class="dcc-drop-glint2"></ellipse>';
    return svg;
  }

  // 값이 바뀐 속성만 DOM 에 쓴다
  function dropAttr(el, cache, name, v) {
    if (cache[name] !== v) { cache[name] = v; el.setAttribute(name, v); }
  }

  // 윤곽 표본점(코사인 간격: 양 끝을 촘촘히)과 거기서 변하지 않는 값은 한 번만 계산해 둔다
  const DROP_NS = 20;
  const DROP_T = [], DROP_S = [], DROP_SIN = [];
  for (let i = 0; i <= DROP_NS; i++) {
    const t = (1 - Math.cos(Math.PI * i / DROP_NS)) / 2;
    DROP_T.push(t); DROP_S.push(Math.sqrt(Math.max(0, t * (1 - t)))); DROP_SIN.push(Math.sin(Math.PI * t));
  }
  const DROP_PI = Math.PI, DROP_TAU = Math.PI * 2;
  const DROP_PX = new Float32Array(DROP_NS * 2), DROP_PY = new Float32Array(DROP_NS * 2);   // 프레임마다 배열을 새로 만들지 않는다

  const DROP_EPS = 0.2;   // 윤곽의 어느 점도 이만큼(px) 안 움직였으면 다시 그리지 않는다 (0.2px = 고해상도 화면에서 1픽셀도 안 됨)
  function dropRender(d, force) {
    const s = d._s;
    if (!s || !s.body) return false;
    const zoom = s.zm || 1, sx = s.sx || 1, sy = s.sy || 1, sag = s.sag || 0;
    const r = (s.h - 1) / 2 * DROP_SIZE * zoom, cy = s.top + s.h / 2 + (s.oy || 0);
    const dir = s.u < 0 ? -1 : 1, m = DROP_TAIL * Math.abs(s.u);     // m: 0=구, 클수록 꼬리가 가늘어진 물방울
    const L = 2 * r + (s.e > 0 ? s.e : 0);                           // 전체 길이: 기본은 구(지름 2r), 움직이면 늘어난다
    // 물방울은 부위 없이 하나의 곡선: 반폭 hh(t) = K·√(t(1-t))·(1-m(1-t))  (t: 꼬리 0 → 앞 1). m=0 이면 원
    const A = DROP_PI / 8 - m * DROP_PI / 16, C = DROP_PI / 16 - m * 3 * DROP_PI / 128;   // ∫hh, ∫t·hh 의 닫힌 식
    const K = DROP_PI * r * r / (2 * L * A);                         // 부피(면적)는 늘 일정하다
    const cm = L * (C / A) - L / 2;                                  // 질량 중심: 늘 정지 좌표(s.x)에 오도록 전체를 평행이동
    const Ls = L * sx, cms = cm * sx;                                // 부딪쳐 퍼진 만큼 가로로 넓힌 길이·중심 보정
    const tk = 1 - .5 * sag, bk2 = 1 + sag;                          // 퍼진 동안 윗면은 얇게, 아랫면은 두툼하게(흘러내림)
    const ra = (s.ra || 0) / r, ph = s.ph || 0, hbk = s.hb || 0;
    const ripple = s.ra > 0.1, x0 = s.x + dir * (-Ls / 2 - cms), dx = dir * Ls;
    const n = DROP_NS * 2, px = DROP_PX, py = DROP_PY;
    let ig = 0;
    for (let i = 0; i <= DROP_NS; i++) {
      const t = DROP_T[i];
      let hh = K * DROP_S[i] * (1 - m * (1 - t)) * sy;
      if (hbk) hh *= 1 + hbk * DROP_SIN[i];
      let ht = hh * tk, hb = hh * bk2;
      if (ripple && i > 0 && i < DROP_NS) {
        const wa = DROP_TAU * DROP_RIPPLE.waves * t - ph, wb = DROP_TAU * 2.3 * t + ph * 1.5;
        ht = hh * tk * (1 + ra * (Math.sin(wa) + 0.5 * Math.sin(wb)));
        hb = hh * bk2 * (1 + ra * (Math.sin(wa + 2.2) + 0.5 * Math.sin(wb + 1.3)));
      }
      const x = x0 + dx * t;
      px[i] = x; py[i] = cy - ht;
      if (i > 0 && i < DROP_NS) { px[n - i] = x; py[n - i] = cy + hb; }
      if (t <= 0.7) ig = i;
    }
    // 반사광 위치: 앞쪽(t≈.7)으로 쏠리되 s.gd(-1=왼쪽 이동, +1=오른쪽/정지)로 좌우를 부드럽게 오간다.
    const gd = s.gd === undefined ? 1 : s.gd, tg = 0.6773;
    const gxP = s.x - Ls / 2 - cms + Ls * tg, gxM = s.x + Ls / 2 + cms - Ls * tg;
    const gx = (gxP + gxM) / 2 + gd * (gxP - gxM) / 2;
    let gy = py[ig], ga = 0;   // ga: 그 자리 윗 윤곽의 기울기(도) — 반사점이 윤곽을 따라 살짝 기운다
    for (let i = 0; i < DROP_NS; i++) {   // 윗 윤곽에서 gx 위치의 높이
      const x1 = px[i], x2 = px[i + 1];
      if (x1 !== x2 && (gx - x1) * (gx - x2) <= 0) { gy = py[i] + (py[i + 1] - py[i]) * (gx - x1) / (x2 - x1); ga = Math.atan((py[i + 1] - py[i]) / (x2 - x1)) * 57.2958; break; }
    }
    // 지난번에 실제로 그린 윤곽과 모든 점이 ε 이내면 SVG(필터 포함)를 다시 그리지 않는다. 눈에 안 띄는 변화는 비용 0.
    const qx = s.qx || (s.qx = new Float32Array(n)), qy = s.qy || (s.qy = new Float32Array(n));
    if (!force && s.cm) {
      let mx = 0;
      for (let i = 0; i < n; i++) { const a = Math.abs(px[i] - qx[i]), b = Math.abs(py[i] - qy[i]); if (a > mx) mx = a; if (b > mx) mx = b; }
      if (Math.abs(gx - s.qgx) > mx) mx = Math.abs(gx - s.qgx);
      if (Math.abs(gy - s.qgy) > mx) mx = Math.abs(gy - s.qgy);
      if (mx < DROP_EPS) return false;
    }
    qx.set(px); qy.set(py); s.qgx = gx; s.qgy = gy; s.cm = 1;
    let path = 'M' + dropR1(px[0]) + ',' + dropR1(py[0]);
    for (let i = 0, a = n - 1, b = 1, c = 2; i < n; i++, a = i - 1, b = i + 1 === n ? 0 : i + 1, c = i + 2 >= n ? i + 2 - n : i + 2) {
      path += 'C' + dropR1(px[i] + (px[b] - px[a]) / 6) + ',' + dropR1(py[i] + (py[b] - py[a]) / 6) + ' ' +
        dropR1(px[b] - (px[c] - px[i]) / 6) + ',' + dropR1(py[b] - (py[c] - py[i]) / 6) + ' ' + dropR1(px[b]) + ',' + dropR1(py[b]);
    }
    dropAttr(s.body, s.ac, 'd', path + 'Z');
    if (s.glint) {   // 윗면에 맺힌 창문 반사: 윤곽을 따라 기운 또렷한 작은 타원
      const gcy = gy + s.h * 0.15;
      dropAttr(s.glint, s.ac, 'cx', dropR1(gx));
      dropAttr(s.glint, s.ac, 'cy', dropR1(gcy));
      dropAttr(s.glint, s.ac, 'rx', dropR1(Math.max(3.4, s.h * 0.21) * sx * zoom)); dropAttr(s.glint, s.ac, 'ry', dropR1(Math.max(1.3, s.h * 0.062) * sy * zoom));
      dropAttr(s.glint, s.ac, 'transform', 'rotate(' + dropR1(ga) + ' ' + dropR1(gx) + ' ' + dropR1(gcy) + ')');
    }
    if (s.glint2) {   // 반대쪽(아랫면) 보조 반사: 윗 반사와 좌우 대칭, 아래 윤곽 안쪽
      const gx2 = 2 * s.x - gx;
      let gy2 = cy, ga2 = 0;
      for (let k = 0; k < DROP_NS; k++) {
        const a = k === 0 ? 0 : n - k, b = k + 1 === DROP_NS ? DROP_NS : n - k - 1;
        const x1 = px[a], x2 = px[b];
        if (x1 !== x2 && (gx2 - x1) * (gx2 - x2) <= 0) { gy2 = py[a] + (py[b] - py[a]) * (gx2 - x1) / (x2 - x1); ga2 = Math.atan((py[b] - py[a]) / (x2 - x1)) * 57.2958; break; }
      }
      const gcy2 = gy2 - s.h * 0.15;
      dropAttr(s.glint2, s.ac, 'cx', dropR1(gx2));
      dropAttr(s.glint2, s.ac, 'cy', dropR1(gcy2));
      dropAttr(s.glint2, s.ac, 'rx', dropR1(Math.max(2.2, s.h * 0.11) * sx * zoom)); dropAttr(s.glint2, s.ac, 'ry', dropR1(Math.max(0.9, s.h * 0.04) * sy * zoom));
      dropAttr(s.glint2, s.ac, 'transform', 'rotate(' + dropR1(ga2) + ' ' + dropR1(gx2) + ' ' + dropR1(gcy2) + ')');
    }
    dropAttr(s.body, s.ac, 'fill-opacity', (1 - 0.15 * Math.max(0, Math.min(1, s.q || 0))).toFixed(2));   // 얇게 퍼진 만큼 살짝 투명해진다
    return true;
  }

  function dropAnimate(d) {
    const s = d._s;
    if (!s || s.raf) return;
    let last = performance.now();
    const SP = DROP_SPLAT, kq = SP.w * SP.w, cq = 2 * SP.z * SP.w;
    const bk = DROP_BREATH.w * DROP_BREATH.w, bc = 2 * DROP_BREATH.z * DROP_BREATH.w, rise8 = 1 - Math.exp(-8 / SP.rise);
    const tick = (now) => {
      s.raf = 0;
      if (!d.isConnected || (now - (s.vt || 0) > 250 && ((s.vt = now), !d.getClientRects().length))) {   // 바가 숨겨졌거나 떼어졌으면 계산을 멈추고 목표 위치로 정리한다 (다시 보일 때 어긋나지 않는다)
        s.x = s.tx; s.v = 0; s.u = 0; s.e = 0; s.ra = 0; s.hb = 0; s.hbv = 0; s.gd = 1;
        s.phase = 'idle'; s.oy = s.oyf = 0; s.zm = 1; s.zx = 0; s.sx = s.sy = 1; s.sag = 0; s.q = s.qv = 0;
        dropRender(d, true);   // 숨겨진 사이 SVG 윤곽도 정지 모양으로 맞춰 둔다
        return;
      }
      const dtFrame = Math.min(now - last, 64); last = now;          // 탭이 멈췄다 돌아와도 한 번에 너무 많이 적분하지 않는다
      const xPrev = s.x;
      // ① 비행: 가로는 거의 등속, 세로는 포물선으로 솟았다 내려오고, 깊이(크기)는 멀어졌다 다시 다가온다
      let zf = 1;
      if (s.phase === 'fly') {
        const tau = Math.max(0, Math.min(1, (now - s.t0) / s.Tf));
        s.x = s.fx + (s.tx - s.fx) * (0.85 * tau + 0.15 * tau * tau * (3 - 2 * tau));
        const arch = 4 * tau * (1 - tau);
        s.oyf = s.oy0 * (1 - tau) - s.A * arch;
        zf = 1 - DROP_FLY.depth * arch * s.fk + DROP_FLY.close * tau * tau * tau * s.fk;
        if (tau >= 1) {   // ② 유리면에 부딪친다
          s.x = s.tx; s.oyf = 0; zf = 1; s.zx += DROP_FLY.close * s.fk;   // 부딪치는 순간의 크기(1+close)에서 이어서 줄어든다
          if (s.impact) {
            s.phase = 'splat'; s.tI = now;
            s.ra = Math.max(s.ra, s.h * SP.ripple * s.str);
          } else s.phase = 'idle';
        }
      }
      s.zx *= Math.exp(-dtFrame / DROP_ZOOM_MS);
      s.zm = zf + s.zx;
      s.v = dtFrame > 0 ? (s.x - xPrev) / dtFrame : 0;
      const sp = Math.abs(s.v);
      // ③ 퍼짐과 회복: 부딪친 직후 아주 빠르게 퍼지고(spreadMs), 그 뒤 느린 스프링으로 천천히 원래 모양을 되찾는다
      for (let rest = dtFrame; rest > 0;) {
        const h = rest < 8 ? rest : 8; rest -= h;
        s.hbv += (-bk * s.hb - bc * s.hbv) * h; s.hb += s.hbv * h;
        if (s.phase === 'splat' && now - rest - s.tI < SP.spreadMs) { s.q += (1 - s.q) * (h === 8 ? rise8 : 1 - Math.exp(-h / SP.rise)); s.qv = 0; }
        else { s.qv += (-kq * s.q - cq * s.qv) * h; s.q += s.qv * h; }
      }
      if (s.phase === 'splat' && now - s.tI > SP.spreadMs && Math.abs(s.q) < .004 && Math.abs(s.qv) < .00002) { s.phase = 'idle'; s.q = s.qv = 0; }
      const qs = s.q * s.str;
      s.sx = 1 + SP.spread * qs; s.sy = 1 - SP.thin * qs;
      s.sag = Math.max(0, SP.sag * qs);
      s.oy = s.oyf + SP.sink * Math.max(0, qs);
      // 모양(꼬리·늘어남): 날아가는 동안엔 물방울 꼴, 착지하면 곧바로 몸 속으로 합쳐져 퍼진 모양이 된다
      const fall = s.phase === 'fly' ? 380 : DROP_LAND_FALL_MS;
      const ut = (s.v < 0 ? -1 : 1) * (1 - Math.exp(-sp / DROP_V0));   // 부호가 방향: 방향이 바뀌어도 모양이 연속적으로 이어진다
      s.u += (ut - s.u) * (1 - Math.exp(-dtFrame / (Math.abs(ut) > Math.abs(s.u) && ut * s.u >= 0 ? DROP_RISE_MS : fall)));
      const eT = sp * DROP_LEN;
      s.e += (eT - s.e) * (1 - Math.exp(-dtFrame / (eT > s.e ? DROP_STRETCH_MS : fall)));
      // 표면 물결: 속도가 바뀔 때(가속·감속) 생기고 천천히 가라앉는다. 부딪친 뒤에는 더 크게 생겨 더 오래 출렁인다
      const splat = s.phase === 'splat';
      s.ra = Math.min(s.h * (splat ? 0.06 : 0.035), s.ra * Math.exp(-dtFrame / (splat ? SP.rippleDecay : DROP_RIPPLE.decay)) + Math.abs(sp - s.sp0) * DROP_RIPPLE.gain);
      s.hbv -= (sp - s.sp0) * DROP_BREATH.gain * 0.01;               // 가속·감속이 몸통 두께의 진동을 일으킨다
      s.hb = Math.max(-0.06, Math.min(0.06, s.hb));
      s.sp0 = sp; s.ph += dtFrame * DROP_RIPPLE.speed;
      const gt = s.u < -.02 ? -1 : 1;   // 반사광이 쏠릴 쪽: 왼쪽으로 움직이는 동안만 왼쪽. 그 밖엔 오른쪽(정지 상태의 자리)으로 슬며시 돌아온다
      s.gd = (s.gd === undefined ? 1 : s.gd) + (gt - (s.gd === undefined ? 1 : s.gd)) * (1 - Math.exp(-dtFrame / 150));
      // 0.1~0.3px 수준의 눈에 안 띄는 잔떨림에서는 멈춘다
      const still = s.phase === 'idle' && Math.abs(s.gd - (s.u < -.02 ? -1 : 1)) < .02 && Math.abs(s.u) < .015 && Math.abs(s.e) < .25 && s.ra < .12 && Math.abs(s.hb) < .008 && Math.abs(s.hbv) < .00006 && s.zx < .004;
      if (still) {
        s.x = s.tx; s.v = 0; s.u = 0; s.e = 0; s.ra = 0; s.hb = 0; s.hbv = 0; s.gd = 1;
        s.oy = s.oyf = 0; s.zm = 1; s.zx = 0; s.sx = s.sy = 1; s.sag = 0; s.q = s.qv = 0;
        dropRender(d, true); return;
      }
      // 물리는 매 프레임 계산하되 SVG 는 윤곽이 눈에 띄게 달라졌을 때만 다시 그린다(dropRender 가 판단).
      // 날아가는 중과 부딪친 직후(0.45초)는 매 프레임, 천천히 가라앉는 구간은 30fps 로 충분하다.
      if (s.phase === 'fly' || now - s.tI < DROP_FULL_MS || sp > .03 || s.ra > .3 || now - (s.lt || 0) >= 32) { if (dropRender(d)) s.lt = now; }
      s.raf = requestAnimationFrame(tick);
    };
    s.raf = requestAnimationFrame(tick);
  }

  function moveDropletTo(bar, targetBtn, squish) {
    const d = bar?.querySelector('.dcc-nav-droplet');
    if (!d || !targetBtn) return;
    const first = !d._s;
    const body = d.querySelector('.dcc-drop-body');
    if (first && body) body.style.transition = 'none';   // 첫 배치는 색이 서서히 바뀌지 않고 바로 적용
    // 전체=흰색 / 개념글=파란색. 색은 CSS 가 data-tone 변화에 맞춰 서서히 바꾼다
    const tone = targetBtn.dataset.navLabel === '개념글' ? 'rec' : 'all';
    if (bar.dataset.tone !== tone) bar.dataset.tone = tone;
    for (const b of bar.querySelectorAll('.dcc-nav-btn[data-nav-label]')) {
      const under = b === targetBtn;
      if (under !== b.hasAttribute('data-under')) { if (under) b.setAttribute('data-under', '1'); else b.removeAttribute('data-under'); }
    }
    if (!targetBtn.offsetWidth) return;
    const W = targetBtn.offsetWidth, h = targetBtn.offsetHeight, top = targetBtn.offsetTop;
    const tx = targetBtn.offsetLeft + W / 2;   // 도착 중심 좌표
    if (first) {
      d._s = { body, glint: d.querySelector('.dcc-drop-glint'), glint2: d.querySelector('.dcc-drop-glint2'), ac: {}, x: tx, v: 0, u: 0, e: 0, ra: 0, ph: 0, sp0: 0, hb: 0, hbv: 0, tx, top, h, raf: 0,
        phase: 'idle', fx: tx, t0: 0, Tf: 300, A: 0, fk: 0, oy0: 0, oyf: 0, oy: 0, zm: 1, zx: 0, sx: 1, sy: 1, sag: 0, q: 0, qv: 0, str: 1, tI: 0, impact: false };
      dropRender(d);
      d.setAttribute('data-ready', '1');
      void d.getBoundingClientRect();
      if (body) body.style.transition = '';
      return;
    }
    const s = d._s;
    if (s.tx === tx && s.top === top && s.h === h) return;   // 목표가 그대로면 물리 루프를 다시 깨우지 않는다 (pointerdown 뒤 click 이 같은 곳으로 다시 부른다)
    const dist = Math.abs(tx - s.x);
    s.tx = tx; s.top = top; s.h = h;
    if (dist < 4 && s.phase !== 'fly') { s.x = tx; dropRender(d, true); return; }   // 거의 제자리(레이아웃 미세 변화)면 튀지 않고 그냥 맞춘다
    // 지금 위치·모양에서 새 목적지로 던진다. squish(사용자가 탭을 눌렀을 때)만 포물선으로 튀어 부딪치고, 그 밖의 위치 보정은 짧게 미끄러진다.
    const arc = !!squish, cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    s.fx = s.x; s.t0 = performance.now(); s.oy0 = s.oyf || 0;
    s.fk = arc ? 1 : 0;
    s.Tf = arc ? cl(DROP_FLY.base + DROP_FLY.perPx * dist, DROP_FLY.min, DROP_FLY.max) : 200;
    s.A = arc ? cl(dist * DROP_FLY.arc, DROP_FLY.arcMin, DROP_FLY.arcMax) : 0;
    s.impact = arc; s.str = cl(0.8 + dist / 220, 0.8, 1.15);
    s.phase = 'fly';
    dropAnimate(d);
  }

  function setActive(label, { squish = false } = {}) {
    const prevLabel = shownLabel;
    shownLabel = label;
    const bar = document.getElementById('dcc-floating-nav');
    if (!bar) return;
    let active = null;
    for (const b of bar.querySelectorAll('.dcc-nav-btn[data-nav-label]')) {
      if (b.dataset.navLabel === label) { b.setAttribute('data-active', '1'); active = b; }
      else b.removeAttribute('data-active');
    }
    if (active) moveDropletTo(bar, active, squish || (prevLabel && prevLabel !== label));
  }

  function switchToTab(label, origEl) {
    const loc0 = location.href;
    const targetUrl = buildTabUrl(label, origEl);
    if (!targetUrl) return;
    const tKey = keyOf(targetUrl);
    const curId = extractGallId(location.href);
    const fromLabel = shownLabel || getActiveNavLabel(boundControls);
    // 공지도 다른 탭과 똑같이 제자리 교체(드롭릿·슬라이드 전환)로 처리한다. 공지로 들어가면 숨김 기능은 swapRows 가 끈다.
    try {
      if (label === '공지') sessionStorage.setItem('dcc-notice-url', targetUrl);
      else { sessionStorage.removeItem('dcc-notice-url'); sessionStorage.removeItem('dcc-notice-pending'); }
    } catch (_) {}
    const dir = TAB_ITEMS.indexOf(label) >= TAB_ITEMS.indexOf(fromLabel) ? 1 : -1;
    const token = ++navToken;
    lastSwitchAt = Date.now();

    setActive(label, { squish: true });
    snapshotCurrent();

    if (tKey === shownKey && switched) { undim(); revalidate(targetUrl, token, curId); return; }

    const hit = tabCache.get(tKey);
    if (hit && (!curId || !hit.gallId || hit.gallId === curId) && swapRows(hit, { dir, push: true, url: targetUrl, label })) {
      if (Date.now() - hit.ts > REVALIDATE_MS) revalidate(targetUrl, token, curId);
      schedulePrefetch();
      return;
    }

    dim(findBox());
    loadTab(targetUrl, { urgent: true, expectedGallId: curId }).then((entry) => {
      if (token !== navToken) return;
      if (entry && swapRows(entry, { dir, push: true, url: targetUrl, label })) { schedulePrefetch(); return; }
      undim();
      location.assign(targetUrl);
    });
  }

  // ── 통합 슬롯 전환 실행 (탭 전환 & 갤러리 전환 모두 동일한 물리 슬라이드 적용) ──
  // 순서: ① 손을 떼면 제목·말머리·글목록이 함께 밀려 나간다
  // ② 퇴장이 끝나면 제목·말머리만 먼저 들어온다(밀기 시작할 때 미리 준비해 둔 것)
  // ③ 그제야 글목록을 받아(받아 둔 목록이 있으면 바로) 위쪽 글부터 그라데이션으로 나타난다.
  // ── 네이티브 scroll-snap 스와이프 ──
  // 목록 상자를 가로 스크롤러(#dcc-snap)의 가운데 칸에 담고, 양옆에 이웃 슬롯의 '갤러리 이름 + 스켈레톤' 빈 칸을 둔다.
  // 좌우로 미는 동작·감속·멈춤은 모두 브라우저(scroll-snap)가 처리하고, 이웃 칸에 멈추면 그제야 기존 전환(제목 → 글목록 불러오기 → 채우기)을 실행한다.
  // 글목록이 도착하면 가운데 칸으로 순간 복귀하면서 새 목록이 위에서부터 나타난다. 감싸기가 어긋나면 되돌리고 옛 터치 방식이 대신한다.
  const SNAP_SWIPE = true;
  const SNAP_SKEL_ROWS = 9;
  const SNAP_HAS_SCROLLEND = 'onscrollend' in window;
  let snapCtl = null;
  let snapAnyTouch = false;
  let snapBuilds = [];
  let snapDisabled = false;
  let snapPulseRaf = 0, snapLastScroll = 0;
  function snapPulseLoop() {
    snapPulseRaf = 0;
    const c = snapCtl;
    if (!c) return;
    if (c.touching || performance.now() - snapLastScroll < 260) { DCC_BRIDGE.glassPulse(); snapPulseRaf = requestAnimationFrame(snapPulseLoop); }
    else DCC_BRIDGE.glassPulse(true);   // 끝나면 흔들던 값을 기준값으로 되돌린다
  }
  const snapPulseStart = () => {
    snapLastScroll = performance.now();
    if (!snapPulseRaf) snapPulseRaf = requestAnimationFrame(snapPulseLoop);
  };

  const snapLabel = (step) => {
    if (!step) return '';
    const t = (step.gallery?.title || '').trim();
    return t ? `${t} · ${step.tab}` : step.tab;
  };

  function snapMakePh(side) {
    const ph = document.createElement('div');
    ph.className = 'dcc-sp dcc-ph';
    ph.setAttribute('data-side', side);
    ph.setAttribute('aria-hidden', 'true');
    const card = document.createElement('div');
    card.className = 'dcc-ph-card';
    // 내용 없이 글 배경(카드)만 둔다
    ph.appendChild(card);
    return ph;
  }

  function snapRefresh() {
    const c = snapCtl;
    if (!c) return;
    try {
      const seq = buildSwipeSequence();
      c.key = shownKey;
      const sides = [[c.prev, resolveIntegratedSwipeStep(1, seq)], [c.next, resolveIntegratedSwipeStep(-1, seq)]];
      c.stepPrev = sides[0][1]; c.stepNext = sides[1][1];   // 물방울 미리 점프용
      c.warmed = {};   // 새 목록 기준으로 다시 미리 받을 수 있게
      for (const [ph, st] of sides) {
        const n = ph.querySelector('.dcc-ph-name');
        if (n) n.textContent = snapLabel(st);
      }
    } catch (_) {}
  }

  // 미는 도중 이웃 칸 쪽으로 SNAP_DROP_AT 만큼 넘어가거나, 손을 뗀 뒤 이웃 쪽으로 계속 가고 있으면 '전환이 시작됐다'고 보고 물방울을 그 탭으로 먼저 보낸다. 다시
  // 가운데로 돌아가면 원래 탭으로 되돌린다.
  const SNAP_DROP_AT = 0.22;
  // 전환이 시작되면(= 물방울이 이웃 탭으로 점프하는 순간) 그 슬롯의 글목록을 바로 받기 시작한다. 이웃 칸에 멈출 즈음엔 이미 도착해 있다.
  // 파싱은 warm(유휴 때)이라 미는 손·감속 스크롤을 막지 않는다. 같은 주소의 진행 중 요청은 loadTab 이 하나로 합친다.
  function snapWarmList(c, dir) {
    return;   // 보고 있지 않은 이웃 슬롯 목록은 미리 받지 않는다(이동을 확정한 뒤에만 받는다)
    const step = dir > 0 ? c.stepPrev : c.stepNext;
    if (!step || saveData() || DCC_BRIDGE.rateLimitMs() > 0 || navigator.onLine === false) return;
    const u = step.url || buildGalleryTabUrl(step.gallery.url, step.tab);
    if (!u) return;
    const gid = step.gallery.id || extractGallId(u);
    const metaP = step.syncGalleryTitle ? ensureGalleryMeta(u, { fallbackTitle: step.gallery.title, expectedGallId: gid }) : Promise.resolve(null);
    Promise.race([metaP, new Promise((r) => setTimeout(r, 1200))]).then(() => loadTab(u, { warm: true, fallbackTitle: step.gallery.title, expectedGallId: gid }));
  }
  function snapDropTo(dir) {   // dir: 0 = 원래 탭으로 복귀, +1 = 이전 슬롯(오른쪽으로 민 것), -1 = 다음 슬롯
    const c = snapCtl;
    if (!c || c.dropDir === dir) return;
    const bar = document.getElementById('dcc-floating-nav');
    if (!bar) return;
    let btn = null;
    if (dir) {
      const st = dir > 0 ? c.stepPrev : c.stepNext;
      if (!st) return;
      btn = bar.querySelector(`.dcc-nav-btn[data-nav-label="${st.tab}"]`);
    } else btn = bar.querySelector('.dcc-nav-btn[data-active="1"]');
    if (!btn) return;
    c.dropDir = dir;
    moveDropletTo(bar, btn, dir !== 0);
  }
  function snapKickLoad(c, dir) {   // 한 번 밀 때 같은 쪽은 한 번만(되돌아갔다 다시 와도 loadTab 이 캐시·진행 중 요청을 재사용한다)
    if (!c.warmed) c.warmed = {};
    if (c.warmed[dir]) return;
    c.warmed[dir] = true;
    try { snapWarmList(c, dir); } catch (_) {}
  }
  function snapDropWatch(c, el) {
    const w = el.clientWidth;
    if (!w || c.busy || isTransitioning) return;
    const off = el.scrollLeft - w, a = Math.abs(off) / w, dir = off < 0 ? 1 : -1;
    const away = a - (c.lastA || 0) > 0.002;   // 가운데에서 멀어지는 중인가
    c.lastA = a;
    if (c.dropDir && (a < 0.1 || dir !== c.dropDir)) snapDropTo(0);
    if (!c.dropDir && (a >= SNAP_DROP_AT || (!c.touching && a > 0.06 && away))) { snapDropTo(dir); if (c.dropDir === dir) snapKickLoad(c, dir); }
  }

  // ── 갤러리 제목·말머리 줄도 목록과 함께 민다 ──
  // 미는 만큼(scrollLeft - 가운데) 진짜 제목·말머리 줄을 같이 옮기고, 이웃 갤러리의 제목·말머리 복사본(유령)을 한 칸 옆에 두고 같이 끌고 온다.
  // 이웃 칸에 멈추면 유령이 가운데에 있고 진짜 줄은 화면 밖이다. 글목록이 도착해 진짜 줄의 내용이 바뀌면 유령을 걷는다(그 자리에 같은 모습이라 튀지 않는다).
  const snapTitle = { dir: 0, real: [], ghosts: [] };
  function snapTitleClear() {
    for (const g of snapTitle.ghosts) { try { g.remove(); } catch (_) {} }
    for (const r of snapTitle.real) { r.style.transform = ''; r.style.willChange = ''; }
    snapTitle.dir = 0; snapTitle.real = []; snapTitle.ghosts = [];
  }
  function snapTitleBuild(step) {
    const title = (step.gallery?.title || '').trim();
    if (!title) return;   // 이웃 제목을 모르면 따라 밀지 않는다(옛 제목이 이웃인 척 들어오지 않게)
    const real = findSwipeTitleTargets().filter((el) => el.isConnected && el.parentNode);
    if (!real.length) return;
    const clean = formatDisplayGalleryTitle(title);
    const base = clean.replace(/\s*(?:마이너|미니|인물)?\s*갤러리\s*$/, '').trim() || clean;
    for (const el of real) {
      const g = el.cloneNode(true);
      g.removeAttribute('id');
      for (const n of g.querySelectorAll('[id]')) n.removeAttribute('id');
      // 말머리 줄(복사본 안에 들어 있는 것 포함): 이웃 갤러리 말머리를 채우지 않고 비운다. 비우지 않으면 옛 갤러리 말머리가 새 제목 아래에 남는다.
      const cateEls = [g, ...g.querySelectorAll('[data-dcc-cate]')].filter((x) => x.hasAttribute('data-dcc-cate'));
      for (const x of cateEls) {
        x.removeAttribute('data-dcc-cate');
        x.replaceChildren();
      }
      if (cateEls[0] !== g && clean) {   // 제목 줄: 갤러리 이름 글자를 이웃 것으로 (applyGalleryTitleText 와 같은 규칙)
        const cands = [g, ...g.querySelectorAll(GALL_TITLE_SEL_ALL)].filter((x) => x.matches?.(GALL_TITLE_SEL_ALL));
        for (const x of cands) {
          const cur = (x.textContent || '').trim();
          if (!cur || cur.length > 60) continue;
          x.textContent = /갤러리$/.test(cur) ? `${base} 갤러리` : base;
        }
      }
      g.classList.add('dcc-ghost');
      g.setAttribute('aria-hidden', 'true');
      g.style.cssText = '';
      g.style.setProperty('position', 'absolute', 'important');
      g.style.setProperty('left', `${el.offsetLeft}px`, 'important');
      g.style.setProperty('top', `${el.offsetTop}px`, 'important');
      g.style.setProperty('width', `${el.offsetWidth}px`, 'important');
      g.style.setProperty('margin', '0', 'important');
      g.style.setProperty('overflow', 'hidden', 'important');
      el.parentNode.insertBefore(g, el.nextSibling);
      el.style.willChange = 'transform';
      snapTitle.real.push(el);
      snapTitle.ghosts.push(g);
    }
  }
  function snapTitleFollow(c, el) {
    if (c.busy || isTransitioning) return;   // 이웃 칸에 멈춘 뒤(전환 중)에는 건드리지 않는다
    const w = el.clientWidth;
    if (!w) return;
    const off = el.scrollLeft - w;
    const dir = off < -0.5 ? 1 : off > 0.5 ? -1 : 0;   // +1 = 이전 슬롯(오른쪽으로 민 것), -1 = 다음 슬롯
    if (!dir) { if (snapTitle.dir) snapTitleClear(); return; }
    if (snapTitle.dir !== dir) {
      if (snapTitle.dir) snapTitleClear();
      const step = dir > 0 ? c.stepPrev : c.stepNext;
      snapTitle.dir = dir;
      if (step && step.syncGalleryTitle) { try { snapTitleBuild(step); } catch (_) { snapTitleClear(); snapTitle.dir = dir; } }
    }
    if (!snapTitle.ghosts.length) return;
    const x = -off, gx = -off - dir * w;
    for (const r of snapTitle.real) r.style.transform = `translate3d(${x}px,0,0)`;
    for (const g of snapTitle.ghosts) g.style.transform = `translate3d(${gx}px,0,0)`;
  }

  function snapCenter() {
    const c = snapCtl;
    if (!c?.el.isConnected) return;
    const w = c.el.clientWidth;
    if (w) c.el.scrollLeft = w;
  }

  function snapRelease() {
    const c = snapCtl;
    if (!c) return;
    c.busy = false;
    c.el.classList.remove('dcc-busy');
    snapTitleClear();
    snapCenter();
  }

  function snapTeardown() {
    const c = snapCtl;
    snapCtl = null;
    snapTitleClear();
    if (!c) return;
    clearTimeout(c.t);
    try {
      if (c.el.isConnected) {
        if (c.box?.isConnected && c.mid.contains(c.box)) {
          // 래퍼 안에 같이 들어 있던 확장 스택(사이트·스크립트가 목록 뒤에 붙인 것)은 버리지 않고 래퍼 자리로 꺼낸다
          const keep = Array.from(c.mid.children).filter((n) => n !== c.box);
          c.el.replaceWith(c.box, ...keep);
        } else c.el.remove();
      }
    } catch (_) {}
  }

  function snapSettle() {
    const c = snapCtl;
    if (!c || c.busy || c.touching || isTransitioning) return;
    const w = c.el.clientWidth;
    if (!w) return;
    const idx = Math.round(c.el.scrollLeft / w);
    if (idx === 1) { if (c.dropDir) snapDropTo(0); return; }
    const dir = idx === 0 ? 1 : -1;   // 왼쪽 칸에 멈춤 = 오른쪽으로 민 것(이전 슬롯)
    const step = resolveIntegratedSwipeStep(dir);
    DCC_BRIDGE.lastSwipeAt = Date.now();
    if (!step) { if (c.dropDir) snapDropTo(0); snapCenter(); return; }
    c.busy = true;
    c.el.classList.add('dcc-busy');
    const started = executeIntegratedSwipeStep(step, dir, findSwipeTitleTargets, { native: true, release: snapRelease, after: snapRefresh });
    if (started) { c.dropDir = 0; c.lastA = 0; }   // 이제부터는 executeIntegratedSwipeStep 의 setActive 가 물방울을 맡는다(이미 그 탭에 가 있으면 제자리)
    else { snapDropTo(0); snapRelease(); }   // 전환을 못 시작했으면 미리 보낸 물방울을 되돌린다
  }

  function snapEnsure() {
    if (!SNAP_SWIPE || !SWIPE_PINNED_GALLERIES || snapDisabled || document.hidden || !document.body) return;
    const box = swipeBox();
    const ok = !!(box && box.isConnected && (box.matches('ul.gall-detail-lst') || box.id === 'notice_list') && root.classList.contains('dcc') && !DCC_BRIDGE.previewOpen());
    if (snapCtl) {
      if (ok && snapCtl.box === box && snapCtl.el.isConnected && snapCtl.mid.contains(box)) {
        if (snapCtl.key !== shownKey && !snapCtl.busy) snapRefresh();
        return;
      }
      if (snapCtl.busy) return;
      snapTeardown();
    }
    if (!ok || isTransitioning || snapAnyTouch || !box.parentNode) return;
    if (Date.now() - DCC_BRIDGE.lastSwipeAt < 900) return;
    // 사이트가 감싼 구조를 계속 되돌리면(다시 만들기를 반복) 이 방식을 포기하고 옛 터치 방식으로 둔다
    const now = Date.now();
    snapBuilds = snapBuilds.filter((t) => now - t < 15000);
    if (snapBuilds.length >= 6) { snapDisabled = true; return; }
    const seq = buildSwipeSequence();
    if (seq.slots.length <= 1) return;
    snapBuilds.push(now);

    const el = document.createElement('div');
    el.id = 'dcc-snap';
    const prev = snapMakePh('prev');
    const next = snapMakePh('next');
    const mid = document.createElement('div');
    mid.className = 'dcc-sp dcc-sp-mid';
    box.parentNode.insertBefore(el, box);
    mid.appendChild(box);
    el.append(prev, mid, next);

    const c = { el, prev, mid, next, box, busy: false, touching: false, t: 0, key: null, dropDir: 0, lastA: 0, stepPrev: null, stepNext: null };
    snapCtl = c;
    el.addEventListener('touchstart', () => { c.touching = true; snapPulseStart(); }, { passive: true });
    const touchDone = () => { c.touching = false; if (!SNAP_HAS_SCROLLEND) { clearTimeout(c.t); c.t = setTimeout(snapSettle, 120); } };
    el.addEventListener('touchend', touchDone, { passive: true });
    el.addEventListener('touchcancel', touchDone, { passive: true });
    el.addEventListener('scroll', () => {
      snapPulseStart();   // 미는 동안·감속 동안 유리 뒤 화면을 매 프레임 다시 그린다
      snapDropWatch(c, el);   // 전환이 시작되면 물방울이 먼저 점프한다
      snapTitleFollow(c, el);   // 제목·말머리도 목록과 같이
      const w = el.clientWidth;
      if (w && Math.abs(el.scrollLeft - w) > 6) { DCC_BRIDGE.lastSwipeAt = Date.now(); }   // 네이티브 스크롤은 컴포지터가 처리하므로 유리를 가벼운 모드(굴절 끔)로 내리지 않는다 — 미는 동안에도 굴절이 계속 보인다
      if (!SNAP_HAS_SCROLLEND) { clearTimeout(c.t); c.t = setTimeout(snapSettle, 120); }
    }, { passive: true });
    if (SNAP_HAS_SCROLLEND) el.addEventListener('scrollend', snapSettle, { passive: true });
    snapRefresh();
    snapCenter();
  }

  function setupSnapSwipe() {
    if (!SNAP_SWIPE || !SWIPE_PINNED_GALLERIES) return;
    document.addEventListener('touchstart', () => { snapAnyTouch = true; }, { passive: true, capture: true });
    const rel = () => { snapAnyTouch = false; };
    document.addEventListener('touchend', rel, { passive: true, capture: true });
    document.addEventListener('touchcancel', rel, { passive: true, capture: true });
    window.addEventListener('resize', () => { if (snapCtl && !snapCtl.busy) snapCenter(); }, { passive: true });
    window.addEventListener('dcar:pinned-change', () => { if (snapCtl) snapCtl.key = null; });
    window.addEventListener('storage', (e) => { if (e.key === PINNED_STORAGE_KEY && snapCtl) snapCtl.key = null; });
    setTimeout(snapEnsure, 600);
    setInterval(snapEnsure, 700);
  }

  function executeIntegratedSwipeStep(step, swipeDir, getTitleEls, opts = {}) {
    if (!step || isTransitioning) return false;
    const native = !!opts.native;

    const box = swipeBox();
    // 드래그 중 이미 찾아 둔 제목 요소를 재사용 (손 뗀 순간 DOM 탐색 생략)
    const titleEls = (step.syncGalleryTitle && !native) ? (getTitleEls ? getTitleEls() : findSwipeTitleTargets()) : [];
    const targetGallery = step.gallery;
    if (!box || !targetGallery) return false;

    const targetUrl = step.url || buildGalleryTabUrl(targetGallery.url, step.tab);
    isTransitioning = true;
    DCC_BRIDGE.glassHold(650);   // 퇴장 150ms + 진입 240ms + 여유
    const tKey = keyOf(targetUrl);
    const expectedId = targetGallery.id || extractGallId(targetUrl);
    const nextTab = step.tab;
    const token = ++navToken;
    lastSwitchAt = Date.now();

    setActive(nextTab, { squish: true });
    // 목록 통째 복제(snapshotCurrent)는 무거워서 손 뗀 프레임에서 하면 끊긴다.
    // 퇴장 애니메이션(컴포지터에서 진행)이 시작된 다음 프레임 뒤로 미루고, 교체 직전에는 반드시 끝나 있게 한다.
    let snapped = false;
    const snap = () => { if (snapped) return; snapped = true; snapshotCurrent(); };
    requestAnimationFrame(() => setTimeout(snap, 0));

    const enterDir = swipeDir < 0 ? 1 : -1;
    const exitX = swipeDir * Math.min(140, (root.clientWidth || window.innerWidth) * 0.34);

    const hit = tabCache.get(tKey);
    const cached = !!(hit && (!expectedId || !hit.gallId || hit.gallId === expectedId));
    const gapOpacity = 0;   // 글목록은 나중에 들어오므로 퇴장은 언제나 투명하게 끝낸다(옛 글이 반쯤 비친 채 멈춰 있지 않게)
    // 손가락 움직임이 이어지도록 ease-out(감속) 곡선 사용: 손 뗀 순간 속도 그대로 출발
    const EXIT_MS = 150;
    const EXIT_EASE = 'cubic-bezier(0.2, 0.7, 0.3, 1)';

    const exitAnim = (box.animate && !native)
      ? box.animate(
          [
            { opacity: parseFloat(box.style.opacity) || 1, transform: box.style.transform || 'translate3d(0,0,0)' },
            { opacity: gapOpacity, transform: `translate3d(${exitX}px,0,0)` }
          ],
          { duration: EXIT_MS, easing: EXIT_EASE, fill: 'forwards' }
        )
      : null;

    const extraEls = native ? [] : [...extraBoxes(box), ...findPagings(document)];   // 확장된 목록과 페이지 번호 줄도 같이 퇴장
    const extraExitAnims = extraEls.map((el) => (el.animate
      ? el.animate(
          [
            { opacity: parseFloat(el.style.opacity) || 1, transform: el.style.transform || 'translate3d(0,0,0)' },
            { opacity: gapOpacity, transform: `translate3d(${exitX}px,0,0)` }
          ],
          { duration: EXIT_MS, easing: EXIT_EASE, fill: 'forwards' }
        )
      : null));

    const titleExitAnims = titleEls.map((el) => {
      if (!el?.animate) return null;
      return el.animate(
        [
          { opacity: parseFloat(el.style.opacity) || 1, transform: el.style.transform || 'translate3d(0,0,0)' },
          { opacity: gapOpacity, transform: `translate3d(${exitX}px,0,0)` }
        ],
        { duration: EXIT_MS, easing: EXIT_EASE, fill: 'forwards' }
      );
    });

    // 제목·말머리 줄과 글목록 줄의 퇴장 상태는 따로 걷어낸다 (제목은 먼저 들어오고, 글목록은 도착할 때까지 비어 있는 채 자리를 지킨다)
    const cleanupTitleExit = () => {
      for (const a of titleExitAnims) {
        if (a) { try { a.cancel(); } catch (_) {} }
      }
      for (const el of titleEls) {
        el.style.transform = '';
        el.style.opacity = '';
        el.style.willChange = '';
      }
    };
    const cleanupListExit = () => {
      if (exitAnim) { try { exitAnim.cancel(); } catch (_) {} }
      box.style.transform = '';
      box.style.opacity = '';
      box.style.willChange = '';
      extraExitAnims.forEach((a, i) => {
        if (a) { try { a.cancel(); } catch (_) {} }
        const el = extraEls[i];
        if (el?.isConnected) { el.style.transform = ''; el.style.opacity = ''; el.style.willChange = ''; }
      });
    };
    const abort = () => { cleanupTitleExit(); cleanupListExit(); isTransitioning = false; if (native) opts.release?.(); };

    // ② 제목·말머리만 먼저 들어온다 (글목록은 아직 옛 줄이 투명하게 자리만 지킨다)
    const enterMeta = (meta) => {
      cleanupTitleExit();
      if (!step.syncGalleryTitle) return;
      const ghosted = native && snapTitle.ghosts.length > 0;   // 미는 동안 이웃 제목·말머리가 이미 가운데까지 따라와 있었다
      const title = targetGallery.title || meta?.gallTitle;
      if (title) applyGalleryTitleText(title);
      applyCateBar(meta?.cate || null);   // 말머리를 못 구했으면 옛 갤러리 것은 비우고, 글목록이 도착해 진짜 값이 오면 그때 바로잡는다
      if (ghosted) snapTitleClear();   // 진짜 줄을 제자리로 돌리고 유령을 걷는다(같은 모습이라 이어 보인다)
      else playTitleEnter(findSwipeTitleTargets(), enterDir, 32, 0);
    };

    // ③ 글목록이 도착: 줄을 바꿔 넣고 위에서부터 그라데이션으로 나타난다
    const completeSwap = (entry) => {
      snap();   // 아직 옛 목록이 그대로이므로 여기서도 안전하게 스냅샷 가능
      cleanupTitleExit();
      cleanupListExit();
      isTransitioning = false;
      if (native) opts.release?.();   // 가운데 칸으로 순간 복귀한 뒤 새 목록을 채운다

      if (entry && (!expectedId || !entry.gallId || entry.gallId === expectedId) && swapRows(entry, {
        dir: enterDir,
        anim: true,
        reveal: true,
        push: true,
        url: targetUrl,
        label: nextTab,
        scrollTop: step.syncGalleryTitle,
        syncGalleryTitle: step.syncGalleryTitle,
        titleDone: step.syncGalleryTitle,
        forcedGallTitle: targetGallery.title || entry.gallTitle
      })) {
        if (TAB_ITEMS.some((l) => !boundControls[l]?.isConnected)) findTries = 0;
        schedulePrefetch();
        if (Date.now() - entry.ts > REVALIDATE_MS) revalidate(targetUrl, token, expectedId);
        if (native) opts.after?.();
        return true;
      }
      return false;
    };

    if (cached) requestAnimationFrame(() => setTimeout(() => { if (token === navToken) prebuildSwap(hit); }, 0));

    const exitDone = native ? Promise.resolve() : (exitAnim?.finished ? exitAnim.finished.catch(() => {}) : new Promise((r) => setTimeout(r, EXIT_MS - 10)));
    if (native && step.syncGalleryTitle && targetGallery.title) applyGalleryTitleText(targetGallery.title);   // 이웃 칸에 도착하면 제목부터 바꾼다(칸에 이미 이름이 보이던 그 이름)
    const metaP = step.syncGalleryTitle
      ? ensureGalleryMeta(targetUrl, { fallbackTitle: targetGallery.title, expectedGallId: expectedId })   // 밀기 시작할 때 이미 시작해 둔 준비를 이어받는다
      : Promise.resolve(null);

    // 전환이 시작되면 글목록을 바로 받는다. 말머리 준비(ensureGalleryMeta)가 페이지를 받는 중이면 그 응답을 재사용하려고 그것만 (최대 1.2초) 기다렸다 이어 받고,
    // 준비할 게 없으면 즉시 요청한다 → 같은 페이지를 두 번 받지 않는다.
    const listP = cached ? null : Promise.race([metaP, new Promise((r) => setTimeout(r, 1200))]).then(() => loadTab(targetUrl, {
      urgent: true,
      fallbackTitle: targetGallery.title,
      expectedGallId: expectedId
    }));

    (async () => {
      await exitDone;
      const meta = step.syncGalleryTitle
        ? await Promise.race([metaP, new Promise((r) => setTimeout(() => r(null), 1200))])
        : null;
      if (token !== navToken) { abort(); return; }
      enterMeta(meta);
      // 글목록은 전환 시작 때 이미 요청해 뒀다(listP). 제목이 들어온 뒤 도착한 것을 받아 채운다 (캐시에 있으면 바로)
      const entry = cached ? hit : await listP;
      if (token !== navToken) { abort(); return; }
      if (!completeSwap(entry)) {
        undim();
        location.assign(targetUrl);
      }
    })();
    return true;
  }

  function setupPinnedSwipe() {
    if (!SWIPE_PINNED_GALLERIES) return;
    setupSnapSwipe();

    let tracking = false;
    let lockedHorizontal = false;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastTime = 0;
    let vel = 0;
    let rafId = 0;
    let pendingDx = 0;
    let pendingSyncTitle = false;
    let activeStep = null;

    // 제스처 동안 재사용하는 캐시 (touchmove마다 DOM 탐색/시퀀스 재계산 방지)
    let gBox = null;
    let gExtras = [];
    let gPagings = null;   // 하단 페이지 번호 줄: 목록과 함께 움직인다 ( 가로로 밀기 시작할 때 처음 한 번만 찾는다)
    const getPagings = () => gPagings || (gPagings = findPagings(document));
    let gTitles = null;
    let gSteps = {};
    let gWarmed = {};
    const getTitles = () => gTitles || (gTitles = findSwipeTitleTargets());
    const stepFor = (dir) => {
      if (!(dir in gSteps)) gSteps[dir] = resolveIntegratedSwipeStep(dir);
      return gSteps[dir];
    };
    // 가로로 밀기 시작할 때는 글목록을 받지 않는다. 갤러리가 바뀌는 슬롯만 제목·말머리를 준비하고(제목은 고정 목록에서 바로 알고, 말머리는 저장본이 없을 때만 한 번 받는다), 같은
    // 갤러리의 전체↔개념글은 준비할 게 없다. 글목록은 이동이 끝난 뒤에 받는다.
    const warmStep = (dir, step) => {
      if (gWarmed[dir]) return;
      gWarmed[dir] = true;
      return;   // 이웃 갤러리 말머리 미리 받기 제거
      if (!step.syncGalleryTitle || saveData() || DCC_BRIDGE.rateLimitMs() > 0 || navigator.onLine === false) return;
      const u = step.url || buildGalleryTabUrl(step.gallery.url, step.tab);
      if (u) ensureGalleryMeta(u, { fallbackTitle: step.gallery.title, expectedGallId: step.gallery.id || extractGallId(u) });
    };

    const getMovingEls = (withTitles) => {
      const els = [];
      if (gBox) els.push(gBox, ...gExtras, ...getPagings());   // 확장된 목록, 페이지 번호 줄도 함께 움직인다
      if (withTitles) {
        for (const t of getTitles()) {
          if (!els.includes(t)) els.push(t);
        }
      }
      return els;
    };

    const flushDragFrame = () => {
      rafId = 0;
      if (!lockedHorizontal) return;
      DCC_BRIDGE.glassHold(450);   // 밀고 있는 동안 유리 가볍게
      const els = getMovingEls(pendingSyncTitle);
      const absX = Math.abs(pendingDx);
      const damped = pendingDx * 0.52;
      const opacity = Math.max(0.68, 1 - Math.min(0.32, absX / 360));
      const tx = `translate3d(${damped.toFixed(1)}px,0,0)`;
      const op = String(opacity.toFixed(3));
      for (const el of els) {
        el.style.willChange = 'transform,opacity';
        el.style.transform = tx;
        el.style.opacity = op;
      }
    };

    const resetVisual = (animateBack = true) => {
      DCC_BRIDGE.glassHold(320);   // 제자리로 돌아가는 180ms 동안
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      const els = getMovingEls(true);
      for (const el of els) {
        if (animateBack && el.animate) {
          const curT = el.style.transform || 'translate3d(0,0,0)';
          const curO = el.style.opacity || '1';
          el.style.transform = '';
          el.style.opacity = '';
          el.style.willChange = '';
          el.animate(
            [
              { transform: curT, opacity: curO },
              { transform: 'translate3d(0,0,0)', opacity: '1' }
            ],
            { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
        } else {
          el.style.transform = '';
          el.style.opacity = '';
          el.style.willChange = '';
        }
      }
    };

    const clearState = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      tracking = false;
      lockedHorizontal = false;
      pendingDx = 0;
      pendingSyncTitle = false;
      activeStep = null;
    };

    document.addEventListener('touchstart', (e) => {
      if (DCC_BRIDGE.previewOpen()) { if (tracking) clearState(); return; }
      if (isTransitioning || e.touches.length !== 1) {
        if (lockedHorizontal) resetVisual(true);
        clearState();
        return;
      }

      const t = e.target;
      if (!t || isFloatingUi(t) || t.closest('select,input,textarea,button')) return;

      // 말머리 탭을 옆으로 밀어 스크롤하는 동작이 갤러리 전환으로 오인되지 않게 한다
      const cateEl = t.closest?.('[data-dcc-cate]');
      if (cateEl) {
        // 말머리 줄 안의 Swiper 가 가로로 움직일 수 있으면(항목이 줄 폭을 넘으면) 그 드래그는 Swiper 몫이다
        const sw = t.closest?.('.swiper-container');
        if (sw && cateEl.contains(sw)) {
          const wr = sw.querySelector('.swiper-wrapper');
          if (wr && wr.scrollWidth > sw.clientWidth + 2) return;
        }
        let n = t;
        for (; n && n !== cateEl.parentElement; n = n.parentElement) {
          if (n.scrollWidth > n.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(n).overflowX)) return;
        }
      }

      const box = swipeBox();
      const extras = extraBoxes(box);
      const inBox = !!(box && (box.contains(t) || extras.some((x) => x.contains(t))));   // 확장된 페이지 위에서도 스와이프
      gBox = box;
      gExtras = extras;
      gPagings = null;
      gTitles = null;
      gSteps = {};
      gWarmed = {};
      // 제목 영역 판정은 목록 밖을 터치했을 때만 계산
      const inTitle = !inBox && getTitles().some((el) => el.contains(t));
      // 글목록 아래쪽 전체(페이지 번호·버튼·검색창·푸터 등)에서 시작한 밀기도 같은 전환으로 처리한다
      let inBelow = false;
      if (!inBox && !inTitle && box) {
        const br = box.getBoundingClientRect();
        if (br.height > 0 && e.touches[0].clientY >= br.bottom - 1 && !t.closest('[class*="popup"],[class*="layer"],[id*="popup"],[role="dialog"]')) {
          inBelow = true;
          // 가로로 스크롤되는 요소(슬라이더 등) 안에서 시작한 밀기는 그 요소 몫이다
          for (let a = t; a && a !== document.body && a !== root; a = a.parentElement) {
            if (a.scrollWidth > a.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(a).overflowX)) { inBelow = false; break; }
          }
        }
      }
      if (!inBox && !inTitle && !inBelow) return;
      // 스크롤러 안의 목록은 브라우저가 직접 처리한다(제목·확장 목록·페이지 번호에서 시작한 밀기만 옛 방식)
      if (snapCtl && snapCtl.el.isConnected && snapCtl.mid.contains(t) && box && box.contains(t)) { clearState(); return; }

      tracking = true;
      lockedHorizontal = false;
      startX = lastX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      lastTime = performance.now();
      vel = 0;
      activeStep = null;
    }, { passive: true });

    document.addEventListener('touchmove', (e) => {
      if (!tracking || isTransitioning || e.touches.length !== 1) return;

      const x = e.touches[0].clientX;
      const y = e.touches[0].clientY;
      const dx = x - startX;
      const dy = y - startY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      if (!lockedHorizontal) {
        if (absX < 10 && absY < 10) return;
        if (absY > absX * 1.1) {
          clearState();
          return;
        }
        if (absX > 12 && absX > absY * 1.35) {
          lockedHorizontal = true;
        } else {
          return;
        }
      }

      const dir = dx < 0 ? -1 : 1;
      const step = stepFor(dir);
      if (!step) {
        clearState();
        return;
      }
      warmStep(dir, step);

      if (pendingSyncTitle !== Boolean(step.syncGalleryTitle)) {
        for (const t of getTitles()) {
          t.style.transform = '';
          t.style.opacity = '';
          t.style.willChange = '';
        }
      }

      activeStep = step;
      pendingDx = dx;
      pendingSyncTitle = Boolean(step.syncGalleryTitle);

      if (!rafId) {
        rafId = requestAnimationFrame(flushDragFrame);
      }

      const now = performance.now();
      const mdt = now - lastTime;
      if (mdt > 0) vel = vel * 0.6 + ((x - lastX) / mdt) * 0.4;
      lastX = x;
      lastTime = now;
    }, { passive: true });

    const finishTouch = (e) => {
      if (!tracking) return;

      if (!lockedHorizontal) {
        clearState();
        return;
      }
      DCC_BRIDGE.lastSwipeAt = Date.now();

      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }

      const touch = e.changedTouches?.[0];
      const endX = touch ? touch.clientX : lastX;
      const stillMs = performance.now() - lastTime;
      const totalDx = endX - startX;
      const velocity = stillMs > 90 ? 0 : vel;

      const dir = totalDx < 0 ? -1 : 1;
      const step = stepFor(dir) || activeStep;

      const passedDistance = Math.abs(totalDx) >= SWIPE_THRESHOLD_PX;
      const passedVelocity = Math.abs(totalDx) >= 26 && Math.abs(velocity) >= SWIPE_VELOCITY_PX_MS;

      if (step && (passedDistance || passedVelocity)) {
        const blockClickOnce = (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
        };
        document.addEventListener('click', blockClickOnce, { capture: true, once: true });
        setTimeout(() => document.removeEventListener('click', blockClickOnce, { capture: true }), 260);

        executeIntegratedSwipeStep(step, dir, getTitles);
      } else {
        resetVisual(true);
      }

      clearState();
    };

    document.addEventListener('touchend', finishTouch, { passive: true });
    document.addEventListener('touchcancel', () => {
      if (lockedHorizontal) resetVisual(true);
      clearState();
    }, { passive: true });

    window.addEventListener('dcar:pinned-change', () => {
      invalidatePinned();
      schedulePrefetch();
    });
    window.addEventListener('storage', (e) => {
      if (e.key === PINNED_STORAGE_KEY) {
        invalidatePinned();
        schedulePrefetch();
      }
    });
  }

  // ===== 리퀴드글래스 (파이어폭스 전용) =====
  // 1) body 를 -moz-element() 로 "살아 있는 이미지"로 삼아 바 자리에 맞춰 깐다(스크롤마다 위치만 맞춘다)
  // 2) 그 위에 SVG feDisplacementMap 을 걸어 가장자리에서 배경이 휘어 보이게 한다(굴절)
  // 바가 body 안에 있으면 바의 글자가 배경에 또 비쳐 겹쳐 보이므로, 바를 <html> 직속으로 옮긴다.
  // 메뉴(Tampermonkey 등)의 '리퀴드글래스 끄기'로 언제든 원래 모양으로 돌아갈 수 있다.
  const LG = (() => {
    const NS = 'http://www.w3.org/2000/svg';
    const CFG = { band: 20, margin: 3, reflect: 1.2, reflectW: 6, bevel: 14, shift: 26, blur: 0.05, post: 0.03, edgeSoft: 2, sat: 1.27, bright: 1.04, chroma: 0.14, wave: 0.055, waveMax: 18, dome: 0.06 };   // 유리 굴곡: wave = 안쪽 물결 세기(요소 짧은 변 대비, 최대 waveMax px) · dome = 가운데가 볼록한 렌즈 정도 // 색번짐 살짝 줄임: chroma 0.18→0.14, sat 1.32→1.27 (굴절 shift 26 은 그대로)
      // 가장자리 블러 줄임: blur 0.1→0.05, post 0.07→0.03 // blur/post/sat 를 낮춰 사진 디테일 보존, chroma: 가장자리 색분산(0 이면
      // 끔·가장 가벼움) // shift: 가장자리 굴절 최대 이동(px)
    let enabled = true;
    try { if (typeof GM_getValue === 'function') enabled = GM_getValue('dcc_liquid_glass', true) !== false; } catch (e) {}
    try { if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand('리퀴드글래스 ' + (enabled ? '끄기' : '켜기'), () => { try { GM_setValue('dcc_liquid_glass', !enabled); } catch (e) {} location.reload(); }); } catch (e) {}
    // 스와이프(밀기·퇴장·진입) 동안엔 굴절 필터(SVG: 블러2·변위·채도·밝기·지도 이미지)를 GPU 가 하는 CSS 블러/채도/밝기로 잠시 바꾼다.
    // 목록이 움직이면 유리 뒤 화면(-moz-element)이 매 프레임 바뀌어 SVG 필터가 소프트웨어로 다시 계산되기 때문이다. 끝나면 굴절 필터로 되돌린다.
    const LITE = (CFG.blur + CFG.post >= 0.1 ? 'blur(' + (CFG.blur + CFG.post) + 'px) ' : '') + 'saturate(' + CFG.sat + ') brightness(' + CFG.bright + ')';
    const LITE_ON_SWIPE = true;   // 스와이프 프레임 최우선: 밀고·나타나는 동안 굴절 필터를 가벼운 CSS 블러로 바꾼다(끝나면 굴절 복귀). 굴절을 항상 유지하려면 false
    const _LITE_ON_SWIPE_OLD = false;   // true 로 두면 스와이프 중 굴절을 잠시 끈다(가볍지만 굴절이 사라졌다 나타나는 게 눈에 띈다) — 기본은 끔
    let liteOn = false, liteUntil = 0, liteTimer = 0;
    let supported = false;
    try { supported = !!(window.CSS && CSS.supports && CSS.supports('background-image', '-moz-element(#dcc-lg-test)')); } catch (e) {}
    const usable = enabled && supported;
    // 유리를 하나의 바에만 붙이던 구조를 여러 요소(플로팅 바·글작성 버튼·ON/OFF 버튼)가 함께 쓰도록 바꿨다.
    const items = [];   // 유리가 붙은 요소들 { el, g, img, defs, sig, idle, key, fid, raf }
    let seq = 0, probe = null, started = false;
    const sp = (el, p, v) => el.style.setProperty(p, v, 'important');
    function applyLite() {
      for (const it of items) {
        if (it.ring || !it.fok || it.fok !== it.fid) continue;   // 굴절 필터가 아직 준비되기 전이면 건드리지 않는다
        sp(it.img, 'filter', liteOn ? LITE : 'url(#' + it.fid + ')');
        it.lite = liteOn;
      }
    }
    function liteCheck() {
      liteTimer = 0;
      const left = liteUntil - performance.now();
      if (left > 8) { liteTimer = setTimeout(liteCheck, left); return; }
      liteOn = false; applyLite(); kickAll();
    }
    // 스와이프 중 '빈 배경' 구간만 굴절 연산을 잠시 끈다.
    // 유리는 가만히 있고 목록 카드만 좌우로 움직이므로, 유리 조각 뒤로 카드 사이·옆의 빈 배경이 지나가는 동안에는 굴절해도 결과가 같다(한 색은 휘어도 한 색).
    // 그 조각만 SVG 굴절 필터 대신 가벼운 CSS 필터(LITE: 같은 채도·밝기)로 바꾸므로 눈에 보이는 차이가 없고, 카드가 조각에 다가오면(GAP_PAD 앞서서) 다시 굴절 필터로 돌아온다.
    // 조각 단위로 판단한다: 플로팅 바 같은 큰 요소는 테두리 8조각이 각각, 작은 요소(버튼)는 요소 전체가 하나로.
    const GAP_SKIP = true, GAP_PAD = 40;
    // 좌우·모서리 조각은 폭이 좁아서(14px 띠) 스와이프 중 카드 가장자리가 지나갈 때마다 '가벼운 필터 ↔ 굴절 필터'가 계속 바뀌었다. 굴절 필터로 돌아오는 순간 소프트웨어
    // 연산이 한 번에 몰려 좌우 빛이 늦게 따라왔다(위·아래 조각은 폭이 넓어 거의 항상 카드에 덮여 있어서 늘 굴절 상태 = 실시간). → 좌우·모서리 조각은 빈 배경 판정에서 빼고
    // 항상 굴절 필터로 둔다(위·아래 조각과 같은 부하).
    const GAP_KEEP_SIDES = true;
    // '빈 배경' 판정을 목록 전체 사각형이 아니라 '배경보다 튀는 것이 실제로 있는 자리'로 좁힌다. 야간모드: 배경보다 밝은 글자·이미지·배경색이 있는 자리만, 주간모드: 반대로
    // 배경보다 어두운 것이 있는 자리만 굴절한다. 그 밖(카드 안 빈 자리 포함)은 가벼운 CSS 필터. GAP_PAD_Y: 세로로도 이만큼 가까워지면 굴절을 미리 되살린다,
    // GAP_CLEAR: 이 프레임 수만큼 계속 비어 있어야 가벼운 필터로 내린다(글줄이 스칠 때 깜빡임 방지, 굴절로 돌아가는 건 즉시). 끄려면 GAP_BRIGHT=false.
    const GAP_BRIGHT = true, GAP_PAD_Y = 4, GAP_CLEAR = 3;
    // 스크롤 중에도 같은 판정을 돈다(GAP_SCROLL). 스크롤은 세로로 움직이므로 빠를수록 세로 여유를 키워 미리 굴절을 되살린다(속도×3, 최대 200px).
    // 스와이프와 달리 목록 밖(푸터·배너 등)은 '모르는 곳'이라 굴절을 그대로 둔다 — 목록·페이지줄·제목 줄의 세로 범위 안에서만 가벼운 필터로 내린다.
    const GAP_SCROLL = false, GAP_SCROLL_MS = 180;   // 스크롤 중 적용은 취소(끔). 다시 켜려면 true
    let swipeUntil = 0, lastTop = null;
    const want = (o, on) => { if (!on) { o.clr = 0; return false; } return (o.clr = (o.clr || 0) + 1) >= GAP_CLEAR; };
    const SIDE_IDS = { L: 1, Rr: 1, TL: 1, TR: 1, BL: 1, BR: 1 };   // GAP_PAD: 카드가 가로로 이만큼 가까워지면 미리 굴절을 되살린다(빠른 스와이프에서 한 프레임 늦어도 안 보이게)
    let gapUntil = 0, gapRaf = 0;
    const setPartLite = (pc, on) => { if (!pc.ready || pc.lite === on) return; pc.lite = on; sp(pc.im, 'filter', on ? LITE : 'url(#' + pc.fid + ')'); };
    const setItemLite = (it, on) => { if (!it.fok || it.fok !== it.fid || it.lite === on) return; it.lite = on; sp(it.img, 'filter', on ? LITE : 'url(#' + it.fid + ')'); };
    function gapFrame() {
      gapRaf = 0;
      const nowT = performance.now(), active = nowT < gapUntil && !paused();
      const strict = nowT >= swipeUntil;   // 스크롤뿐인 구간
      const M = CFG.margin;
      // 읽기: 요소마다 한 번 (유리가 놓인 세로 구간도 함께 모은다 — 그 근처 줄만 훑기 위해)
      const rs = [], zones = [];
      for (const it of items) {
        if (!it.el.isConnected) continue;
        const r = it.el.getBoundingClientRect(), D = it.D || 0;
        rs.push([it, r, D]);
        if (active && r.width >= 2 && r.height >= 2) zones.push([r.top + D - M - 30, r.bottom + D + M + 30]);
      }
      let rects = active ? DCC_BRIDGE.glassContent() : null;   // null 이면(끝났거나 목록을 못 찾으면) 모든 조각을 굴절 필터로 돌려놓는다
      const coarse = rects;
      let padY = GAP_PAD_Y;
      if (coarse && strict) {   // 세로 이동 속도(목록 윗변의 프레임당 변화)만큼 세로 여유를 키운다
        const t0 = coarse[0].top;
        if (lastTop !== null) padY += Math.min(200, Math.abs(t0 - lastTop) * 3);
        lastTop = t0;
      } else lastTop = null;
      if (rects && GAP_BRIGHT) { const b = DCC_BRIDGE.glassBright(zones, strict); if (b) rects = b; }   // 목록 통째 → '튀는 것'이 있는 자리만
      const inList = (T, B) => { for (const q of coarse) if (q.top <= T && q.bottom >= B) return true; return false; };
      const covered = (L, T, R, B) => {
        if (!rects) return true;
        if (strict && !inList(T - padY, B + padY)) return true;   // 스크롤 중 목록 밖은 모르는 곳 → 굴절 유지
        for (const q of rects) if (q.right + GAP_PAD > L && q.left - GAP_PAD < R && q.bottom + padY > T && q.top - padY < B) return true;
        return false;
      };
      // 쓰기
      for (const [it, r, D] of rs) {
        if (it.ring) {
          if (!it.parts) continue;
          for (const pc of it.parts) {
            if (!pc.ready) continue;
            if (GAP_KEEP_SIDES && SIDE_IDS[pc.id]) { setPartLite(pc, false); continue; }   // 좌우·모서리는 항상 굴절
            const L = r.left + pc.bx, T = r.top + D + pc.by;
            setPartLite(pc, want(pc, !covered(L, T, L + pc.bw, T + pc.bh)));
          }
        } else {
          setItemLite(it, want(it, !covered(r.left - M, r.top + D - M, r.right + M, r.bottom + D + M)));
        }
      }
      if (active) gapRaf = requestAnimationFrame(gapFrame);
    }
    function gap(ms, scrollOnly) {   // ms 동안 빈 배경 구간 판정을 돌린다(다시 부르면 연장). hold 가 부를 때마다 이어진다
      if (!GAP_SKIP || !items.length) return;
      const t = performance.now() + ms;
      if (t > gapUntil) gapUntil = t;
      if (!scrollOnly && t > swipeUntil) swipeUntil = t;   // 스와이프 구간이면 목록 밖은 빈 배경, 스크롤뿐이면 목록 밖은 모르는 곳
      if (!gapRaf) gapRaf = requestAnimationFrame(gapFrame);
    }
    function hold(ms) {   // ms 동안 가벼운 모드(다시 부르면 연장). 값 비교만 하므로 매 프레임 불러도 싸다
      gap(ms);   // 빈 배경 구간만 가볍게(전체 가벼운 모드와 별개)
      if (!LITE_ON_SWIPE || !items.length) return;
      const t = performance.now() + ms;
      if (t > liteUntil) liteUntil = t;
      if (!liteOn) { liteOn = true; applyLite(); }
      if (!liteTimer) liteTimer = setTimeout(liteCheck, ms);
    }

    // 가장자리 반사: 맨 가장자리 reflectW(px) 띠에서는 안쪽이 아니라 '창 바깥' 화면을 거울처럼 뒤집어 끌어온다. 깊이 d 에서 샘플 위치가 바깥쪽으로
    // d*(1+reflect) 만큼 이동 → 가장자리를 기준으로 바깥 화면이 대칭으로 비친다(실제 바깥 픽셀). 띠 안쪽(0.45~1.0)에서는 기존 굴절(안쪽에서 끌어옴)로 부드럽게
    // 넘어간다. 반환: 안쪽 +, 바깥(반사) −, shift 에 대한 비율. 바깥 화면을 읽으려면 유리 이미지가 창보다 margin 만큼 커야 한다(CFG.margin /
    // RING.O).
    const OVERLAP_CUT = { refract: 0.5, reflect: 0.5 };   // 겹치는 구간에서 굴절(refract)·반사(reflect)를 줄이는 비율 (0.5 = 겹침 한가운데에서 절반)
    function edgeM(depth) {
      const B = CFG.bevel, E = CFG.edgeSoft;
      let m = 0;
      if (depth > 0 && depth < B) {
        m = Math.pow(1 - depth / B, 2.2);
        if (depth < E) { const t = depth / E; m *= t * t * (3 - 2 * t); }
      }
      const K = CFG.reflect, Rz = CFG.reflectW;
      if (!K || !(Rz > 0) || depth <= 0 || depth >= Rz * 1.4) return m;
      const t = depth / Rz, ss = (a, b) => { const u = Math.min(1, Math.max(0, (t - a) / (b - a))); return u * u * (3 - 2 * u); };
      const wR = 1 - ss(0.4, 1.4), wF = ss(0.3, 1.1);   // 반사는 0.4~1.4·Rz 에 걸쳐 사라지고 굴절은 0.3~1.1·Rz 에 걸쳐 나타난다 → 0.3~1.4·Rz 에서 서로 겹쳐 이어진다
      const out = depth * (1 + K) / CFG.shift;   // 바깥으로 샘플할 거리(shift 비율)
      // 굴절과 반사가 겹치는 구간(0.3~1.4·reflectW)에서만 두 효과를 줄인다. 겹침 정도(ov, 0~1)는 wR·wF 를 최댓값 0.4446 으로 나눈 값이라
      // 겹침 한가운데(≈0.82·reflectW)에서 가장 크게 줄고, 구간 양끝(순수 반사·순수 굴절)에서는 0 이라 그쪽 값은 그대로다. 0 = 그대로, 1 = 겹침 한가운데에서 완전히 없앰.
      const ov = Math.min(1, wR * wF / 0.4446);
      return m * wF * (1 - OVERLAP_CUT.refract * ov) - out * wR * (1 - OVERLAP_CUT.reflect * ov);
    }
    // 안쪽 굴곡: 가장자리 곡면(bevel) 안쪽은 평평하지 않게 — 완만한 물결(서로 다른 주기의 사인 세 겹) + 가운데가 볼록한 돔 렌즈가 샘플 위치를 px 단위로 옮긴다.
    // 요소 크기에 비례해 세기가 정해져 작은 버튼은 거의 티가 안 나고 큰 창은 또렷하다.
    // 가장자리 곡면(0.5~2.6·bevel 깊이)과는 smoothstep 으로 이어 붙여 굴절이 서로 싸우지 않는다. 반환 [dx, dy] (px) 또는 null.
    function interiorPx(px, py, w, h, depth, ring) {
      const B = CFG.bevel, t = (depth - 0.5 * B) / (ring ? 0.6 * B : 2.1 * B);   // ring: 굴곡이 더 빨리(0.5~1.1·bevel) 자리잡는다
      if (!(t > 0) || !(CFG.wave > 0 || CFG.dome > 0)) return null;
      let win = t >= 1 ? 1 : t * t * (3 - 2 * t);
      if (ring) {   // 보이는 띠(CFG.band) 안쪽 끝에서는 굴곡이 0 이 되게 서서히 줄인다 → 안쪽 투명 구간과 경계 없이 이어진다
        const f = Math.min(1, Math.max(0, (depth - 0.55 * CFG.band) / (0.45 * CFG.band)));
        win *= 1 - f * f * (3 - 2 * f);
      }
      const TP = 2 * Math.PI, u = (px + w / 2) / w, v = (py + h / 2) / h;
      const a = TP * (1.15 * u + 0.10), b = TP * (0.95 * v + 0.20), c = TP * (0.8 * u + 0.9 * v) + 1.7, d = TP * (1.7 * u - 1.3 * v) + 0.5;
      const zu = TP * 1.15 * Math.cos(a) * Math.cos(b) + 0.7 * TP * 0.8 * Math.cos(c) - 0.4 * TP * 1.7 * Math.sin(d);
      const zv = -TP * 0.95 * Math.sin(a) * Math.sin(b) + 0.7 * TP * 0.9 * Math.cos(c) + 0.4 * TP * 1.3 * Math.sin(d);
      const amp = Math.min(CFG.waveMax, CFG.wave * Math.min(w, h)) / 13;
      return [(-zu * amp - CFG.dome * px) * win, (-zv * amp - CFG.dome * py) * win];
    }
    // 변위 지도: 알약 모양 둥근 사각형의 안쪽 가장자리(bevel)에서 안쪽으로 휘는 벡터를 R/G 에 담는다(중립=128)
    // 가장자리가 자글자글하던 문제:
    // (1) 지도를 CSS 픽셀 크기로만 만들어 고해상도 화면에서 늘려 쓰니 계단이 생겼다 → 화면 배율(S)만큼 크게 만든다.
    // (2) 테두리 바로 안쪽에서 휘는 힘이 0 에서 최대로 한 번에 뛰어 경계가 들쭉날쭉했다 → 맨 가장자리 2px 는 서서히 커지게 한다.
    function makeMap(w, h, W, H, S, rad, ring) {
      const B = CFG.bevel, E = CFG.edgeSoft, cv = document.createElement('canvas');
      const CW = Math.round(W * S), CH = Math.round(H * S);
      cv.width = CW; cv.height = CH;
      const ctx = cv.getContext('2d'), im = ctx.createImageData(CW, CH), d = im.data;
      const cx = W / 2, cy = H / 2, hx = w / 2, hy = h / 2, R = Math.min(hx, hy, rad || 1e9), bx = hx - R, by = hy - R;
      for (let y = 0; y < CH; y++) {
        for (let x = 0; x < CW; x++) {
          const px = (x + 0.5) / S - cx, py = (y + 0.5) / S - cy;
          const qx = Math.abs(px) - bx, qy = Math.abs(py) - by;
          const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
          const ol = Math.sqrt(ox * ox + oy * oy), depth = R - (ol + Math.min(Math.max(qx, qy), 0));   // 가장자리에서 안쪽으로 몇 px
          let vx = 0, vy = 0;
          if (depth > 0 && depth < Math.max(B, CFG.reflectW)) {
            let nx, ny;
            if (ox > 0 || oy > 0) { const l = ol || 1; nx = ox / l; ny = oy / l; }
            else if (qx > qy) { nx = 1; ny = 0; } else { nx = 0; ny = 1; }
            if (px < 0) nx = -nx;
            if (py < 0) ny = -ny;
            const m = edgeM(depth);   // 굴절(+) / 가장자리 반사(−) 를 한 값으로
            vx = -nx * m; vy = -ny * m;                  // m>0: 안쪽에서 끌어온다, m<0: 바깥에서 끌어온다(반사)
          }
          if (depth > 0) { const iv = interiorPx(px, py, w, h, depth, ring); if (iv) { vx = Math.max(-1, Math.min(1, vx + iv[0] / CFG.shift)); vy = Math.max(-1, Math.min(1, vy + iv[1] / CFG.shift)); } }   // 안쪽 굴곡
          const i = (y * CW + x) * 4;
          d[i] = Math.round(127.5 + 127.5 * vx); d[i + 1] = Math.round(127.5 + 127.5 * vy); d[i + 2] = 128; d[i + 3] = 255;
        }
      }
      ctx.putImageData(im, 0, 0);
      return cv.toDataURL('image/png');
    }

    // 부하 줄이기 1) 읽기(getBoundingClientRect)와 쓰기(style)를 요소마다 섞지 않고, 한 프레임에 읽기 전부 → 쓰기 전부로 나눈다(강제 레이아웃 반복
    // 제거). 2) 본문 위치·주소창 보정 눈금은 프레임당 한 번만 읽어 모든 요소가 나눠 쓴다. 3) 값이 그대로면 style 을 다시 쓰지 않는다(쓰기 자체가 다시 그리기를
    // 부른다). 4) 변위 지도(캔버스 연산)와 필터는 크기별로 캐시해 ON/OFF 글자 폭이 바뀔 때마다 다시 만들지 않는다. 5) 미리보기가 열려 버튼이 숨겨진 동안, 탭이 가려진
    // 동안에는 아무것도 하지 않는다. 큰 요소(알림창)용 '테두리 조각' 방식. 굴절은 가장자리 bevel(11px) 안에서만 일어나고 안쪽은 휘지 않는다. 그런데 필터를 요소 전체에
    // 걸면 360×440 같은 큰 면 전체를 매 프레임 소프트웨어로 처리한다. → 안쪽은 가볍게(GPU 가 하는 CSS blur/saturate/brightness), 굴절은 가장자리
    // 띠 8조각(모서리 4 + 변 4)에만 같은 필터·같은 변위 지도 로직으로 건다. 변은 길이 방향으로 값이 같으므로 지도를 16px 만 만들어 늘려 쓴다 → 크기가 바뀌어도 지도를
    // 다시 계산하지 않는다.
    const RING = { O: 6, Dn: CFG.band + 8, Bv: CFG.band, E: 6 };   // Dn 은 Bv+8 (굴절이 끌어오는 거리 여유) // O: 바깥 여유, Dn: 안쪽으로 끌어오는 거리(굴절 최대 ~17px + 블러), Bv: 보이는 띠 두께, E: 길이 방향 여유
    function makeMapWin(x0, y0, ww, hh, w, h, S, rad) {   // 유리 좌표 (x0,y0) 에서 ww×hh 창을 makeMap 과 같은 식으로 계산
      const B = CFG.bevel, E = CFG.edgeSoft, cv = document.createElement('canvas');
      const CW = Math.max(1, Math.round(ww * S)), CH = Math.max(1, Math.round(hh * S));
      cv.width = CW; cv.height = CH;
      const ctx = cv.getContext('2d'), im = ctx.createImageData(CW, CH), d = im.data;
      const hx = w / 2, hy = h / 2, R = Math.min(hx, hy, rad || 1e9), bx = hx - R, by = hy - R;
      for (let y = 0; y < CH; y++) {
        for (let x = 0; x < CW; x++) {
          const px = x0 + (x + 0.5) / S - hx, py = y0 + (y + 0.5) / S - hy;
          const qx = Math.abs(px) - bx, qy = Math.abs(py) - by;
          const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
          const ol = Math.sqrt(ox * ox + oy * oy), depth = R - (ol + Math.min(Math.max(qx, qy), 0));
          let vx = 0, vy = 0;
          if (depth > 0 && depth < Math.max(B, CFG.reflectW)) {
            let nx, ny;
            if (ox > 0 || oy > 0) { const l = ol || 1; nx = ox / l; ny = oy / l; }
            else if (qx > qy) { nx = 1; ny = 0; } else { nx = 0; ny = 1; }
            if (px < 0) nx = -nx;
            if (py < 0) ny = -ny;
            const m = edgeM(depth);   // 굴절(+) / 가장자리 반사(−) 를 한 값으로
            vx = -nx * m; vy = -ny * m;                  // m>0: 안쪽에서 끌어온다, m<0: 바깥에서 끌어온다(반사)
          }
          if (depth > 0) { const iv = interiorPx(px, py, w, h, depth, true); if (iv) { vx = Math.max(-1, Math.min(1, vx + iv[0] / CFG.shift)); vy = Math.max(-1, Math.min(1, vy + iv[1] / CFG.shift)); } }   // 안쪽 굴곡
          const i = (y * CW + x) * 4;
          d[i] = Math.round(127.5 + 127.5 * vx); d[i + 1] = Math.round(127.5 + 127.5 * vy); d[i + 2] = 128; d[i + 3] = 255;
        }
      }
      ctx.putImageData(im, 0, 0);
      return cv.toDataURL('image/png');
    }
    const ringMaps = new Map();
    function getRingMap(id, win, w, h, rad) {
      const S = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
      const R = Math.min(w / 2, h / 2, rad || 1e9);
      const k = id + ':' + R.toFixed(1) + '@' + S.toFixed(2);
      let c = ringMaps.get(k);
      if (c) return c;
      c = { url: makeMapWin(win[0], win[1], win[2], win[3], w, h, S, rad), ok: false };
      ringMaps.set(k, c);
      const im = new Image(); im.onload = () => { c.ok = true; }; im.src = c.url;
      return c;
    }
    const putp = (it, el, prop, v, tag) => { const k = tag + '|' + prop; if (it.c[k] !== v) { it.c[k] = v; sp(el, prop, v); } };
    // 표준편차 0.1 미만의 블러는 화면에 차이가 없는데 필터마다 소프트웨어 패스를 두 번 더 돌린다 → 단계를 뺀다(값을 키우면 자동으로 다시 들어간다)
    const SOFT_ON = CFG.blur >= 0.1, POST_ON = CFG.post >= 0.1;
    const preXml = () => (SOFT_ON ? '<feGaussianBlur in="SourceGraphic" stdDeviation="' + CFG.blur + '" result="soft"/>' : '');
    const postXml = () => (POST_ON ? '<feGaussianBlur in="bent0" stdDeviation="' + CFG.post + '" result="bent"/>' : '') +
      '<feColorMatrix in="' + (POST_ON ? 'bent' : 'bent0') + '" type="saturate" values="' + CFG.sat + '" result="sat"/>';
    const dispXml = () => {   // 굴절 + 색분산: 채널마다 변위량을 달리해 모서리·테두리에 무지갯빛 번짐이 생기게 한다
      const one = (sc, ch) => '<feDisplacementMap in="' + (SOFT_ON ? 'soft' : 'SourceGraphic') + '" in2="map" scale="' + (CFG.shift * 2 * sc) + '" xChannelSelector="R" yChannelSelector="G" result="d' + ch + '"/>';
      if (!CFG.chroma) return one(1, 'G').replace('result="dG"', 'result="bent0"');
      const m = (ch, v) => '<feColorMatrix in="d' + ch + '" type="matrix" values="' + v + '" result="c' + ch + '"/>';
      return one(1 + CFG.chroma, 'R') + one(1, 'G') + one(1 - CFG.chroma, 'B') +
        m('R', '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0') + m('G', '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0') + m('B', '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0') +
        '<feBlend in="cR" in2="cG" mode="screen" result="cRG"/><feBlend in="cRG" in2="cB" mode="screen" result="bent0"/>';
    };
    const filterXml = (id, url, bw, bh) => {
      const k = (v) => '<feFunc' + v + ' type="linear" slope="' + CFG.bright + '"/>';
      return '<filter id="' + id + '" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="0" y="0" width="' + bw + '" height="' + bh + '" color-interpolation-filters="sRGB">' +
        '<feImage href="' + url + '" xlink:href="' + url + '" x="0" y="0" width="' + bw + '" height="' + bh + '" preserveAspectRatio="none" result="map"/>' +
        preXml() +
        dispXml() +
        postXml() +
        '<feComponentTransfer in="sat">' + k('R') + k('G') + k('B') + '</feComponentTransfer></filter>';
    };
    function buildRing(it, w, h) {
      const R = Math.min(w / 2, h / 2, it.maxR || 1e9), { O, Dn, E } = RING, Bv = Math.min(RING.Bv, R), T = O + Dn;   // 띠가 모서리 반지름보다 두꺼우면 변 조각끼리 겹치므로 R 로 제한
      const ok = w >= 2 * R + 24 && h >= 2 * R + 24;
      const CS = R + O + Dn;   // 모서리 상자 한 변
      const spec = !ok ? null : {
        T:  { vis: [R, 0, w - 2 * R, Bv], box: [R - E, -O, w - 2 * R + 2 * E, T], win: [w / 2 - 8, -O, 16, T] },
        B:  { vis: [R, h - Bv, w - 2 * R, Bv], box: [R - E, h - Dn, w - 2 * R + 2 * E, T], win: [w / 2 - 8, h - Dn, 16, T] },
        L:  { vis: [0, R, Bv, h - 2 * R], box: [-O, R - E, T, h - 2 * R + 2 * E], win: [-O, h / 2 - 8, T, 16] },
        Rr: { vis: [w - Bv, R, Bv, h - 2 * R], box: [w - Dn, R - E, T, h - 2 * R + 2 * E], win: [w - Dn, h / 2 - 8, T, 16] },
        TL: { vis: [0, 0, R, R], box: [-O, -O, CS, CS] },
        TR: { vis: [w - R, 0, R, R], box: [w - R - Dn, -O, CS, CS] },
        BL: { vis: [0, h - R, R, R], box: [-O, h - R - Dn, CS, CS] },
        BR: { vis: [w - R, h - R, R, R], box: [w - R - Dn, h - R - Dn, CS, CS] }
      };
      // 바닥(가벼운 CSS 필터) — 전체를 덮는다
      const base = it.base;
      for (const p of [base, ...it.pieces]) { p.ready = false; p.lite = false; }   // 새 필터가 걸리기 전에는 빈 배경 판정에서 뺀다
      putp(it, base.im, 'left', -O + 'px', '0'); putp(it, base.im, 'top', -O + 'px', '0');
      putp(it, base.im, 'width', (w + 2 * O) + 'px', '0'); putp(it, base.im, 'height', (h + 2 * O) + 'px', '0');
      base.bx = -O; base.by = -O; base.bw = w + 2 * O; base.bh = h + 2 * O;   // 굴절이 읽는 범위(빈 배경 판정용)
      it.parts = [base];
      let defs = '';
      const pend = [];
      putp(it, base.im, 'display', spec ? 'none' : 'block', '0');   // 큰 창은 조각이 굴절을 맡고(바닥 숨김), 작은 요소는 바닥 전체에 굴절 필터 + 띠 마스크
      if (!spec) {
        const BW = w + 2 * O, BH = h + 2 * O, bmap = getMap(w, h, BW, BH, it.maxR, true), bfid = 'dcc-lg-f' + (++seq);
        base.fid = bfid; defs += filterXml(bfid, bmap.url, BW, BH); pend.push({ pc: base, fid: bfid, map: bmap });
      }
      for (const pc of it.pieces) {
        const sp_ = spec && spec[pc.id];
        if (!sp_) { putp(it, pc.wrap, 'display', 'none', pc.id); continue; }
        putp(it, pc.wrap, 'display', 'block', pc.id);
        const [vx, vy, vw, vh] = sp_.vis, [bx, by, bw, bh] = sp_.box;
        putp(it, pc.wrap, 'left', vx + 'px', pc.id); putp(it, pc.wrap, 'top', vy + 'px', pc.id);
        putp(it, pc.wrap, 'width', vw + 'px', pc.id); putp(it, pc.wrap, 'height', vh + 'px', pc.id);
        putp(it, pc.im, 'left', (bx - vx) + 'px', pc.id); putp(it, pc.im, 'top', (by - vy) + 'px', pc.id);
        putp(it, pc.im, 'width', bw + 'px', pc.id); putp(it, pc.im, 'height', bh + 'px', pc.id);
        pc.bx = bx; pc.by = by; pc.bw = bw; pc.bh = bh;
        it.parts.push(pc);
        const map = getRingMap(pc.id, sp_.win || [bx, by, bw, bh], w, h, it.maxR);
        const fid = 'dcc-lg-f' + (++seq);
        pc.fid = fid;
        defs += filterXml(fid, map.url, bw, bh);
        pend.push({ pc, fid, map });
      }
      it.fid = 'ring' + seq;
      const token = it.fid;
      it.defs.innerHTML = defs;
      for (const { pc, fid, map } of pend) {
        const apply = () => { if (token !== it.fid) return; sp(pc.im, 'filter', 'url(#' + fid + ')'); pc.ready = true; pc.lite = false; };
        if (map.ok) apply(); else { const im = new Image(); im.onload = apply; im.src = map.url; }
      }
    }
    function ringFrame(it, r, b, D) {
      const g = it.g, el = it.el, w = r.width, h = r.height;
      put(it, g, 'left', -el.clientLeft + 'px'); put(it, g, 'top', -el.clientTop + 'px');
      put(it, g, 'width', w + 'px'); put(it, g, 'height', h + 'px'); put(it, g, 'border-radius', Math.min(it.maxR || 1e9, h / 2) + 'px');
      clipFit(it, el, Math.min(it.maxR || 1e9, h / 2));   // 메뉴(overflow:visible)도 알림창(overflow:hidden)처럼 안쪽 테두리까지만 보이게
      rimFit(it, w, h);
      const key = Math.round(w) + 'x' + Math.round(h);
      if (key !== it.key) { it.key = key; buildRing(it, w, h); }
      const bs = b.width + 'px ' + b.height + 'px';
      for (const p of it.parts) {
        putp(it, p.im, 'background-position', (b.left - r.left - p.bx) + 'px ' + (b.top - (r.top + D) - p.by) + 'px', p.id);
        putp(it, p.im, 'background-size', bs, p.id);
      }
    }

    const mapCache = new Map();   // 'w×h:W×H' → { url, ok }
    function getMap(w, h, W, H, rad, ring) {
      const S = Math.min(3, Math.max(1, window.devicePixelRatio || 1));   // 화면 배율만큼 촘촘한 지도(3배 상한)
      const k = w.toFixed(1) + 'x' + h.toFixed(1) + ':' + W + 'x' + H + '@' + S.toFixed(2) + (rad ? 'r' + rad : '') + (ring ? 'g' : '');
      let c = mapCache.get(k);
      if (c) return c;
      c = { url: makeMap(w, h, W, H, S, rad, ring), ok: false };
      mapCache.set(k, c);
      if (mapCache.size > 8) mapCache.delete(mapCache.keys().next().value);
      const im = new Image(); im.onload = () => { c.ok = true; }; im.src = c.url;
      return c;
    }
    const RIM = 400;   // 윤곽선 그라디언트를 그리는 기준 정사각형 한 변(px) — CSS .dcc-glass-rimg 와 같아야 한다
    function rimFit() {}   // 덧칠하던 림·반사빛(sheen)을 모두 걷어 냈다 — 호출부만 남겨 둔 빈 함수. 유리의 입체감은 굴절(변위 지도: 가장자리 곡면 + 안쪽 굴곡 + 바깥 반사)만으로 낸다
    // 알림창은 overflow:hidden 이라 유리가 '안쪽 테두리(padding box)'까지만 보이고, 테두리 1px 자리는 비어 있다(바깥 윤곽선·가장자리 하이라이트도 그 1px 에 있어 잘린다).
    // 나머지(플로팅 바·글작성·ON/OFF·메뉴)는 overflow:visible 이라 유리가 테두리 자리까지 덮어 가장자리가 1px 더 선명하게 보였다 → 알림창이 잘리는 모양 그대로 잘라 맞춘다.
    // (안쪽 곡률 = 바깥 곡률 − 테두리 두께, 브라우저가 overflow 로 자르는 것과 같은 식)
    function clipFit(it, el, rad) {
      const ct = el.clientTop, cl = el.clientLeft, cb = Math.max(ct, cl);
      put(it, it.g, 'clip-path', cb > 0 ? 'inset(' + ct + 'px ' + cl + 'px round ' + Math.max(0, rad - cb) + 'px)' : 'none');
    }
    const put = (it, el, prop, v) => {   // 값이 바뀐 속성만 쓴다
      const k = prop + (el === it.img ? '#' : '');
      if (it.c[k] !== v) { it.c[k] = v; sp(el, prop, v); }
    };

    function build(it, w, h, W, H) {
      const id = 'dcc-lg-f' + (++seq);
      it.fid = id;
      const map = getMap(w, h, W, H, it.maxR), url = map.url;
      put(it, it.img, 'width', W + 'px'); put(it, it.img, 'height', H + 'px');
      const apply = () => {
        if (id !== it.fid || !it.defs) return;
        const k = (v) => '<feFunc' + v + ' type="linear" slope="' + CFG.bright + '"/>';
        it.defs.innerHTML = '<filter id="' + id + '" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="0" y="0" width="' + W + '" height="' + H + '" color-interpolation-filters="sRGB">' +
          '<feImage href="' + url + '" xlink:href="' + url + '" x="0" y="0" width="' + W + '" height="' + H + '" preserveAspectRatio="none" result="map"/>' +
          preXml() +
          dispXml() +
          postXml() +
          '<feComponentTransfer in="sat">' + k('R') + k('G') + k('B') + '</feComponentTransfer></filter>';
        it.fok = id;
        sp(it.img, 'filter', liteOn ? LITE : 'url(#' + id + ')');
        it.lite = liteOn;
      };
      if (map.ok) apply();   // 이미 디코딩된 지도면 바로 건다
      else { const im = new Image(); im.onload = apply; im.src = url; }   // 아니면 디코딩된 뒤에 건다(안 그러면 첫 프레임에 필터가 비어 보일 수 있다)
    }

    const rootEl = document.documentElement;
    const paused = () => document.hidden || rootEl.classList.contains('dc-pv-hidden');
    let frameRaf = 0;
    const schedule = () => { if (!frameRaf) frameRaf = requestAnimationFrame(frame); };
    const kick = (it) => { if (it) it.idle = 0; schedule(); };
    const kickAll = () => { for (const it of items) it.idle = 0; schedule(); };

    function frame() {
      frameRaf = 0;
      if (!document.body || !items.length || paused()) return;
      // 읽기: 프레임당 한 번(본문·눈금), 요소마다 한 번(자기 사각형)
      const b = document.body.getBoundingClientRect();
      // 주소창이 접히거나 펴지는 동안 모바일 브라우저는 position:fixed 요소를 합성기(compositor)에서 보이는 영역 안으로 밀어 올린다.
      // 이 이동은 getBoundingClientRect 에 안 잡히므로(바는 움직이는데 본문 좌표는 그대로), 보이는 영역 아래 끝(visualViewport)과
      // 레이아웃 뷰포트 아래 끝(프로브)의 차이만큼 바의 위치를 보정한다. 확대(핀치) 중에는 보정하지 않는다.
      let D = 0;
      const vv = window.visualViewport;
      if (vv && probe && Math.abs(vv.scale - 1) < 0.02) {
        D = (vv.offsetTop + vv.height) - probe.getBoundingClientRect().bottom;
        if (!(Math.abs(D) >= 0.5 && Math.abs(D) < 300)) D = 0;
      }
      // 미리보기를 닫을 때 버튼은 scale 0 에서 커지며 나타난다. 유리는 버튼의 자식이라 버튼과 함께 커지고 줄어드니, 크기·위치는 애니메이션이 아닌 '제자리' 사각형으로 계산해야
      // 한다.
      let animating = false;
      for (const it of items) {
        let r = it.el.isConnected ? it.el.getBoundingClientRect() : null;
        if (r && it.el._dcPv) { if (it.rs) r = it.rs; animating = true; }
        else if (r && r.width >= 2 && r.height >= 2) it.rs = r;
        it.r = r; it.D = D;   // D 는 빈 배경 판정에도 쓴다
      }
      // 쓰기
      let again = false;
      for (const it of items) {
        const r = it.r; if (!r) continue;
        const g = it.g, img = it.img, el = it.el;
        if (r.width < 2 || r.height < 2) { if (g.style.display !== 'none') g.style.display = 'none'; it.sig = ''; continue; }   // 숨겨졌다 같은 크기로 다시 열릴 때 유리가 안 돌아오던 문제(알림창은 여닫는다)
        // 값이 하나도 안 바뀌었으면 쓰지 않는다. 움직이는 동안은 매 프레임 따라가고, 12프레임 연속 그대로면 쉰다(주소창 애니메이션 중 끊기지 않게)
        const sig = r.left + ',' + r.top + ',' + r.width + ',' + r.height + ',' + b.left + ',' + b.top + ',' + b.width + ',' + b.height + ',' + D;
        if (sig === it.sig) { if (it.idle++ < 12) again = true; continue; }
        it.sig = sig; it.idle = 0; again = true;
        if (g.style.display === 'none') g.style.display = '';
        if (it.ring) { ringFrame(it, r, b, D); continue; }
        const M = CFG.margin, W = Math.ceil(r.width + 2 * M), H = Math.ceil(r.height + 2 * M);
        const key = W + 'x' + H + ':' + Math.round(r.height);
        if (key !== it.key) { it.key = key; build(it, r.width, r.height, W, H); }
        const ox = (r.width - W) / 2, oy = (r.height - H) / 2;
        put(it, g, 'left', -el.clientLeft + 'px'); put(it, g, 'top', -el.clientTop + 'px');   // 테두리 바깥 모서리에 딱 맞춘다
        put(it, g, 'width', r.width + 'px'); put(it, g, 'height', r.height + 'px'); put(it, g, 'border-radius', Math.min(it.maxR || 1e9, r.height / 2) + 'px');
        clipFit(it, el, Math.min(it.maxR || 1e9, r.height / 2));   // 알림창과 같은 영역(안쪽 테두리까지)만 보이게
        rimFit(it, r.width, r.height);
        put(it, img, 'left', ox + 'px'); put(it, img, 'top', oy + 'px');
        put(it, img, 'background-position', (b.left - r.left - ox) + 'px ' + (b.top - (r.top + D) - oy) + 'px');
        put(it, img, 'background-size', b.width + 'px ' + b.height + 'px');
      }
      if (again || animating) schedule();   // 버튼 등장·퇴장 애니메이션이 끝날 때까지 프레임을 이어 가, 끝난 직후 실제 크기로 한 번 더 맞춘다
    }

    function start() {   // 모든 요소가 함께 쓰는 감시자는 처음 한 번만 만든다
      if (started) return;
      started = true;
      probe = document.createElement('div');   // 레이아웃 뷰포트 아래 끝을 재는 눈금
      probe.setAttribute('aria-hidden', 'true');
      probe.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:0;visibility:hidden;pointer-events:none';
      document.documentElement.appendChild(probe);
      window.addEventListener('scroll', kickAll, { passive: true, capture: true });
      if (GAP_SCROLL) window.addEventListener('scroll', () => gap(GAP_SCROLL_MS, true), { passive: true, capture: true });   // 스크롤 중에도 '튀는 것' 판정
      window.addEventListener('resize', kickAll);
      window.visualViewport?.addEventListener('scroll', kickAll);
      window.visualViewport?.addEventListener('resize', kickAll);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) kickAll(); });
      if (typeof ResizeObserver === 'function') new ResizeObserver(kickAll).observe(document.body);
      setInterval(() => { if (!paused() && !liteOn) schedule(); }, 1000);   // 300→1000ms: 이벤트(스크롤·리사이즈·visualViewport)는 그대로 즉시 반응하므로 보조 확인만 줄인다
      // // 스와이프 중엔 쉰다 // 이벤트가 안 오는 변화(주소창 접힘 등)를 가끔 확인한다(값이 그대로면 읽기만 하고 끝)
    }

    function attach(el, opts) {
      if (!el || el._dccLg || !document.body) return;
      const body = document.body;
      const srcId = body.id || (body.id = 'dcc-lg-src');
      start();
      const g = document.createElement('div');
      g.className = 'dcc-glass'; g.setAttribute('data-dcar', ''); g.setAttribute('aria-hidden', 'true');
      const img = document.createElement('div'); img.className = 'dcc-glass-img';
      const tint = document.createElement('div'); tint.className = 'dcc-glass-tint';
      const rim = document.createElement('div'); rim.className = 'dcc-glass-rim';   // 윤곽선: 크기와 상관없이 같은 모양
      const rimg = document.createElement('div'); rimg.className = 'dcc-glass-rimg'; rim.appendChild(rimg); tint.appendChild(rim);
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
      svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
      const defs = document.createElementNS(NS, 'defs'); svg.appendChild(defs);
      const repl = '-moz-element(#' + (window.CSS && CSS.escape ? CSS.escape(srcId) : srcId) + ')';
      const ringIt = !!(opts && opts.ring);
      let base = null; const pieces = [];
      if (ringIt) {   // 바닥(가벼운 필터) + 테두리 8조각(굴절 필터)
        img.className = 'dcc-glass-img';
        img.style.display = 'none';   // 안쪽은 배경 복제·필터 연산 없음(테두리 8조각만 굴절). 안쪽 빛은 가벼운 CSS 그라데이션(tint)
        base = { id: '0', im: img, bx: 0, by: 0 };
        // 작은 요소(바·버튼)는 테두리 조각을 못 붙이므로, 전체 굴절 이미지를 '가장자리 띠(Bv)'로만 보이게 마스크한다 → 굴절 띠 바깥(안쪽)만 투명
        const band = document.createElement('div'); band.className = 'dcc-glass-band';
        const bm = 'linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)';
        band.style.cssText = 'position:absolute;left:0;top:0;right:0;bottom:0;box-sizing:border-box;border-radius:inherit;overflow:hidden;pointer-events:none;padding:' + RING.Bv + 'px;' +
          '-webkit-mask:linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:' + bm + ';';
        band.appendChild(img); g.appendChild(band);
        for (const id of ['T', 'B', 'L', 'Rr', 'TL', 'TR', 'BL', 'BR']) {
          const wrap = document.createElement('div');
          wrap.style.cssText = 'position:absolute;overflow:hidden;margin:0;padding:0;border:0;pointer-events:none;display:none';
          const im = document.createElement('div'); im.className = 'dcc-glass-img';
          sp(im, 'background-image', repl);
          wrap.appendChild(im); g.appendChild(wrap);
          pieces.push({ id, wrap, im, bx: 0, by: 0 });
        }
        g.appendChild(tint); g.appendChild(svg);
      } else { g.appendChild(img); g.appendChild(tint); g.appendChild(svg); }   // 아이콘도 창처럼 안쪽 흰 그라데이션 없음
      sp(img, 'background-image', repl);   // ring 의 바닥 이미지도(작은 요소의 굴절 띠에) 배경 복제를 쓴다
      el.setAttribute('data-dcc-lgt', '');   // CSS 가 이 표시가 붙은 요소의 자체 배경·블러·테두리를 걷어 낸다
      { const light = document.createElement('div'); light.className = 'dcc-glass-light'; g.insertBefore(light, g.firstChild); }   // 안쪽 투과광(맨 아래층: 테두리 굴절 조각이 그 위에 그려진다)
      el.appendChild(g);   // 요소의 자식: 요소가 움직여도 유리가 같이 움직인다
      el._dccLg = true; el._dccGlass = g;   // 자식을 통째로 다시 그리는 창(메뉴)이 유리 조각을 지키도록 기억해 둔다
      const it = { el, g, img, rimg, defs, sig: '', idle: 0, key: '', fid: '', r: null, c: {}, maxR: opts && opts.maxR, ring: ringIt, parts: [], base, pieces };
      items.push(it);
      document.documentElement.classList.add('dcc-lg');
      if (typeof ResizeObserver === 'function') new ResizeObserver(() => kick(it)).observe(el);
      kick(it);
    }

    // 요소를 <html> 직속으로 옮겨(body 안에 있으면 요소의 글자가 배경 복제에 또 비친다) 유리를 붙인다.
    function mount(el, opts) {
      if (usable && document.body) {
        try { document.documentElement.appendChild(el); attach(el, opts); return; } catch (e) {}
      }
      document.body.appendChild(el);
    }

    // 네이티브(scroll-snap) 스크롤은 합성기가 메인 스레드와 따로 움직이고, 본문(body)은 가만히 있어서 유리의 background-position 이 그대로다 → 유리가
    // 다시 그려지지 않아 멈춘 것처럼 보인다. 일반 스크롤에서 유리가 살아 있던 이유는 body 가 움직여 background-position 이 매 프레임 바뀌기 때문이다 → 같은
    // 속성을 눈에 안 띄는 만큼(0.1px) 번갈아 써서 -moz-element 를 매 프레임 다시 그리게 한다. 실제로 보이는 유리 이미지(일반: img, ring: 보이는 조각)에만
    // 쓰고, 값은 캐시(it.c)의 기준값 ± 0.1px 이라 frame() 이 쓰는 값과 어긋나지 않는다. 스크롤이 끝나면 기준값으로 되돌린다.
    const PULSE_EPS = 0.1;
    const BPOS = /^\s*([-+]?[\d.]+(?:e[-+]?\d+)?)px\s+([-+]?[\d.]+(?:e[-+]?\d+)?)px\s*$/i;
    const nudge = (el, base, on) => {
      if (!el || !base) return;
      const m = BPOS.exec(base);
      if (!m) return;
      sp(el, 'background-position', on ? ((+m[1] + PULSE_EPS) + 'px ' + m[2] + 'px') : base);
    };
    let pulseFlip = false;
    function pulse(rest) {   // rest=true: 흔들기를 멈추고 기준값으로 되돌린다
      if (!items.length || paused()) return;
      pulseFlip = rest ? false : !pulseFlip;
      for (const it of items) {
        if (!it.g || it.g.style.display === 'none') continue;
        if (it.ring) {
          for (const p of it.parts || []) {
            if (!p.im || it.c[p.id + '|display'] === 'none') continue;   // 숨겨진 바닥/조각은 건너뛴다
            nudge(p.im, it.c[p.id + '|background-position'], pulseFlip);
          }
        } else nudge(it.img, it.c['background-position#'], pulseFlip);
      }
    }
    return { kick: kickAll, hold, pulse, mount, attach: (el, opts) => { if (usable) { try { attach(el, opts); } catch (e) {} } } };
  })();
  DCC_BRIDGE.glass = (el, opts) => LG.attach(el, opts);   // 옵션(maxR 등) 전달
  DCC_BRIDGE.glassMount = (el, opts) => LG.mount(el, opts);   // 알림 목록창도 플로팅 바와 같은 유리로
  DCC_BRIDGE.glassPulse = (rest) => LG.pulse(rest);
  DCC_BRIDGE.glassHold = (ms) => LG.hold(ms);   // 스와이프 동안 유리를 가볍게
  DCC_BRIDGE.glassKick = () => LG.kick();   // ON/OFF 모듈이 같은 유리를 붙일 수 있게 연결
  {   // 내용이 있는 곳 = 목록 카드(확장된 것 포함)·페이지 번호 줄·제목 줄. 이 밖은 빈 배경으로 본다. 요소 목록은 0.25초마다만 다시 찾는다
    let els = [], at = 0;
    const refreshEls = () => {
      const now = performance.now();
      if (now - at > 250 || els.some((e) => !e.isConnected)) {
        at = now;
        const box = findBox();
        els = box ? [box, ...extraBoxes(box), ...findPagings(document), ...findSwipeTitleTargets()] : [];
      }
    };
    DCC_BRIDGE.glassContent = () => {
      refreshEls();
      const out = [];
      for (const el of els) { const r = el.getBoundingClientRect(); if (r.width >= 2 && r.height >= 2) out.push(r); }
      return out.length ? out : null;   // 목록을 못 찾으면 null → 모든 조각이 평소처럼 굴절
    };

    // 목록 안에서 '배경보다 튀는 것'의 사각형을 찾는다. 야간모드(어두운 배경)는 배경보다 밝은 것, 주간모드는 배경보다 어두운 것.
    // · 글자: 글자색이 배경과 TH 이상 다르고 그 방향이면 글줄 사각형(Range)만 · 배경색(반투명은 배경에 섞어 계산): 같은 방향이고 TH 이상이면 그 요소
    // · 이미지·영상·아이콘·배경 이미지: 밝기를 알 수 없어 튀는 것으로 본다(보수적)
    // 결과는 컨테이너 기준 좌표로 0.25초 동안 캐시한다(목록은 통째로 움직이므로 컨테이너 사각형만 매 프레임 읽으면 된다). 유리 근처 줄(zones ± NEAR)만 훑는다. 목록 안이 바뀌면(MutationObserver) 곧바로 다시 훑는다.
    const ROOT = document.documentElement;
    const MEDIA = { img: 1, video: 1, canvas: 1, svg: 1, picture: 1, iframe: 1, object: 1, embed: 1 }, FORM = { input: 1, select: 1, textarea: 1 };
    const TH = 0.08, REFRESH = 250, NEAR = 120;
    let bg = null, bgTh = null, bGroups = [], bAt = 0, bTh = null, bWide = false, bTop = 0, dirty = false, mo = null;
    const parse = (c) => { const m = c && c.match(/[\d.]+/g); if (!m || m.length < 3) return null; return { l: (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255, a: m.length > 3 ? +m[3] : 1 }; };
    const bgInfo = () => {
      const th = ROOT.getAttribute('data-dcc-theme');
      if (bg && bgTh === th) return bg;
      bgTh = th;
      const dark = th !== 'light', p = parse(getComputedStyle(document.body).backgroundColor);
      return (bg = { dark, l: p && p.a > 0.5 ? p.l : (dark ? 0.06 : 0.92) });
    };
    const pop = (p, op) => {   // 이 색이 페이지 배경보다 (야간=밝게, 주간=어둡게) TH 이상 튀는가
      if (!p) return false;
      const a = p.a * op; if (a < 0.05) return false;
      const eff = a * p.l + (1 - a) * bg.l;
      return (bg.dark ? eff - bg.l : bg.l - eff) > TH;
    };
    const scanRoot = (root, zones, NEAR) => {
      const c0 = root.getBoundingClientRect(), offs = [];
      const units = root.matches(LIST_SEL) ? Array.from(root.children) : [root];
      const near = (r) => { for (const z of zones) if (r.bottom > z[0] - NEAR && r.top < z[1] + NEAR) return true; return false; };
      const add = (r) => { if (r.width >= 1 && r.height >= 1) offs.push([r.left - c0.left, r.top - c0.top, r.width, r.height]); };
      for (const u of units) {
        if (units.length > 1 && !near(u.getBoundingClientRect())) continue;   // 유리에서 먼 줄은 건너뛴다
        for (const el of [u, ...u.querySelectorAll('*')]) {
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) continue;
          if (MEDIA[el.localName]) { add(r); continue; }
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const op = +cs.opacity; if (!(op > 0.05)) continue;
          if (cs.backgroundImage !== 'none') { add(r); continue; }
          if (pop(parse(cs.backgroundColor), op)) { add(r); continue; }
          if (!pop(parse(cs.color), op)) continue;
          if (FORM[el.localName]) { add(r); continue; }
          for (const n of el.childNodes) {
            if (n.nodeType !== 3 || !n.nodeValue.trim()) continue;
            const rg = document.createRange(); rg.selectNodeContents(n);
            for (const q of rg.getClientRects()) add(q);
          }
        }
      }
      return { el: root, offs };
    };
    DCC_BRIDGE.glassBright = (zones, wide) => {   // wide: 스크롤 중 — 화면 한 장만큼 더 넓게 훑어 두고, 많이 움직이면 다시 훑는다
      try {
        if (!els.length || !zones || !zones.length) return null;
        const now = performance.now(), b = bgInfo();
        if (!mo && typeof MutationObserver === 'function') mo = new MutationObserver(() => { dirty = true; });
        const th = ROOT.getAttribute('data-dcc-theme');
        const near = NEAR + (wide ? window.innerHeight : 0), top0 = els[0].getBoundingClientRect().top;
        if (now - bAt > (wide ? 500 : REFRESH) || (dirty && now - bAt > 60) || bTh !== th || (wide && !bWide) || Math.abs(top0 - bTop) > near * 0.5 ||
            bGroups.length !== els.length || bGroups.some((g, i) => g.el !== els[i])) {
          bAt = now; bTh = th; bWide = !!wide; bTop = top0; dirty = false;
          bGroups = els.map((el) => scanRoot(el, zones, near));
          if (mo) for (const el of els) mo.observe(el, { childList: true, subtree: true, characterData: true });
        }
        const out = [];
        for (const g of bGroups) {
          if (!g.el.isConnected) return null;
          const r = g.el.getBoundingClientRect();
          for (const o of g.offs) out.push({ left: r.left + o[0], top: r.top + o[1], right: r.left + o[0] + o[2], bottom: r.top + o[1] + o[3] });
        }
        return out;   // 빈 배열이면 유리 뒤에 튀는 것이 하나도 없다 → 전부 가벼운 필터
      } catch (e) { return null; }
    };
  }

  // 하단 바가 놓일 구간: ON/OFF 버튼의 오른쪽 끝 ~ 글쓰기 버튼의 왼쪽 끝 (글자가 ON↔OFF 로 바뀌거나 화면이 돌아가면 다시 잰다)
  let navSpanWatching = false;
  function syncNavSpan() {
    try {
      const vw = root.clientWidth || window.innerWidth;
      const panel = document.querySelector('[data-dcar="1"]');
      const fab = document.getElementById('dcc-write-fab');
      const pr = panel ? panel.getBoundingClientRect() : null;
      const fr = fab ? fab.getBoundingClientRect() : null;
      const l = pr && pr.width > 0 ? Math.round(pr.right) : 12;
      const r = fr && fr.width > 0 ? Math.round(vw - fr.left) : 12;
      if (root.style.getPropertyValue('--dcc-nav-l') !== l + 'px') root.style.setProperty('--dcc-nav-l', l + 'px');
      if (root.style.getPropertyValue('--dcc-nav-r') !== r + 'px') root.style.setProperty('--dcc-nav-r', r + 'px');
    } catch (_) {}
  }
  function watchNavSpan() {
    if (navSpanWatching) return;
    navSpanWatching = true;
    let raf = 0;
    const kick = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; syncNavSpan(); }); };
    const seen = new WeakSet();
    const hook = () => {
      for (const el of [document.querySelector('[data-dcar="1"]'), document.getElementById('dcc-write-fab')]) {
        if (el && !seen.has(el)) { seen.add(el); if (typeof ResizeObserver === 'function') new ResizeObserver(kick).observe(el); }
      }
      kick();
    };
    window.addEventListener('resize', kick, { passive: true });
    window.addEventListener('orientationchange', kick, { passive: true });
    // 두 버튼은 다른 모듈이 조금 늦게 만들므로 잠시 동안 찾아서 지켜본다
    let tries = 0;
    const t = setInterval(() => { hook(); if (++tries > 30) clearInterval(t); }, 500);
    hook();
  }

  function buildBar() {
    const bar = document.createElement('nav');
    bar.id = 'dcc-floating-nav';
    bar.setAttribute('data-dcar', '');
    bar.setAttribute('data-dcar-menu', '');
    bar.setAttribute('aria-label', '갤러리 빠른 메뉴');

    bar.appendChild(makeDroplet());

    for (const label of TAB_ITEMS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dcc-nav-btn';
      btn.dataset.navLabel = label;
      btn.textContent = label;
      btn.addEventListener('pointerdown', () => { previewing = true; moveDropletTo(bar, btn, true); warmTab(label, boundControls[label]); });
      btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); switchToTab(label, boundControls[label]); });
      bar.appendChild(btn);
    }

    const alarmBtn = document.createElement('button');
    alarmBtn.type = 'button';
    alarmBtn.className = 'dcc-nav-btn dcc-nav-alarm-btn';
    alarmBtn.setAttribute('aria-label', '알림');
    alarmBtn.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg><span class="dcc-alarm-dot" aria-hidden="true"></span>';
    alarmBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); toggleAlarmPopover(); });
    bar.appendChild(alarmBtn);
    watchNavSpan();
    return bar;
  }

  function attachThirty(bar) {
    if (!boundThirty) return;
    let sel = bar.querySelector('select.dcc-nav-select');
    if (!sel) {
      const wrap = document.createElement('span');
      wrap.className = 'dcc-nav-select-wrap';
      sel = document.createElement('select');
      sel.className = 'dcc-nav-select';
      sel.setAttribute('aria-label', '게시물 수 선택');
      for (const opt of boundThirty.options) {
        const clone = document.createElement('option');
        clone.value = opt.value;
        clone.textContent = opt.textContent.trim();
        sel.appendChild(clone);
      }
      sel.addEventListener('change', () => {
        if (!boundThirty) return;
        boundThirty.value = sel.value;
        boundThirty.dispatchEvent(new Event('input', { bubbles: true }));
        boundThirty.dispatchEvent(new Event('change', { bubbles: true }));
        boundThirty.onchange?.(new Event('change'));
      });
      wrap.appendChild(sel);
      bar.appendChild(wrap);
    }
    if (sel.value !== boundThirty.value) sel.value = boundThirty.value;
  }

  function resolveWriteUrl() {
    for (const el of document.querySelectorAll('[data-dcc-write-hide] a[href], a[href*="write"]')) {
      if (isFloatingUi(el)) continue;
      const href = el.getAttribute('href')?.trim() || '';
      if (href && !href.startsWith('javascript:') && /write/i.test(href)) {
        try { return new URL(href, location.href).toString(); } catch (_) {}
      }
    }
    const parts = path.split('/').filter(Boolean);
    if (parts.length >= 2 && ['board', 'mgallery', 'mini', 'person'].includes(parts[0]) && parts[1] !== 'board') {
      return `${location.origin}/${parts[0]}/${parts[1]}/write`;
    }
    const id = new URLSearchParams(location.search).get('id');
    if (id) {
      const u = new URL(`${location.origin}/board/write`, location.href);
      u.searchParams.set('id', id);
      return u.toString();
    }
    return '';
  }

  // 페이지를 확장한 상태에서는 글작성 버튼이 맨 위로 올리기 버튼이 된다.
  // 단, 지금 1페이지를 보고 있으면(확장된 2페이지 시작이 화면 절반보다 아래에 있으면) 글작성 버튼 그대로.
  // 확장된 목록은 DOM 이 바뀔 때만 다시 찾고(refreshWriteFabExtras), 스크롤 중에는 그 요소의 위치만 읽는다(확장 전엔 아무 일도 안 한다).
  function refreshWriteFabExtras() {
    const box = findBox();
    fabExtra = box ? (extraBoxes(box).find((el) => box.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) || null) : null;
    syncWriteFab();
  }

  function isWriteFabTop() {
    if (!fabExtra || !fabExtra.isConnected || fabExtra.hasAttribute('data-dcc-collapsed')) return false;
    return fabExtra.getBoundingClientRect().top < window.innerHeight * 0.5;
  }

  function syncWriteFab() {
    const fab = document.getElementById('dcc-write-fab');
    if (!fab) return;
    const top = isWriteFabTop();
    if (fab.hasAttribute('data-dcc-top') === top) return;
    if (top) fab.setAttribute('data-dcc-top', '1'); else fab.removeAttribute('data-dcc-top');
    fab.setAttribute('aria-label', top ? '맨 위로' : '글작성');
  }

  (function watchWriteFabScroll() {
    let raf = 0;
    window.addEventListener('scroll', () => {
      if (!fabExtra || raf) return;   // 확장하지 않았으면 비용 없음
      raf = requestAnimationFrame(() => { raf = 0; syncWriteFab(); });
    }, { passive: true });
  })();

  function ensureWriteFab() {
    if (!document.body || document.getElementById('dcc-write-fab')) return;
    const fab = document.createElement('button');
    fab.type = 'button';
    fab.id = 'dcc-write-fab';
    fab.setAttribute('data-dcar', '');
    fab.setAttribute('data-dcar-menu', '');
    fab.setAttribute('aria-label', '글작성');
    fab.innerHTML = '<svg class="dcc-fab-pen" viewBox="0 0 24 24" width="18" height="18" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"></path></svg>' +
      '<svg class="dcc-fab-up" viewBox="0 0 24 24" width="18" height="18" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"></path><path d="M5 12l7-7 7 7"></path></svg>';   // 확장 상태에서는 두 번째(맨 위로) 아이콘을 보인다
    fab.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      refreshWriteFabExtras();
      if (isWriteFabTop()) {   // 페이지를 확장한 상태(2페이지 이후를 보는 중): 글작성 대신 맨 위로
        try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) { window.scrollTo(0, 0); }
        return;
      }
      const orig = document.querySelector('[data-dcc-write-hide] a[href],[data-dcc-write-hide] button,button[data-dcc-write-hide],a[data-dcc-write-hide]');
      if (orig?.click) { orig.click(); return; }
      const targetUrl = resolveWriteUrl();
      if (targetUrl) location.assign(targetUrl);
    });
    LG.mount(fab, { ring: true });   // 안쪽 완전 투명(창과 동일) // 플로팅 바처럼 <html> 직속에 두고 리퀴드글래스를 붙인다
  }

  function ensureNav() {
    if (!document.body) return;
    if (findTries < 12 && (TAB_ITEMS.some((l) => !boundControls[l]?.isConnected) || !boundThirty?.isConnected)) {
      findTries++;
      for (const label of TAB_ITEMS) {
        if (!boundControls[label]?.isConnected) {
          const found = findNavControl(label);
          if (found) boundControls[label] = found;
        }
      }
      if (!boundThirty?.isConnected) boundThirty = findThirtySelect() || boundThirty;
    }

    syncNoticeAttr();
    let bar = document.getElementById('dcc-floating-nav');
    let created = false;
    if (!bar) {
      if (!TAB_ITEMS.some((l) => boundControls[l]) && !boundThirty) return;
      bar = buildBar();
      LG.mount(bar, { ring: true });   // 안쪽 완전 투명(창과 동일)
      root.classList.add('dcc-floating-active');
      created = true;
    }

    attachThirty(bar);
    ensureWriteFab();
    refreshWriteFabExtras();
    ensureAlarmPopover();
    syncAlarmIndicator();

    if (created) {
      setActive(getActiveNavLabel(boundControls));
      schedulePrefetch();
    } else if (!previewing && Date.now() - lastSwitchAt > 600) {
      const currentLabel = shownLabel || getActiveNavLabel(boundControls);
      const activeBtn = bar.querySelector(`.dcc-nav-btn[data-nav-label="${currentLabel}"]`);
      if (activeBtn && !activeBtn.hasAttribute('data-active')) setActive(currentLabel);
    }
  }

  // 글쓰기 버튼 탐색: 이미 검사한 요소는 건너뛰고(새 요소/속성 변경 요소만 재검사),
  // 레이아웃 읽기를 모두 끝낸 뒤 한 번에 쓰기
  let writeChecked = new WeakSet();
  const WRITE_SEL_LIST = '.btn-write,.btn_write,.btn_write_post,.btn-write-wrap,.btn_write_wrap,.write_btn,.write-btn,.gall_write,.btn_gall_write,[class*="write-float"],[class*="write_float"],[class*="write_btn"],[class*="write-btn"],[id*="write-float"],[id*="write_float"]';

  function hideWriteButton() {
    if (!document.body) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    const targets = [];

    for (const el of document.querySelectorAll(WRITE_SEL_LIST)) {
      if (!isFloatingUi(el) && !el.hasAttribute('data-dcc-write-hide')) targets.push(el);
    }

    for (const el of document.querySelectorAll('a,button,[role="button"],div,span')) {
      if (writeChecked.has(el) || el.hasAttribute('data-dcc-write-hide')) continue;
      writeChecked.add(el);
      if (isFloatingUi(el)) continue;

      const r = el.getBoundingClientRect();
      const rightBottom = r.width > 0 && r.height > 0 && r.width <= 140 && r.height <= 140 && r.right >= vw * 0.65 && r.bottom >= vh * 0.65 && r.top >= vh * 0.45;
      if (!rightBottom) continue;

      const txt = normText(el.textContent);
      const hasIcon = !!el.querySelector('svg,i,img,[class*="write"],[class*="pen"],[class*="edit"]');
      const href = (el.getAttribute('href') || '').toLowerCase();
      const clsId = `${el.className || ''} ${el.id || ''}`.toLowerCase();
      const matches = /^(글쓰기|글작성|글쓰기작성)$/.test(txt) || /write/.test(href) || /write|pen|edit/.test(clsId);
      const cs = getComputedStyle(el);
      const floating = cs.position === 'fixed' || cs.position === 'sticky';

      if (matches || (floating && hasIcon)) {
        targets.push(walkUp(el, (p) => {
          const pr = p.getBoundingClientRect(), pcs = getComputedStyle(p);
          return !(pr.width <= 160 && pr.height <= 160 && pr.right >= vw * 0.6 && pr.bottom >= vh * 0.6 && (pcs.position === 'fixed' || pcs.position === 'sticky' || pr.width === r.width));
        }));
      }
    }

    for (const t of targets) t.setAttribute('data-dcc-write-hide', '');
  }

  // ── 색 통일 & DOM 감시 ──
  const SKIP_TAG = /^(SCRIPT|STYLE|LINK|META|NOSCRIPT|IMG|BR|IFRAME|HEAD|TITLE|HTML|BODY)$/;
  const SIDES = [
    ['borderTopWidth', 'borderTopStyle', 'borderTopColor', 't'],
    ['borderRightWidth', 'borderRightStyle', 'borderRightColor', 'r'],
    ['borderBottomWidth', 'borderBottomStyle', 'borderBottomColor', 'b'],
    ['borderLeftWidth', 'borderLeftStyle', 'borderLeftColor', 'l']
  ];
  const parentBg = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) if (orig.get(p)) return orig.get(p);
    return null;
  };

  // deep: 하위 전체 재도색 / shallow: 해당 요소만 재도색(속성 변경용)
  function paint(deep, shallow = []) {
    if (!REPAINT || !document.body) return;
    const dark = root.getAttribute('data-dcc-theme') === 'dark';
    const vw = root.clientWidth || window.innerWidth;
    const box = findBox();
    const set = new Set();

    for (const n of deep) {
      if (!n?.isConnected) continue;
      set.add(n);
      for (const d of n.querySelectorAll('*')) set.add(d);
    }
    for (const n of shallow) if (n?.isConnected) set.add(n);

    // 요소가 많을 때(전체·큰 덩어리 도색)는 플로팅 UI 뿌리를 한 번만 찾아 두고 contains 로 거른다. 요소마다 closest(긴 선택자 목록)를 부르던 것보다 훨씬 싸다.
    const skipRoots = set.size > 64 ? Array.from(document.querySelectorAll(FLOAT_SEL)) : null;
    if (skipRoots) skipRoots.push(...document.querySelectorAll(LIST_SEL));   // 확장으로 붙은 목록도 원문 그대로
    const inSkipRoot = (el) => { for (const r of skipRoots) if (r.contains(el)) return true; return false; };
    // 스와이프 옆 칸(#dcc-snap > .dcc-ph)의 카드는 글목록과 같은 --card 색을 직접 쓴다. 이 도색이 그 카드를 '밝기·채도 낮은 박스'로 읽어 --box 색(다른 색)으로 덧칠하고 있었다 → 도색에서 뺀다.
    const phs = Array.from(document.querySelectorAll('#dcc-snap > .dcc-ph'));
    const inPh = (el) => { for (const r of phs) if (r.contains(el)) return true; return false; };
    const list = [];
    for (const el of set) {
      if (SKIP_TAG.test(el.tagName) || el instanceof SVGElement) continue;
      if (skipRoots ? inSkipRoot(el) : (box?.contains(el) || el.closest?.(LIST_SEL) || isFloatingUi(el))) continue;
      if (phs.length && inPh(el)) continue;
      list.push(el);
    }
    for (const el of list) if (el.hasAttribute('data-dcc')) el.removeAttribute('data-dcc');

    const out = [];
    for (const el of list) {
      const cs = getComputedStyle(el), tok = [], bg = parse(cs.backgroundColor);
      if (bg && bg.a > 0.5) {
        orig.set(el, bg);
        if (cs.backgroundImage === 'none') {
          const c = hsl(bg), blue = isBlue(c), neutral = c.s < 0.22 && (dark ? c.l < 0.45 : c.l > 0.6);
          if (blue || neutral) {
            const fixed = cs.position === 'fixed' || cs.position === 'sticky';
            const w = el.getBoundingClientRect().width;
            if (w > 0 || cs.position === 'fixed') {
              const band = w >= vw * 0.94, par = parentBg(el);
              tok.push(par && near(bg, par) && !fixed ? 't' : blue ? (band ? 'h' : 'a') : fixed ? (band ? 'p' : 's') : (band ? 't' : 's'));
              if ((tok[0] === 's' || tok[0] === 'a') && parseFloat(cs.borderTopLeftRadius) === 0) tok.push('r');
            }
          }
        }
      } else {
        orig.delete(el);
      }

      for (const [wp, sp, cp, k] of SIDES) {
        const bw = cs[wp];
        if (bw === '0px' || cs[sp] === 'none' || !(parseFloat(bw) > 0)) continue;
        const bc = parse(cs[cp]);
        if (!bc || bc.a < 0.3) continue;
        const c = hsl(bc);
        if (isBlue(c)) tok.push(`${c.l > 0.55 ? 'a' : 'l'}${k}`);
        else if (c.s < 0.22 && (dark ? c.l < 0.4 : c.l > 0.7)) tok.push(`l${k}`);
      }
      if (tok.length) out.push([el, tok.join(' ')]);
    }
    for (const [el, t] of out) el.setAttribute('data-dcc', t);
  }

  const pendingDeep = new Set();
  const pendingShallow = new Set();
  let timer = 0, heavyTimer = 0, heavyRuns = 0;

  function runHeavy() {
    heavyRuns++;
    markCateBar(); captureCate(); ensureNav(); hideTopMenuBar(); styleTopArea(); hideWriteButton(); tidyBlocks();
  }

  // 초기엔 빠르게, 안정화된 뒤엔 드물게
  const scheduleHeavy = () => {
    if (!heavyTimer) heavyTimer = setTimeout(() => { heavyTimer = 0; runHeavy(); }, heavyRuns < 8 ? 300 : 1200);
  };

  const schedulePaint = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = 0;
      const deep = [...pendingDeep], shallow = [...pendingShallow];
      pendingDeep.clear(); pendingShallow.clear();
      paint(deep, shallow);
    }, 120);
  };

  const queueDeep = (n) => {
    if (n?.nodeType !== 1) return;
    pendingDeep.add(n);
    schedulePaint();
    scheduleHeavy();
  };

  const queueShallow = (n) => {
    if (n?.nodeType !== 1) return;
    pendingShallow.add(n);
    schedulePaint();
  };

  // style 속성에서 '색·테두리·보임·크기 분류'에 영향을 주는 선언만 뽑은 값 (이게 같으면 다시 칠할 이유가 없다)
  const PAINT_PROP_RE = /^(?:background|border|color|outline|display|visibility|position|width|content|--)/;
  const paintSig = (str) => {
    if (!str) return '';
    let out = '';
    for (const d of String(str).split(';')) {
      const i = d.indexOf(':');
      if (i < 1) continue;
      const p = d.slice(0, i).trim().toLowerCase();
      if (PAINT_PROP_RE.test(p)) out += p + ':' + d.slice(i + 1).trim() + ';';
    }
    return out;
  };

  function startObserver() {
    observer = new MutationObserver((recs) => {
      const box = findBox();
      const ov = document.getElementById('dc-preview-overlay');   // 댓글 수백 개를 그리는 동안의 기록을 contains 한 번으로 거른다
      let listTouched = false, other = false;
      for (const r of recs) {
        const t = r.target;
        if (ov && ov.contains(t)) continue;
        if (isFloatingUi(t)) continue;
        if (box && (t === box || box.contains(t))) {
          // 스와이프 중 박스 자체의 style 변경은 무시
          if (r.type === 'childList' || !(t === box && r.attributeName === 'style')) listTouched = true;
          continue;
        }
        if (r.type === 'childList') {
          const host = t.nodeType === 1 ? t : t.parentElement;
          const collapsedHost = host?.closest?.('[data-dcc-collapsed]');
          if (collapsedHost) reviveCollapsed(collapsedHost);
          if (host?.closest?.(LIST_SEL)) listTouched = true;   // 확장으로 붙은 두 번째 이후 목록 안의 변경
          if (!other && host?.closest?.(ALARM_CANDIDATE_SEL)) other = true;   // 알림 영역 안의 텍스트 변경도 감지
          r.addedNodes.forEach((n) => {
            if (n.nodeType === 1 && (n.matches?.(LIST_SEL) || n.querySelector?.(LIST_SEL))) listTouched = true;   // 목록 통째로 붙은 경우
            queueDeep(n); if (!other && looksAlarm(n, true)) other = true;
          });
        } else {
          // 스와이프 중 상단 영역의 style 변경은 무시
          if (r.attributeName === 'style' && t.hasAttribute?.('data-dcc-top')) continue;
          // transform·위치·투명도처럼 색/보임과 무관한 style 변경(광고·슬라이더 애니메이션)은 다시 칠하지 않는다
          const noPaint = r.attributeName === 'style' && paintSig(r.oldValue) === paintSig(t.getAttribute('style'));
          if (!noPaint) { writeChecked.delete(t); queueShallow(t); }
          if (!other && looksAlarm(t, false)) other = true;
        }
      }
      if (other) scheduleAlarmSync();
      if (listTouched) scheduleDecorate();
    });
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['class', 'style', 'hidden'] });
  }

  // 시작 때 body 전체 도색을 한 번에 하지 않는다: 맨 위 400개(첫 화면)는 바로, 나머지는 한가할 때 150개씩.
  // data-dcc 규칙은 요소 자신만 바꾸므로(자손 선택자 없음) 나눠 칠해도 결과는 같다. 새 시작이 오면 이전 작업은 멈춘다.
  let paintAllToken = 0;
  function paintAllSliced() {
    if (!REPAINT || !document.body) return;
    const my = ++paintAllToken;
    const all = [];
    for (const c of document.body.children) {   // 미리보기 창 같은 플로팅 UI 는 통째로 건너뛴다
      if (isFloatingUi(c)) continue;
      all.push(c);
      for (const d of c.querySelectorAll('*')) all.push(d);
    }
    const FIRST = 400, STEP = 150;
    paint([], all.slice(0, FIRST));
    let i = FIRST;
    if (i >= all.length) return;
    const ric = window.requestIdleCallback ? (fn) => requestIdleCallback(fn, { timeout: 400 }) : (fn) => setTimeout(() => fn(null), 30);
    const step = (dl) => {
      if (my !== paintAllToken || !document.body) return;
      const t0 = performance.now();
      do {
        paint([], all.slice(i, i + STEP));
        i += STEP;
      } while (i < all.length && (dl && dl.timeRemaining ? dl.timeRemaining() > 2 : performance.now() - t0 < 8));
      if (i < all.length) ric(step);
    };
    ric(step);
  }

  function init(full, opts = {}) {
    if (!document.body) return;
    try {
      if (full) detectMode();
      if (!switched) activeGallTitle = extractGalleryTitleFromDoc(document, extractGallId(location.href));
      writeChecked = new WeakSet();
      decorateRows();
      runHeavy();
      if (!opts.skipPaint) paintAllSliced();   // 1.8초 뒤 세 번째 전체 도색은 load 때 이미 했으면 건너뛴다
      schedulePrefetch(PREFETCH_DELAY_MS * 2);
    } catch (_) {}
    requestAnimationFrame(() => requestAnimationFrame(markReady));   // 첫 처리 끝 → 가려 둔 상단을 보인다
  }

  const safeInit = (full, opts) => {
    if (Date.now() - lastSwitchAt < 3500) return;
    init(full, opts);
  };

  loadAlarmStore();
  adoptPendingNotice();
  syncNoticeAttr();

  // 하단 검색창(키보드)을 쓰고 뒤로 돌아오면 레이아웃 뷰포트가 어긋난 채 복원되어 fixed 요소(바·글쓰기·ON/OFF)가 제자리에 없다.
  // 세 요소가 공유하는 --dcc-bot 값을 잠깐 바꿨다 되돌려 강제로 다시 배치시킨다.
  (() => {
    let busy = false;
    const reanchor = () => {
      if (busy) return; busy = true;
      try { root.style.setProperty('--dcc-bot', 'calc(16px + env(safe-area-inset-bottom) + .5px)'); } catch (_) {}
      requestAnimationFrame(() => {
        try { root.style.removeProperty('--dcc-bot'); } catch (_) {}
        try { DCC_BRIDGE.glassKick?.(); } catch (_) {}
        busy = false;
      });
    };
    const burst = () => { for (const ms of [0, 120, 400, 900]) setTimeout(reanchor, ms); };
    const isFloating = (el) => { try { return !!el?.closest?.('#dcc-floating-nav,#dcc-write-fab,[data-dcar]'); } catch (_) { return false; } };
    window.addEventListener('pagehide', () => { try { document.activeElement?.blur?.(); } catch (_) {} });
    window.addEventListener('pageshow', (e) => { if (e.persisted) burst(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) burst(); });
    document.addEventListener('focusout', (e) => { if (!isFloating(e.target)) burst(); }, true);
    let vvT = 0;
    window.visualViewport?.addEventListener('resize', () => { clearTimeout(vvT); vvT = setTimeout(reanchor, 250); });
  })();

  setupPinnedSwipe();
  startObserver();
  // 보조 수집: 3초→6초, 스크롤 중에는 건너뜀(변경이 있으면 MutationObserver 가 따로 즉시 예약한다)
  let alarmScrollAt = 0;
  window.addEventListener('scroll', () => { alarmScrollAt = Date.now(); }, { passive: true, capture: true });
  setInterval(() => { if (!document.hidden && !DCC_BRIDGE.swipeBusy() && Date.now() - alarmScrollAt > 600) scheduleAlarmSync(); }, 6000);   // 주기적 보조 수집
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => init(true), { once: true });
  else init(true);

  let loadPainted = false;
  window.addEventListener('load', () => { loadPainted = true; safeInit(true); }, { once: true });
  ['pointerup', 'pointercancel'].forEach((ev) =>
    window.addEventListener(ev, () => {
      if (!previewing) return;
      previewing = false;
      setTimeout(() => { if (shownLabel) setActive(shownLabel); }, 100);
    }, true)
  );

  window.addEventListener('popstate', (e) => {
    // 페이지를 확장하면 주소가 ?page=N 으로 바뀌어 shownKey(1페이지 주소)와 달라진다. 그 상태에서 미리보기를 닫으면(history 항목 되돌리기)
    // 이 핸들러가 '알 수 없는 이동'으로 보고 location.reload() 를 불러 사이트가 통째로 새로고침됐다. 미리보기가 만든 이동이면 건드리지 않는다.
    if (DCC_BRIDGE.pvHistoryBusy()) return;
    // 시간 창(1.5초)이 지난 뒤에 오는 미리보기 history 항목의 popstate 도 새로고침으로 이어지지 않게 한다.
    if (e && e.state && e.state.dccPv) return;
    const k = keyOf(location.href);
    if (k === shownKey) return;
    // page 번호만 다른 이동은 탭/갤러리 전환이 아니라 페이지 확장이 남긴 주소 차이다. 목록은 그대로 두고 새로고침하지 않는다.
    try {
      const dePage = (u) => { const x = new URL(u, location.href); x.searchParams.delete('page'); x.hash = ''; return x.toString(); };
      if (dePage(k) === dePage(shownKey)) return;
    } catch (_) {}
    const curId = extractGallId(location.href);
    const entry = tabCache.get(k), label = labelFromUrl(location.href);
    const dir = TAB_ITEMS.indexOf(label) >= TAB_ITEMS.indexOf(shownLabel) ? 1 : -1;
    if (entry && (!curId || !entry.gallId || entry.gallId === curId) && swapRows(entry, { dir, url: location.href, label, syncGalleryTitle: true })) {
      lastSwitchAt = Date.now();
      setActive(label, { squish: true });
      schedulePrefetch();
      return;
    }
    location.reload();
  });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const bar = document.getElementById('dcc-floating-nav');
      const activeBtn = bar?.querySelector('.dcc-nav-btn[data-active="1"]');
      if (bar && activeBtn) moveDropletTo(bar, activeBtn, false);
    }, 120);
  });

  // 글 줄(li)에서 열 링크: 제목 링크 → 그 밖의 첫 링크(.rt 제외). 배열을 만들지 않고 처음 맞는 것에서 멈춘다.
  const rowLink = (li) => {
    const head = li.querySelector('a.lt') || li.querySelector('.lt a');
    if (head) return head;
    for (const a of li.querySelectorAll('a[href]')) if (!a.classList.contains('rt')) return a;
    return null;
  };
  document.addEventListener('click', (e) => {
    if (alarmSynthClick) return;   // 스크립트가 사이트 알림 버튼을 대신 누른 클릭은 바깥 클릭이 아니다
    if (e.defaultPrevented || e.button || !e.target?.closest) return;
    const t = e.target;
    const pop = document.getElementById('dcc-alarm-popover');
    // 알림창이 열려 있을 때만 알림 버튼을 찾는다 (클릭마다 문서를 조회하지 않는다)
    if (pop?.getAttribute('data-open') === '1' && !pop.contains(t) && !document.querySelector('#dcc-floating-nav .dcc-nav-alarm-btn')?.contains(t)) {
      pop.removeAttribute('data-open');
    }
    const li = t.closest('ul.gall-detail-lst>li');
    if (!li || t.closest('a,button,input,select,textarea,label')) return;
    rowLink(li)?.click();
  });

  // 글 줄의 안쪽 보이지 않는 영역(댓글수 배지 자리·오른쪽 끝)과 카드 바깥 여백까지,
  // 탭한 '높이'에 해당하는 줄을 좌표로 직접 찾아 연다. (배지/가상요소/여백에서 클릭이 끊기는 것을 우회)
  (() => {
    let sx = 0, sy = 0, st = 0, sScroll = 0, armed = false, lastScrollAt = 0;
    window.addEventListener('scroll', () => { lastScrollAt = Date.now(); }, { passive: true });
    const inFixedUi = (el) => {
      for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
        if (getComputedStyle(n).position === 'fixed') return true;
      }
      return false;
    };
    document.addEventListener('touchstart', (e) => {
      armed = false;
      if (e.touches.length !== 1) return;
      const t = e.target;
      if (!t?.closest || DCC_BRIDGE.previewOpen()) return;
      if (t.closest('#dcc-floating-nav,#dcc-alarm-popover,button,input,select,textarea,label')) return;
      const a = t.closest('a');
      if (a && !a.matches('.lt,.rt')) return;
      // 스크롤이 굴러가는 중에 멈추려고 누른 터치는 탭으로 보지 않는다 ( 값싼 검사를 먼저 해서 불필요한 스타일 계산을 피한다)
      if (Date.now() - lastScrollAt < 150) return;
      if (!t.closest('ul.gall-detail-lst') && inFixedUi(t)) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY;
      st = Date.now(); sScroll = window.scrollY; armed = true;
    }, { passive: true });
    document.addEventListener('touchend', (e) => {
      if (!armed) return;
      armed = false;
      const c = e.changedTouches?.[0];
      if (!c || Date.now() - st > 600) return;
      if (Math.abs(c.clientX - sx) > 10 || Math.abs(c.clientY - sy) > 10 || Math.abs(window.scrollY - sScroll) > 2) return;
      if (DCC_BRIDGE.swipedRecently() || DCC_BRIDGE.previewOpen()) return;
      const y = c.clientY;
      for (const ul of document.querySelectorAll('ul.gall-detail-lst')) {
        const r = ul.getBoundingClientRect();
        if (!r.width || y < r.top || y > r.bottom) continue;
        for (const li of ul.children) {
          const lr = li.getBoundingClientRect();
          if (y < lr.top || y > lr.bottom) continue;
          const link = rowLink(li);
          if (!link) return;
          // 같은 탭에서 브라우저 클릭이 또 생겨 두 번 열리지 않게 막고, 우리가 한 번만 연다
          if (e.cancelable) e.preventDefault();
          link.click();
          return;
        }
      }
    }, { passive: false });
  })();

  // 탭이 다시 보일 때: 쉬는 동안 못 한 처리를 한 번에
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (HIGHLIGHT_NEW) decorateRows();
    schedulePrefetch();
  });

  setTimeout(() => safeInit(false, { skipPaint: loadPainted }), 1800);

  // 새 글 하이라이트: 켜져 있는 줄만 검사해서 시간이 지나면 해제 (전체 재장식 X)
  if (HIGHLIGHT_NEW) {
    setInterval(() => {
      if (document.hidden) return;
      const box = findBox();
      if (!box) return;
      for (const row of box.querySelectorAll(':scope > [data-dcc-new]')) {
        if (!isFresh(row)) row.removeAttribute('data-dcc-new');
      }
    }, 5000);
  }

  let navRetry = 0;
  const navRetryTimer = setInterval(() => {
    if (document.body && Date.now() - lastSwitchAt > 3500) runHeavy();
    if (++navRetry >= 6) clearInterval(navRetryTimer);
  }, 1000);
})();

  // ════════════════════════════════════════════════
  // 모듈 2: 목록 자동 새로고침 + 최근/고정 갤러리
  // ════════════════════════════════════════════════
(function () {
  'use strict';

  // ── 요청 설정 ──
  // 요청 절감: 주기를 늘리고, 조용해지면 더 빨리 느려지게 했다.
  // 전체 탭: 기본 4.5초, 조용한 갤러리는 점점 느려져 최대 12초
  // 개념글 탭: 글이 천천히 바뀌므로 기본 10초, 최대 30초
  const INTERVAL = 4500;
  const INTERVAL_MAX = 12000;
  const INTERVAL_REC = 10000;
  const INTERVAL_REC_MAX = 30000;
  // 새로고침 주기 사용자 설정(ON/OFF 버튼 꾹 누르기). '전체' 탭 기준 기본 주기이며, 개념글 탭·최대 간격은 같은 비율로 함께 늘고 줄어든다.
  const IV_KEY = 'dcar_interval_ms_v1';
  const IV_OPTIONS = [1500, 3000, 4500, 7000, 10000, 15000, 30000];   // 60초 제거, 1.5초 추가 (너무 짧으면 서버 제한(429) 위험이 있다)
  const DEFAULT_IV = 7000;   // 기본 주기 (메뉴의 '(기본)' 표시도 이 값을 따른다)
  let userBaseMs = DEFAULT_IV;   // 저장된 설정이 없을 때의 기본 주기를 4.5초 → 7초로 늘린다 (요청 접속보류 완화). 저장된 값이 있으면 그 값을 쓴다
  try {
    let raw = null;
    if (typeof GM_getValue === 'function') raw = GM_getValue(IV_KEY, null);
    if (raw == null) raw = localStorage.getItem(IV_KEY);
    if (IV_OPTIONS.includes(Number(raw))) userBaseMs = Number(raw);
  } catch (_) {}
  const ivScale = () => userBaseMs / INTERVAL;
  const IDLE_AFTER = 4;          // 새 글 없는 확인이 이만큼 이어지면 간격을 늘리기 시작
  const IDLE_GROWTH = 1.2;       // 이후 확인마다 간격 배율
  const MAX_BACKOFF = 60000;     // 오류 시 최대 60초
  const TOUCH_SETTLE = 450;      // 터치/스크롤/스와이프 애니메이션이 끝날 때까지 대기(ms)
  const ONLY_NEW_POSTS = true;

  const RECENT_KEY = 'dcar_recent_galls_v31';
  const PINNED_KEY = 'dcar_pinned_galls_v31';
  const GM_PINNED_KEY = 'dcar_pinned_galls_v31_gm';
  const MAX_RECENT = 5;

  function isPostViewPage() {
    if (location.hostname === 'm.dcinside.com') {
      return /^\/(board|mgallery|mini|person)\/[^/?#]+\/\d+/.test(location.pathname);
    }
    return /\/board\/view/.test(location.pathname) ||
      /[?&]no=\d+/.test(location.search);
  }

  function extractGalleryIdFromUrl(url) {
    try {
      const u = new URL(url, location.origin);
      const m = u.pathname.match(/^\/(?:board|mgallery|mini|person)\/([^/?#]+)/);
      if (m && m[1] && m[1] !== 'lists' && m[1] !== 'view') {
        return m[1];
      }
      return u.searchParams.get('id') || '';
    } catch (e) {
      return '';
    }
  }

  function cleanGalleryName(raw, fallbackId) {
    if (!raw) return '';

    let text = String(raw)
      .replace(/(?:\s*[-|·]\s*)?커뮤니티\s*포털\s*디시인사이드.*$/i, '')
      .replace(/(?:\s*[-|·]\s*)?디시인사이드.*$/i, '')
      .replace(/\((?:마이너|미니|인물)\s*갤러리\)/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (text.includes(' - ')) {
      const parts = text.split(' - ').map(s => s.trim()).filter(Boolean);
      const gallPart = parts.reverse().find(p => /갤러리$/.test(p));
      if (gallPart) text = gallPart;
    }

    if (!text || text === '디시인사이드' ||
        text === '커뮤니티 포털' || text === fallbackId) {
      return '';
    }

    return /갤러리$/.test(text) ? text : `${text} 갤러리`;
  }

  function extractGalleryTitle(fallbackId) {
    const isView = isPostViewPage();

    const selectors = [
      '.gall-tit-box .gall-title',
      '.gall-tit-box h2',
      '.gall_tit h2',
      '.gall_tit a',
      '.gall-header .gall-tit',
      '.gall-header h2',
      '.sub-top .gall-tit',
      '.top-tit .gall-tit'
    ];

    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (!el) continue;

      const cleaned = cleanGalleryName(el.textContent, fallbackId);
      if (cleaned) return cleaned;
    }

    if (!isView) {
      const metaOg = document.querySelector('meta[property="og:title"]');

      if (metaOg) {
        const cleaned = cleanGalleryName(
          metaOg.getAttribute('content'),
          fallbackId
        );
        if (cleaned) return cleaned;
      }

      const cleanedTitle = cleanGalleryName(document.title, fallbackId);
      if (cleanedTitle) return cleanedTitle;
    } else {
      const match = document.title.match(
        /(?:^|\s[-|·]\s)([^|·]+?갤러리)(?:\s*[-|·]|$)/
      );

      if (match && match[1]) {
        const cleaned = cleanGalleryName(match[1], fallbackId);
        if (cleaned) return cleaned;
      }
    }

    return `${fallbackId} 갤러리`;
  }

  function parseCurrentGallery() {
    const isMobile = location.hostname === 'm.dcinside.com';
    const path = location.pathname;

    if (isMobile) {
      const match = path.match(
        /^\/(board|mgallery|mini|person)\/([^/?#]+)/
      );

      if (match) {
        const type = match[1];
        const id = match[2];
        const gallUrl = `${location.origin}/${type}/${id}`;

        return {
          id,
          key: gallUrl,
          url: gallUrl,
          title: extractGalleryTitle(id)
        };
      }

      return null;
    }

    const params = new URLSearchParams(location.search);
    const id = params.get('id');

    if (id && /^\/board\/(lists|view)/.test(path)) {
      const listPath = path.replace(/\/view\/?$/, '/lists/');
      const gallUrl = `${location.origin}${listPath}?id=${id}`;

      return {
        id,
        key: gallUrl,
        url: gallUrl,
        title: extractGalleryTitle(id)
      };
    }

    return null;
  }

  function isGalleryItem(item) {
    if (!item ||
        typeof item.url !== 'string' ||
        typeof item.title !== 'string') {
      return false;
    }

    if (/[?&]no=\d+/.test(item.url)) return false;

    if (/^https?:\/\/m\.dcinside\.com\/(board|mgallery|mini|person)\/[^/?#]+\/\d+/.test(item.url)) {
      return false;
    }

    return true;
  }

  function normalizeGalleryItem(item) {
    if (!isGalleryItem(item)) return null;
    const id = item.id || extractGalleryIdFromUrl(item.url);
    return {
      id,
      key: item.key || item.url,
      url: item.url,
      title: item.title
    };
  }

  function loadRecentGalleries() {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      const arr = raw ? JSON.parse(raw) : [];

      if (!Array.isArray(arr)) return [];
      return arr.map(normalizeGalleryItem).filter(Boolean);
    } catch (e) {
      return [];
    }
  }

  function saveRecentGalleries(list) {
    try {
      const clean = list.map(normalizeGalleryItem).filter(Boolean).slice(0, MAX_RECENT);
      localStorage.setItem(RECENT_KEY, JSON.stringify(clean));
    } catch (e) {}
  }

  // ── 고정 갤러리 저장/조회/외부 공유 ──
  function parsePinnedList(raw) {
    try {
      const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!Array.isArray(arr)) return [];
      const seen = new Set();
      const out = [];
      for (const item of arr) {
        const norm = normalizeGalleryItem(item);
        if (!norm) continue;
        const dedupKey = norm.id || norm.url;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);
        out.push(norm);
      }
      return out;
    } catch (e) {
      return [];
    }
  }

  function loadPinnedGalleries() {
    let lsList = [];
    try {
      lsList = parsePinnedList(localStorage.getItem(PINNED_KEY));
    } catch (e) {}

    if (lsList.length > 0) return lsList;

    if (typeof GM_getValue === 'function') {
      try {
        const gmList = parsePinnedList(GM_getValue(GM_PINNED_KEY, '[]'));
        if (gmList.length > 0) {
          try {
            localStorage.setItem(PINNED_KEY, JSON.stringify(gmList));
          } catch (e) {}
          return gmList;
        }
      } catch (e) {}
    }

    return [];
  }

  function emitPinnedChanged(list) {
    const detail = {
      list: list.map(x => ({ ...x })),
      ids: list.map(x => x.id).filter(Boolean),
      urls: list.map(x => x.url)
    };
    try {
      window.dispatchEvent(new CustomEvent('dcar:pinned-change', { detail }));
    } catch (e) {}
    try {
      document.dispatchEvent(new CustomEvent('dcar:pinned-change', { detail }));
    } catch (e) {}
  }

  function savePinnedGalleries(list, notify = true) {
    const clean = parsePinnedList(list);
    const serialized = JSON.stringify(clean);

    try {
      localStorage.setItem(PINNED_KEY, serialized);
    } catch (e) {}

    if (typeof GM_setValue === 'function') {
      try {
        GM_setValue(GM_PINNED_KEY, serialized);
      } catch (e) {}
    }

    if (notify) {
      emitPinnedChanged(clean);
    }
    return clean;
  }

  function isPinnedGallery(target) {
    const pinned = loadPinnedGalleries();
    if (!target) return false;
    const id = typeof target === 'string'
      ? (extractGalleryIdFromUrl(target) || target)
      : (target.id || extractGalleryIdFromUrl(target.url));
    const url = typeof target === 'string' ? target : target.url;

    return pinned.some(item =>
      (id && item.id === id) ||
      (url && (item.url === url || item.key === url))
    );
  }

  function setPinnedGallery(target, shouldPin) {
    const currentPinned = loadPinnedGalleries();
    const norm = typeof target === 'string'
      ? normalizeGalleryItem({
          id: extractGalleryIdFromUrl(target) || target,
          url: target,
          title: `${extractGalleryIdFromUrl(target) || target} 갤러리`
        })
      : normalizeGalleryItem(target);

    if (!norm) return currentPinned;

    const filtered = currentPinned.filter(item =>
      !(norm.id && item.id === norm.id) &&
      item.url !== norm.url &&
      item.key !== norm.key
    );

    const next = shouldPin ? [norm, ...filtered] : filtered;
    return savePinnedGalleries(next, true);
  }

  function togglePinnedGallery(target) {
    const pinnedNow = isPinnedGallery(target);
    return setPinnedGallery(target, !pinnedNow);
  }

  const publicApi = Object.freeze({
    version: '3.2.0',
    storageKey: PINNED_KEY,
    eventName: 'dcar:pinned-change',
    getAll: () => loadPinnedGalleries().map(x => ({ ...x })),
    getIds: () => loadPinnedGalleries().map(x => x.id).filter(Boolean),
    getUrls: () => loadPinnedGalleries().map(x => x.url),
    has: target => isPinnedGallery(target),
    setPinned: (target, pinned) => setPinnedGallery(target, Boolean(pinned)),
    toggle: target => togglePinnedGallery(target)
  });

  try {
    window.DCAR_PINNED = publicApi;
  } catch (e) {}

  try {
    if (typeof unsafeWindow !== 'undefined' && unsafeWindow !== window) {
      unsafeWindow.DCAR_PINNED = publicApi;
    }
  } catch (e) {}

  function recordCurrentGallery() {
    const current = parseCurrentGallery();
    if (!current) return null;

    const list = loadRecentGalleries().filter(
      item => item.key !== current.key && item.url !== current.url
    );

    list.unshift(current);
    saveRecentGalleries(list);
    return current;
  }

  function getDisplayGalleries() {
    const pinned = loadPinnedGalleries().map(item => ({ ...item, pinned: true }));
    const pinnedKeys = new Set(
      pinned.flatMap(p => [p.id, p.url, p.key].filter(Boolean))
    );

    let recent = loadRecentGalleries().filter(item =>
      !pinnedKeys.has(item.id) &&
      !pinnedKeys.has(item.url) &&
      !pinnedKeys.has(item.key)
    );

    if (recent.length === 0 && pinned.length === 0) {
      const current = parseCurrentGallery();
      if (current) {
        recent = [current];
      } else {
        recent = [{
          id: 'programming',
          key: `${location.origin}/board/programming`,
          url: `${location.origin}/board/programming`,
          title: 'programming 갤러리'
        }];
      }
    }

    const combined = [
      ...pinned,
      ...recent.slice(0, MAX_RECENT).map(item => ({ ...item, pinned: false }))
    ];

    return combined;
  }

  // 무채색 미니멀 핀 SVG (고정 시 채움, 해제 시 라인)
  function createPinIcon(active) {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '13');
    svg.setAttribute('height', '13');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'display:block;pointer-events:none;filter:drop-shadow(0 0 1px rgba(0,0,0,.9)) drop-shadow(0 1px 1.5px rgba(0,0,0,.7));';   /* 글자와 같은 외곽선 */

    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute(
      'd',
      'M9.828.722a.5.5 0 0 1 .354.146l4.95 4.95a.5.5 0 0 1 0 .707c-.48.48-1.072.588-1.503.588-.177 0-.335-.018-.46-.039l-3.134 3.134a6 6 0 0 1 .16 1.013c.046.702-.032 1.687-.723 2.382a.5.5 0 0 1-.707 0l-2.8-2.8-3.836 3.836a.5.5 0 1 1-.707-.707l3.836-3.836-2.8-2.8a.5.5 0 0 1 0-.707c.695-.691 1.68-.769 2.382-.723a6 6 0 0 1 1.013.16l3.134-3.133a3 3 0 0 1-.04-.461c0-.43.108-1.022.589-1.503a.5.5 0 0 1 .353-.146'
    );

    if (active) {
      path.setAttribute('fill', 'rgba(255,255,255,0.96)');
    } else {
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'rgba(255,255,255,0.52)');
      path.setAttribute('stroke-width', '1.35');
      path.setAttribute('stroke-linejoin', 'round');
    }

    svg.appendChild(path);
    return svg;
  }

  const ready = fn => {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn, { once: true });
    } else {
      fn();
    }
  };

  ready(function main() {
    const initialGallery = recordCurrentGallery();

    let on = true;
    let timer = null;
    let checking = false;
    let fails = 0;

    const baseBottom = 'var(--dcc-bot,calc(16px + env(safe-area-inset-bottom,0px)))';   // 플로팅 바·글작성 버튼과 같은 바닥 기준

    // 목록 창(갤러리 메뉴·새로고침 주기)의 글자 외곽선: 가는 검은 테두리 + 그림자, 라이트 모드면 넓은 후광 하나 더
    const LG_TS = '0 0 1px rgba(0,0,0,.95),0 1px 2px rgba(0,0,0,.95),0 0 4px rgba(0,0,0,.85),.5px .5px 0 rgba(0,0,0,.55),-.5px -.5px 0 rgba(0,0,0,.55),.5px -.5px 0 rgba(0,0,0,.55),-.5px .5px 0 rgba(0,0,0,.55)' +
      (document.documentElement.getAttribute('data-dcc-theme') === 'light' ? ',0 0 8px rgba(0,0,0,.45)' : '');

    const glassBase =
      'background:rgba(0,0,0,.06);' +
      'backdrop-filter:blur(3px);' +
      '-webkit-backdrop-filter:blur(3px);' +
      'border:1px solid rgba(128,128,128,.24);' +
      'box-shadow:none;';

    // 확장패널(갤러리 메뉴·새로고침 주기): 굴절 없이 최대한 투명한 반투명 유리
    const glassPanel =
      'background:rgba(0,0,0,.015);' +
      'backdrop-filter:blur(2px) saturate(1.1);' +
      '-webkit-backdrop-filter:blur(2px) saturate(1.1);' +
      'border:1px solid rgba(128,128,128,.2);' +
      'box-shadow:inset 0 1px 0 rgba(255,255,255,.1);';

    // ── 좌측 하단 상태 버튼 ──
    const panel = document.createElement('div');

    panel.setAttribute('data-dcar', '1');

    panel.style.cssText =
      'all:initial;box-sizing:border-box;display:inline-flex;align-items:center;gap:8px;' +
      `position:fixed;left:12px;bottom:${baseBottom};` +
      'z-index:2147483645;max-width:calc(100vw - 24px);padding:0 15px;height:var(--dcc-h,40px);min-height:var(--dcc-h,40px);' +
      'font:700 13px/1 -apple-system,BlinkMacSystemFont,"Noto Sans KR",sans-serif;' +
      'color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.95),0 0 4px rgba(0,0,0,.85);' +
      'white-space:nowrap;cursor:pointer;overflow:hidden;' +   // 알림창처럼 유리를 안쪽 테두리까지만
      glassBase +
      'border-radius:999px;' +
      'transition:transform .2s cubic-bezier(.2,.9,.3,1.4);' +
      '-webkit-tap-highlight-color:transparent;' +
      'user-select:none;-webkit-user-select:none;touch-action:manipulation;';

    const dot = document.createElement('span');
    dot.style.cssText =
      'flex:none;width:8px;height:8px;border-radius:50%;';

    const label = document.createElement('span');

    panel.append(dot, label);

    const press = scale => () => {
      panel.style.transform = `scale(${scale})`;
    };

    panel.addEventListener('pointerdown', press(0.94));

    ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => {
      panel.addEventListener(type, press(1));
    });

    const render = () => {
      dot.style.background = on ? '#34c759' : '#98989d';

      dot.style.boxShadow = on
        ? '0 0 6px #34c759,0 0 2px rgba(0,0,0,.9)'
        : '0 0 2px rgba(0,0,0,.9)';

      label.textContent = on ? 'ON' : 'OFF';
    };

    render();

    // ── 최근/고정 갤러리 메뉴 ──
    const menu = document.createElement('div');

    menu.setAttribute('data-dcar-menu', '1');

    menu.style.cssText =
      'all:initial;box-sizing:border-box;display:none;flex-direction:column;gap:2px;' +
      'position:fixed;left:12px;' +
      'bottom:calc(var(--dcc-bot,calc(16px + env(safe-area-inset-bottom,0px))) + var(--dcc-h,40px) + 8px);' +
      'z-index:2147483645;min-width:190px;max-width:calc(100vw - 24px);padding:6px;' +
      'font:600 13px/1.35 -apple-system,BlinkMacSystemFont,"Noto Sans KR",sans-serif;' +
      'color:#fff;text-shadow:' + LG_TS + ';' +
      glassPanel +
      'border-radius:24px;' +
      'transition:transform .22s cubic-bezier(.2,.9,.3,1.35),opacity .18s ease;' +
      'transform-origin:left bottom;-webkit-tap-highlight-color:transparent;';

    let menuOpen = false;

    const closeMenu = () => {
      menuOpen = false;
      menu.style.display = 'none';
      menu.style.opacity = '0';
      menu.style.transform = 'scale(0.94) translateY(4px)';
    };

    const renderMenuItems = () => {
      const items = getDisplayGalleries();
      { const gl = menu._dccGlass; menu.textContent = ''; if (gl) menu.appendChild(gl); }   // 목록을 다시 그려도 리퀴드글래스는 남긴다

      for (const item of items) {
        const rowWrap = document.createElement('div');
        rowWrap.style.cssText =
          'display:flex;align-items:center;justify-content:space-between;gap:6px;' +
          'padding:2px 4px 2px 2px;border-radius:13px;max-width:290px;' +
          'transition:background .12s ease,transform .15s ease;';

        const row = document.createElement('a');
        row.href = item.url;
        row.textContent = item.title;

        row.style.cssText =
          'flex:1;min-width:0;display:block;padding:7px 8px 7px 10px;border-radius:11px;' +
          'color:' + (item.pinned ? '#fff' : 'rgba(255,255,255,.92)') + ';' +
          'text-decoration:none;white-space:nowrap;overflow:hidden;' +
          'text-overflow:ellipsis;background:transparent;';

        const pinBtn = document.createElement('button');
        pinBtn.type = 'button';
        pinBtn.title = item.pinned ? '고정 해제' : '고정하기';
        pinBtn.setAttribute('aria-label', pinBtn.title);

        pinBtn.style.cssText =
          'all:initial;flex:none;display:inline-flex;align-items:center;justify-content:center;' +
          'width:24px;height:24px;cursor:pointer;background:transparent;border:none;' +
          'transition:transform .12s ease,opacity .14s ease;' +
          (item.pinned ? 'opacity:1;' : 'opacity:.75;');

        pinBtn.appendChild(createPinIcon(item.pinned));

        pinBtn.addEventListener('pointerenter', () => {
          pinBtn.style.opacity = '1';
        });

        pinBtn.addEventListener('pointerleave', () => {
          pinBtn.style.opacity = item.pinned ? '1' : '.75';
        });

        rowWrap.addEventListener('pointerdown', () => {
          rowWrap.style.background = 'rgba(0,0,0,.28)';
          rowWrap.style.transform = 'scale(0.97)';
        });

        ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => {
          rowWrap.addEventListener(type, () => {
            rowWrap.style.background = 'transparent';
            rowWrap.style.transform = 'scale(1)';
          });
        });

        row.addEventListener('click', e => {
          e.preventDefault();
          closeMenu();
          location.href = item.url;
        });

        pinBtn.addEventListener('click', e => {
          e.preventDefault();
          e.stopPropagation();
          togglePinnedGallery(item);
          renderMenuItems();
        });

        rowWrap.append(row, pinBtn);
        menu.appendChild(rowWrap);
      }
    };

    const openMenu = () => {
      renderMenuItems();
      menuOpen = true;
      menu.style.display = 'flex';
      window.dispatchEvent(new CustomEvent('dcc-float-open', { detail: 'onoff' }));

      requestAnimationFrame(() => {
        menu.style.opacity = '1';
        menu.style.transform = 'scale(1) translateY(0)';
      });
    };

    // 상태 버튼을 꾹 누르면 새로고침 주기 선택 팝업 (짧게 탭하면 갤러리 메뉴, 더블탭하면 ON ↔ OFF)
    {
      const LONG_PRESS_MS = 550, MOVE_SLOP = 10;
      let lpTimer = 0, lpX = 0, lpY = 0, lpFired = false, lpClear = 0;
      const cancelLP = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = 0; } };
      panel.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        cancelLP(); lpFired = false; clearTimeout(lpClear);
        lpX = e.clientX; lpY = e.clientY;
        lpTimer = setTimeout(() => {
          lpTimer = 0; lpFired = true;
          if (menuOpen) closeMenu();
          if (ivOpen) closeIv(); else openIv();
          try { navigator.vibrate?.(18); } catch (_) {}
          panel.style.transform = 'scale(1)';
          lpClear = setTimeout(() => { lpFired = false; }, 700);   // 뗄 때 생기는 click 을 막은 뒤 상태 초기화
        }, LONG_PRESS_MS);
      });
      panel.addEventListener('pointermove', e => {
        if (lpTimer && Math.hypot(e.clientX - lpX, e.clientY - lpY) > MOVE_SLOP) cancelLP();
      });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => panel.addEventListener(t, cancelLP));
      panel.addEventListener('contextmenu', e => e.preventDefault());   // 꾹 누를 때 뜨는 브라우저 메뉴 방지
      panel.addEventListener('click', e => {
        if (!lpFired) return;
        lpFired = false; e.stopImmediatePropagation(); e.preventDefault();   // 꾹 눌렀다 뗀 click 은 메뉴를 열지 않는다
      });
    }

    // 새로고침 주기 선택 팝업은 꾹 누르기로 연다
    const ivMenu = document.createElement('div');
    ivMenu.setAttribute('data-dcar-menu', '1');
    ivMenu.style.cssText =
      'all:initial;box-sizing:border-box;display:none;flex-direction:column;gap:2px;opacity:0;' +
      'position:fixed;left:12px;bottom:calc(var(--dcc-bot,calc(16px + env(safe-area-inset-bottom,0px))) + var(--dcc-h,40px) + 8px);' +
      'z-index:2147483645;min-width:170px;max-width:calc(100vw - 24px);padding:6px;' +
      'font:600 13px/1.35 -apple-system,BlinkMacSystemFont,"Noto Sans KR",sans-serif;' +
      'color:#fff;text-shadow:' + LG_TS + ';' +
      glassPanel +
      'border-radius:24px;transform:scale(0.94) translateY(4px);transform-origin:left bottom;' +
      'transition:transform .22s cubic-bezier(.2,.9,.3,1.35),opacity .18s ease;-webkit-tap-highlight-color:transparent;';
    let ivOpen = false;
    const fmtSec = ms => (ms % 1000 ? (ms / 1000).toFixed(1) : String(ms / 1000)) + '초';
    const closeIv = () => {
      if (!ivOpen) return;
      ivOpen = false; ivMenu.style.opacity = '0'; ivMenu.style.transform = 'scale(0.94) translateY(4px)';
      setTimeout(() => { if (!ivOpen) ivMenu.style.display = 'none'; }, 200);
    };
    const renderIv = () => {
      { const gl = ivMenu._dccGlass; ivMenu.textContent = ''; if (gl) ivMenu.appendChild(gl); }
      const head = document.createElement('div');
      head.textContent = '새로고침 주기';
      head.style.cssText = 'padding:6px 10px 4px;font-size:11px;font-weight:700;opacity:.88;';
      ivMenu.appendChild(head);
      for (const ms of IV_OPTIONS) {
        const row = document.createElement('div');
        const cur = ms === userBaseMs;
        row.textContent = (cur ? '✓ ' : '') + fmtSec(ms) + (ms === DEFAULT_IV ? ' (기본)' : '');
        row.style.cssText =
          'padding:8px 12px;border-radius:12px;cursor:pointer;white-space:nowrap;' +
          `background:${cur ? 'rgba(255,255,255,.16)' : 'transparent'};` +
          `color:${cur ? '#fff' : 'rgba(255,255,255,.92)'};`;
        row.addEventListener('click', e => { e.stopPropagation(); setIntervalMs(ms); });
        ivMenu.appendChild(row);
      }
    };
    const openIv = () => {
      if (menuOpen) closeMenu();
      renderIv(); ivOpen = true; ivMenu.style.display = 'flex';
      window.dispatchEvent(new CustomEvent('dcc-float-open', { detail: 'onoff' }));
      requestAnimationFrame(() => { ivMenu.style.opacity = '1'; ivMenu.style.transform = 'scale(1) translateY(0)'; });
    };
    const setIntervalMs = ms => {
      userBaseMs = ms;
      dualSet(IV_KEY, ms);
      idleStreak = 0; fails = 0;
      if (on) { clearTimeout(timer); timer = null; schedule(300); }   // 새 주기로 바로 다시 예약
      closeIv();
      label.textContent = fmtSec(ms);   // 잠깐 선택한 주기를 보여 주고 상태로 돌아간다
      setTimeout(render, 1300);
    };
    document.documentElement.appendChild(ivMenu);
    document.addEventListener('click', e => { if (ivOpen && !ivMenu.contains(e.target) && !panel.contains(e.target)) closeIv(); });
    { const prev = DCC_BRIDGE.closeFloating; DCC_BRIDGE.closeFloating = () => { prev(); closeIv(); }; }

    // 탭/더블탭 충돌 방지: 메뉴가 닫혀 있을 때의 한 번 탭은 더블탭 판정 시간(DOUBLE_TAP_MS)이 지난 뒤에 갤러리 메뉴를 연다.
    // 그 안에 두 번째 탭이 오면 갤러리 메뉴 없이 곧바로 ON/OFF 만 전환한다. (이미 열린 메뉴를 닫는 탭은 바로 반응)
    const DOUBLE_TAP_MS = 300;
    let lastTapAt = 0, tapTimer = 0;
    panel.addEventListener('click', e => {
      e.stopImmediatePropagation(); e.preventDefault();   // 메뉴 열기/닫기는 이 핸들러가 직접 관리한다
      const now = Date.now();
      if (tapTimer && now - lastTapAt < DOUBLE_TAP_MS) {     // 더블탭
        clearTimeout(tapTimer); tapTimer = 0; lastTapAt = 0;
        if (ivOpen) closeIv();
        if (menuOpen) closeMenu();
        toggleRefresh();
        try { navigator.vibrate?.(18); } catch (_) {}
        return;
      }
      lastTapAt = now;
      if (menuOpen) { closeMenu(); tapTimer = setTimeout(() => { tapTimer = 0; }, DOUBLE_TAP_MS); return; }   // 열린 메뉴는 바로 닫는다
      if (ivOpen) { closeIv(); tapTimer = setTimeout(() => { tapTimer = 0; }, DOUBLE_TAP_MS); return; }
      tapTimer = setTimeout(() => { tapTimer = 0; openMenu(); }, DOUBLE_TAP_MS);   // 두 번째 탭이 없으면 그때 메뉴를 연다
    });

    { const prev = DCC_BRIDGE.closeFloating; DCC_BRIDGE.closeFloating = () => { prev(); if (menuOpen) closeMenu(); }; }
    window.addEventListener('dcc-float-open', (e) => { if (e.detail === 'alarm') { if (menuOpen) closeMenu(); if (ivOpen) closeIv(); } });

    document.addEventListener('click', e => {
      if (menuOpen &&
          !menu.contains(e.target) &&
          !panel.contains(e.target)) {
        closeMenu();
      }
    });

    window.addEventListener('storage', e => {
      if (e.key === PINNED_KEY) {
        emitPinnedChanged(loadPinnedGalleries());
        if (menuOpen) renderMenuItems();
      }
    });

    // ── ON/OFF 파동 효과 ──
    // 색 없는 블러 파동: 배경만 흐리게 하는 링(backdrop-filter)을 버튼 중심에서 퍼뜨리거나(ON) 모은다(OFF).
    // 링의 안팎 가장자리는 마스크로 부드럽게 사라지게 해 경계선이 보이지 않는다. 버튼 뒤(z-index 한 단계 아래)에 깔아 글자는 선명하게 둔다.
    const playWave = turningOn => {
      try {
        if (!panel.isConnected || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
        const bw = panel.offsetWidth, bh = panel.offsetHeight;   // 크기만 읽는다(위치는 읽지 않음)
        if (!bw) return;
        // 버튼 자체 진동: 좌우로 떨리며 점점 잦아드는 감쇠 진동 + 살짝 커졌다(ON)/작아졌다(OFF) 돌아옴. 점은 맥박처럼 한 번 뛴다.
        const k = turningOn ? 1 : -1;
        const sc = turningOn ? [1.12, 1.07, 1.04, 1.02, 1.01] : [0.9, 0.94, 0.97, 0.985, 0.995];
        const amp = [4, 3.2, 2.2, 1.4, 0.7];
        const vib = [{ transform: 'translateX(0) scale(1) rotate(0deg)' }];
        amp.forEach((a, n) => vib.push({ transform: `translateX(${(n % 2 ? 1 : -1) * a}px) scale(${sc[n]}) rotate(${(n % 2 ? 1 : -1) * a * 0.5 * k}deg)` }));
        vib.push({ transform: 'translateX(0) scale(1) rotate(0deg)' });
        panel.animate(vib, { duration: 520, easing: 'ease-out' });
        dot.animate(
          [{ transform: 'scale(1)' }, { transform: `scale(${turningOn ? 1.9 : 0.5})`, offset: 0.35 }, { transform: 'scale(1)' }],
          { duration: 480, easing: 'cubic-bezier(.3,1.4,.5,1)' }
        );
        const D = 900;
        // 가장자리를 아주 길고 완만하게(여러 단계) 줄여, 어디서부터 시작되는지 보이지 않게 한다
        const mask = 'radial-gradient(closest-side, transparent 0%, transparent 14%, rgba(0,0,0,.04) 22%, rgba(0,0,0,.14) 30%, rgba(0,0,0,.34) 40%, rgba(0,0,0,.62) 50%, #000 58%, rgba(0,0,0,.62) 66%, rgba(0,0,0,.34) 74%, rgba(0,0,0,.14) 83%, rgba(0,0,0,.04) 92%, transparent 100%)';
        [0, 260, 520, 780].forEach((delay, i) => {
          const el = document.createElement('div');
          el.setAttribute('data-dcar-wave', '1');
          el.style.cssText =
            'all:initial;position:fixed;pointer-events:none;box-sizing:border-box;z-index:2147482990;border-radius:50%;' +
            // 버튼과 똑같이 left/bottom 기준(같은 fixed 기준점)으로 배치해, 주소표시줄이 접히고 펴져 화면 높이가 바뀌어도 버튼과 함께 움직인다
            `width:${D}px;height:${D}px;left:calc(12px + ${(bw - D) / 2}px);bottom:calc(${baseBottom} + ${(bh - D) / 2}px);opacity:0;will-change:transform,opacity;` +
            'background:none;border:0;outline:0;box-shadow:none;' +
            `-webkit-backdrop-filter:blur(${12 - i * 2}px);backdrop-filter:blur(${12 - i * 2}px);` +
            `-webkit-mask-image:${mask};mask-image:${mask};`;
          document.documentElement.appendChild(el);
          const big = 1 - i * 0.08, small = 0.08;
          // 물결: 속도는 일정하게(가속·감속 없이 linear) 퍼지고/모이며, 투명도만 천천히 올랐다 내려간다
          const frames = turningOn
            ? [{ transform: `scale(${small})`, opacity: 0 }, { opacity: 0.85, offset: 0.2 }, { opacity: 0.45, offset: 0.62 }, { transform: `scale(${big})`, opacity: 0 }]
            : [{ transform: `scale(${big})`, opacity: 0 }, { opacity: 0.45, offset: 0.38 }, { opacity: 0.85, offset: 0.8 }, { transform: `scale(${small})`, opacity: 0 }];
          const a = el.animate(frames, { duration: turningOn ? 1500 : 1300, delay, easing: 'linear', fill: 'both' });
          const done = () => el.remove();
          a.onfinish = done; a.oncancel = done;
          setTimeout(done, 3600);
        });
      } catch (_) {}
    };

    // ── ON/OFF ──
    const toggleRefresh = () => {
      on = !on;
      render();
      playWave(on);

      if (on) {
        fails = 0;
        idleStreak = 0;
        schedule(500);
      } else {
        clearTimeout(timer);
        timer = null;
      }
    };

    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('자동 새로고침 ON/OFF', toggleRefresh);
    }

    document.documentElement.append(menu, panel);

    // 사이트 원문 글쓰기·수정 창에서는 ON/OFF 버튼(과 그 메뉴)을 숨긴다 (하단 바·글쓰기 버튼은 목록 화면에서만 뜨므로 같은 모양으로 맞춘다)
    {
      const WRITE_URL = /\/(?:write|modify|edit)(?:\/|$)|[?&]mode=(?:write|modify)\b/i;
      const st = document.createElement('style');
      st.textContent = 'html[data-dcar-writing] [data-dcar="1"], html[data-dcar-writing] [data-dcar-menu] { display:none!important; }';
      document.documentElement.appendChild(st);
      const sync = () => {
        if (WRITE_URL.test(location.pathname + location.search)) document.documentElement.setAttribute('data-dcar-writing', '');
        else document.documentElement.removeAttribute('data-dcar-writing');
      };
      window.addEventListener('popstate', sync);
      sync();
    }
    try { DCC_BRIDGE.glass?.(panel, { ring: true }); } catch (_) {}   // // ON/OFF 버튼에도 리퀴드글래스
    // 갤러리 메뉴·새로고침 주기 팝업도 같은 리퀴드글래스(굴절·림·색분산)로 통일. 모양 반지름(24px)은 알림창과 같게. 갤러리 메뉴·새로고침 주기 팝업은 리퀴드글래스를 떼고
    // glassPanel(투명한 반투명 유리)만 쓴다.

    // ── 목록 페이지 여부 ──
    const isMobile = location.hostname === 'm.dcinside.com';

    const isList = isMobile
      ? /^\/(board|mgallery|mini|person)\/[^/]+\/?$/.test(location.pathname)
      : /\/board\/lists/.test(location.pathname);

    // ON/OFF 버튼은 글목록 화면에서만 보인다 (글 보기·메인 등에서는 숨김)
    if (!isList) {
      const st2 = document.createElement('style');
      st2.textContent = '[data-dcar="1"], [data-dcar-menu="1"] { display:none!important; }';
      document.documentElement.appendChild(st2);
      return;
    }

    // ── 목록 컨테이너 찾기 ──
    const POST_LINK =
      /\/(?:board|mgallery|mini|person)\/[^/?]+\/\d+|\/board\/view/;

    function findBox(root) {
      for (const selector of [
        'ul.gall-detail-lst',
        'table.gall_list tbody'
      ]) {
        const el = root.querySelector(selector);
        if (el && el.children.length) return el;
      }

      let best = null;
      let bestCount = 4;

      for (const box of root.querySelectorAll('ul, tbody')) {
        let count = 0;

        for (const child of box.children) {
          const a = child.querySelector('a[href]');

          if (a && POST_LINK.test(a.getAttribute('href'))) {
            count++;
          }
        }

        if (count > bestCount) {
          best = box;
          bestCount = count;
        }
      }

      return best;
    }

    // ── 변경된 항목만 반영 ──
    // 깔끔 스타일 스크립트가 붙이는 표시용 속성은 비교에서 제외해,
    // 바뀌지 않은 줄은 기존 DOM을 그대로 재사용한다.
    const DECOR_ATTR = / data-(?:dcc(?:-new|-hide)?|dc-preview-read)(?:="[^"]*")?/g;
    const keyOfNode = node => node.outerHTML.replace(DECOR_ATTR, '');

    function sync(live, fresh) {
      const old = new Map();

      for (const node of live.children) {
        old.set(keyOfNode(node), node);
      }

      const next = [...fresh.children].map(node => {
        const key = keyOfNode(node);
        const hit = old.get(key);

        if (hit) {
          old.delete(key);
          return hit;
        }

        return document.importNode(node, true);
      });

      const keep = new Set(next);
      let cursor = live.firstElementChild;

      for (const node of next) {
        while (cursor && !keep.has(cursor)) {
          cursor = cursor.nextElementSibling;
        }

        if (node === cursor) {
          cursor = cursor.nextElementSibling;
        } else {
          live.insertBefore(node, cursor);
        }
      }

      for (const child of [...live.children]) {
        if (!keep.has(child)) child.remove();
      }
    }

    // ── 글 번호 추출 ──
    const NO_RE =
      /[?&]no=(\d+)|\/(?:board|mgallery|mini|person)\/[^/?]+\/(\d+)/;

    function idsOf(box) {
      const ids = [];

      for (const child of box.children) {
        for (const a of child.querySelectorAll('a[href]')) {
          const match = NO_RE.exec(a.getAttribute('href'));

          if (match) {
            ids.push(+(match[1] || match[2]));
            break;
          }
        }
      }

      return ids;
    }

    // HTML 원문에서 글 번호의 최댓값만 빠르게 훑는다(파싱 없이).
    // 목록 밖 링크까지 포함하므로 실제 목록 최댓값보다 크거나 같다(상한).
    // 이 값이 현재 목록 최댓값 이하면 새 글이 없다는 뜻이라 DOM 파싱을 생략한다.
    const NO_SCAN =
      /[?&;]no=(\d+)|\/(?:board|mgallery|mini|person)\/[^/?"'\s<>]+\/(\d+)/g;

    function htmlMaxNo(html) {
      let max = 0;
      NO_SCAN.lastIndex = 0;

      let m;
      while ((m = NO_SCAN.exec(html))) {
        const n = +(m[1] || m[2]);
        if (n > max) max = n;
      }

      return max;
    }

    // 개념글 탭 여부 (깔끔 스타일 스크립트의 판별과 동일)
    function isRecommendUrl(href) {
      try {
        const u = new URL(href || location.href, location.href);
        const sp = u.searchParams;
        return sp.get('recommend') === '1' ||
          sp.get('concept') === '1' ||
          sp.get('exception_mode') === 'recommend' ||
          /\/recommend(?:\/|$)/i.test(u.pathname);
      } catch (e) {
        return false;
      }
    }

    // ── HTML 요청 ──
    // probeMax > 0 이면 응답 스트림을 앞에서부터 읽다가, 목록 맨 위 글 번호들이 probeMax 이하(=새 글 없음)로
    // 확인되는 즉시 연결을 끊는다(나머지 페이지를 받지 않음). 새 글이 있어 보이거나 판단할 수 없으면 끝까지 읽어 전체 HTML을 돌려준다.
    // 반환: { html } 전체 본문, 또는 { same: true } 새 글 없음(일찍 끊음)
    const LIST_OPEN = /<ul\b[^>]*\bgall-detail-lst\b[^>]*>|<table\b[^>]*\bgall_list\b[^>]*>/i;
    const PROBE_COUNT = 8;   // 목록 첫머리에서 읽을 서로 다른 글 번호 수(공지·광고가 앞에 끼어도 첫 일반 글까지 닿도록 여유를 둔다)

    async function getHTML(url, probeMax) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);

      try {
        const response = await fetch(url, {
          credentials: 'include',
          cache: 'no-cache',
          priority: 'low',
          signal: controller.signal
        });

        if (!response.ok) {
          const error = new Error('HTTP ' + response.status);
          error.status = response.status;
          const retryAfter = response.headers.get('Retry-After');

          if (retryAfter) {
            const seconds = Number(retryAfter);

            error.retryAfter = Number.isFinite(seconds)
              ? seconds * 1000
              : Math.max(0, Date.parse(retryAfter) - Date.now());
          }

          throw error;
        }

        // 항상 스트림으로 읽는다.
        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let text = '';
        let listStart = -1;     // 목록 여는 태그가 끝난 위치
        let searchFrom = 0;
        let undecided = true;   // 아직 '새 글 없음/있음'을 못 정했는가

        for (;;) {
          const { done, value } = await reader.read();
          if (done) { text += decoder.decode(); break; }
          text += decoder.decode(value, { stream: true });
          if (!undecided) continue;   // 새 글이 있어 보임 → 끝까지 받는다

          if (listStart < 0) {
            LIST_OPEN.lastIndex = 0;
            const m = LIST_OPEN.exec(text.slice(searchFrom));
            if (m) listStart = searchFrom + m.index + m[0].length;
            else searchFrom = Math.max(0, text.length - 300);   // 태그가 청크 경계에 걸쳐도 찾도록 약간 되돌아가 다시 훑는다
          }
          if (listStart < 0) continue;

          const nums = new Set();
          let max = 0, m2;
          NO_SCAN.lastIndex = listStart;
          while (nums.size < PROBE_COUNT && (m2 = NO_SCAN.exec(text))) {
            // 청크 끝에서 잘렸을 수 있는 숫자는 쓰지 않는다(작게 읽혀 새 글을 놓치는 일 방지)
            if (m2.index + m2[0].length >= text.length) break;
            const n = +(m2[1] || m2[2]);
            nums.add(n);
            if (n > max) max = n;
          }

          if (nums.size >= PROBE_COUNT) {
            undecided = false;
            if (probeMax > 0 && max <= probeMax) {
              reader.cancel().catch(() => {});
              controller.abort();
              return { same: true };
            }
          }
        }

        return { html: text };
      } finally {
        clearTimeout(timeout);
      }
    }

    // ── 사용자 조작(터치/스크롤/스와이프) 감지 ──
    // 손가락이 닿아 있거나 막 떼었을 때(스와이프 전환 애니메이션 포함)는
    // 요청도, 목록 갱신도 미뤄서 끊김과 엉뚱한 반영을 막는다.
    let touching = false;
    let lastInputAt = 0;
    let lastPollAt = Date.now();   // 마지막으로 서버 확인을 마친 시각(페이지를 방금 받았으므로 지금으로 시작)
    // 목록 맨 위가 화면 밖(PAUSE_SCROLL_PX 초과)이면 폴링을 아예 멈춘다. 새 글은 맨 위에 붙으므로 안 보이는 동안은 확인할 필요가 없다.
    // 깜빡임 방지를 위해 다시 켜는 기준은 RESUME_SCROLL_PX(더 위)로 둔다. 멈춘 동안 타이머는 예약되지 않고, 아래 트리거가 다시 깨운다.
    const PAUSE_SCROLL_PX = 700;
    const RESUME_SCROLL_PX = 600;
    let paused = window.scrollY > PAUSE_SCROLL_PX;
    let forceFetch = false;        // 다음 확인은 조작 중이어도 요청을 먼저 보낸다(반영은 조작이 끝난 뒤로 미룸)
    const kickStale = () => Math.max(1500, userBaseMs);   // 마지막 확인이 이보다 오래되면 깨울 때 즉시 확인

    function updatePaused() {
      const y = window.scrollY;
      if (paused) { if (y < RESUME_SCROLL_PX) paused = false; }
      else if (y > PAUSE_SCROLL_PX) paused = true;
    }

    // 깨우기: 묵었으면 즉시 1회 확인, 아니면(restartLoop일 때만) 남은 주기만큼 뒤로 정상 예약
    function wake(restartLoop) {
      if (!on || paused || document.hidden || checking) return;
      const age = Date.now() - lastPollAt;
      if (age >= kickStale()) {
        forceFetch = true;
        schedule(0);
      } else if (restartLoop) {
        schedule(Math.max(500, intervalFor(location.href) - age));
      }
    }

    const markInput = () => { lastInputAt = Date.now(); };

    document.addEventListener('touchstart', () => {
      touching = true;
      markInput();
      wake(false);   // 만지는 순간 묵은 목록이면 바로 1회 확인
    }, { passive: true, capture: true });

    const touchEnd = () => {
      touching = false;
      markInput();
    };

    document.addEventListener('touchend', touchEnd, { passive: true, capture: true });
    document.addEventListener('touchcancel', touchEnd, { passive: true, capture: true });
    window.addEventListener('scroll', () => {
      markInput();
      const was = paused;
      updatePaused();
      if (was && !paused) wake(true);   // 맨 위로 돌아옴: 묵었으면 즉시 확인, 아니면 폴링 재개
    }, { passive: true });
    document.addEventListener('pointerdown', markInput, { passive: true, capture: true });
    document.addEventListener('keydown', markInput, { passive: true, capture: true });

    // 남은 대기 시간(ms). 0이면 조작 중이 아님.
    const busyMs = () => {
      if (DCC_BRIDGE.swipeBusy()) return 300; // 깔끔 스타일 모듈의 슬라이드 전환 중
      if (touching) return 600;
      return Math.max(0, TOUCH_SETTLE - (Date.now() - lastInputAt));
    };

    // ── 갤러리/탭 전환 감지 ──
    let lastHref = location.href;
    let lastGallId = (initialGallery && initialGallery.id) || '';
    let idleStreak = 0;
    let deferred = null; // { href, html } 조작 중 도착해 나중에 반영할 응답

    // 스와이프로 URL이 바뀐 경우: 방금 목록이 새로 그려진 직후이므로
    // 즉시 다시 요청하지 않고, 갱신 상태를 초기화하며 최근 갤러리를 기록한다.
    function onNavigated() {
      lastHref = location.href;
      idleStreak = 0;
      fails = 0;
      deferred = null;
      lastPollAt = Date.now();   // 방금 새로 그려진 목록이므로 확인 기준 시각을 갱신

      const cur = parseCurrentGallery();
      if (cur && cur.id && cur.id !== lastGallId) {
        lastGallId = cur.id;
        recordCurrentGallery();
      }
    }

    window.addEventListener('popstate', () => {
      // 뒤로/앞으로 가기: 다음 확인 때 전환으로 처리됨
      idleStreak = 0;
    });

    // 확장(더보기)한 목록이거나 2페이지 이상이면 자동 새로고침은 쉰다.
    // 주소가 ?page=N 이라 N페이지를 받아 와 1페이지 줄 자리에 끼워 넣거나(개념글은 글 번호 순서가 아니라 특히), 확장된 줄과 어긋나는 일을 막는다.
    function isExpandedView() {
      try { if (Number(new URL(location.href).searchParams.get('page') || 1) > 1) return true; } catch (_) {}
      let n = 0;
      for (const el of document.querySelectorAll('ul.gall-detail-lst, table.gall_list tbody')) {
        if (el.hasAttribute('data-dcc-collapsed') || el.closest('#dc-preview-overlay')) continue;
        if (++n > 1) return true;
      }
      return false;
    }

    // ── 갱신 주기 계산 ──
    function intervalFor(href) {
      const rec = isRecommendUrl(href);
      const sc = ivScale();
      const base = (rec ? INTERVAL_REC : INTERVAL) * sc;
      const max = Math.max(base, (rec ? INTERVAL_REC_MAX : INTERVAL_MAX) * sc);
      const over = Math.max(0, idleStreak - IDLE_AFTER);
      let ms = Math.min(max, base * Math.pow(IDLE_GROWTH, over));

      // 요청 절감: 데이터 절약 모드는 확인 주기를 늘린다
      // 조작이 없는 화면(방치)이라고 해서 확인 주기를 늘리지 않는다.
      // 멀리 내려간 화면은 주기를 늘리는 대신 폴링 자체를 멈춘다(PAUSE_SCROLL_PX).
      if (navigator.connection && navigator.connection.saveData) ms *= 2;

      return Math.min(ms, 60000);
    }

    // ── 새 글 판정 ──
    function hasNewPost(liveIds, freshIds, recommend) {
      const liveMax = liveIds.length ? Math.max(...liveIds) : 0;
      const freshMax = freshIds.length ? Math.max(...freshIds) : 0;

      if (freshMax > liveMax) return true;
      if (!recommend || !liveIds.length) return false;

      // 개념글은 오래된 글이 뒤늦게 올라올 수 있다.
      // 현재 목록 범위 안에 새로 끼어든 글이 있으면 새 글로 본다.
      // (목록 맨 아래로 밀려 들어온 더 오래된 글은 제외)
      const liveMin = Math.min(...liveIds);
      const set = new Set(liveIds);

      return freshIds.some(id => !set.has(id) && id > liveMin);
    }

    // 받은 HTML을 현재 목록에 반영. { ok, newPost }
    function applyHtml(html, href) {
      const live = findBox(document);
      if (!live) return { ok: false };
      if (isExpandedView()) return { ok: true, newPost: false };

      const recommend = isRecommendUrl(href);
      const liveIds = idsOf(live);
      const liveMax = liveIds.length ? Math.max(...liveIds) : 0;

      // 빠른 경로: 원문에 현재보다 큰 글 번호가 없으면 파싱 없이 종료
      if (ONLY_NEW_POSTS && !recommend && liveMax > 0) {
        const top = htmlMaxNo(html);
        if (top > 0 && top <= liveMax) {
          return { ok: true, newPost: false };
        }
      }

      const doc = new DOMParser().parseFromString(html, 'text/html');
      const fresh = findBox(doc);
      if (!fresh) return { ok: false };

      const newPost = hasNewPost(liveIds, idsOf(fresh), recommend);

      if (!ONLY_NEW_POSTS || newPost) {
        sync(live, fresh);
      }

      return { ok: true, newPost };
    }

    // ── 새 글 확인 및 목록 반영 ──
    async function refresh() {
      if (checking) return { ok: true };

      checking = true;

      const href = location.href;

      try {
        let html;

        if (deferred && deferred.href === href) {
          html = deferred.html;
          deferred = null;
        } else {
          deferred = null;

          // 전체 탭이고 현재 목록 최댓값을 알면, 응답을 앞부분만 받고 새 글이 없으면 끊는다
          let probeMax = 0;
          if (ONLY_NEW_POSTS && !isRecommendUrl(href)) {
            const live = findBox(document);
            if (live) {
              const ids = idsOf(live);
              probeMax = ids.length ? Math.max(...ids) : 0;
            }
          }

          const res = await getHTML(href, probeMax);

          // 요청 중 갤러리/탭이 바뀌었다면 이 응답은 버린다(다른 목록에 섞이는 것 방지)
          if (location.href !== href) {
            return { ok: true, discarded: true };
          }

          if (res.same) return { ok: true, newPost: false };   // 새 글 없음: 반영할 것이 없으니 조작 중 보류도 필요 없다
          html = res.html;
        }

        // 요청 중 갤러리/탭이 바뀌었다면 이 응답은 버린다(다른 목록에 섞이는 것 방지)
        if (location.href !== href) {
          return { ok: true, discarded: true };
        }

        // 응답이 오는 사이 조작이 시작되었다면 반영을 미룬다
        if (busyMs() > 0) {
          deferred = { href, html };
          return { ok: true, deferred: true };
        }

        return applyHtml(html, href);
      } catch (error) {
        return {
          ok: false,
          status: error && error.status,
          retryAfter: error && error.retryAfter
        };
      } finally {
        checking = false;
      }
    }

    // ── 다음 확인 예약 ──
    function schedule(delay) {
      clearTimeout(timer);

      if (!on) return;

      timer = setTimeout(loop, delay);
    }

    const jitter = () => 0.9 + Math.random() * 0.2;

    // ── 확인 루프 ──
    async function loop() {
      timer = null;

      const force = forceFetch;
      forceFetch = false;

      if (!on || document.hidden) return; // 복귀 시 visibilitychange가 다시 예약
      updatePaused();
      if (paused) return;                 // 목록 맨 위가 화면 밖: 예약 없이 멈춤(맨 위 복귀·탭 복귀·터치가 다시 깨움)
      if (navigator.onLine === false) return; // 오프라인: 'online' 이벤트가 다시 예약
      if (DCC_BRIDGE.previewOpen()) { schedule(1500); return; } // 미리보기를 보는 동안 목록 요청 중단
      if (isExpandedView()) { schedule(intervalFor(location.href) * jitter()); return; }   // 확장한 목록은 건드리지 않는다
      const limited = DCC_BRIDGE.rateLimitMs();
      if (limited > 0) { schedule(limited + 500); return; }     // 요청 제한(429) 중엔 함께 쉼

      // 조작 중이면 끝날 때까지 대기
      // (깨우기로 온 확인은 요청을 먼저 보내고, 반영만 조작이 끝난 뒤로 미룬다. 이미 보류된 응답이 있으면 기다린다)
      const wait = busyMs();
      if (wait > 0 && (!force || deferred)) {
        schedule(Math.max(250, wait));
        return;
      }

      // 갤러리/탭이 전환된 직후: 방금 그려진 목록이므로 이번 확인은 건너뜀
      if (location.href !== lastHref) {
        onNavigated();
        schedule(intervalFor(location.href) * jitter());
        return;
      }

      const start = Date.now();
      const href = location.href;

      // 깔끔 스타일 모듈이 같은 URL을 방금 받아 둔 경우(탭 전환 재검증 등) 중복 요청 생략
      if (!deferred && !force) {
        const age = DCC_BRIDGE.cacheAge(href);
        const every = intervalFor(href);
        if (age < every * 0.8) {
          schedule(Math.max(500, every * jitter() - age));
          return;
        }
      }

      const result = await refresh();

      let delay;

      if (result.discarded) {
        // 요청 도중 전환됨 → 전환 처리 후 정상 주기로
        onNavigated();
        delay = intervalFor(location.href) * jitter();
      } else if (result.ok) {
        fails = 0;

        if (!result.deferred) {
          lastPollAt = Date.now();
          DCC_BRIDGE.markFresh(href); // 탭 캐시 스냅샷이 "방금 확인한 목록"으로 기록되게 함
          if (result.newPost) idleStreak = 0;
          else idleStreak++;
        }

        // 조작 때문에 미뤄진 경우는 조작이 끝나는 대로 곧바로 반영
        delay = result.deferred
          ? Math.max(250, busyMs())
          : intervalFor(href) * jitter();
      } else {
        fails++;
        if (result.status === 429) DCC_BRIDGE.noteRateLimit(30000);

        const rec = isRecommendUrl(href);
        const backoff = Math.min(
          MAX_BACKOFF,
          (rec ? INTERVAL_REC : INTERVAL) * ivScale() * Math.pow(2, fails)
        );

        delay = Math.max(
          result.retryAfter || 0,
          backoff
        );
      }

      // 숨겨진 사이 끝난 요청이면 예약하지 않음 (복귀 시 재개)
      if (document.hidden) return;

      schedule(Math.max(500, delay - (Date.now() - start)));
    }

    // ── 탭 비활성화/복귀 처리 ──
    let hiddenAt = 0;

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        clearTimeout(timer);
        timer = null;
      } else if (on) {
        fails = 0;
        idleStreak = 0;
        updatePaused();
        wake(true);   // 탭 복귀: 묵었으면 즉시 1회 확인, 아니면 남은 주기로 재개(멈춤 상태면 아무것도 안 함)
      }
    });

    window.addEventListener('online', () => {
      if (on && !document.hidden && !paused) schedule(800);
    });

    // 최초 확인: 방금 페이지를 받았으므로 첫 요청은 한 주기 뒤로 (로드 직후 중복 요청 방지)
    schedule(intervalFor(location.href) * jitter());
  });
})();

  // ════════════════════════════════════════════════
  // 모듈 3: 제목 미리보기 (읽음 표시·본문 미디어·댓글)
  // ════════════════════════════════════════════════
(() => {
  'use strict';

  const CACHE_TTL = 10 * 60 * 1000;
  const REQUEST_GAP = 850;
  const COMMENT_GAP = 350;
  const RATE_LIMIT_COOLDOWN = 30000;
  const SERVER_ERROR_COOLDOWN = 10000;
  const MAX_CACHE = 80;
  const DISMISS_DISTANCE = 105;
  // 세로 스크롤 놓은 뒤 관성: 손가락 추적은 네이티브, 놓은 뒤 플링만 이 값으로 조절한다 (브라우저 기본 플링이 너무 빠를 때)
  const JS_FLING = false;          // false: 놓은 뒤 관성도 브라우저 네이티브(가장 부드러움, 속도 조절 불가) / true: 아래 값으로 직접 구현(메인 스레드 사용, 끊길 수 있음)
  const FLING_GAIN = 1.15;         // 놓는 속도 배율 (낮을수록 덜 날아간다)
  const FLING_MAXV = 3.4;          // 최대 속도(px/ms)
  const FLING_FRICTION = 0.95;     // 16ms당 속도 유지율 (낮을수록 빨리 멈춘다)
  const FLING_TAKEOVER_V = 0.15;   // 이보다 느리게 놓으면 브라우저에 맡긴다
  const MAX_DRAG = 240;
  const READ_KEY = 'dc_preview_read_posts_v230';
  const MAX_READ_POSTS = 1000;
  const GUEST_CRED_KEY = 'dc_preview_guest_cred_v1';
  let writeMode = 'guest'; // 'guest'(유동) | 'member'(고닉)
  // 로그인 여부: 글 페이지/현재 화면에서 방금 읽은 값이 우선이고(null=아직 못 읽음), 그 전에는 저장된 로그인 정보로 판단한다.
  let memberLoggedIn = null;
  const hasMemberLogin = () => memberLoggedIn !== null ? memberLoggedIn
    : !!(memberId || memberNick || loadMemberNick() || extractMemberUserId(document, '') || extractMemberNick(document, ''));
  const MEMBER_NICK_KEY = 'dc_preview_member_nick_v1';
  let memberNick = '';     // 로그인된 닉네임 (글 페이지/현재 화면에서 읽고, 못 읽으면 마지막으로 읽은 값)
  const modeHint = () => writeMode === 'guest'
    ? '유동 모드: 입력한 닉네임·비밀번호로 비로그인 작성됩니다.'
    : '고닉 모드: 로그인 계정으로 작성됩니다.';

  const READ_LINK_SELECTOR = 'a.lt,a.subject,a.subjectin,a.subject-add,.gall_tit a,.gall_subject a,.gall-detail-lnktb a';
  const COMMENT_SELECTOR = '.view_comment,.comment_box,.comment_wrap,.cmt_wrap,.cmt_list,.reply_box,.reply_list';
  const REPLY_CONTAINER_SELECTOR = '.reply_wrap,.reply_box,.reply_list,.cmt_reply,.cmt_reple,.reple_list,.comment_reply,.ub-reply-list';
  const COMMENT_ITEM_SELECTOR = '.all-comment-lst li,.comment-lst li,.cmt_list li,li.comment,li.comment-add,li.cmt,li.cmt-add,li.ub-content,tr.ub-content';
  const COMMENT_REPLY_CLASS = /(?:^|[\s_-])(?:comment-add|cmt-add|reply|reple|recomment|re_cmt|comment-reply)(?:$|[\s_-])/i;
  const COMMENT_TEXT_SELECTOR = '.usertxt,.comment_text,.comment_txt,.reply_text,.txt';
  const COMMENT_WRITER_SELECTOR = '.nickname,.nick,.gall_writer,.writer,.ub-writer,.user_nick';
  const COMMENT_DATE_SELECTOR = '.date-line,.date,.time,.ub-date,.comment_date';
  const BADGE_SELECTOR = 'img,svg,i,em,[class*="badge"],[class*="icon"],[class*="emblem"],[class*="lv"],[class*="nikcon"],[class*="sp-"]';

  const postCache = new Map();
  const commentCache = new Map();
  const inFlight = new Map();
  const commentInFlight = new Map();

  let requestQueue = Promise.resolve();
  let lastRequestAt = 0;
  let rateLimitUntil = 0;
  let requestSequence = 0;
  let overlay = null;
  let lightbox = null;
  let hideTimer = 0;
  let readObserver = null;
  let readPaused = false;
  let activePost = null;
  let openingKey = '';
  let readPostOrder = [];
  let readPostSet = new Set();

  let bounceRaf = 0;   // 젤리 스프링 rAF
  let resetPanelMotion = null;           // 패널의 터치·탄성 상태를 한 번에 초기화 (createOverlay가 채움)
  let vpRaf = 0, raiseRaf = 0, raiseStartAt = 0, vvChangeAt = 0, raisePred = false, lastTouchMoveAt = 0;
  let kbPredictH = 0, kbPredictUntil = 0;   // 기억한 키보드 높이로 미리 계산한 '키보드가 뜬 뒤의 패널 높이'와 그 유효 시한

  // ── 키보드 높이 기억 ──
  // 키보드가 열릴 때 줄어든 뷰포트 높이를 측정해 저장해 두고(방향별), 다음부터는 키보드가 뜨기도 전에
  // '키보드가 올라올 것'을 알고 바로 목표 위치로 빠르게 이동한다. (파이어폭스는 뷰포트 변화 알림이 늦어서 필요)
  const KB_KEY = 'dc_preview_kb_h_v1';
  const kbOrient = () => (window.innerHeight >= window.innerWidth ? 'p' : 'l');
  const loadKbH = () => { try { const n = parseInt(localStorage.getItem(`${KB_KEY}_${kbOrient()}`) || '', 10); return n >= 120 && n <= 800 ? n : 0; } catch (_) { return 0; } };
  let kbH = loadKbH();            // 기억해 둔 키보드 높이(px). 0이면 아직 모름
  let kbClosedH = 0;              // 키보드가 닫혀 있을 때의 뷰포트 높이
  let kbSaveTimer = 0, kbClosedTimer = 0, kbPending = 0;
  const curVvH = () => Math.round(window.visualViewport ? window.visualViewport.height : window.innerHeight);
  const kbIsOpen = () => !!kbClosedH && curVvH() < kbClosedH - 100;
  function trackKeyboard(h, typing) {
    if (typing) {
      clearTimeout(kbClosedTimer); kbClosedTimer = 0;
      if (!kbClosedH) return;
      const d = kbClosedH - h;
      if (d < 120) return;
      kbPending = d;
      clearTimeout(kbSaveTimer);   // 키보드 애니메이션이 끝나 값이 안정된 뒤에만 저장
      kbSaveTimer = setTimeout(() => {
        kbSaveTimer = 0;
        if (kbPending >= 120 && kbPending <= 800) {
          kbH = kbPending;
          try { localStorage.setItem(`${KB_KEY}_${kbOrient()}`, String(kbH)); } catch (_) {}
        }
      }, 350);
    } else {
      clearTimeout(kbClosedTimer);   // 닫히는 중간 높이를 '닫힌 높이'로 착각하지 않도록 잠시 뒤 확정
      kbClosedTimer = setTimeout(() => { kbClosedTimer = 0; kbClosedH = curVvH(); kbH = kbH || loadKbH(); }, 500);
    }
  }
  let readPending = new Set(), readRaf = 0;

  let replyTarget = null;
  let editTarget = null;   // 댓글 수정 중인 댓글 { id, text, guestNick, guestPw }
  let commentSubmitting = false;
  let commentDeleting = false;
  let displayedCommentState = null;
  let selectedCommentPage = 1;
  let commentFetchSeq = 0;
  let viewportListenerBound = false;

  // ── 뒤로가기(history) 연동 ──
  // 미리보기 창 / 확대 이미지 / 미리보기에서 연 사이트의 '디시콘 보기' 창을 열 때마다 같은 주소의 history 항목을 하나씩 쌓고,
  // 뒤로가기를 누르면 가장 위(나중에 연) 창부터 하나씩 닫는다. 버튼·ESC·당겨서 닫기로 닫을 때는 쌓은 항목을 조용히 되돌린다.
  // 라이트 모드(야간모드 꺼짐)에서는 미리보기도 밝은 배경 + 검은 글자
  function pvDarkCls() { return document.documentElement.getAttribute('data-dcc-theme') === 'light' ? '' : 'darkmode'; }
  const pvLayers = [];          // 쌓인 창 이름: 'preview' | 'lightbox' | 'conview' (아래가 먼저 열린 것)
  let pvTouchedAt = 0;          // 마지막으로 미리보기 history 항목을 쌓거나 되돌리거나 팝한 시각 (다른 모듈이 popstate 를 가려내는 데 쓴다)
  const pvIgn = [];             // 우리가 직접 일으킨 history.go() 로 오는 popstate 는 무시한다 (go 가 아무 일도 안 하는 경우를 위해 1초 뒤 만료)
  let conViewEl = null, conViewTimer = 0;
  function pvIgnoreNext() {
    pvTouchedAt = Date.now();
    const t = { id: 0 };
    t.id = setTimeout(() => { const i = pvIgn.indexOf(t); if (i >= 0) pvIgn.splice(i, 1); }, 1000);
    pvIgn.push(t);
  }
  function pvPush(name) {
    pvTouchedAt = Date.now();
    try { history.pushState({ dccPv: name }, '', location.href); pvLayers.push(name); } catch (_) {}
  }
  // name 과 그 위에 쌓인 항목을 한꺼번에 되돌린다 (창은 이미 닫혔거나 곧 닫을 때 쓴다)
  function pvRemoveLayer(name) {
    const i = pvLayers.lastIndexOf(name);
    if (i < 0) return;
    const n = pvLayers.length - i;
    pvLayers.length = i;
    pvIgnoreNext();
    try { history.go(-n); } catch (_) {}
  }
  function stopConViewWatch() { clearInterval(conViewTimer); conViewTimer = 0; conViewEl = null; }
  // 사이트가 띄운 '디시콘 보기' 창 닫기: 닫기 버튼이 있으면 누르고, 그래도 보이면 숨긴다
  function hideConView() {
    const el = conViewEl;
    stopConViewWatch();
    if (!el || !el.isConnected) return;
    try { el.querySelector('[class*="close"],[class*="btn_x"],[aria-label*="닫기"],[title*="닫기"]')?.click(); } catch (_) {}
    setTimeout(() => {
      try { if (el.isConnected && getComputedStyle(el).display !== 'none') el.style.setProperty('display', 'none'); } catch (_) {}
    }, 80);
  }
  // 미리보기 안에서 새로 뜬 사이트 창을 한 겹으로 등록하고, 사이트 쪽 버튼으로 닫히면 history 항목도 정리한다
  function trackConView(el) {
    if (!overlay?.classList.contains('dc-visible')) return;
    try { const r = el.getBoundingClientRect(); if (r.width < 100 || r.height < 60) return; } catch (_) { return; }
    if (pvLayers.includes('conview')) { conViewEl = el; return; }
    conViewEl = el;
    pvPush('conview');
    clearInterval(conViewTimer);
    let miss = 0;
    conViewTimer = setInterval(() => {
      const e = conViewEl;
      let gone = !e || !e.isConnected;
      if (!gone) { try { const cs = getComputedStyle(e); gone = cs.display === 'none' || cs.visibility === 'hidden' || !e.getClientRects().length; } catch (_) { gone = true; } }
      if (!gone) { miss = 0; return; }
      if (++miss < 2) return;
      stopConViewWatch();
      pvRemoveLayer('conview');
    }, 350);
  }
  // 미리보기를 열고 닫을 때 쌓고 되돌리는 history 항목의 popstate 는 우리 것이다. 사이트의 popstate 처리기(목록을 주소의 페이지 기준으로 다시 그리는 등)가
  // 이걸 '목록 이동'으로 받아들여 확장해 둔 목록을 바꿔 놓지 못하게 여기서 끊는다. (캡처 단계로 등록해 사이트 리스너보다 먼저 받는다)
  function onPvPop(e) {
    pvTouchedAt = Date.now();
    if (pvIgn.length) { clearTimeout(pvIgn.shift().id); e.stopImmediatePropagation(); return; }
    if (!pvLayers.length) {
      // 이미 닫은 창의 항목으로 '앞으로가기' 해서 온 경우: 바로 되돌려 보낸다
      if (e.state && e.state.dccPv) { pvIgnoreNext(); try { history.back(); } catch (_) {} e.stopImmediatePropagation(); }
      return;
    }
    e.stopImmediatePropagation();
    const top = pvLayers.pop();
    if (top === 'lightbox') closeLightbox(true);
    else if (top === 'conview') hideConView();
    else if (top === 'cmtmenu') closeCmtMenu(true);
    else if (top === 'nickpop') closeNickPop(true);
    else if (top === 'preview') closePreview(true);
  }

  // 통합 스크립트의 다른 모듈과 공유: 미리보기 열림 여부 / 요청 제한(429) 상태
  DCC_BRIDGE.previewOpen = () => !!overlay?.classList.contains('dc-visible');
  DCC_BRIDGE.pvHistoryBusy = () => pvIgn.length > 0 || pvLayers.length > 0 || Date.now() - pvTouchedAt < 1500;   // 리스너 실행 순서와 상관없이 판정되도록 시각도 같이 본다
  DCC_BRIDGE.rateLimitMs = () => Math.max(0, rateLimitUntil - Date.now());
  DCC_BRIDGE.noteRateLimit = (ms) => { rateLimitUntil = Math.max(rateLimitUntil, Date.now() + ms); };
  DCC_BRIDGE.canPreview = (href) => !!(isDcinsideUrl(href) && getPostInfo(href));
  DCC_BRIDGE.openPreview = (href, opts = {}) => {
    const info = isDcinsideUrl(href) ? getPostInfo(href) : null;
    if (!info) return false;
    openPreview(new URL(href, location.href).href, info, '', null, {}, opts);
    return true;
  };

  let tsSitekey = '0x4AAAAAAFnu-j0ARvXIPncF';
  let tsWidgetId = null;
  let tsToken = '';
  let tsRenderedAt = 0;
  let tsTokenAt = 0;
  let tsAction = 'comment';
  let tsWaiting = false;
  let tokenUses = 0;            // 현재 토큰으로 등록에 성공한 횟수
  let tokenReusable = null;     // 서버가 토큰 재사용을 허용하는가 (null=아직 모름, 두 번째 성공이면 true, 재사용 실패면 false)
  let humanAutoRetry = false;   // 사람 확인을 새로 거친 뒤의 자동 재등록인가 (무한 반복 방지)
  const TOKEN_MAX_AGE = 270000; // 토큰은 약 5분 유효 → 그 전까지만 재사용
  let humanNeeded = false;   // 서버가 사람 확인을 요구한 적이 있는가 (그때부터 이 미리보기 세션에서는 등록 때마다 확인)
  const HUMAN_REQ_RE = /사람|봇|비정상|자동\s*등록|turnstile|captcha|robot|보안\s*(?:확인|인증|문자)|인증이\s*필요|확인이\s*필요/i;
  let tsConfigDone = false;
  let tsState = 'pending';
  let tsFirstFocusAt = 0;
  let humanChecking = false;
  let humanCheckTimer = 0;
  let credSaveTimer = 0;

  const PW = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const touchDist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);   // 두 손가락 사이 거리 (핀치 확대용)
  const norm = v => String(v || '').replace(/\s+/g, ' ').trim();
  const pad2 = n => String(n).padStart(2, '0');
  const samePost = (a, b) => !!(a && b && a.type === b.type && a.id === b.id && a.no === b.no);
  const postKey = info => `${info.type}:${info.id}:${info.no}`;
  const commentPageKey = (info, page) => `${postKey(info)}:p${page}`;
  const getMobilePostUrl = info => `https://m.dcinside.com/board/${encodeURIComponent(info.id)}/${info.no}`;

  const parseJsonMaybe = value => {
    if (value && typeof value === 'object') return value;
    try { return JSON.parse(String(value || '')); } catch (_) { return null; }
  };

  // ── 로그인(고닉) 닉네임: 글 페이지 HTML → 현재 화면 → 마지막 저장값 순서로 찾는다 ──

  const NICK_BAD = /^(?:디시인사이드|DCINSIDE|dcinside|로그인|로그아웃|닉네임|비밀번호|회원가입|글쓰기|등록|댓글|유동|고닉|고정닉|내\s*정보|마이|마이갤로그|갤로그|MY|my|마이너|미니|인물|갤러리)$/;
  const NICK_REJECT = /로그아웃|로그인|차단|식별|코드|갤러리|[<>]/;
  const NICK_TAIL = /\s*(?:님|갤로그).*$/;
  const NICK_HEAD = /^\s*(?:닉네임|NICK)\s*[:：]?\s*/i;
  const nickOk = v => {
    const t = norm(String(v || '')).replace(NICK_TAIL, '').replace(NICK_HEAD, '').trim();
    return t && t.length <= 30 && !NICK_BAD.test(t) && !NICK_REJECT.test(t) ? t : '';
  };
  // 내 갤로그 링크 (상단 계정 영역). 링크 글자는 '마이갤로그'일 수 있어, 주소로 갤로그 페이지를 받아 닉네임을 읽는다.
  function extractGallogUrl(doc) {
    for (const a of doc?.querySelectorAll?.('a[href*="gallog.dcinside.com/"]') || []) {
      if (a.closest('.all-comment-lst,.comment-lst,.cmt-lst,.comment-list,#comment_list,[class*="comment-lst"],.reply-lst,.gallview-tit-box,.gall_writer,.ub-writer,.gall-detail-lnktb,.gall-detail-lst')) continue;
      const m = String(a.getAttribute('href') || '').match(/^(?:https?:)?\/\/gallog\.dcinside\.com\/[A-Za-z0-9_]+\/?(?:[?#].*)?$/);
      if (m) return a.getAttribute('href').replace(/^\/\//, 'https://');
    }
    return '';
  }
  // 댓글 목록·본문 작성자 영역의 닉네임은 로그인 계정 것이 아니므로 제외한다
  const NICK_OTHERS_SEL = '.all-comment-lst,.comment-lst,.cmt-lst,.comment-list,#comment_list,[class*="comment-lst"],[class*="cmt-lst"],.reply-lst,.gallview-tit-box,.gall_writer,.ub-writer,.gall-detail-lnktb,.gall-detail-lst';
  const MEMBER_NICK_SELS = ['.cmt-write .nick', '.cmt-write .nickname', '.cmt_write .nick', '.comment-write .nick', '.comment-write .nickname',
    '.write-nick', '.nick-box .nick', '[data-my-nick]', '[data-user-nick]', '.my-nick', '.mypage-nick', '.sub-mypage .nick', '.user-info .nick', '.user-info .nickname', '.my-info .nick', '.side-user .nick', '.usernick', '.user-nick'];
  function extractMemberNick(doc, rawHtml = '') {
    const ok = nickOk;
    const inOthers = el => !!el.closest?.(NICK_OTHERS_SEL);
    const form = doc?.querySelector?.('[name="comment_memo"]')?.closest('form');
    for (const scope of [form, doc]) {
      if (!scope?.querySelector) continue;
      for (const sel of MEMBER_NICK_SELS) {
        for (const el of scope.querySelectorAll(sel)) {
          if (scope === doc && inOthers(el)) continue;
          const v = ok(el.getAttribute?.('data-my-nick') || el.getAttribute?.('data-user-nick') || el.textContent);
          if (v) return v;
        }
      }
      const inp = scope.querySelector('input[name="name"][readonly], input[name="comment_nick"][readonly], input[name="nick"][readonly], input[name="name"][disabled]');
      const iv = ok(inp?.value) || ok(scope.querySelector('input[name="name"]:not([type="password"]),input[name="nick"],input[name="comment_nick"]')?.value);
      if (iv) return iv;
    }
    // 로그아웃 링크 주변(상단 메뉴·내 정보 박스)에서 로그인 계정 닉네임을 찾는다
    const out = doc?.querySelector ? [...doc.querySelectorAll('a[href*="logout"],button')].find(el => /로그아웃/.test(el.textContent || '') || /logout/i.test(el.getAttribute?.('href') || '')) : null;
    if (out) {
      let box = out;
      for (let i = 0; i < 4 && box?.parentElement; i++) {
        box = box.parentElement;
        for (const el of box.querySelectorAll('.nick,.nickname,.nick-name')) {
          if (el.contains(out) || inOthers(el)) continue;
          const v = ok(el.getAttribute?.('data-nick') || el.textContent);
          if (v) return v;
        }
        const gl = box.querySelector('a[href*="gallog.dcinside.com"]');
        const gv = gl && !inOthers(gl) ? ok(gl.getAttribute('data-nick') || gl.textContent) : '';
        if (gv) return gv;
      }
    }
    const m = String(rawHtml || '').match(/(?:user_?nick(?:name)?|my_?nick(?:name)?|login_?nick|member_?nick|g?nick_?name)[\"']?\s*[:=]\s*[\"']([^\"'<>]{1,30})[\"']/i);
    return m ? ok(m[1]) : '';
  }

  // 글에서 닉네임을 못 읽었을 때: 로그인 쿠키로 모바일 첫 화면을 한 번 받아 상단 계정 영역에서 읽는다 (세션당 1회)
  // 로그인 아이디(#user_id)로 갤로그를 받아 닉네임을 읽는다. 화면 DOM 에서 엉뚱한 값을 읽는 문제를 피하는 가장 확실한 방법.
  const MEMBER_ID_KEY = 'dc_preview_member_id_v1';
  let memberId = '';
  function extractMemberUserId(doc, rawHtml = '') {
    const v = doc?.querySelector?.('#user_id, input[name="user_id"], input[name="userId"]')?.value || '';
    const id = String(v || (/id=["']user_id["'][^>]*?value=["']([A-Za-z0-9_]{2,30})["']/i.exec(rawHtml) || /value=["']([A-Za-z0-9_]{2,30})["'][^>]*?id=["']user_id["']/i.exec(rawHtml) || [])[1] || '').trim();
    return /^[A-Za-z0-9_]{2,30}$/.test(id) ? id : '';
  }
  const BAD_SAVED_NICK = /^(?:디시인사이드|마이너|미니|인물|갤러리|로그인|로그아웃|마이|고닉|유동)(?:\s*갤러리)?$|차단|식별|코드/;
  function loadMemberNick() {
    let raw = String(dualGet(MEMBER_NICK_KEY) || '');
    if (BAD_SAVED_NICK.test(raw.trim())) { raw = ''; try { saveMemberNick(''); } catch (_) {} }
    return raw;
  }

  function saveMemberNick(nick) { dualSet(MEMBER_NICK_KEY, nick); }

  // ── 로그인 계정 배지 / 접속 네트워크 IP 앞자리 ──
  const DEFAULT_BADGE = 'https://nstatic.dcinside.com/dc/w/images/fix_nik.gif';
  let memberBadge = '';
  const memberBadgeUrl = () => memberBadge || DEFAULT_BADGE;

  function extractMemberBadge(doc) {
    const form = doc?.querySelector?.('[name="comment_memo"]')?.closest('form');
    for (const scope of [form, doc?.querySelector?.('.cmt-write,.comment-write,.sub-mypage,.user-info')]) {
      const im = scope?.querySelector?.('img[src*="nstatic.dcinside.com/dc/"][src*="nik.gif"]');
      const src = im?.getAttribute('src') || '';
      if (/^https?:\/\/nstatic\.dcinside\.com\/dc\/[wm]\/images\/[\w-]*nik\.gif$/i.test(src)) return src;
    }
    return '';
  }

  function updateMemberNickUI() {
    const box = overlay?.querySelector('#dc-preview-member-nick');
    if (!box) return;
    const nick = memberNick || (memberNick = loadMemberNick());
    const badge = box.querySelector('img');
    if (badge) badge.src = memberBadgeUrl();
    const txt = box.querySelector('#dc-preview-member-nick-txt');
    if (txt) txt.textContent = nick || '로그인 계정';
    box.dataset.empty = nick ? '0' : '1';
    box.style.display = writeMode === 'member' ? 'flex' : 'none';
  }

  function captureMemberNick(post) {
    const uid = post?.formMeta?.memberId || extractMemberUserId(document, '');
    if (!memberId) memberId = dualGet(MEMBER_ID_KEY);
    if (uid && uid !== memberId) {   // 다른 계정으로 로그인했으면 이전 계정의 닉네임은 버린다
      if (memberId) { memberNick = ''; saveMemberNick(''); }
      memberId = uid;
      dualSet(MEMBER_ID_KEY, uid);
    }
    const formNick = post?.formMeta?.memberNick || '';
    const pageNick = extractMemberNick(document, '');   // 화면에서 읽은 닉네임
    const n = formNick || pageNick;
    memberLoggedIn = !!(uid || n);
    if (!memberLoggedIn && writeMode === 'member') {   // 로그인 정보가 없으면 고닉 모드를 유지하지 않는다
      writeMode = 'guest';
      saveGuestCredFromFields();
    }
    if (n && n !== memberNick) { memberNick = n; saveMemberNick(n); }
    const b = post?.formMeta?.memberBadge;
    if (b && b !== memberBadge) memberBadge = b;
    updateModeUI();
    updateMemberNickUI();
  }

  // ── 닉네임/비밀번호 저장 (창이 바뀌어도 유지) ──

  let guestPwMem = '';   // 비밀번호는 저장하지 않고 이 페이지가 열려 있는 동안만 기억한다

  function loadGuestCred() {
    const d = parseJsonMaybe(dualGet(GUEST_CRED_KEY));
    return { nick: String(d?.nick || ''), pw: guestPwMem, mode: d?.mode === 'member' ? 'member' : 'guest' };
  }

  function saveGuestCred(nick, pw) {
    clearTimeout(credSaveTimer); credSaveTimer = 0;
    guestPwMem = String(pw || '');
    const raw = JSON.stringify({ nick: String(nick || ''), mode: writeMode });
    dualSet(GUEST_CRED_KEY, raw);
  }
  // 입력칸에 적힌 유동 닉네임·비밀번호를 지금 바로 저장한다
  function saveGuestCredFromFields() {
    saveGuestCred(
      overlay?.querySelector('#dc-preview-guest-nick')?.value || '',
      overlay?.querySelector('#dc-preview-guest-pw')?.value || ''
    );
  }

  // 입력할 때마다 저장하면 GM_setValue(확장 프로그램 통신)가 키 입력마다 돌아 버벅인다.
  // 입력이 잠시 멈추거나 칸을 벗어날 때 한 번만 저장한다.
  function scheduleSaveGuestCred() {
    clearTimeout(credSaveTimer);
    credSaveTimer = setTimeout(flushGuestCred, 400);
  }

  function flushGuestCred() {
    if (!credSaveTimer) return;
    saveGuestCredFromFields();
  }

  function applyGuestCred() {
    if (!overlay) return;
    flushGuestCred();
    const cred = loadGuestCred();
    const nickEl = overlay.querySelector('#dc-preview-guest-nick');
    const pwEl = overlay.querySelector('#dc-preview-guest-pw');
    if (nickEl) nickEl.value = cred.nick;
    if (pwEl) pwEl.value = cred.pw;
    writeMode = cred.mode === 'member' && !hasMemberLogin() ? 'guest' : cred.mode;
    updateModeUI();
  }

  // 고닉/유동 아이콘: 버튼 한가운데에 겹쳐 놓고, 전환할 때는 옛 아이콘이 반으로 갈라져 흩어지고 새 아이콘이 양쪽에서 합쳐진다.
  function makeModeIcon() {
    const w = document.createElement('span');
    w.className = 'dc-mic';
    if (writeMode === 'member') {
      const img = document.createElement('img');
      img.src = memberBadgeUrl(); img.alt = '고닉';
      w.appendChild(img);
    } else {
      const sp = document.createElement('span');
      sp.className = 'dc-ip';
      sp.textContent = '유동';
      w.appendChild(sp);
    }
    return w;
  }
  function splitModeIcon(btn, oldIcon, newIcon) {
    // 위에서 아래로 금이 가고, 두 쪽이 아래 모서리를 축으로 벌어지며 떨어진다. 그 자리에 새 아이콘이 튀어나온다.
    const base = 'translate(-50%,-50%)';
    const crack = document.createElement('span');
    crack.style.cssText = 'position:absolute;left:50%;top:0;width:2px;height:100%;margin-left:-1px;border-radius:1px;background:linear-gradient(#fff,rgba(255,255,255,.55));box-shadow:0 0 6px rgba(255,255,255,.9);transform-origin:50% 0;pointer-events:none;';
    const half = (clip, origin) => { const c = oldIcon.cloneNode(true); c.style.clipPath = clip; c.style.transformOrigin = origin; return c; };
    const L = half('inset(0 50% 0 0)', '0% 100%'), R = half('inset(0 0 0 50%)', '100% 100%');
    oldIcon.remove();
    newIcon.style.opacity = '0';
    btn.append(L, R, newIcon, crack);
    crack.animate([{ transform: 'scaleY(0)', opacity: 1 }, { transform: 'scaleY(1)', opacity: 1, offset: .7 }, { transform: 'scaleY(1)', opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' }).onfinish = () => crack.remove();
    const o = { duration: 300, delay: 90, easing: 'cubic-bezier(.5,0,.9,.6)', fill: 'both' };
    const fall = (dx, rot) => [{ transform: `${base} rotate(0deg)`, opacity: 1 }, { transform: `translate(calc(-50% + ${dx}px),calc(-50% + 7px)) rotate(${rot}deg)`, opacity: 0 }];
    L.animate(fall(-9, -16), o).onfinish = () => { L.remove(); R.remove(); };
    R.animate(fall(9, 16), o);
    newIcon.animate([{ opacity: 0, transform: `${base} scale(.55)` }, { opacity: 1, transform: `${base} scale(1)` }], { duration: 240, delay: 260, easing: 'cubic-bezier(.2,.9,.3,1.3)', fill: 'both' }).onfinish = () => { newIcon.style.opacity = ''; };
  }
  function updateModeUI(animate = false) {
    const btn = overlay?.querySelector('#dc-preview-mode');
    if (btn) {
      btn.dataset.mode = writeMode;
      btn.title = writeMode === 'guest' ? '유동 (누르면 고닉으로 전환)' : '고닉 (누르면 유동으로 전환)';
      const old = btn.querySelector(':scope > .dc-mic');
      const icon = makeModeIcon();
      btn.querySelectorAll(':scope > :not(.dc-mic)').forEach(n => n.remove());
      if (animate && old && !matchMedia('(prefers-reduced-motion: reduce)').matches && btn.animate) {
        btn.querySelectorAll(':scope > .dc-mic').forEach(n => { if (n !== old) n.remove(); });
        splitModeIcon(btn, old, icon);
      } else {
        btn.querySelectorAll(':scope > .dc-mic').forEach(n => n.remove());
        btn.appendChild(icon);
      }
    }
    const gNick = overlay?.querySelector('#dc-preview-guest-nick');
    const gPw = overlay?.querySelector('#dc-preview-guest-pw');
    if (gNick) gNick.style.display = writeMode === 'guest' ? '' : 'none';   // 고닉 모드에서는 같은 자리에 고닉 닉네임 칸이 들어온다
    if (gPw) gPw.classList.toggle('dc-pw-hide', writeMode !== 'guest');       // 비밀번호 칸만 나타났다 사라진다
    updateMemberNickUI();
  }

  function toggleWriteMode() {
    if (writeMode === 'guest' && !hasMemberLogin()) { setWriteStatus('로그인 정보가 없어 고닉 모드로 전환할 수 없습니다. 로그인 후 다시 시도해주세요.', true); return; }
    writeMode = writeMode === 'guest' ? 'member' : 'guest';
    saveGuestCredFromFields();
    updateModeUI(true);
    syncDcconToMode();
    showVerifyHelp(false);
    setWriteStatus(modeHint());
  }

  // ── 날짜 포맷 ──

  function formatDateTime(raw, includeYearOnTimeOnly = false) {
    const s = norm(raw);
    if (!s) return '';
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = pad2(now.getMonth() + 1);
    const curDay = pad2(now.getDate());
    const inferYear = mm => (Number(mm) > now.getMonth() + 1 ? curYear - 1 : curYear);

    let m = s.match(/(\d{2,4})[./-](\d{1,2})[./-](\d{1,2})\s+(\d{1,2}):(\d{2})(?::\d{2})?/);
    if (m) return `${m[1].length === 2 ? `20${m[1]}` : m[1]}.${pad2(m[2])}.${pad2(m[3])} ${pad2(m[4])}:${pad2(m[5])}`;

    m = s.match(/(?:^|\s)(\d{1,2})[./-](\d{1,2})\s+(\d{1,2}):(\d{2})(?::\d{2})?/);
    if (m) return includeYearOnTimeOnly ? `${inferYear(m[1])}.${pad2(m[1])}.${pad2(m[2])} ${pad2(m[3])}:${pad2(m[4])}` : `${pad2(m[1])}.${pad2(m[2])} ${pad2(m[3])}:${pad2(m[4])}`;

    m = s.match(/(\d{2,4})[./-](\d{1,2})[./-](\d{1,2})/);
    if (m) return `${m[1].length === 2 ? `20${m[1]}` : m[1]}.${pad2(m[2])}.${pad2(m[3])}`;

    m = s.match(/(?:^|\s)(\d{1,2})[./-](\d{1,2})(?:\s|$)/);
    if (m && includeYearOnTimeOnly) return `${inferYear(m[1])}.${pad2(m[1])}.${pad2(m[2])}`;

    m = s.match(/(\d{1,2}):(\d{2})(?::\d{2})?/);
    if (m) return includeYearOnTimeOnly ? `${curYear}.${curMonth}.${curDay} ${pad2(m[1])}:${pad2(m[2])}` : `${pad2(m[1])}:${pad2(m[2])}`;

    return s;
  }

  // ── 네트워크 & 캐시 ──

  async function pageFetch(o) {
    const headers = {};
    for (const [k, v] of Object.entries(o.headers || {})) {
      if (!/^(?:origin|referer|cookie|host)$/i.test(k)) headers[k] = v;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), o.timeout || 20000);
    try {
      const rp = (PW.fetch || fetch).call(PW, o.url, {
        method: o.method || 'GET',
        headers,
        body: o.data,
        credentials: 'same-origin',
        ...((o.method || 'GET') === 'GET' ? { cache: 'no-store' } : {}),
        ...(o.referrer ? { referrer: o.referrer, referrerPolicy: 'unsafe-url' } : {}),
        signal: ctrl.signal
      });
      const r = await rp;
      const text = await r.text();
      return { status: r.status, responseText: text, response: text, finalUrl: r.url };
    } catch (e) {
      throw new Error(e?.name === 'AbortError' ? '요청 시간이 초과됐습니다.' : '네트워크 요청에 실패했습니다.');
    } finally {
      clearTimeout(timer);
    }
  }

  function runQueuedRequest(options, gap = REQUEST_GAP, allowNon2xx = false) {
    // skipIf: 큐에서 기다리는 사이 더 이상 필요 없어진 요청(다른 글로 이동·미리보기 닫힘)은 보내지 않는다.
    const { skipIf, urgent, ...reqOptions } = options;
    const exec = async () => {
      if (skipIf?.()) throw new Error('요청이 취소됐습니다.');
      // urgent: 사용자가 직접 누른 작업(댓글 등록 등)은 간격 대기 없이 바로 보낸다. 요청 제한 쿨다운만 지킨다.
      const wait = urgent
        ? Math.max(rateLimitUntil - Date.now(), 0)
        : Math.max(gap - (Date.now() - lastRequestAt), rateLimitUntil - Date.now(), 0);
      if (wait > 0) await sleep(wait);
      if (skipIf?.()) throw new Error('요청이 취소됐습니다.');
      lastRequestAt = Date.now();

      // m.dcinside.com 에서는 브라우저 자체 fetch로 요청한다. (로그인 쿠키 없는 비로그인 요청만 GM 사용)
      const viaBrowser = !reqOptions.anonymous && location.hostname === 'm.dcinside.com';
      const res = viaBrowser
        ? await pageFetch(reqOptions)
        : await new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
              ...reqOptions,
              withCredentials: !reqOptions.anonymous,
              onload: resolve,
              onerror: () => reject(new Error('네트워크 요청에 실패했습니다.')),
              ontimeout: () => reject(new Error('요청 시간이 초과됐습니다.')),
              onabort: () => reject(new Error('요청이 취소됐습니다.'))
            });
          });

      if (res.status === 429) {
        rateLimitUntil = Date.now() + RATE_LIMIT_COOLDOWN;
        throw new Error('디시인사이드 요청 제한입니다. 잠시 후 다시 시도해주세요.');
      }
      // 서버가 불안정할 때(502/503/504)는 잠시 쉬었다가 다음 요청을 보낸다.
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        rateLimitUntil = Math.max(rateLimitUntil, Date.now() + SERVER_ERROR_COOLDOWN);
      }
      if (!allowNon2xx && (res.status < 200 || res.status >= 300)) {
        throw new Error(`요청 실패 (HTTP ${res.status})`);
      }
      return res;
    };
    if (urgent) return exec();   // 큐를 거치지 않음 (lastRequestAt은 exec 안에서 갱신되어 뒤따르는 일반 요청 간격은 유지)
    const task = requestQueue.then(exec);
    requestQueue = task.catch(() => {});
    return task;
  }

  // ── 비로그인(쿠키 없음) 요청 ──

  function mergeSetCookie(jar, headerText) {
    const text = String(headerText || '');
    const re = /^set-cookie:\s*(.+)$/gim;
    let m;
    while ((m = re.exec(text))) {
      for (const piece of m[1].split(/,(?=\s*[^;,=\s]+=)/)) {
        const first = piece.split(';')[0];
        const i = first.indexOf('=');
        if (i < 1) continue;
        const name = first.slice(0, i).trim();
        const value = first.slice(i + 1).trim();
        const attrs = piece.toLowerCase();
        if (!value || /max-age=0|expires=thu,\s*01[ -]jan[ -]1970/.test(attrs)) jar.delete(name);
        else jar.set(name, value);
      }
    }
  }

  const jarToCookieString = jar => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');

  // jar가 있으면 로그인 쿠키를 보내지 않는 익명 요청으로 보내고, 응답의 Set-Cookie를 jar에 모은다.
  function authedRequest(options, gap, jar) {
    if (!jar) return runQueuedRequest(options, gap);
    const opts = { ...options, anonymous: true, headers: { ...(options.headers || {}) } };
    delete opts.sameOrigin;
    delete opts.referrer;
    const cookieStr = jarToCookieString(jar);
    if (cookieStr) { opts.cookie = cookieStr; opts.headers.Cookie = cookieStr; }
    return runQueuedRequest(opts, gap).then(res => {
      mergeSetCookie(jar, res.responseHeaders);
      return res;
    });
  }

  function getCache(map, key) {
    const item = map.get(key);
    if (!item) return null;
    if (Date.now() - item.time >= CACHE_TTL) { map.delete(key); return null; }
    return item.value;
  }

  function setCache(map, key, value) {
    map.delete(key);
    map.set(key, { time: Date.now(), value });
    while (map.size > MAX_CACHE) map.delete(map.keys().next().value);
  }

  function clearCommentCacheForPost(info) {
    if (!info) return;
    const key = postKey(info), prefix = `${key}:p`;
    for (const k of [...commentCache.keys()]) if (k === key || k.startsWith(prefix)) commentCache.delete(k);
    for (const k of [...commentInFlight.keys()]) if (k === key || k.startsWith(prefix)) commentInFlight.delete(k);
  }

  // ── 뷰포트 & URL/읽음 ──

  function syncOverlayViewport() {
    if (!overlay) return;
    const vv = window.visualViewport;
    const st = overlay.style;
    const set = (k, v) => { if (st[k] !== v) st[k] = v; };
    if (vv) {
      set('top', `${Math.max(0, vv.offsetTop)}px`);
      set('left', `${Math.max(0, vv.offsetLeft)}px`);
      set('width', `${vv.width}px`);
      set('height', `${vv.height}px`);
      set('right', 'auto'); set('bottom', 'auto');
    } else {
      set('top', '0px'); set('left', '0px');
      set('width', '100%'); set('height', '100%');
    }
    const real = Math.round(vv ? vv.height : window.innerHeight);
    // 예측: 키보드가 아직 안 올라왔으면, 기억해 둔 키보드 높이로 '올라온 뒤' 패널 높이를 미리 적용한다.
    // 실제 뷰포트가 예측치 근처까지 줄었거나 시한이 지나면 실측값으로 넘어간다(예측이 틀려도 자동 복구).
    let pred = 0;
    if (kbPredictUntil) {
      if (performance.now() < kbPredictUntil && real > kbPredictH + 40) pred = kbPredictH;
      else kbPredictUntil = 0;
    }
    if (pred) { if (st.getPropertyValue('--dc-ph') !== `${pred}px`) st.setProperty('--dc-ph', `${pred}px`); }
    else if (st.getPropertyValue('--dc-ph')) st.removeProperty('--dc-ph');
    const vvh = `${pred || real}px`;
    if (st.getPropertyValue('--dc-vvh') !== vvh) st.setProperty('--dc-vvh', vvh);
  }

  // 키보드가 아직 안 열려 있고 높이를 기억하고 있으면, 터치하는 순간 패널을 키보드가 뜬 뒤의 높이로 미리 줄인다.
  function predictKeyboard() {
    if (!(kbH > 0 && kbClosedH > 0) || kbIsOpen()) return false;
    kbPredictH = Math.max(200, kbClosedH - kbH);
    kbPredictUntil = performance.now() + 1500;
    syncOverlayViewport();
    setTimeout(syncOverlayViewport, 1600);   // 키보드가 끝내 안 떴으면 원래 높이로 복구
    return true;
  }

  function cancelRaise() { if (raiseRaf) { cancelAnimationFrame(raiseRaf); raiseRaf = 0; } }

  // 입력을 시작하면 ① 즉시 화면이 목표보다 살짝 더 위로 튕겨 올라가고, ② 키보드가 올라오는 동안은 그 자리를 유지하다가,
  // ③ 키보드 모션이 끝나는 시점에 정확한 위치로 매끄럽게 내려앉는다.
  // (웹은 키보드 높이를 프레임별로 알려 주지 않아, 뷰포트 크기가 바뀐 시점을 '키보드가 끝난 때'로 본다.)
  function raiseCommentWriterToMax(targetEl, { kick = true } = {}) {
    const panel = overlay?.querySelector('#dc-preview-panel');
    const writerBox = targetEl?.closest?.('#dc-preview-writer') || targetEl;
    if (!panel || !writerBox || !panel.contains(writerBox)) return;
    // 댓글 밑에 붙어 있을 땐 그 댓글이 화면 맨 위에 오게 맞춰서, 댓글을 읽으면서 쓸 수 있게 한다.
    const anchorEl = writerBox.closest?.('.dc-preview-comment,.dc-preview-reply') || writerBox;
    const now0 = performance.now();
    if (kick && raiseRaf && (raisePred || now0 - raiseStartAt < 600)) return;   // 같은 입력으로 연달아 불린 경우(터치 시작 → 포커스)
    cancelRaise();
    raiseStartAt = now0;
    const KICK_MS = 120, KICK_MIN = 22, KICK_MAX = 44;   // 튕겨 올라가는 시간 / 목표를 넘어가는 거리(px) 범위
    // 기억해 둔 키보드 높이가 있으면 패널을 먼저 '키보드가 뜬 뒤' 높이로 만들어 두고(레이아웃 선반영), 그 위에서 기존 동작을 그대로 수행한다.
    const pred = kick && predictKeyboard();
    raisePred = pred;
    const SETTLE_TAU = 110, MAX_MS = 2400;   // 정착 부드러움(클수록 느긋) / 전체 최대 시간
    const offsetNow = () => {
      const pr = panel.getBoundingClientRect();
      let d = anchorEl.getBoundingClientRect().top - (pr.top + 10);
      // 디시콘 창이 열려 있으면 창 맨 아래 닫기 버튼이 화면 안에 들어오도록 조금 더 올린다 (창 윗부분이 화면 밖으로 나가지는 않게)
      const cp = overlay.classList.contains('dc-con-open') ? overlay.querySelector('#dc-preview-con-panel') : null;
      if (cp && cp.style.display === 'block' && !panel.classList.contains('dc-x')) {
        const vv = window.visualViewport, bottom = Math.min(pr.bottom, vv ? vv.offsetTop + vv.height : innerHeight) - 8;
        const cr = cp.getBoundingClientRect();
        const need = cr.bottom - bottom, topLimit = cr.top - (pr.top + 10);
        d = Math.min(Math.max(d, need), Math.max(topLimit, 0)) ;
      }
      return d;
    };
    const s0 = panel.scrollTop, delta0 = offsetNow();
    // 이미 맨 위에 맞춰져 있으면 튕기지 않는다(타이핑 중 불필요한 스크롤/리플로우 방지).
    const kickPx = kick && Math.abs(delta0) > 2 ? Math.sign(delta0) * Math.min(KICK_MAX, Math.max(KICK_MIN, Math.abs(delta0) * 0.12)) : 0;
    const D1 = delta0 + kickPx;
    // 튕김은 rAF를 기다리지 않고 호출 즉시(터치 핸들러 안에서) 동기적으로 적용한다 → 키보드/렌더 지연과 무관하게 터치하는 순간 튀어오른다.
    if (kickPx) panel.scrollTop = s0 + D1;
    let last = now0, calm = 0, settling = !kickPx;
    const VV_QUIET_MS = 130;     // 뷰포트 높이 변화가 이만큼 멈추면 키보드 모션이 끝난 것으로 본다
    const NO_KB_MS = 480;        // 이 시간이 지나도 뷰포트가 안 변하면(키보드가 이미 열려 있음) 바로 정착
    const HARD_SETTLE_MS = 1100; // 어떤 경우에도 이 시간 뒤에는 정착 시작
    const step = now => {
      raiseRaf = 0;
      if (!overlay?.classList.contains('dc-visible') || !anchorEl.isConnected) return;
      const el = now - now0, dt = Math.min(50, Math.max(0, now - last)) || 16; last = now;
      syncOverlayViewport();
      // 키보드 모션 끝 감지: 입력 시작 후 뷰포트 높이가 바뀌기 시작했고, 그 변화가 VV_QUIET_MS 동안 멈췄을 때.
      // (튕김은 키보드와 무관하게 입력 즉시 시작한다. 키보드가 올라오는 동안엔 튕긴 위치를 유지한다.)
      if (!settling && el >= KICK_MS) {
        const kbMoved = vvChangeAt > now0;
        if (pred || (kbMoved && now - vvChangeAt > VV_QUIET_MS) || (!kbMoved && el > NO_KB_MS) || el > HARD_SETTLE_MS) settling = true;   // 예측 모드: 레이아웃이 이미 최종 상태라 튕김(KICK_MS) 직후 바로 정착
      }
      if (!settling) {
        if (Math.abs(panel.scrollTop - (s0 + D1)) > 1) panel.scrollTop = s0 + D1;      // 키보드가 올라오는 동안 튕긴 위치 유지(브라우저 자동 스크롤 상쇄)
      } else {
        const delta = offsetNow();
        if (Math.abs(delta) > 1.5) {
          calm = 0;
          let move = delta * (1 - Math.exp(-dt / SETTLE_TAU));
          if (Math.abs(move) < 0.6) move = Math.sign(delta) * Math.min(0.6, Math.abs(delta));   // 끝자락에서도 멈추지 않게
          panel.scrollTop += move;
        } else if ((calm += dt) >= 200 && (!pred || (vvChangeAt > now0 && now - vvChangeAt > VV_QUIET_MS) || el > 900)) return;   // 예측 모드: 키보드 모션이 끝날 때까지 위치 유지(브라우저 자동 스크롤 상쇄)
      }
      if (el < MAX_MS) raiseRaf = requestAnimationFrame(step);
    };
    raiseRaf = requestAnimationFrame(step);
  }

  function bindViewportEvents() {
    if (viewportListenerBound) return;
    viewportListenerBound = true;
    let lastVvHeight = 0;
    const onViewportChange = () => {
      if (vpRaf) return;
      vpRaf = requestAnimationFrame(() => {
        vpRaf = 0;
        if (!overlay?.classList.contains('dc-visible')) return;
        syncOverlayViewport();
        // 키보드가 열리고 닫혀 뷰포트 높이가 바뀔 때만 입력창을 다시 끌어올린다.
        // (타이핑 중 발생하는 뷰포트 scroll 이벤트마다 올리면 끊김의 원인이 된다.)
        const h = window.visualViewport ? Math.round(window.visualViewport.height) : window.innerHeight;
        const prevH = lastVvHeight;
        const heightChanged = Math.abs(h - lastVvHeight) > 1;
        lastVvHeight = h;
        if (!heightChanged) return;
        // 키보드가 내려가는 중(높이 증가)이면 입력창을 다시 끌어올리지 않는다. 포커스(커서)가 남아 있어도 화면은 자유롭게 스크롤돼야 한다.
        // 입력 중 여분 공간(dc-typing/dc-room)도 키보드가 완전히 내려가면 걷어서 아래쪽 빈 공간이 남지 않게 한다.
        if (prevH && h > prevH) {
          cancelRaise();
          if (!kbIsOpen()) overlay.classList.remove('dc-typing', 'dc-room');
          vvChangeAt = performance.now();
          return;
        }
        const act = document.activeElement;
        trackKeyboard(h, !!(act && overlay.contains(act) && /^(?:TEXTAREA|INPUT)$/.test(act.tagName)));
        vvChangeAt = performance.now();
        // 손가락으로 스크롤하는 중에 생긴 뷰포트 높이 변화(주소창 접힘/펼침 등)는 키보드가 아니므로 화면을 끌어올리지 않는다.
        if (vvChangeAt - lastTouchMoveAt < 500) return;
        if (raiseRaf) return;   // 튕김→정착 진행 중이면 그쪽이 이 시점을 '키보드 끝'으로 쓴다
        const active = document.activeElement;
        if (active && overlay.contains(active) && /^(?:TEXTAREA|INPUT)$/.test(active.tagName)) raiseCommentWriterToMax(active, { kick: false });
      });
    };
    window.visualViewport?.addEventListener('resize', onViewportChange);
    window.visualViewport?.addEventListener('scroll', onViewportChange);
    window.addEventListener('resize', onViewportChange);
  }

  function getPostInfo(input) {
    try {
      const url = new URL(input, location.href);
      const m = url.pathname.match(/^\/(board|mgallery|mini|person)\/([^/]+)\/(\d+)\/?$/);
      if (m) return { type: m[1], id: m[2], no: m[3] };
      const id = url.searchParams.get('id') || url.searchParams.get('gallery_id') || '';
      const no = url.searchParams.get('no') || url.searchParams.get('board_no') || '';
      if (id && /^\d+$/.test(no)) {
        const type = ['mgallery', 'mini', 'person'].find(t => url.pathname.includes(`/${t}/`)) || 'board';
        return { type, id, no };
      }
    } catch (_) {}
    return null;
  }

  function isDcinsideUrl(input) {
    try {
      const host = new URL(input, location.href).hostname;
      return host === 'dcinside.com' || host.endsWith('.dcinside.com');
    } catch (_) { return false; }
  }

  function safeHttpUrl(value, base = 'https://m.dcinside.com') {
    if (!value) return '';
    try {
      const u = new URL(value, base);
      return /^https?:$/.test(u.protocol) ? u.href : '';
    } catch (_) { return ''; }
  }

  const normalizeGalleryName = (value, fallback = '') => norm(value)
    .replace(/\s*[-|·]\s*(?:디시인사이드|커뮤니티 포털).*$/i, '')
    .replace(/\s*(?:마이너|미니|인물)?\s*갤러리\s*$/i, '')
    .trim() || fallback;

  function getGalleryName(info) {
    for (const sel of ['.gall-tit','.gall-tit-box .tit','.gall-tit-box h2','.gall_top .tit','.gallery_name','#gallery_name','.page_head .tit']) {
      const el = document.querySelector(sel);
      const name = normalizeGalleryName(el?.innerText || el?.textContent);
      if (name) return name;
    }
    const title = normalizeGalleryName(document.title);
    return title && title !== '디시인사이드' && title.length < 60 ? title : info.id;
  }

  function cleanPostTitle(title, galleryName, galleryId = '') {
    let res = norm(title);
    if (!res) return res;
    const names = new Set();
    const g = normalizeGalleryName(galleryName);
    if (g) for (const s of ['', ' 갤러리', ' 마이너 갤러리', ' 미니 갤러리', ' 인물 갤러리']) names.add(g + s);
    if (galleryId) names.add(galleryId).add(`${galleryId} 갤러리`);
    for (const name of names) {
      const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      res = res.replace(new RegExp(`\\s*(?:[-|·]\\s*)?${esc}\\s*$`, 'i'), '').trim();
    }
    return res.replace(/\s*[-|·]\s*디시인사이드\s*$/i, '').replace(/\s*[-|·]\s*(?:마이너|미니|인물)?\s*갤러리\s*$/i, '').trim();
  }

  function saveReadPost(info) {
    try {
      const key = postKey(info);
      readPostOrder = [key, ...readPostOrder.filter(k => k !== key)].slice(0, MAX_READ_POSTS);
      readPostSet = new Set(readPostOrder);
      localStorage.setItem(READ_KEY, JSON.stringify(readPostOrder));
    } catch (_) {}
  }

  function restoreReadStyles(root = document) {
    if (!readPostSet.size || !root) return;
    const list = root.nodeType === Node.ELEMENT_NODE && root.matches?.(READ_LINK_SELECTOR)
      ? [root]
      : [...(root.querySelectorAll?.(READ_LINK_SELECTOR) || [])];
    for (const a of list) {
      const info = getPostInfo(a.href);
      if (info && readPostSet.has(postKey(info))) a.setAttribute('data-dc-preview-read', '1');
    }
  }

  function startReadObserver() {
    if (readObserver || !document.body) return;
    try {
      const d = JSON.parse(localStorage.getItem(READ_KEY) || '[]');
      readPostOrder = Array.isArray(d) ? d.filter(x => typeof x === 'string') : [];
    } catch (_) { readPostOrder = []; }
    readPostSet = new Set(readPostOrder);
    restoreReadStyles();
    const flushRead = () => {
      readRaf = 0;
      const nodes = readPending; readPending = new Set();
      for (const n of nodes) if (n.isConnected) restoreReadStyles(n);
    };
    readObserver = new MutationObserver(ms => {
      if (!readPostSet.size) return;
      for (const m of ms) {
        const tEl = m.target.nodeType === 1 ? m.target : m.target.parentElement;   // 미리보기 안(댓글 수백 개 렌더링 등)은 기록 단위로 한 번에 건너뛴다
        if (tEl?.closest?.('#dc-preview-overlay,#dc-preview-lightbox')) continue;
        for (const n of m.addedNodes) {
        if (n.nodeType !== Node.ELEMENT_NODE) continue;
        // 미리보기 창 자체의 DOM 변경(본문/댓글 렌더링)은 목록 링크가 아니므로 검사하지 않는다.
        if (n.id === 'dc-preview-overlay' || n.id === 'dc-preview-lightbox' || n.closest?.('#dc-preview-overlay,#dc-preview-lightbox')) continue;
        readPending.add(n);
        }
      }
      if (readPending.size && !readRaf) readRaf = requestAnimationFrame(flushRead);
    });
    readObserver.observe(document.body, { childList: true, subtree: true });
  }

  // 미리보기가 열려 있는 동안은 아래 목록이 가려져 있으므로 감시를 끊어 둔다(댓글 수백 개를 그리는 동안 콜백이 한 번도 불리지 않는다).
  // 닫히고 창 안이 비워진 뒤에 다시 연결하고, 그 사이 바뀐 목록은 한 번에 따라잡는다.
  function pauseReadObserver() {
    if (!readObserver || readPaused) return;
    readObserver.disconnect(); readPaused = true;
  }
  function resumeReadObserver() {
    if (!readObserver || !readPaused || !document.body) return;
    readPaused = false;
    readObserver.observe(document.body, { childList: true, subtree: true });
    restoreReadStyles();
  }

  // ── 작성자/배지/미디어 정리 ──

  const isNonAuthorString = text => !text ||
    /^\d{2,4}[./-]\d{1,2}[./-]\d{1,2}/.test(text) ||
    /^\d{1,2}:\d{2}(?::\d{2})?$/.test(text) ||
    /^(?:조회|조회수|추천|비추|댓글|댓글수|답글|번호|개념|공지|설문)(?:\s*\d+|\b)/i.test(text) ||
    /^(?:\[[^\]]+\]|일반|잡담|질문|정보|공지|설문|뉴스|후기|창작|기타|토론|인증|팁|공략)$/.test(text);

  const isIpLike = val => /^(?:\d{1,3}\.){1,3}\d{1,3}$|^(?:\d{1,3}\.){1,2}\*+$|^[0-9a-f:]{4,}$/i.test(norm(val).replace(/^\(|\)$/g, ''));

  function hasFixedMemberId(el) {
    if (!el) return false;
    if (norm(el.getAttribute?.('data-uid') || '')) return true;
    return [...(el.querySelectorAll?.('[data-uid]') || [])].some(n => norm(n.getAttribute('data-uid') || ''));
  }

  function extractGuestIp(el, currentText = '') {
    if (!el || hasFixedMemberId(el)) return '';
    const candidates = [];
    const pushIp = raw => {
      const cleaned = norm(raw).replace(/^\(|\)$/g, '');
      if (cleaned && cleaned.length <= 24 && isIpLike(cleaned)) candidates.push(cleaned);
    };
    pushIp(el.getAttribute?.('data-ip'));
    el.querySelectorAll?.('*').forEach(node => {
      if (node.closest?.('.date,.date-line,.time,.ub-date,.comment_date,.gall_date')) return;
      if (node.hasAttribute?.('data-ip') || node.classList?.contains('ip') || /ip/i.test(node.className || '')) {
        pushIp(node.getAttribute?.('data-ip') || node.getAttribute?.('title') || node.textContent || '');
      }
      const ownText = norm([...node.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join(' '));
      const parenMatch = ownText.match(/\((\d{1,3}(?:\.\d{1,3}){1,3}|\d{1,3}\.\d{1,3}\.\*+)\)/);
      if (parenMatch) pushIp(parenMatch[1]);
    });
    const fullMatch = norm(currentText).match(/\((\d{1,3}(?:\.\d{1,3}){1,3}|\d{1,3}\.\d{1,3}\.\*+)\)/);
    if (fullMatch) pushIp(fullMatch[1]);
    const ip = candidates[0] || '';
    return (!ip || currentText.includes(`(${ip})`)) ? '' : `(${ip})`;
  }

  function collectExtraAuthorTags(el, currentText) {
    const tags = [];
    const pushTag = val => {
      const v = norm(val);
      if (!v || v.length > 32 || currentText.includes(v) || tags.some(t => t.includes(v))) return;
      tags.push(v.startsWith('(') ? v : `(${v})`);
    };
    const nick = norm(el.getAttribute?.('data-nick') || '');
    if (nick && !currentText.includes(nick)) tags.unshift(nick);
    const guestIp = extractGuestIp(el, currentText);
    if (guestIp) tags.push(guestIp);
    if (!hasFixedMemberId(el)) pushTag(el.getAttribute?.('data-ip'));
    el.querySelectorAll?.('*').forEach(node => {
      const val = norm(node.getAttribute('data-uid') || '');
      if (val && /^[a-z0-9_-]{2,20}$/i.test(val)) pushTag(val);
    });
    return tags.join('');
  }

  function cleanMediaNodeAttrs(root, removeSelectors = '') {
    if (removeSelectors) root.querySelectorAll(removeSelectors).forEach(n => n.remove());
    root.querySelectorAll('*').forEach(node => {
      for (const attr of [...node.attributes]) {
        const name = attr.name.toLowerCase();
        if (/^on/.test(name)) node.removeAttribute(attr.name);
        else if (['src', 'href'].includes(name)) {
          const safe = safeHttpUrl(attr.value, 'https://m.dcinside.com');
          safe ? node.setAttribute(attr.name, safe) : node.removeAttribute(attr.name);
        }
      }
      if (node.tagName === 'IMG') {
        const src = safeHttpUrl(node.getAttribute('data-src') || node.getAttribute('data-original') || node.getAttribute('src'), 'https://m.dcinside.com');
        if (src) node.setAttribute('src', src);
        node.style.cssText = 'max-height:18px;width:auto;vertical-align:middle;display:inline-block;';
      }
    });
  }

  function sanitizeBadgeElement(el) {
    const clone = el.cloneNode(true);
    cleanMediaNodeAttrs(clone, 'script,style,button,input,textarea,select,form');
    return clone.outerHTML.trim();
  }

  function extractWriterFromElement(el) {
    if (!el) return '';
    const clone = el.cloneNode(true);
    cleanMediaNodeAttrs(clone, 'script,style,button,input,textarea,select,form,.date,.date-line,.time,.ub-date,.comment_date,.gall_date,.blind,.cmt-num,.reply_num,.gall_count,.dc-preview-comment-delete');
    const text = norm(clone.textContent).replace(/\s+\(/g, '(').replace(/^작성자\s*[:·-]?\s*/i, '');
    const extra = collectExtraAuthorTags(el, text);
    if (isNonAuthorString(text) && !extra && !clone.querySelector(BADGE_SELECTOR)) return '';
    if (extra) {
      const span = document.createElement('span');
      span.className = 'dc-preview-ip-tag';
      span.textContent = extra;
      clone.append(span);
    }
    return clone.innerHTML.trim();
  }

  const pickBestWriter = elements => elements.map(extractWriterFromElement).filter(Boolean).sort((a, b) => b.length - a.length)[0] || '';

  function extractListMeta(anchor) {
    const row = anchor?.closest('li,tr,.gall-detail-lnktb');
    if (!row) return { writer: '', views: '', commentCount: '' };
    const writer = pickBestWriter([...row.querySelectorAll('.gall_writer,.ub-writer,.writer,.nickname,.nick,.user_nick')]) || pickBestWriter([...row.querySelectorAll('.ginfo li,.ginfo2 li')]);
    let views = '';
    const viewEl = row.querySelector('.gall_count');
    if (viewEl) {
      const num = String(viewEl.textContent || '').replace(/[^\d,]/g, '').trim();
      if (num) views = `조회 ${num}`;
    } else {
      for (const el of row.querySelectorAll('.ginfo li,.ginfo2 li')) {
        const m = norm(el.textContent).match(/조회수?\s*([\d,]+)/);
        if (m) { views = `조회 ${m[1]}`; break; }
      }
    }
    const cmtNum = String(row.querySelector('.reply_num,.cmt-num,.ct,.comment_num')?.textContent || '').replace(/[^\d,]/g, '').trim();
    return { writer, views, commentCount: cmtNum ? `댓글 ${cmtNum}` : '' };
  }

  function getBestImageSource(img) {
    for (const attr of ['data-animated-src','data-anim-src','data-gif','data-original','data-lazy-src','data-src','src']) {
      const val = img.getAttribute(attr);
      if (val && !/^(?:data:image\/|about:blank|javascript:)/i.test(val)) return val;
    }
    return '';
  }

  function getYoutubeEmbedUrl(value) {
    const safeUrl = safeHttpUrl(value);
    if (!safeUrl) return null;
    try {
      const u = new URL(safeUrl);
      const host = u.hostname.replace(/^www\./, '');
      const shorts = u.pathname.match(/^\/shorts\/([a-zA-Z0-9_-]+)/);
      if ((host === 'youtube.com' || host === 'm.youtube.com') && shorts) return { embedUrl: `https://www.youtube.com/embed/${shorts[1]}?playsinline=1`, isShort: true };
      if (host === 'youtu.be') {
        const id = u.pathname.split('/').filter(Boolean)[0];
        if (id) return { embedUrl: `https://www.youtube.com/embed/${id}?playsinline=1`, isShort: false };
      }
      if ((host === 'youtube.com' || host === 'm.youtube.com') && u.pathname === '/watch') {
        const id = u.searchParams.get('v');
        if (id) return { embedUrl: `https://www.youtube.com/embed/${id}?playsinline=1`, isShort: false };
      }
      if (host === 'youtube.com' && u.pathname.startsWith('/embed/')) return { embedUrl: u.href, isShort: false };
    } catch (_) {}
    return null;
  }

  const getYoutubeVideoId = embedUrl => {
    try { return new URL(embedUrl).pathname.match(/\/embed\/([a-zA-Z0-9_-]+)/)?.[1] || ''; } catch (_) { return ''; }
  };

  // 원본 태그의 width/height(속성 또는 px 스타일)에서 영상 크기를 읽는다. 비율을 모르면 null.
  function readMediaDims(el) {
    const num = v => { const s = String(v || '').trim(); if (!s || /%|auto/i.test(s)) return 0; const n = parseFloat(s); return n > 0 ? n : 0; };
    let w = num(el.getAttribute('width')), h = num(el.getAttribute('height'));
    if (!(w && h)) { w = num(el.style?.width); h = num(el.style?.height); }
    if (!(w && h)) {
      const m = String(el.style?.aspectRatio || '').match(/([\d.]+)\s*\/\s*([\d.]+)/);
      if (m) { w = parseFloat(m[1]); h = parseFloat(m[2]); }
    }
    return w > 0 && h > 0 ? { w, h } : null;
  }

  function applyAttrs(el, attrs, styleText = '') {
    for (const [k, v] of Object.entries(attrs)) v === null ? el.removeAttribute(k) : el.setAttribute(k, v);
    if (styleText) el.style.cssText = styleText;
  }

  const createYoutubeIframe = (embedUrl, isShort) => {
    const frame = document.createElement('iframe');
    applyAttrs(frame, {
      src: embedUrl, loading: 'lazy', allowfullscreen: '',
      allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
      referrerpolicy: 'strict-origin-when-cross-origin', 'data-dc-short': isShort ? '1' : null,
      'data-dc-w': isShort ? '9' : '16', 'data-dc-h': isShort ? '16' : '9'
    });
    return frame;
  };

  // 업로드(인코딩) 영상은 src가 data-* 속성에 들어 있는 경우가 많아, 속성 전체에서 영상/이미지 주소를 찾는다
  function findMediaAttrUrl(el, kind) {
    const re = kind === 'image' ? /\.(?:jpe?g|png|webp|gif)(?:[?#]|$)|dcimg|thumb/i : /\.(?:mp4|webm|m3u8|mov)(?:[?#]|$)|viewmovie|vod\.|\/movie/i;
    const nameRe = kind === 'image' ? /poster|thumb|img|image/i : /src|url|mp4|video|movie|file|source/i;
    for (const a of Array.from(el.attributes || [])) {
      if (!/^data-/i.test(a.name) || !nameRe.test(a.name)) continue;
      const u = safeHttpUrl(a.value);
      if (u && re.test(u)) return u;
    }
    return null;
  }

  function sanitizeContent(element, isComment = false) {
    const clone = element.cloneNode(true);
    clone.querySelectorAll('script,style,form,button,input,textarea,select,object,embed,.btn_box,.appending_file_box').forEach(e => e.remove());
    clone.querySelectorAll(isComment ? REPLY_CONTAINER_SELECTOR : `${COMMENT_SELECTOR},.gallview_head,.view_subject,.title_subject,.post_title`).forEach(e => e.remove());

    clone.querySelectorAll('*').forEach(el => {
      for (const attr of [...el.attributes]) if (/^on/i.test(attr.name)) {
        if (el.tagName === 'A' && attr.name.toLowerCase() === 'onclick' && /showBlockImg|blcok|block/i.test(attr.value)) el.setAttribute('data-dc-onclick', attr.value);   // 실제 이미지 주소가 onclick 안에만 있는 경우를 위해 보존
        el.removeAttribute(attr.name);
      }
      el.removeAttribute('contenteditable');
      if (!isComment && !['IMG', 'VIDEO', 'SOURCE', 'IFRAME'].includes(el.tagName)) {
        ['height', 'max-height', 'overflow', 'overflow-y'].forEach(p => el.style.removeProperty(p));
      }
    });

    // 매니저 차단 이미지: 원문은 차단 배너(block_img.png)만 보여 주고, 배너를 누르면 실제 이미지(a 의 data-original)가 뜬다. 배너에 실제 주소를 달아
    // 두고, 눌렀을 때 바꿔 끼운다.
    if (!isComment) {
      const isBannerUrl = (u) => /block_img|blockimg|nstatic\.dcinside|dccon_loading|loading_nobg/i.test(u || '');   // data-original 은 투명한 로딩 그림(dccon_loading_nobg200.png)이라 실제 이미지가 아니다
      const findBlockReal = (a, banner) => {   // 실제 이미지 주소: 속성 이름이 바뀌었거나 img·onclick 에 있어도 찾는다 (못 찾으면 투명한 배너가 그대로 확대됐다)
        const names = ['data-gif', 'data-original', 'data-src', 'data-url', 'data-img', 'data-image', 'data-file', 'data-lazy-src', 'data-mp4', 'href'];   // 실제 주소는 data-gif(움짤·그림), 없으면 data-mp4
        for (const el of [a, banner]) {
          if (!el) continue;
          for (const n of names) { const u = safeHttpUrl(el.getAttribute(n) || ''); if (u && !isBannerUrl(u) && !/^javascript:/i.test(el.getAttribute(n) || '')) return u; }
          const m = findMediaAttrUrl(el, 'image'); if (m && !isBannerUrl(m)) return m;
        }
        const oc = a.getAttribute('data-dc-onclick') || '';
        const mm = oc.match(/https?:\/\/[^'"\s)]+/i);
        if (mm && !isBannerUrl(mm[0])) return safeHttpUrl(mm[0]);
        return '';
      };
      clone.querySelectorAll('a.btn-img-blcok, a[class*="img-bl"], a[data-dc-onclick]').forEach(a => {
        const banner = a.querySelector('img');
        const real = findBlockReal(a, banner);
        if (banner && isBannerUrl(banner.getAttribute('src') || '')) banner.setAttribute('data-dc-blockbanner', '1');   // 실제 주소를 못 찾아도 배너는 확대하지 않는다
        if (!real || !banner) return;
        a.setAttribute('data-dc-blockimg', real);
        a.setAttribute('data-dc-blockimg-alt', a.getAttribute('alt') || '');
        banner.setAttribute('data-dc-blockbanner', '1');
      });
    }

    clone.querySelectorAll('img').forEach(img => {
      const safe = safeHttpUrl(getBestImageSource(img));
      if (!safe) return img.remove();
      const isDccon = /dccon\.php|dcimg\d*\.dcinside\.co\.kr\/dccon/i.test(safe) || img.classList.contains('written_dccon');
      const isBanner = img.getAttribute('data-dc-blockbanner') === '1';   // 차단 배너는 확대하지 않는다(누르면 실제 이미지로 바뀐다)
      applyAttrs(img, { src: safe, loading: isComment ? 'lazy' : 'eager', decoding: 'async', fetchpriority: isComment ? 'low' : 'auto', srcset: null, sizes: null, 'data-dc-original-src': safe, 'data-dc-zoomable': (isDccon || isBanner) ? null : '1', 'data-dc-dccon': isDccon ? '1' : null }, 'max-width:100%;height:auto;');
    });

    // 댓글 속 디시콘이 여러 개면 한 줄에 좌우로 붙도록, 사이를 가르는 래퍼·줄바꿈·공백을 정리한다
    if (isComment) {
      const isCon = (n) => n?.nodeType === 1 && n.tagName === 'IMG' && n.getAttribute('data-dc-dccon') === '1';
      clone.querySelectorAll('img[data-dc-dccon="1"]').forEach(img => {
        let par = img.parentElement;
        while (par && par !== clone && /^(P|DIV|SPAN)$/.test(par.tagName) && !(par.textContent || '').trim() && par.querySelectorAll('img').length === 1) {
          par.replaceWith(img); par = img.parentElement;
        }
      });
      clone.querySelectorAll('img[data-dc-dccon="1"]').forEach(img => {
        const gap = []; let n = img.nextSibling;
        while (n && ((n.nodeType === 3 && !n.textContent.trim()) || (n.nodeType === 1 && n.tagName === 'BR'))) { gap.push(n); n = n.nextSibling; }
        if (isCon(n)) gap.forEach(g => g.remove());
      });
    }

    clone.querySelectorAll('source').forEach(source => {
      const safe = safeHttpUrl(source.getAttribute('src') || source.getAttribute('data-src') || source.getAttribute('data-lazy-src'));
      safe ? applyAttrs(source, { src: safe, srcset: null }) : source.remove();
      source.removeAttribute('class');
    });

    clone.querySelectorAll('video').forEach(video => {
      const directSrc = safeHttpUrl(video.getAttribute('src') || video.getAttribute('data-src') || video.getAttribute('data-lazy-src')) || findMediaAttrUrl(video, 'video');
      const poster = safeHttpUrl(video.getAttribute('poster') || video.getAttribute('data-poster')) || findMediaAttrUrl(video, 'image');
      if (!directSrc && !video.querySelector('source[src]') && !poster) return video.remove();
      const dims = readMediaDims(video);
      applyAttrs(video, {
        src: directSrc || null, poster: poster || null, controls: '', playsinline: '', 'webkit-playsinline': '',
        preload: 'metadata', autoplay: null, loop: null, muted: null, width: null, height: null,
        'data-dc-w': dims ? String(dims.w) : null, 'data-dc-h': dims ? String(dims.h) : null
      });
      video.removeAttribute('style');   // 크기는 미리보기 CSS(--dc-ar)가 정한다
      video.removeAttribute('class');   // 사이트 전용 플레이어 CSS(절대위치·컨트롤 숨김 등)가 먹지 않게
      // 영상만 감싸는 사이트 래퍼(비율 박스·가짜 재생버튼·overflow:hidden)는 풀어서 잘림/가림을 막는다
      if (!isComment) {
        let top = video;
        for (let i = 0; i < 4; i++) {
          const par = top.parentElement;
          if (!par || par === clone || !/^(DIV|P|SPAN|A|FIGURE|CENTER)$/.test(par.tagName)) break;
          if (par.querySelectorAll('video').length !== 1 || par.querySelector('iframe,audio')) break;
          if (Array.from(par.childNodes).some(n => n !== top && (n.textContent || '').trim())) break;
          top = par;
        }
        if (top !== video) top.replaceWith(video);
      }
    });

    const existingYoutubeIds = new Set();
    clone.querySelectorAll('iframe').forEach(frame => {
      const raw = frame.getAttribute('src') || frame.getAttribute('data-src') || frame.getAttribute('data-lazy-src');
      const yt = getYoutubeEmbedUrl(raw);
      const src = yt ? yt.embedUrl : safeHttpUrl(raw);
      if (!src) return frame.remove();
      const ytId = getYoutubeVideoId(src);
      if (ytId) existingYoutubeIds.add(ytId);
      const isShort = !!(yt?.isShort || /\/shorts\//i.test(raw));
      // 유튜브는 크기 속성이 없거나 의미가 없으므로 종류로 정하고, 그 밖의 iframe은 원본 width/height를 비율로 쓴다
      const dims = isShort ? { w: 9, h: 16 } : (yt ? { w: 16, h: 9 } : readMediaDims(frame));
      applyAttrs(frame, {
        src, loading: 'lazy', allowfullscreen: '', srcdoc: null, sandbox: null, width: null, height: null,
        allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
        referrerpolicy: 'strict-origin-when-cross-origin', 'data-dc-short': isShort ? '1' : null,
        'data-dc-w': dims ? String(dims.w) : null, 'data-dc-h': dims ? String(dims.h) : null
      });
      frame.removeAttribute('style');
    });

    clone.querySelectorAll('a').forEach(a => {
      const safe = safeHttpUrl(a.getAttribute('href'));
      applyAttrs(a, { href: safe || null, target: safe ? '_blank' : null, rel: safe ? 'noopener noreferrer' : null, onclick: null });
      if (safe && !isComment && !a.querySelector('img,video,iframe')) {
        const yt = getYoutubeEmbedUrl(safe);
        const ytId = yt ? getYoutubeVideoId(yt.embedUrl) : '';
        if (yt && (!ytId || !existingYoutubeIds.has(ytId))) {
          if (ytId) existingYoutubeIds.add(ytId);
          a.insertAdjacentElement('afterend', createYoutubeIframe(yt.embedUrl, yt.isShort));
        }
      }
    });

    return clone;
  }

  // ── 게시글 파싱 & 요청 ──

  function findPostContent(doc) {
    const selectors = ['.gallview_contents','.write_div','.writing_view_box','.gall_view_contents','.view_content_wrap .write_div','.view-content','.view_content','.thum-txtin','#memo_area','#memo','.writing_view','.post_content','.content_view'];
    const candidates = [];
    for (const sel of selectors) {
      for (const el of doc.querySelectorAll(sel)) {
        if (el.closest(COMMENT_SELECTOR) || el.querySelector(COMMENT_SELECTOR)) continue;
        if (norm(el.textContent).length >= 2 || el.querySelector('img,video,iframe,audio,picture')) candidates.push(el);
      }
    }
    const deepest = candidates.filter(el => !candidates.some(o => o !== el && el.contains(o)));
    deepest.sort((a, b) => {
      const s = el => Math.min((el.textContent || '').trim().length, 5000) + el.querySelectorAll('img,video,iframe,audio,picture').length * 500;
      return s(b) - s(a);
    });
    return deepest[0] || null;
  }

  function extractPostTitle(doc) {
    for (const sel of ['.gallview-tit-box .tit','.gallview_head .title_subject','.gallview_head .subject','.gallview_head h1','.gallview_head h2','.view_subject .title_subject','.view_subject','.title_subject','.writing_view_box .title_subject','meta[property="og:title"]']) {
      const el = doc.querySelector(sel);
      const title = norm(el && (el.getAttribute('content') || el.innerText || el.textContent));
      if (title && !/^(?:글\s*)?#?\d+$/.test(title) && !/^(?:게시글|번호)\s*\d+$/.test(title)) return title;
    }
    return normalizeGalleryName(doc.title);
  }

  function extractPostWriter(doc) {
    const strictEls = [];
    for (const sel of ['.gall_writer[data-nick]','.ub-writer[data-nick]','.gallview-tit-box .nick','.gallview-tit-box .nickname','.gallview-tit-box .writer','.gallview_head .gall_writer','.gallview_head .nickname','.gallview_head .nick','.gallview_head .writer','.view_head .nick','.gall_writer .nickname','.gall_writer .nick','.gall_writer','.ub-writer']) {
      for (const el of doc.querySelectorAll(sel)) if (!el.closest(COMMENT_SELECTOR)) strictEls.push(el);
    }
    return pickBestWriter(strictEls) || pickBestWriter([...doc.querySelectorAll('.gallview-tit-box .ginfo2 li,.gallview-tit-box .ginfo li')].filter(el => !el.closest(COMMENT_SELECTOR)));
  }

  function extractPostDate(doc) {
    const candidates = [];
    for (const el of doc.querySelectorAll('.gallview-tit-box li,.ginfo2 li,.ginfo li,.gall_date,.date,.time')) {
      if (el.closest(COMMENT_SELECTOR)) continue;
      const t = norm(el.getAttribute('title') || el.textContent);
      if (/\d{2,4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}:\d{2}/.test(t)) candidates.push(t);
    }
    const picked = candidates.find(t => /\d{1,2}:\d{2}/.test(t) && /\d{1,2}[./-]\d{1,2}/.test(t)) || candidates.find(t => /\d{1,2}:\d{2}/.test(t)) || candidates[0] || '';
    return formatDateTime(picked, false);
  }

  // 원문 조각을 미리보기로 옮기는 공통 도구 (제목·정보 줄이 함께 쓴다)
  function cleanOrigClone(src, dropTit) {
    const node = src.cloneNode(true);
    node.querySelectorAll((dropTit ? '.tit, h1, h2, h3, ' : '') + 'script, style, link, iframe, select, input, textarea, form, object, embed, video, audio').forEach(n => n.remove());
    node.querySelectorAll('button').forEach(b => {   // 글자가 든 버튼(닉네임 등)은 껍데기만 벗기고 내용을 살린다
      if (b.closest('li') && /\S/.test(b.textContent)) b.replaceWith(...b.childNodes); else b.remove();
    });
    for (const el of [node, ...node.querySelectorAll('*')]) {
      {   // 닉네임의 갤로그 링크·아이디는 지우지 않고 data-dc-gallog 로 보존한다 (미리보기에서 누르면 갤로그가 열린다)
        const hv = el.getAttribute('href') || '', uv = (el.getAttribute('data-uid') || '').trim();
        if (/gallog\.dcinside\.com\/|\/gallog\//i.test(hv)) { try { el.setAttribute('data-dc-gallog', new URL(hv, 'https://m.dcinside.com').href); } catch (_) {} }
        else if (/^[A-Za-z0-9_-]{2,30}$/.test(uv) && !el.hasAttribute('data-dc-gallog')) el.setAttribute('data-dc-gallog', 'https://gallog.dcinside.com/' + encodeURIComponent(uv));
      }
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase();
        if (n === 'id' || n === 'href' || n === 'target' || n === 'name' || n.startsWith('on') || /^javascript:/i.test(a.value)) el.removeAttribute(a.name);
      }
      if (el.tagName === 'IMG' && !el.getAttribute('src')) {
        const ds = el.getAttribute('data-src') || el.getAttribute('data-original');
        if (ds) el.setAttribute('src', ds);
      }
    }
    return node;
  }
  // 원문 CSS의 자손 선택자가 맞도록 조상의 class를 입힌다
  function wrapOrigAncestors(html, el) {
    let cur = el.parentElement, depth = 0;
    while (cur && !/^(HTML|BODY)$/i.test(cur.tagName) && depth++ < 4) {
      const cls = (cur.getAttribute('class') || '').replace(/"/g, '');
      if (cls) html = `<div class="${cls} dc-pv-anc">${html}</div>`;
      cur = cur.parentElement;
    }
    return html;
  }
  // 갤러리 제목: 원문 제목 요소(.gall-tit-lnk / .gall-tit)를 조상 class째 그대로 가져온다. 못 찾으면 빈 문자열.
  function extractGalleryTitleHtml(doc) {
    try {
      const pick = sel => [...doc.querySelectorAll(sel)].find(el => !el.closest(COMMENT_SELECTOR) && !el.closest('ul.gall-detail-lst') && /\S/.test(el.textContent));
      const el = pick('.gall-tit-lnk') || pick('.gall-tit');
      if (!el) return '';
      const node = cleanOrigClone(el, false);
      if (!/\S/.test(node.textContent)) return '';
      return `<div class="${pvDarkCls()} dc-pv-infowrap">${wrapOrigAncestors(node.outerHTML, el)}</div>`;
    } catch { return ''; }
  }

  // 제목과 본문 사이의 원문 요소를 서버 HTML 그대로, 클래스·문서 위치로만 가져온다 (글자 키워드 판별·더미 대체 없음).
  // 윗줄: 제목 상자(.gallview-tit-box)에서 제목(.tit)만 뺀 것 (닉네임·배지·시간)
  // 밑줄: 문서 순서상 '제목 상자 뒤 ~ 본문 앞' 구간에 있는 정보 목록(class에 ginfo/info가 든 요소)
  // 미리보기가 같은 클래스 구조로 그려, 원문 CSS가 만든 형식(구분선·아이콘·글자 크기)이 그대로 나온다.
  // 못 가져오면 빈 문자열을 돌려주고, 미리보기는 그 자리를 비워 둔다.
  function extractPostInfoHtml(doc) {
    try {
      const inComment = el => !!el.closest(COMMENT_SELECTOR);
      const cleanClone = src => cleanOrigClone(src, false);   // 제목(.tit)도 원문 위치 그대로 둔다
      const wrap = (html, el) => wrapOrigAncestors(html, el);

      const parts = [];
      const box = [...doc.querySelectorAll('.gallview-tit-box')].find(el => !inComment(el) && /\S/.test(el.textContent));
      if (box) {
        const node = cleanClone(box);
        if (/\S/.test(node.textContent)) parts.push(wrap(node.outerHTML, box));
      }

      // 밑줄: 제목 상자 뒤 ~ 본문 앞 구간의 정보 목록만 (본문·댓글·글 목록·추천 버튼 영역은 제외)
      const content = findPostContent(doc);
      const F = Node.DOCUMENT_POSITION_FOLLOWING, P = Node.DOCUMENT_POSITION_PRECEDING;
      const between = el => {
        if (box && (box === el || box.contains(el) || !(box.compareDocumentPosition(el) & F))) return false;   // 제목 상자 뒤에 있어야 한다
        if (content && (el.contains(content) || content.contains(el) || !(content.compareDocumentPosition(el) & P))) return false;   // 본문 앞에 있어야 한다
        return true;
      };
      const skip = 'ul.gall-detail-lst, .gall-detail-lst, .thum-txtin, .write_div, .writing_view_box, .rel-pos-lst-wrap, .rel-group, #recomm_btn, .reco-cicle-lst, .reco-icon-box';
      const cands = [...doc.querySelectorAll('.ginfo2, .ginfo, [class*="ginfo"], [class*="info"]')]
        .filter(el => !inComment(el) && !el.closest(skip) && between(el) && /\S/.test(el.textContent));
      const picked = cands.filter(el => !cands.some(o => o !== el && o.contains(el)));   // 서로 포함되면 바깥 것만
      for (const el of picked) {
        const node = cleanClone(el);
        if (/\S/.test(node.textContent)) parts.push(wrap(node.outerHTML, el));
      }

      if (!parts.length) return '';
      return `<div class="${pvDarkCls()} dc-pv-infowrap">${parts.join('')}</div>`;   // darkmode: 미리보기는 항상 어두운 배경이라 원문 다크 규칙을 쓴다
    } catch { return ''; }
  }

  function extractStat(doc, selectors, regex, prefix = '') {
    for (const el of doc.querySelectorAll(selectors)) {
      if (el.closest(COMMENT_SELECTOR)) continue;
      const m = norm(el.textContent).match(regex);
      if (m) return prefix ? `${prefix} ${m[1]}` : m[0];
    }
    return '';
  }

  function extractFormMetaFromDoc(doc, rawHtml, postUrl) {
    const csrf = getCsrfToken(doc, rawHtml);
    const formEl = doc.querySelector('[name="comment_memo"]')?.closest('form') || doc.querySelector('form#comment_form, form[name="comment_form"], form.comment-write, form[id*="comment"]');
    const extraFields = [];
    formEl?.querySelectorAll('input[name]').forEach(i => {
      const type = (i.getAttribute('type') || 'text').toLowerCase();
      if (type === 'hidden' || i.classList.contains('hide-robot')) extraFields.push([i.getAttribute('name'), i.value || '']);
    });

    let boardId = formEl?.querySelector('input[name="board_id"]')?.value ?? doc.querySelector('input[name="board_id"]')?.value;
    if (boardId === undefined) boardId = (rawHtml.match(/name=["']board_id["'][^>]*?value=["']([^"']*)["']/i) || rawHtml.match(/value=["']([^"']*)["'][^>]*?name=["']board_id["']/i))?.[1] || '';

    const bestChk = formEl?.querySelector('input[name="best_chk"]')?.value ?? doc.querySelector('input[name="best_chk"]')?.value ?? (rawHtml.match(/name=["']best_chk["'][^>]*?value=["']([^"']*)["']/i)?.[1] || '');

    return {
      csrf,
      robot: getRobotField(doc),
      extraFields,
      boardId: boardId || '',
      bestChk: bestChk || '',
      memberNick: extractMemberNick(doc, rawHtml),
      memberId: extractMemberUserId(doc, rawHtml),
      memberBadge: extractMemberBadge(doc),
      postUrl
    };
  }

  // ── 원문 글자크기·페이지 표시 실측 ──
  // 서버가 준 원문 HTML(글 화면·댓글 응답)의 해당 조각을 화면 밖에 잠깐 붙여, 이미 불러와 있는 원문 CSS로 계산된 값을 읽는다.
  // 추가 요청은 없다. 읽은 값은 CSS 변수(--dco-*)로 미리보기에 반영하고, 다음 접속 때 바로 쓰도록 저장해 둔다.
  const ORIG_STYLE_KEY = 'dcc_orig_style_v1';
  const ORIG_STYLE_VER = '5.4.185';
  const ORIG_STYLE_TTL = 12 * 3600 * 1000;   // 사이트 CSS·스프라이트가 바뀌었을 수 있으니 하루 안에 다시 읽는다
  const origStyle = { rec: null, pager: null, recDone: false, pagerDone: false };
  function applyOrigStyle() {
    const rootEl = document.documentElement;
    if (!rootEl) return;
    const put = (k, v) => { if (v) rootEl.style.setProperty(k, v); };
    const r = origStyle.rec;
    if (r) { put('--dco-rec-fs', r.rec); put('--dco-mem-fs', r.mem); put('--dco-non-fs', r.non); }
    const g = origStyle.pager;
    if (g) for (const [k, v] of Object.entries(g)) put(`--dco-pg-${k}`, v);
    rootEl.classList.toggle('dco-pg-sprite', !!(g && g.prevImg && g.prevPos && g.nextImg && g.nextPos));
    rootEl.classList.toggle('dco-pg-geo', !!(g && g.numFs));
  }
  function saveOrigStyle() {
    try { localStorage.setItem(ORIG_STYLE_KEY, JSON.stringify({ v: ORIG_STYLE_VER, t: Date.now(), rec: origStyle.rec, pager: origStyle.pager })); } catch {}
    applyOrigStyle();
  }
  try {
    const saved = JSON.parse(localStorage.getItem(ORIG_STYLE_KEY) || 'null');
    // 버전이 다르거나 오래됐거나 글자 크기가 말이 안 되면 버린다
    const fsOk = v => { const n = parseFloat(v); return !!v && n >= 6 && n <= 60; };
    const sane = !!saved && saved.v === ORIG_STYLE_VER && Date.now() - (saved.t || 0) < ORIG_STYLE_TTL &&
      (!saved.rec || ['rec', 'mem', 'non'].every(k => !saved.rec[k] || fsOk(saved.rec[k]))) &&
      (!saved.pager || ['numFs', 'strongFs', 'selFs'].every(k => !saved.pager[k] || fsOk(saved.pager[k])));
    if (sane) { origStyle.rec = saved.rec || null; origStyle.pager = saved.pager || null; applyOrigStyle(); }
    else if (saved) { try { localStorage.removeItem(ORIG_STYLE_KEY); } catch {} }
  } catch {}

  // 파싱된 문서의 요소 + 조상 껍데기(class만)를 복제해 화면 밖에 붙이고 fn(복제본)을 실행한다.
  function probeOrig(el, fn) {
    if (!el || !document.body) return null;
    let node = el.cloneNode(true);
    node.querySelectorAll('script,style,link,img,iframe,video,audio,source,object,embed').forEach(n => n.remove());
    node.querySelectorAll('[id]').forEach(n => { if (!n.hasAttribute('data-dcp')) n.removeAttribute('id'); });
    let cur = el.parentElement, depth = 0;
    while (cur && !/^(HTML|BODY)$/i.test(cur.tagName) && depth++ < 10) {
      let w;
      try { w = document.createElement(cur.tagName.toLowerCase()); } catch { break; }
      const cls = cur.getAttribute('class'); if (cls) w.setAttribute('class', cls);
      w.appendChild(node); node = w; cur = cur.parentElement;
    }
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = `position:fixed;left:-99999px;top:0;width:${Math.min(document.documentElement.clientWidth || 390, 520)}px;visibility:hidden;pointer-events:none;`;
    host.appendChild(node);
    const mainStyle = document.getElementById('dcc-main-style');   // 이 스크립트의 꾸밈이 아니라 원문 CSS 값을 읽기 위해 잠깐 끈다 (동기 처리라 화면에 보이지 않는다)
    const wasOff = !!mainStyle?.disabled;
    try {
      if (mainStyle) mainStyle.disabled = true;
      document.body.appendChild(host);
      return fn(host);
    } catch { return null; }
    finally { host.remove(); if (mainStyle) mainStyle.disabled = wasOff; }
  }

  // 글 화면의 추천 영역: 개념 추천 수 / 고정닉 추천 수 / 비추천 수의 글자크기
  function captureOrigRecommend(doc) {
    if (origStyle.recDone) return;
    const ids = { rec: '#recomm_btn', mem: '#recomm_btn_member', non: '#nonrecomm_btn' };
    const base = doc.querySelector(ids.rec) || doc.querySelector(ids.non);
    if (!base) return;
    let box = base.closest('.reco-cicle-lst') || base.parentElement;
    for (let i = 0; i < 3 && box && box.parentElement && !box.querySelector(ids.non) && !box.querySelector(ids.rec + ',' + ids.mem); i++) box = box.parentElement;
    // 개념/고정닉/비추 요소가 한 조각에 다 들어오도록 가장 가까운 공통 조상을 쓴다
    const all = Object.values(ids).map(q => doc.querySelector(q)).filter(Boolean);
    let common = all[0];
    while (common && !all.every(n => common.contains(n))) common = common.parentElement;
    if (common && !/^(HTML|BODY)$/i.test(common.tagName)) box = common;
    if (!box) return;
    for (const q of Object.values(ids)) doc.querySelector(q)?.setAttribute('data-dcp', q);
    const res = probeOrig(box, host => {
      const out = {};
      for (const [k, q] of Object.entries(ids)) {
        const t = host.querySelector(`[data-dcp="${q}"]`);
        if (t) { const fs = parseFloat(getComputedStyle(t).fontSize); if (fs > 0) out[k] = `${fs}px`; }
      }
      return out;
    });
    if (res && (res.rec || res.mem || res.non)) {
      origStyle.rec = Object.assign({}, origStyle.rec || {}, res);
      origStyle.recDone = true;
      saveOrigStyle();
    }
  }

  // 댓글 응답의 페이지 표시(.paging): 숫자·선택 상자 글자크기, 화살표 크기와 스프라이트
  function captureOrigPager(doc) {
    if (origStyle.pagerDone) return;
    const pgn = doc.querySelector('.pgnum');
    const pg = pgn?.closest('.paging') || pgn?.parentElement?.parentElement;
    if (!pgn || !pg) return;
    pgn.setAttribute('data-dcp', 'num');
    pgn.querySelector('strong')?.setAttribute('data-dcp', 'strong');
    pg.querySelector('.prev')?.setAttribute('data-dcp', 'prev');
    pg.querySelector('.next')?.setAttribute('data-dcp', 'next');
    (pg.querySelector('select.sel, .sel') || null)?.setAttribute('data-dcp', 'sel');
    pg.querySelector('.sel-box label')?.setAttribute('data-dcp', 'label');
    const res = probeOrig(pg, host => {
      const q = k => host.querySelector(`[data-dcp="${k}"]`);
      const px = v => { const n = parseFloat(v); return n > 0 ? `${n}px` : ''; };
      const out = {};
      const num = q('num'), strong = q('strong'), sel = q('sel'), label = q('label'), prev = q('prev'), next = q('next');
      if (num) { const c = getComputedStyle(num); out.numFs = px(c.fontSize); out.numLs = c.letterSpacing === 'normal' ? '' : c.letterSpacing; out.numMin = px(c.minWidth); out.numMl = c.marginLeft; out.numMr = c.marginRight; }
      if (strong) { const c = getComputedStyle(strong); out.strongFs = px(c.fontSize); out.strongFw = c.fontWeight; }
      const sc = sel ? getComputedStyle(sel) : null, lc = label ? getComputedStyle(label) : null;
      const selSrc = (lc && lc.display !== 'none') ? lc : sc;   // 원문은 label 이 화면에 보이는 글자
      if (selSrc) { out.selFs = px((sc || selSrc).fontSize); out.selLs = (sc || selSrc).letterSpacing === 'normal' ? '' : (sc || selSrc).letterSpacing; }
      for (const [k, el] of [['prev', prev], ['next', next]]) {
        if (!el) continue;
        const r = el.getBoundingClientRect(); const c = getComputedStyle(el);
        out[`${k}W`] = px(r.width); out[`${k}H`] = px(r.height); out[`${k}Mx`] = k === 'prev' ? c.marginRight : c.marginLeft;
        const a = getComputedStyle(el, '::after');
        if (a && a.backgroundImage && a.backgroundImage !== 'none' && document.documentElement.classList.contains('darkmode')) {
          out[`${k}Img`] = a.backgroundImage; out[`${k}Pos`] = a.backgroundPosition; out[`${k}Size`] = a.backgroundSize;
          out[`${k}AW`] = px(a.width); out[`${k}AH`] = px(a.height);
        }
      }
      return out;
    });
    if (res && (res.numFs || res.selFs || res.prevW)) {
      origStyle.pager = res;
      origStyle.pagerDone = true;
      saveOrigStyle();
    }
  }

  // 원본 글 화면의 추천 영역(#recomm_btn = 전체 추천 수, #recomm_btn_member = 고정닉 추천 수)에서 현재 수치를 읽는다
  function extractRecommend(doc) {
    const num = el => {
      if (!el) return null;
      const m = norm(el.textContent).match(/\d[\d,]*/);
      return m ? Number(m[0].replace(/,/g, '')) : 0;
    };
    return {
      total: num(doc.querySelector('#recomm_btn')), member: num(doc.querySelector('#recomm_btn_member')), done: false,
      nonTotal: num(doc.querySelector('#nonrecomm_btn')), nonDone: false
    };
  }

  function parsePostDocument(doc, info, rawHtml = '', postUrl = '') {
    const contentEl = findPostContent(doc);
    if (!contentEl) {
      const pageText = norm(doc.body?.innerText || doc.body?.textContent);
      if (/로그인이 필요|로그인 후 이용|접근이 제한|차단된 게시물|삭제된 게시물/i.test(pageText)) throw new Error('게시글 본문 대신 로그인·접근 제한 페이지가 반환됐습니다.');
      if (/존재하지 않는 게시물|삭제된 게시글|게시물이 없습니다/i.test(pageText)) throw new Error('게시글이 삭제됐거나 현재 접근할 수 없습니다.');
      throw new Error('게시글 본문을 찾을 수 없습니다. 페이지 구조가 변경됐을 수 있습니다.');
    }
    return {
      info,
      title: extractPostTitle(doc),
      writer: extractPostWriter(doc),
      date: extractPostDate(doc),
      galleryHtml: extractGalleryTitleHtml(doc),
      infoHtml: extractPostInfoHtml(doc),
      views: extractStat(doc, '.gallview-tit-box li,.ginfo2 li,.gall_count', /조회수?\s*([\d,]+)/, '조회'),
      commentCount: extractStat(doc, '.gallview-tit-box li,.ginfo2 li,.gall_reply_num,.comment-num,.cmt-num', /댓글수?\s*([\d,]+)/, '댓글'),
      galleryName: norm(doc.querySelector('.gall-tit-lnk')?.textContent || doc.querySelector('.gall-tit')?.textContent),
      contentHtml: sanitizeContent(contentEl).innerHTML,
      recommend: ((() => { try { captureOrigRecommend(doc); } catch {} })(), extractRecommend(doc)),
      formMeta: extractFormMetaFromDoc(doc, rawHtml, postUrl || getMobilePostUrl(info))
    };
  }

  // 본문 이미지를 렌더링 전에 미리 받기 시작한다 (앞쪽 이미지가 최우선)
  const preloadedImgs = new Map();
  function preloadPostImages(post, max = 8) {
    try {
      const doc = new DOMParser().parseFromString(post.contentHtml || '', 'text/html');
      const urls = [...doc.querySelectorAll('img[src]')]
        .filter(i => i.getAttribute('data-dc-dccon') !== '1').map(i => i.getAttribute('src')).slice(0, max);
      post._imgPromises = urls.map((u, idx) => {
        if (preloadedImgs.has(u)) return preloadedImgs.get(u);
        const pr = new Promise(res => {
          const im = new Image();
          im.decoding = 'async';
          try { im.fetchPriority = idx < 3 ? 'high' : 'auto'; } catch (_) {}
          im.onload = im.onerror = () => res();
          im.src = u;
        });
        preloadedImgs.set(u, pr);
        if (preloadedImgs.size > 60) preloadedImgs.delete(preloadedImgs.keys().next().value);
        return pr;
      });
    } catch (_) { post._imgPromises = []; }
  }
  // 첫 이미지들이 도착할 때까지(최대 ms) 기다린다. 이미지가 없으면 바로 통과.
  function waitFirstImages(post, ms = 1500, n = 2) {
    const ps = (post?._imgPromises || []).slice(0, n);
    if (!ps.length) return Promise.resolve();
    return Promise.race([Promise.all(ps), sleep(ms)]);
  }

  // 목록에서 손가락/마우스를 대는 순간 글 요청을 먼저 보낸다 (클릭 전 선로딩)
  const prefetchedAt = new Map();
  // 글을 누르기 전(손가락을 대는 순간) 본문을 미리 요청하던 선로딩을 끈다. 글을 실제로 열 때만 요청한다. 다시 켜려면 true
  const PRESS_PREFETCH = false;
  function prefetchPost(info) {
    if (!PRESS_PREFETCH) return;
    try {
      const key = postKey(info);
      if (getCache(postCache, key) || inFlight.has(key)) return;
      if (Date.now() - (prefetchedAt.get(key) || 0) < 8000) return;
      if (rateLimitUntil > Date.now()) return;
      prefetchedAt.set(key, Date.now());
      fetchPostHtml(info, { urgent: true }).catch(() => {});
    } catch (_) {}
  }

  async function fetchPostHtml(info, opts = {}) {
    const key = postKey(info);
    const cached = getCache(postCache, key);
    if (cached) return cached;
    if (inFlight.has(key)) return inFlight.get(key);

    const task = (async () => {
      const mobileUrl = getMobilePostUrl(info);
      const res = await runQueuedRequest({
        method: 'GET', url: mobileUrl, timeout: 18000,
        headers: { Accept: 'text/html,application/xhtml+xml', Referer: 'https://m.dcinside.com/' },
        ...(opts.skipIf ? { skipIf: opts.skipIf } : {}),
        ...(opts.urgent ? { urgent: true } : {})
      });
      const rawHtml = String(res.responseText || '');
      const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
      const respInfo = getPostInfo(res.finalUrl || mobileUrl) || getPostInfo(doc.querySelector('link[rel="canonical"]')?.href || doc.querySelector('meta[property="og:url"]')?.content || '');
      if (!respInfo || !samePost(info, respInfo)) throw new Error('요청한 게시글과 서버 응답의 게시글 번호가 다릅니다.');
      const value = parsePostDocument(doc, info, rawHtml, mobileUrl);
      setCache(postCache, key, value);
      preloadPostImages(value);   // 렌더 전에 이미지부터 받기 시작
      return value;
    })();

    inFlight.set(key, task);
    try { return await task; } finally { inFlight.delete(key); }
  }

  // ── 댓글 파싱 ──

  function extractCommentHtml(raw) {
    if (typeof raw !== 'string') {
      if (raw && typeof raw === 'object') for (const k of ['data','html','content','result','list','comments','comment']) {
        const v = extractCommentHtml(raw[k]);
        if (v) return v;
      }
      return '';
    }
    const trimmed = raw.trim();
    if (!trimmed) return '';
    const json = parseJsonMaybe(trimmed);
    if (typeof json === 'string' || (json && typeof json === 'object')) return extractCommentHtml(json);
    return /<(?:div|li|ul|ol|span|p|section)\b/i.test(trimmed) ? trimmed : '';
  }

  const nearestItem = (node, itemSet) => {
    for (let cur = node.parentElement; cur; cur = cur.parentElement) if (itemSet.has(cur)) return cur;
    return null;
  };
  const ownQuery = (el, sel, itemSet) => [...el.querySelectorAll(sel)].find(n => nearestItem(n, itemSet) === el) || null;
  // itemSet 안의 항목들을 품고 있는 모든 조상(한 번만 계산해 재사용)
  const itemAncestorCache = new WeakMap();
  const itemAncestors = itemSet => {
    let set = itemAncestorCache.get(itemSet);
    if (!set) {
      set = new Set();
      for (const item of itemSet) for (let cur = item.parentElement; cur && !set.has(cur); cur = cur.parentElement) set.add(cur);
      itemAncestorCache.set(itemSet, set);
    }
    return set;
  };
  const pickChild = (el, idx, itemSet) => {
    const child = el.children[idx];
    if (!child || itemSet.has(child)) return null;
    return itemAncestors(itemSet).has(child) ? null : child;
  };

  function extractCommentWriterWithBadges(el, itemSet, writerNode, textEl, firstChild) {
    let baseHtml = '';
    if (writerNode) {
      baseHtml = extractWriterFromElement(writerNode) || (!isNonAuthorString(norm(writerNode.getAttribute('data-nick') || writerNode.textContent || '')) ? norm(writerNode.getAttribute('data-nick') || writerNode.textContent || '') : '');
      if (baseHtml) {
        const badgeScope = writerNode.parentElement && nearestItem(writerNode.parentElement, itemSet) === el && !writerNode.parentElement.contains(textEl) ? writerNode.parentElement : el;
        const badges = [...badgeScope.querySelectorAll(BADGE_SELECTOR)]
          .filter(b => b !== writerNode && !writerNode.contains(b) && !(textEl && textEl.contains(b)) && nearestItem(b, itemSet) === el)
          .map(sanitizeBadgeElement).filter(Boolean);
        if (badges.length) baseHtml = `${baseHtml} ${badges.join(' ')}`;
      }
    } else if (firstChild && firstChild !== textEl && !(textEl && firstChild.contains(textEl))) {
      baseHtml = extractWriterFromElement(firstChild);
    }
    if (!baseHtml) return '';
    const probe = document.createElement('div');
    probe.innerHTML = baseHtml;
    const guestIp = extractGuestIp(el, norm(probe.textContent));
    if (guestIp) {
      const span = document.createElement('span');
      span.className = 'dc-preview-ip-tag';
      span.textContent = guestIp;
      probe.append(span);
      return probe.innerHTML.trim();
    }
    return baseHtml;
  }

  function makeComment(el, itemSet) {
    const textEl = ownQuery(el, COMMENT_TEXT_SELECTOR, itemSet) || pickChild(el, 1, itemSet);
    const writerNode = ownQuery(el, COMMENT_WRITER_SELECTOR, itemSet);
    const firstChild = pickChild(el, 0, itemSet);
    const writerHtml = extractCommentWriterWithBadges(el, itemSet, writerNode, textEl, firstChild);

    const writerBox = document.createElement('div');
    writerBox.innerHTML = writerHtml;
    const writerLabel = norm(writerBox.textContent) || '댓글';
    const uidRaw = norm((writerNode?.closest?.('[data-uid]') || writerNode?.querySelector?.('[data-uid]') || el.querySelector('[data-uid]'))?.getAttribute('data-uid') || '');   // 갤로그 이동용
    let uid = /^[A-Za-z0-9_-]{2,30}$/.test(uidRaw) ? uidRaw : '';
    // 식별코드: data-uid 가 없으면 .blockCommentId[data-info] → 갤로그 링크(/gallog/식별코드) 순서로 찾는다 (이 댓글 줄에 속한 것만, 답글 칸의 것은 제외)
    if (!uid) {
      const idOk = v => /^[A-Za-z0-9_-]{2,30}$/.test(v) && !isIpLike(v);
      const own = n => n === el || nearestItem(n, itemSet) === el;
      for (const b of el.querySelectorAll('.blockCommentId[data-info]')) {
        if (!own(b)) continue;
        const v = norm(b.getAttribute('data-info') || '');
        if (idOk(v)) { uid = v; break; }
      }
      if (!uid) for (const a of el.querySelectorAll('a[href*="gallog.dcinside.com/"], a[href^="/gallog/"]')) {
        if (!own(a)) continue;
        const m = (a.getAttribute('href') || '').match(/(?:gallog\.dcinside\.com|^\/gallog)\/([A-Za-z0-9_-]{2,30})/);
        if (m && idOk(m[1])) { uid = m[1]; break; }
      }
    }
    // 댓글 메뉴용: IP(유동)와 닉네임(괄호로 붙은 IP·식별코드를 뺀 것)
    const ipParen = /[(（]\s*(\d{1,3}(?:\.\d{1,3}){1,3})\s*[)）]/;
    const ipAttr = norm(el.getAttribute('data-ip') || el.querySelector('[data-ip]')?.getAttribute('data-ip') || '').replace(/^\(|\)$/g, '');   // PC 댓글: .ub-writer[data-ip]
    const ip = uid ? '' : ((writerLabel.match(ipParen) || [])[1] || (ipAttr && isIpLike(ipAttr) ? ipAttr : ''));
    let nick = norm(writerNode?.getAttribute?.('data-nick') || el.getAttribute('data-nick') || '');   // PC 댓글: .ub-writer[data-nick]
    if (!nick) nick = norm(writerLabel).replace(/(?:\s*[(（][^)）]*[)）])+\s*$/, '');
    if (nick === '댓글') nick = '';

    const dateNode = ownQuery(el, COMMENT_DATE_SELECTOR, itemSet);
    const thirdChild = pickChild(el, 2, itemSet);
    let rawDate = dateNode ? norm(dateNode.getAttribute('title') || dateNode.textContent) : '';
    if (!rawDate && thirdChild && thirdChild !== textEl) {
      rawDate = norm([...thirdChild.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join(' ')) || (norm(thirdChild.textContent).length <= 24 ? norm(thirdChild.textContent) : '');
    }
    const date = formatDateTime(rawDate, true);

    let contentHtml = '', hasMedia = false;
    if (textEl) {
      const clean = sanitizeContent(textEl, true);
      hasMedia = !!clean.querySelector('img,video,iframe');
      contentHtml = clean.innerHTML.trim();
    }
    const contentBox = document.createElement('div');
    contentBox.innerHTML = contentHtml;
    if (!norm(contentBox.textContent) && !hasMedia && !writerHtml) return null;

    const idCandidates = [
      el.getAttribute('no'), el.getAttribute('data-no'), el.getAttribute('comment_no'), el.getAttribute('data-comment-no'),
      el.querySelector('[data-no]')?.getAttribute('data-no'), el.querySelector('[comment_no]')?.getAttribute('comment_no'), el.querySelector('[data-comment-no]')?.getAttribute('data-comment-no')
    ];
    let rawId = idCandidates.find(v => /^\d+$/.test(String(v || '').trim())) || '';
    if (!rawId) {
      for (const a of el.querySelectorAll('a[href]')) {
        const m = a.getAttribute('href')?.match(/[?&](?:no|comment_no)=(\d+)/);
        if (m) { rawId = m[1]; break; }
      }
    }

    const hasIp = /\(\d{1,3}(?:\.\d{1,3}){1,3}\)|\([0-9a-f:]{4,}\)/i.test(writerLabel) || !!el.querySelector('[data-ip], .ip');
    const delBtn = [...el.querySelectorAll('button, a, span')].find(n => nearestItem(n, itemSet) === el && /삭제|del/i.test((n.className || '') + ' ' + (n.getAttribute('onclick') || '')));
    // 원문 표시와 똑같이 맞춘다. 원문 li 의 data-type: 0 = 남의 고닉 댓글(삭제 못 함), 1 = 내 고닉 댓글, 2 = 유동 댓글(비밀번호로 삭제). 삭제
    // 메뉴(.comment-option)가 따로 붙은 댓글(매니저 등)도 삭제할 수 있다.
    const typeAttr = String(el.getAttribute('data-type') ?? '').trim();
    const optBtns = [...el.querySelectorAll('.comment-option button')].filter(n => nearestItem(n, itemSet) === el);
    const hasDelOpt = optBtns.some(b => /comment_del/.test(b.getAttribute('onclick') || '') || !!b.querySelector('.opt-del'));
    const hasModOpt = optBtns.some(b => b.classList.contains('btn-cmt-modify') || !!b.querySelector('.opt-modify'));
    const canDelete = typeAttr === '' ? true : (typeAttr === '1' || typeAttr === '2' || hasDelOpt);
    const isGuest = typeAttr === '2' ? true : typeAttr === '1' ? false : (hasIp || /pw|pass|password|comment_del_pw/i.test(delBtn?.getAttribute('onclick') || ''));
    // 댓글 수정: 원문이 내 댓글에만 data-modify-remain(남은 수정 가능 초)·data-modify-text(원문 글자)를 붙인다.
    const remain = parseInt(el.getAttribute('data-modify-remain'), 10);
    const modTextRaw = el.getAttribute('data-modify-text');
    const modifyText = modTextRaw == null ? '' : String(modTextRaw);
    const canModify = (hasModOpt || remain > 0) && !!modifyText.trim() && !(Number.isFinite(remain) && remain <= 0);
    const modifyUntil = canModify && Number.isFinite(remain) && remain > 0 ? Date.now() + remain * 1000 : 0;

    return {
      id: /^\d+$/.test(String(rawId)) ? String(rawId) : '',
      writerHtml, writerLabel, date, contentHtml, isGuest, uid, nick, ip,
      member: typeAttr === '0' || typeAttr === '1' || !!uid,   // 고정닉 댓글인가 (식별코드를 못 읽었어도 고닉이면 차단 칸에 식별코드 줄을 보인다)
      canDelete, canModify, modifyText: canModify ? modifyText : '', modifyUntil,
      isReply: false, replies: []
    };
  }

  function buildCommentTree(items, itemSet) {
    const built = new Map(), roots = [];
    let lastTop = null;
    for (const el of items) {
      const comment = makeComment(el, itemSet);
      if (!comment) continue;
      let ancestor = nearestItem(el, itemSet);
      while (ancestor && !built.has(ancestor)) ancestor = nearestItem(ancestor, itemSet);
      const isReply = !!(ancestor || COMMENT_REPLY_CLASS.test(el.className || '') || el.closest(REPLY_CONTAINER_SELECTOR));
      const parent = ancestor ? built.get(ancestor) : (lastTop && isReply ? lastTop : null);
      built.set(el, comment);
      if (parent) { comment.isReply = true; parent.replies.push(comment); }
      else { comment.isReply = isReply; roots.push(comment); if (!isReply) lastTop = comment; }
    }
    return roots;
  }

  function extractTotalCommentPages(doc, fallbackPage = 1) {
    let maxPage = Math.max(1, Number(fallbackPage) || 1);
    const pgnumMatch = doc.querySelector('.pgnum')?.textContent.match(/(\d+)\s*\/\s*(\d+)/);
    if (pgnumMatch) maxPage = Math.max(maxPage, Number(pgnumMatch[2]) || 1);
    for (const el of doc.querySelectorAll('.paging a, .pagination a, [data-page], a[href*="cpage="], button[data-page]')) {
      for (const cand of [el.getAttribute('data-page'), el.getAttribute('href')?.match(/[?&]cpage=(\d+)/)?.[1], norm(el.textContent)]) {
        if (cand && /^\d+$/.test(cand)) maxPage = Math.max(maxPage, Number(cand));
      }
    }
    return maxPage;
  }

  function parseCommentPage(responseText, requestedPage = 1) {
    const empty = { comments: [], found: 0, currentPage: requestedPage, totalPages: Math.max(1, requestedPage) };
    const html = extractCommentHtml(responseText);
    if (!html) return empty;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    try { captureOrigPager(doc); } catch {}
    let candidates = [...doc.querySelectorAll(COMMENT_ITEM_SELECTOR)];
    if (!candidates.length) candidates = [...doc.querySelectorAll('li')];
    if (!candidates.length) return empty;
    const candidateSet = new Set(candidates);
    const items = candidates.filter(el => !!ownQuery(el, COMMENT_TEXT_SELECTOR, candidateSet) || ((el.hasAttribute('no') || el.hasAttribute('data-no')) && !!pickChild(el, 1, candidateSet)));
    const match = doc.querySelector('.pgnum')?.textContent.match(/(\d+)\s*\/\s*(\d+)/);
    const totalPages = extractTotalCommentPages(doc, match ? Number(match[2]) : requestedPage);
    return {
      comments: items.length ? buildCommentTree(items, new Set(items)) : [],
      found: items.length,
      currentPage: match ? Number(match[1]) : requestedPage,
      totalPages
    };
  }

  function dedupeComment(comment, seen) {
    if (comment.id) {
      if (seen.has(comment.id)) return false;
      seen.add(comment.id);
    }
    comment.replies = comment.replies.filter(r => dedupeComment(r, seen));
    return true;
  }

  async function fetchCommentPage(info, page, urgent = false) {
    const safePage = Math.max(1, Number(page) || 1);
    const params = new URLSearchParams({ id: info.id, no: info.no, cpage: String(safePage), managerskill: '', del_scope: '1', csort: '' });
    const res = await runQueuedRequest({
      method: 'POST', url: 'https://m.dcinside.com/ajax/response-comment', data: params.toString(), timeout: 18000, referrer: getMobilePostUrl(info), urgent,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest', Origin: 'https://m.dcinside.com', Referer: getMobilePostUrl(info) }
    }, COMMENT_GAP);
    return parseCommentPage(res.responseText || res.response || '', safePage);
  }

  // force: 캐시를 무시하고 새로 받는다. 단, maxAge(ms) 이내에 받은 캐시가 있거나
  // 같은 요청이 이미 진행 중이면 그 결과를 재사용해 서버 요청을 아낀다.
  async function fetchCommentPageCached(info, page = 1, force = false, maxAge = 0, urgent = false) {
    const safePage = Math.max(1, Number(page) || 1);
    const key = commentPageKey(info, safePage);
    if (!force) {
      const cached = getCache(commentCache, key);
      if (cached) return cached;
      if (commentInFlight.has(key)) return commentInFlight.get(key);
    } else if (maxAge > 0) {
      const item = commentCache.get(key);
      if (item && Date.now() - item.time < maxAge) return item.value;
      if (commentInFlight.has(key)) return commentInFlight.get(key);
    }
    const task = (async () => {
      const result = await fetchCommentPage(info, safePage, urgent);
      const seen = new Set();
      const comments = (result.comments || []).filter(c => dedupeComment(c, seen));
      const value = {
        comments, currentPage: safePage, totalPages: Math.max(1, result.totalPages || safePage),
        found: result.found || 0, loading: false, error: ''
      };
      setCache(commentCache, key, value);
      return value;
    })();
    commentInFlight.set(key, task);
    try { return await task; } finally { if (commentInFlight.get(key) === task) commentInFlight.delete(key); }
  }

  async function loadCommentPageForActivePost(page, force = false) {
    if (!activePost?.info) return;
    const info = { ...activePost.info };
    const seq = requestSequence, fseq = ++commentFetchSeq;
    const targetPage = Math.max(1, Number(page) || 1);
    selectedCommentPage = targetPage;

    const cached = !force ? getCache(commentCache, commentPageKey(info, targetPage)) : null;
    if (cached) return updateComments({ ...cached, currentPage: targetPage, loading: false, error: '' });

    updateComments({ comments: [], currentPage: targetPage, totalPages: Math.max(targetPage, displayedCommentState?.totalPages || 1), loading: true, message: `${targetPage}페이지 댓글을 불러오는 중...` });
    try {
      const result = await fetchCommentPageCached(info, targetPage, force);
      if (seq !== requestSequence || fseq !== commentFetchSeq || !activePost || !samePost(activePost.info, info)) return;
      const resolvedTotal = Math.max(1, result.totalPages || targetPage);
      const resolvedPage = Math.min(targetPage, resolvedTotal);
      if (resolvedPage !== targetPage) {
        selectedCommentPage = resolvedPage;
        const clamped = await fetchCommentPageCached(info, resolvedPage, force);
        if (seq !== requestSequence || fseq !== commentFetchSeq) return;
        return updateComments({ ...clamped, currentPage: resolvedPage, totalPages: resolvedTotal, loading: false });
      }
      updateComments({ ...result, currentPage: resolvedPage, totalPages: resolvedTotal, loading: false });
    } catch (err) {
      if (seq !== requestSequence || fseq !== commentFetchSeq) return;
      updateComments({ comments: [], currentPage: targetPage, totalPages: Math.max(targetPage, displayedCommentState?.totalPages || 1), loading: false, error: err?.message || '댓글을 불러오지 못했습니다.', message: err?.message || '댓글을 불러오지 못했습니다.' });
    }
  }

  // ── 댓글 삭제 ──

  const closeInlineDeleteBoxes = () => overlay?.querySelectorAll('.dc-preview-del-box').forEach(el => el.remove());

  const containsCommentId = (list, id) => {
    const target = String(id || '').trim();
    return !!target && (list || []).some(c => String(c.id) === target || containsCommentId(c.replies, target));
  };

  async function requestAccessBlockKey(postUrl, csrf, tokenVerify, jar = null, urgent = false) {
    const res = await authedRequest({
      method: 'POST', sameOrigin: true, url: 'https://m.dcinside.com/ajax/access', referrer: postUrl,
      data: new URLSearchParams({ token_verify: tokenVerify }).toString(), timeout: 15000, urgent,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-CSRF-TOKEN': csrf, 'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://m.dcinside.com', Referer: postUrl
      }
    }, COMMENT_GAP, jar);
    const body = String(res.responseText || res.response || '');
    return getAccessBlockKey(body);
  }

  function parseDeleteResponse(raw) {
    const text = String(raw ?? '').trim();
    const json = parseJsonMaybe(text);
    if (json && typeof json === 'object') {
      const msg = [json.cause, json.msg, json.message, json.error].filter(v => typeof v === 'string' && v.trim()).join(' ').trim();
      if (json.result === 0 || json.result === '0' || json.success === false) {
        return { ok: false, cause: json.cause || '', msg: json.msg || '', message: msg || '댓글 삭제가 거부되었습니다.' };
      }
      if (json.result === 1 || json.result === '1' || json.success === true) {
        return { ok: true, message: msg || '댓글이 삭제되었습니다.' };
      }
    }
    return parseCommentWriteResponse(text);
  }

  async function requestDirectCommentDelete(info, commentId, guestPw = '', allowCommentNoti = false) {
    // 비로그인 댓글(비밀번호 삭제)은 쿠키 없는 인증으로 먼저 시도하고, 실패하면 기존 방식으로 진행
    let auth = null;
    if (guestPw) { try { auth = await getGuestWriteAuth(info, 'com_submitDel', true); } catch (_) { auth = null; } }
    if (!auth) auth = await getCommentWriteAuth(info, 'com_submitDel', true);
    const jar = auth.jar || null;

    const finalKey = auth.blockKey;
    if (!finalKey) throw new Error('삭제 인증 키를 받지 못했습니다.');
    // 고닉 삭제: 댓글 등록과 같이 cmtw_chk 쿠키를 심는다(유동 삭제 경로는 건드리지 않는다).
    if (!guestPw || !auth.jar) {
      try {
        if (!navigator.webdriver) {
          const exp = new Date(Date.now() + 3 * 60 * 1000).toUTCString();
          document.cookie = `cmtw_chk=${finalKey}; path=/; expires=${exp}; domain=.dcinside.com;`;
        }
      } catch (_) {}
    }

    const payload = {
      comment_no: String(commentId),
      ...(guestPw ? { commentDel_pw: guestPw } : {}),
      id: info.id,
      no: info.no,
      best_chk: auth.bestChk || '',
      board_id: auth.boardId || '',
      con_key: finalKey,
      ...(allowCommentNoti ? { mode: 'comment_noti' } : {})
    };

    const res = await authedRequest({
      method: 'POST', sameOrigin: true, url: 'https://m.dcinside.com/del/comment',
      data: new URLSearchParams(payload).toString(), referrer: auth.postUrl, timeout: 18000, urgent: true,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-CSRF-TOKEN': auth.csrf, 'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://m.dcinside.com', Referer: auth.postUrl
      }
    }, COMMENT_GAP, jar);

    const parsed = parseDeleteResponse(res.responseText || res.response || '');
    if (parsed.ok === false) {
      if (!allowCommentNoti && parsed.cause === 'comment_noti') {
        const reason = parsed.msg ? `[${parsed.msg}] ` : '';
        if (confirm(`공지글에 작성한 댓글을 5분 내 삭제 시 매니저에 의해 ${reason}사유로 차단될 수 있습니다.\n정말로 삭제하시겠습니까?`)) {
          return requestDirectCommentDelete(info, commentId, guestPw, true);
        }
        throw new Error('댓글 삭제가 취소되었습니다.');
      }
      throw new Error(parsed.message || '댓글 삭제가 거부되었습니다.');
    }

    if (parsed.ok === true) return { message: parsed.message || '댓글이 삭제되었습니다.' };

    const targetPage = Math.max(1, Number(selectedCommentPage || 1));
    clearCommentCacheForPost(info);
    const check = await fetchCommentPageCached(info, targetPage, true, 0, true);
    if (!containsCommentId(check.comments, commentId)) return { message: '댓글이 삭제되었습니다.', refreshed: true };
    throw new Error(parsed.message || '댓글 삭제 여부를 확인하지 못했습니다.');
  }

  // 목록에서 해당 댓글만 뺀 새 목록. 답글이 달린 댓글이거나 못 찾으면 null.
  function withoutComment(comments, id) {
    let hit = false, blocked = false;
    const walk = list => list.reduce((acc, c) => {
      if (String(c.id) === String(id)) {
        if (c.replies?.length) blocked = true; else { hit = true; return acc; }
      }
      acc.push(c.replies?.length ? { ...c, replies: walk(c.replies) } : c);
      return acc;
    }, []);
    const out = walk(comments || []);
    return hit && !blocked ? out : null;
  }

  async function executeCommentDelete(commentId, isGuest, guestPw, confirmBtn) {
    if (commentDeleting || !activePost?.info) return;
    const info = { ...activePost.info };
    const targetPage = Math.max(1, Number(selectedCommentPage || 1));

    commentDeleting = true;
    if (confirmBtn) { confirmBtn.disabled = true; confirmBtn.textContent = '삭제 중…'; }
    setWriteStatus('댓글을 삭제하는 중...');

    try {
      let del;
      try {
        del = await requestDirectCommentDelete(info, commentId, isGuest ? guestPw : '', false);
      } catch (firstErr) {
        // 내 고닉 댓글이 유동 댓글로 잘못 인식되어 비밀번호로 삭제를 시도한 경우: 고닉 삭제로 한 번 더 시도한다.
        if (isGuest && /비밀번호/.test(firstErr?.message || '')) {
          try { del = await requestDirectCommentDelete(info, commentId, '', false); }
          catch (_) { throw firstErr; }
        } else throw firstErr;
      }
      // 삭제 확인 과정에서 이미 목록을 새로 받았다면 다시 요청하지 않는다.
      if (!del?.refreshed) clearCommentCacheForPost(info);
      // 지워졌다는 응답을 받으면 목록 재요청을 기다리지 않고 바로 화면에서 뺀다. (답글이 달린 댓글은 서버 표시가 다를 수 있어 기존처럼 새로 받아 확인)
      const quick = (activePost && samePost(activePost.info, info) && displayedCommentState?.comments) ? withoutComment(displayedCommentState.comments, commentId) : null;
      if (quick) {
        updateComments({ ...displayedCommentState, comments: quick, loading: false, error: '' });
        closeInlineDeleteBoxes();
        setWriteStatus('댓글이 삭제되었습니다.');
      }
      // 화면에서 이미 뺐으면 확인용 목록 재요청은 생략한다 (캐시는 비워 뒀으니 다음에 열 때 새로 받는다).
      if (!quick) {
        const afterCheck = await fetchCommentPageCached(info, targetPage, !del?.refreshed, 0, true);
        if (activePost && samePost(activePost.info, info)) {
          selectedCommentPage = Math.max(1, afterCheck.currentPage || targetPage);
          updateComments({ ...afterCheck, loading: false });
        }
        closeInlineDeleteBoxes(); setWriteStatus('댓글이 삭제되었습니다.');
      }
    } catch (err) {
      guestSessionCache.delete(postKey(info));
      setWriteStatus(err?.message || '댓글 삭제 중 오류가 발생했습니다.', true);
      if (/인증|보안|로그인|차단|비밀번호|권한/i.test(err?.message || '')) showVerifyHelp(true);
    } finally {
      if (confirmBtn) { confirmBtn.disabled = false; confirmBtn.textContent = '삭제'; }
      commentDeleting = false;
    }
  }

  function handleCommentDeleteClick(btn) {
    if (commentDeleting || !activePost?.info) return;
    const commentId = btn.dataset.deleteId;
    if (!commentId || !/^\d+$/.test(commentId)) return;
    const commentCard = btn.closest('.dc-preview-comment, .dc-preview-reply');
    if (!commentCard) return;

    const existing = commentCard.querySelector(':scope > .dc-preview-del-box');
    closeInlineDeleteBoxes();
    if (existing) return;

    const isGuest = btn.dataset.deleteGuest === '1';
    const box = document.createElement('div');
    box.className = 'dc-preview-del-box';

    const okBtn = document.createElement('button');
    okBtn.type = 'button'; okBtn.className = 'dc-preview-del-confirm'; okBtn.textContent = '삭제';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button'; cancelBtn.className = 'dc-preview-del-cancel'; cancelBtn.textContent = '취소';
    cancelBtn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); box.remove(); });

    if (isGuest) {
      const pwInput = document.createElement('input');
      pwInput.type = 'password'; pwInput.maxLength = 20; pwInput.placeholder = '댓글 비밀번호 입력';
      pwInput.value = overlay?.querySelector('#dc-preview-guest-pw')?.value || '';
      const submitPw = () => {
        const pw = pwInput.value.trim();
        if (!pw) { setWriteStatus('비밀번호를 입력해야 삭제할 수 있습니다.', true); return pwInput.focus(); }
        executeCommentDelete(commentId, true, pw, okBtn);
      };
      okBtn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); submitPw(); });
      pwInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitPw(); } });
      box.append(pwInput, okBtn, cancelBtn);
      commentCard.appendChild(box);
      pwInput.focus();
    } else {
      const label = document.createElement('span'); label.textContent = '이 댓글을 삭제할까요?';
      okBtn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); executeCommentDelete(commentId, false, '', okBtn); });
      box.append(label, okBtn, cancelBtn);
      commentCard.appendChild(box);
    }
  }

  // ── 댓글 작성 인증 & Turnstile & 전송 ──

  function getCsrfToken(doc, rawHtml = '') {
    const fromDom = doc.querySelector('meta[name="csrf-token"]')?.content || doc.querySelector('meta[name="_token"]')?.content || doc.querySelector('input[name="_token"]')?.value || doc.querySelector('input[name="csrf_token"]')?.value || '';
    if (fromDom) return fromDom;
    const html = String(rawHtml || '');
    return (html.match(/name=["'](?:csrf-token|_token|csrf_token)["'][^>]*?(?:content|value)=["']([^"']+)["']/i) || html.match(/(?:content|value)=["']([^"']+)["'][^>]*?name=["'](?:csrf-token|_token|csrf_token)["']/i))?.[1] || '';
  }

  function getRobotField(doc) {
    const input = doc.querySelector('input.hide-robot, input[name*="robot"], input[name*="captcha"]');
    return input ? { name: input.name || input.getAttribute('name') || '', value: input.value || '1' } : null;
  }

  function getAccessBlockKey(data) {
    let raw = String(data || '').trim();
    let parsed = parseJsonMaybe(raw);
    if (typeof parsed === 'string') { raw = parsed.trim(); parsed = parseJsonMaybe(raw); }
    if (parsed && typeof parsed === 'object') {
      for (const v of [parsed.Block_key, parsed.block_key, parsed.con_key, parsed.key, parsed.data?.Block_key, parsed.data?.block_key, parsed.data?.con_key, parsed.result?.Block_key, parsed.result?.block_key]) {
        if (typeof v === 'string' && v.trim()) return v.trim();
      }
    }
    const m = raw.match(/["']?(?:Block_key|block_key|con_key)["']?\s*[:=]\s*["']([^"']+)["']/i);
    if (m) return m[1];
    return /^[A-Za-z0-9_\-+=/.]{12,}$/.test(raw) ? raw : '';
  }

  // 이미 받아 둔 게시글의 폼 정보를 재사용하고, 인증 키(access) 요청 1회만 보낸다.
  async function getCommentWriteAuth(info, tokenVerify = 'com_submit', urgent = false) {
    let baseMeta = activePost && samePost(activePost.info, info) && activePost.formMeta?.csrf
      ? activePost.formMeta
      : null;

    if (!baseMeta) {
      const post = await fetchPostHtml(info);
      baseMeta = post.formMeta;
    }

    if (!baseMeta?.csrf) {
      throw new Error('CSRF 토큰을 찾지 못했습니다. 원문 페이지에서 로그인 또는 인증 상태를 확인해주세요.');
    }

    const blockKey = await requestAccessBlockKey(baseMeta.postUrl, baseMeta.csrf, tokenVerify, null, urgent);
    if (!blockKey) {
      throw new Error('인증 키를 받지 못했습니다. 원문 페이지에서 확인을 완료한 뒤 다시 시도해주세요.');
    }
    return { ...baseMeta, blockKey };
  }

  // 비로그인용 세션(게시글 GET 1회)은 5분간 재사용해서 요청 수를 줄인다.
  const guestSessionCache = new Map();
  const GUEST_SESSION_TTL = 5 * 60 * 1000;

  async function getGuestSession(info, urgent = false) {
    const key = postKey(info);
    const hit = guestSessionCache.get(key);
    if (hit && Date.now() - hit.time < GUEST_SESSION_TTL) return hit.value;

    const postUrl = getMobilePostUrl(info);
    const jar = new Map();
    const res = await authedRequest({
      method: 'GET', url: postUrl, timeout: 18000, urgent,
      headers: { Accept: 'text/html,application/xhtml+xml', Referer: 'https://m.dcinside.com/' }
    }, REQUEST_GAP, jar);
    const rawHtml = String(res.responseText || '');
    const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
    const meta = extractFormMetaFromDoc(doc, rawHtml, postUrl);
    if (!meta.csrf) throw new Error('비로그인 작성용 CSRF 토큰을 찾지 못했습니다.');

    const value = { ...meta, jar, html: rawHtml };
    guestSessionCache.set(key, { time: Date.now(), value });
    while (guestSessionCache.size > 10) guestSessionCache.delete(guestSessionCache.keys().next().value);
    return value;
  }

  // 로그인 쿠키 없는 인증. 세션은 캐시, 인증 키(access)는 매번 1회 요청한다.
  async function getGuestWriteAuth(info, tokenVerify = 'com_submit', urgent = false) {
    const session = await getGuestSession(info, urgent);
    const blockKey = await requestAccessBlockKey(session.postUrl, session.csrf, tokenVerify, session.jar, urgent);
    if (!blockKey) {
      guestSessionCache.delete(postKey(info));
      throw new Error('비로그인 작성용 인증 키를 받지 못했습니다.');
    }
    return { ...session, blockKey };
  }

  // 댓글을 쓰기 시작하면(첫 입력) 등록용 인증 키를 미리 받아 둔다. 시간 제한 없이 그 키를 쓰고, 등록이 실패했을 때만 새 키로 다시 보낸다.
  let warmAuth = null;
  const warmKeyOf = (info, guest) => postKey(info) + '|' + (guest ? 'g' : 'm');
  const currentGuestMode = () => {
    if (writeMode !== 'guest') return false;
    const n = overlay?.querySelector('#dc-preview-guest-nick')?.value.trim();
    const pw = overlay?.querySelector('#dc-preview-guest-pw')?.value;
    return !!(n && pw);
  };
  function prewarmWriteAuth() {
    if (!activePost?.info || commentSubmitting || rateLimitUntil > Date.now()) return;
    const info = { ...activePost.info }, guest = currentGuestMode(), k = warmKeyOf(info, guest);
    if (warmAuth && warmAuth.k === k) return;
    const p = guest ? getGuestWriteAuth(info, 'com_submit', true) : getCommentWriteAuth(info, 'com_submit', true);
    p.catch(() => { if (warmAuth && warmAuth.p === p) warmAuth = null; });
    warmAuth = { k, time: Date.now(), p };
  }
  function takeWarmAuth(info, guest) {
    const w = warmAuth; warmAuth = null;
    return (w && w.k === warmKeyOf(info, guest)) ? w.p : null;
  }

  function parseCommentWriteResponse(raw) {
    const text = String(raw ?? '').trim();
    const strip = s => String(s).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!text) return { ok: null, message: '서버가 빈 응답을 반환했습니다.' };
    if (/^(?:1|true|ok|success)$/i.test(text)) return { ok: true, message: '처리가 완료되었습니다.' };
    if (/^(?:0|false|fail|failed|error)$/i.test(text)) return { ok: false, message: '요청이 거부되었습니다.' };
    if (/<(?:li|div)\b/i.test(text) && /usertxt|comment|cmt/i.test(text)) return { ok: true, message: '' };

    const parsed = parseJsonMaybe(text);
    if (parsed !== null && parsed !== undefined) {
      if (typeof parsed === 'string' && parsed !== text) return parseCommentWriteResponse(parsed);
      if (typeof parsed === 'number') return { ok: parsed > 0, message: parsed > 0 ? '' : '요청이 거부되었습니다.' };
      if (typeof parsed === 'boolean') return { ok: parsed, message: parsed ? '' : '요청이 거부되었습니다.' };
      if (typeof parsed === 'object') {
        const msg = strip([parsed.cause, parsed.msg, parsed.message, parsed.error, parsed.reason].filter(v => typeof v === 'string' && v).join(' '));
        const flag = [parsed.result, parsed.success, parsed.status, parsed.code].find(v => v !== undefined && v !== null);
        const s = String(flag).toLowerCase();
        if (flag !== undefined) {
          if (flag === false || flag === 0 || /^(false|fail|failed|error|0)$/.test(s)) return { ok: false, message: msg || '요청이 거부되었습니다.' };
          if (flag === true || /^(true|success|ok|1|200|\d{3,})$/.test(s)) return { ok: true, message: msg };
        }
        if (parsed.error) return { ok: false, message: msg || '요청 중 오류가 발생했습니다.' };
        if (/실패|오류|잘못|차단|인증|로그인|금지|제한|비밀번호|닉네임|도배|권한/.test(msg)) return { ok: false, message: msg };
        if (/등록|삭제|작성|성공|완료/.test(msg)) return { ok: true, message: msg };
      }
    }
    if (/등록되었습니다|삭제되었습니다|작성되었습니다|댓글이 등록|성공적으로/.test(text)) return { ok: true, message: strip(text) };
    if (/로그인|비밀번호|닉네임|인증|보안|차단|도배|금지|실패|오류|잘못|권한/.test(text)) return { ok: false, message: strip(text) };
    return { ok: null, message: '서버 응답을 확인하지 못했습니다.' };
  }

  const containsCommentText = (list, text) => {
    const target = norm(text);
    return !!target && (list || []).some(c => norm(String(c.contentHtml || '').replace(/<[^>]*>/g, ' ')).includes(target) || containsCommentText(c.replies, text));
  };

  let tsConfigP = null;
  function getTurnstileConfig(info) {   // 미리 받기와 등록이 겹쳐도 한 번만 요청한다
    if (tsConfigDone) return Promise.resolve({ sitekey: tsSitekey, action: tsAction });
    return tsConfigP || (tsConfigP = loadTurnstileConfig(info).finally(() => { tsConfigP = null; }));
  }
  async function loadTurnstileConfig(info) {
    const pick = src => {
      const t = String(src || '');
      return { action: t.match(/dcTsAction\s*=\s*["']([^"']*)["']/)?.[1] ?? null, sitekey: t.match(/dcTsSiteKey\s*=\s*["']([^"']*)["']/)?.[1] || '' };
    };
    let found = { action: typeof PW.dcTsAction === 'string' ? PW.dcTsAction : null, sitekey: typeof PW.dcTsSiteKey === 'string' ? PW.dcTsSiteKey : '' };
    if (found.action === null) {
      try {
        const post = await fetchPostHtml(info);
        found = pick(post?.contentHtml || '');
      } catch (_) {}
    }
    if (found.sitekey) tsSitekey = found.sitekey;
    if (found.action !== null) tsAction = found.action;
    tsConfigDone = true;
    return { sitekey: tsSitekey, action: tsAction };
  }

  function ensureTurnstileScript() {
    if (PW.turnstile?.render) return Promise.resolve(PW.turnstile);
    return new Promise((resolve, reject) => {
      if (!document.querySelector('script[src*="challenges.cloudflare.com/turnstile"]')) {
        const sc = document.createElement('script');
        sc.id = 'dc-preview-turnstile-api';
        sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        sc.async = true; sc.defer = true;
        sc.onerror = () => { sc.remove(); reject(new Error('사람 확인 스크립트가 차단됐습니다. 광고 차단·CSP 설정을 확인해주세요.')); };
        (document.head || document.documentElement).appendChild(sc);
      }
      const t0 = Date.now();
      const timer = setInterval(() => {
        if (PW.turnstile?.render) { clearInterval(timer); resolve(PW.turnstile); }
        else if (Date.now() - t0 > 10000) { clearInterval(timer); reject(new Error('사람 확인 스크립트를 불러오지 못했습니다.')); }
      }, 100);
    });
  }

  // 댓글 입력창에 포커스하는 순간 challenges.cloudflare.com 에 미리 연결하고(preconnect), Turnstile 스크립트와
  // 설정값(sitekey/action)만 받아 둔다. 위젯 렌더·챌린지는 시작하지 않으므로 등록을 누를 때까지 사람 확인(토큰 발급)은 일어나지 않는다.
  let tsWarmed = false;
  function warmTurnstile() {
    if (location.hostname !== 'm.dcinside.com') return;   // 사람 확인이 동작하는 곳에서만
    if (!document.querySelector('link[rel="preconnect"][href^="https://challenges.cloudflare.com"]')) {
      const l = document.createElement('link');
      l.rel = 'preconnect'; l.href = 'https://challenges.cloudflare.com'; l.crossOrigin = 'anonymous';
      (document.head || document.documentElement).appendChild(l);
    }
    if (tsWarmed || !activePost?.info) return;
    tsWarmed = true;
    Promise.all([getTurnstileConfig({ ...activePost.info }), ensureTurnstileScript()]).catch(() => { tsWarmed = false; });
  }

  // 입력창 포커스와 똑같이, 디시콘/글자콘 버튼을 누를 때도 등록용 인증 키 + Turnstile 미리 받기
  function warmWriteTokens() { prewarmWriteAuth(); warmTurnstile(); }

  function resetHumanCheck() {
    clearTimeout(humanCheckTimer); humanCheckTimer = 0;
    tsToken = ''; tsRenderedAt = tsTokenAt = 0; humanChecking = tsWaiting = false; tsState = 'pending'; tokenUses = 0;
    try { if (tsWidgetId !== null) PW.turnstile?.remove(tsWidgetId); } catch (_) {}
    tsWidgetId = null;
    const box = overlay?.querySelector('#dc-preview-turnstile');
    if (box) { box.replaceChildren(); box.style.display = 'none'; }
  }

  async function startHumanCheck(info) {
    const box = overlay?.querySelector('#dc-preview-turnstile');
    if (!box || humanChecking || tsToken) return;   // 전제: 토큰이 없을 때만 받는다 (이미 있거나 받는 중이면 아무것도 하지 않는다)
    if (location.hostname !== 'm.dcinside.com') {
      setWriteStatus('사람 확인은 m.dcinside.com 페이지에서만 동작합니다. 모바일 페이지에서 사용하거나 원문에서 작성해주세요.', true);
      showVerifyHelp(true);
      return;
    }
    humanChecking = true;
    if (tsWaiting) setWriteStatus('사람 확인을 불러오는 중...');
    const fail = msg => {
      humanChecking = false; tsToken = '';
      if (tsWaiting) { setWriteStatus(msg, true); showVerifyHelp(true); }
      tsWaiting = false;
    };
    try {
      const [cfg, turnstile] = await Promise.all([getTurnstileConfig(info), ensureTurnstileScript()]);
      box.replaceChildren(); box.style.display = 'block';
      tsToken = ''; tsRenderedAt = Date.now(); tsState = 'pending';
      tsWidgetId = turnstile.render(box, {
        sitekey: cfg.sitekey, ...(cfg.action !== null ? { action: cfg.action } : {}),
        appearance: 'interaction-only', 'refresh-expired': 'auto', language: 'ko',
        'before-interactive-callback': () => { tsState = 'interactive'; },
        callback: token => {
          tsState = tsState === 'interactive' ? 'okclick' : (tsWaiting ? 'okwait' : 'ok');
          tsToken = token; tsTokenAt = Date.now(); humanChecking = false;
          if (tsWaiting) { tsWaiting = false; setWriteStatus('확인이 끝났습니다. 댓글을 등록합니다.'); submitPreviewComment(); }
        },
        'error-callback': code => {
          const c = String(code || '');
          fail(c.startsWith('110200') ? '이 도메인에서는 사람 확인을 사용할 수 없습니다. m.dcinside.com에서 시도해주세요.' : `사람 확인에 실패했습니다. (${c || '오류'}) 원문 페이지에서 작성해주세요.`);
          return true;
        },
        'timeout-callback': () => { humanChecking = false; if (tsWaiting) setWriteStatus('사람 확인 시간이 지났습니다. 등록을 다시 눌러주세요.', true); tsWaiting = false; },
        'unsupported-callback': () => fail('이 브라우저는 사람 확인을 지원하지 않습니다.'),
        'expired-callback': () => { tsToken = ''; tsState = 'pending'; humanChecking = true; }
      });
      if (tsWaiting) setWriteStatus('사람 확인이 끝나면 자동으로 등록됩니다.');
    } catch (err) { fail(err?.message || '사람 확인을 불러오지 못했습니다.'); }
  }

  // ── 디시콘 (댓글에 디시콘 달기) ──
  // 목록/상세는 dccon.dcinside.com 에서 받고, 등록은 기존 댓글 등록 흐름에 디시콘 <img> 를 실어 보낸다.
  let dcconCurrent = [];
  let selectedCon = null, dcconBig = false, dcconDouble = false, dblFirst = null;
  // 디시콘 목록·상세·보안토큰은 고닉(로그인)과 유동(비로그인)이 서로 다르므로 모드별로 따로 보관한다.
  //  - member(고닉): 로그인 쿠키로 '내 디시콘' 목록을 받는다.
  //  - guest(유동):  로그인 쿠키 없는 별도 세션(jar)으로 유동이 쓸 수 있는 디시콘 목록을 받는다.
  const newDcconState = () => ({ pkgs: null, loading: null, error: '', csrfP: null, detail: new Map(), activePkg: '' });
  const dcconStates = { guest: newDcconState(), member: newDcconState() };
  const dcconKey = () => (writeMode === 'guest' ? 'guest' : 'member');

  function dcconGM(url, { method = 'GET', data, headers } = {}) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method, url, data, headers: { Accept: '*/*', ...(headers || {}) }, withCredentials: true, timeout: 15000,
        onload: resolve,
        onerror: () => reject(new Error('디시콘 서버에 연결하지 못했습니다.')),
        ontimeout: () => reject(new Error('디시콘 요청 시간이 초과됐습니다.')),
        onabort: () => reject(new Error('요청이 취소됐습니다.'))
      });
    });
  }

  // 모드별 요청 문맥
  //  - 고닉: 로그인 쿠키를 그대로 쓰고, CSRF 는 현재 페이지(없으면 글 페이지)에서 꺼낸다.
  //  - 유동: 로그인 쿠키를 보내지 않는 별도 세션(jar)으로 보내고, CSRF 도 그 세션이 받은 값을 쓴다.
  async function dcconContext(info, key) {
    if (key === 'guest') {
      if (!info) throw new Error('게시글 정보를 확인할 수 없습니다.');
      const sess = await getGuestSession(info, true);
      return { csrf: sess.csrf, jar: sess.jar, referer: sess.postUrl, html: sess.html || '' };
    }
    const st = dcconStates.member;
    if (!st.csrfP) {
      st.csrfP = (async () => {
        let csrf = document.querySelector('meta[name="csrf-token"]')?.content || '';
        if (!csrf && info) {
          const h = String((await dcconGM(getMobilePostUrl(info))).responseText || '');
          csrf = (/name=["']csrf-token["'][^>]*content=["']([^"']+)/i.exec(h) || /content=["']([^"']+)["'][^>]*name=["']csrf-token/i.exec(h) || [])[1] || '';
        }
        return csrf;
      })();
      st.csrfP.catch(() => { st.csrfP = null; });
    }
    return { csrf: await st.csrfP, jar: null, referer: info ? getMobilePostUrl(info) : 'https://m.dcinside.com/' };
  }
  function dcconPost(ctx, url, data, accept) {
    const headers = { Accept: accept, 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-TOKEN': ctx.csrf, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Referer: ctx.referer };
    if (ctx.jar) {
      return authedRequest({ method: 'POST', url, data, timeout: 15000, urgent: true, headers: { ...headers, Origin: 'https://m.dcinside.com' } }, COMMENT_GAP, ctx.jar);
    }
    return dcconGM(url, { method: 'POST', data, headers });
  }

  // ── 유동 목록 ──
  // 유동의 디시콘 목록은 서버가 getDccon_tab 응답(디시콘 창)으로 준다. 설정 응답의 샵 목록 번호는 요청 열쇠로만 쓰고,
  // 응답에 들어 있는 묶음(탭)과 그 안의 디시콘을 그대로 목록으로 쓴다. 번호를 따로 찾지 않는다.
  function parseDcconLayerTabs(body) {
    const doc = new DOMParser().parseFromString(String(body || ''), 'text/html');
    const out = new Map();
    const idOf = el => {
      for (const a of el.getAttributeNames()) {
        const v = el.getAttribute(a) || '';
        if (/^data-(?:dccon-)?(?:tab|package|pkg|idx)(?:-?idx|-?id)?$/i.test(a) && /^\d{4,}$/.test(v)) return v;
        if (a === 'href' || a === 'onclick' || a === 'data-href') {
          const m = /(?:tab|package|pkg|idx)\w*\s*[(=/]\s*['"]?(\d{4,})/i.exec(v);
          if (m) return m[1];
        }
      }
      return '';
    };
    doc.querySelectorAll('a,li,button,span,div,[onclick]').forEach(el => {
      if (el.closest('[data-dccon-detail]') || el.hasAttribute('data-dccon-detail')) return;
      const id = idOf(el);
      if (!id || out.has(id)) return;
      const img = el.querySelector('img');
      const thumb = img ? [img.getAttribute('data-original'), img.getAttribute('data-src'), img.getAttribute('src')].find(v => v && /dccon\.php/.test(v)) || '' : '';
      const title = norm(el.getAttribute('title') || el.textContent || img?.getAttribute('alt') || '').slice(0, 30);
      out.set(id, { idx: id, title: title || `디시콘 ${id}`, thumb: thumb.replace(/^\/\//, 'https://') });
    });
    return [...out.values()];
  }
  // 원본 사이트가 디시콘 창을 열 때 쓰는 /dccon/getDccon 한 번으로(유동·고닉 공통) 탭 줄과 콘 상자(d_box_<탭번호>)를 받는다.
  async function loadDcconLayer(ctx, st) {
    const r = await dcconPost(ctx, 'https://m.dcinside.com/dccon/getDccon', '', 'text/html,*/*');
    const body = String(r.responseText || '');
    if (r.status < 200 || r.status >= 300) throw new Error(`HTTP ${r.status}`);
    const doc = new DOMParser().parseFromString(body, 'text/html');
    const srcOf = im => (im.getAttribute('data-original') || im.getAttribute('data-src') || im.getAttribute('src') || '').replace(/^\/\//, 'https://');
    const out = new Map();
    for (const t of parseDcconLayerTabs(body)) out.set(t.idx, t);

    // 탭 얼굴 이미지를 품은 요소의 속성/링크에서 번호를 찾는다
    for (const im of doc.querySelectorAll('img')) {
      if (im.closest('[id^="d_box_"],[data-dccon-detail]') || !/dccon\.php|dcimg|nstatic/.test(srcOf(im))) continue;
      let id = '';
      for (let el = im, i = 0; el && i < 4 && !id; el = el.parentElement, i++) {
        for (const a of el.getAttributeNames()) {
          if (/^(?:src|data-src|data-original|style|class)$/i.test(a)) continue;
          const m = /(?:^|[^\d])(\d{4,})(?:[^\d]|$)/.exec(el.getAttribute(a) || '');
          if (m) { id = m[1]; break; }
        }
      }
      if (id && !out.has(id)) out.set(id, { idx: id, title: norm(im.getAttribute('alt') || im.getAttribute('title') || '') || `디시콘 ${id}`, thumb: srcOf(im) });
    }

    // 콘 상자별로 목록을 저장 (탭을 누를 때 다시 요청하지 않는다)
    for (const [id, items] of parseDcconBoxes(doc)) {
      st.detail.set(id, items);
      const prev = out.get(id) || {};
      out.set(id, { ...prev, idx: id, title: prev.title || `디시콘 ${id}`, thumb: prev.thumb || items[0].src });
    }
    return [...out.values()];
  }

  // 디시콘 묶음 목록 (모드별, 한 번만 요청). /dccon/getDccon (유동·고닉 공통).
  async function loadDcconPackages(info, key = dcconKey()) {
    const st = dcconStates[key];
    if (st.pkgs) return st.pkgs;
    if (st.error) throw new Error(st.error);
    if (st.loading) return st.loading;
    const what = key === 'guest' ? '유동 모드 디시콘 목록' : '내 디시콘 목록';
    st.loading = (async () => {
      try {
        const ctx = await dcconContext(info, key);
        const list = await loadDcconLayer(ctx, st).catch(() => []);
        if (list.length) { st.pkgs = list; return list; }
        st.error = `${what}을 불러오지 못했습니다.`;
      } catch (err) {
        st.error = `${what} 요청에 실패했습니다.`;
      }
      throw new Error(st.error);
    })();
    try { return await st.loading; } finally { st.loading = null; }
  }

  // 응답의 콘 상자(d_box_<탭번호>)별 디시콘 목록. 상자 안 항목의 data-dccon-package 가 실제 묶음 번호(등록에 필요)다.
  function parseDcconBoxes(doc) {
    const boxes = new Map();
    for (const box of doc.querySelectorAll('[id^="d_box_"]')) {
      const id = box.id.slice(6), seen = new Set(), items = [];
      box.querySelectorAll('[data-dccon-detail]').forEach(a => {
        const idx = String(a.getAttribute('data-dccon-detail') || '').trim();
        const img = a.matches('img') ? a : a.querySelector('img');
        const src = img && [img.getAttribute('data-original'), img.getAttribute('data-src'), img.getAttribute('src')].find(v => v && /dccon\.php/.test(v));
        if (!/^\d+$/.test(idx) || seen.has(idx) || !src) return;
        seen.add(idx);
        items.push({ pkg: String(a.getAttribute('data-dccon-package') || id), idx, title: norm(img.getAttribute('alt') || img.getAttribute('title') || '') || `디시콘 ${id}`, src: src.replace(/^\/\//, 'https://') });
      });
      if (items.length) boxes.set(id, items);
    }
    return boxes;
  }

  // 탭 하나의 디시콘 목록: 원본 사이트가 탭을 누를 때 쓰는 /dccon/getDccon_tab (이미 받아 둔 탭은 재요청하지 않음)
  async function loadDcconDetail(pkg, key = dcconKey()) {
    const st = dcconStates[key];
    if (st.detail.has(pkg.idx)) return st.detail.get(pkg.idx);
    const ctx = await dcconContext(activePost?.info, key);
    const r = await dcconPost(ctx, 'https://m.dcinside.com/dccon/getDccon_tab', `idx=${encodeURIComponent(pkg.idx)}`, 'text/html,*/*');
    const boxes = r.status >= 200 && r.status < 300 ? parseDcconBoxes(new DOMParser().parseFromString(String(r.responseText || ''), 'text/html')) : new Map();
    const list = boxes.get(String(pkg.idx)) || (boxes.size === 1 ? [...boxes.values()][0] : null);
    if (!list) throw new Error('이 디시콘을 불러오지 못했습니다.');
    st.detail.set(pkg.idx, list);
    return list;
  }

  const escAttr = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dcconImgTag = c => `<img src='${escAttr(c.src)}' class='written_dccon' alt='${escAttr(c.title)}' conalt='${escAttr(c.title)}' title='${escAttr(c.title)}' detail='${escAttr(c.idx)}'>`;
  const dcconMemo = con => con.type === 'text' ? con.text : con.type === 'double' ? '[더블콘]' : dcconImgTag(con);
  // 원본 사이트는 더블콘의 첫 번째 콘을 화면 요소의 outerHTML 로 꺼내 쓴다(속성 따옴표 정규화, < > 이스케이프, &amp; → &)
  function dblFirstTag(tag) {
    try {
      const im = new DOMParser().parseFromString(String(tag), 'text/html').querySelector('img');
      if (!im) return String(tag);
      for (const a of ['alt', 'conalt', 'title']) { const v = im.getAttribute(a); if (v != null) im.setAttribute(a, v.replaceAll('<', '&lt;').replaceAll('>', '&gt;')); }
      return im.outerHTML.replaceAll('&amp;', '&');
    } catch (_) { return String(tag); }
  }

  // 디시콘 창 자체의 안내는 자기 줄(#dc-preview-con-msg)에만 쓴다 → 등록 상태 표시줄과 겹치지 않는다
  function setDcconMsg(msg, isError = false) {
    const el = overlay?.querySelector('#dc-preview-con-msg');
    if (!el) return;
    overlay.querySelector('#dc-preview-con-load-dbg')?.remove();
    el.textContent = msg || ''; el.style.display = msg ? 'block' : 'none';
    el.style.color = '';   // 색은 CSS(테마별)가 정한다 — 인라인 흰색이 라이트모드에서 글자를 가렸다
    if (isError) el.setAttribute('data-err', '1'); else el.removeAttribute('data-err');
  }

  function setSelectedCon(con, quiet = false) {
    selectedCon = con || null;
    if (!con) dblFirst = null;
    const chip = overlay?.querySelector('#dc-preview-con-chip');
    if (chip) {
      chip.style.display = con ? 'flex' : 'none';
      const [img, img2] = chip.querySelectorAll('img'), tx = chip.querySelector('#dc-preview-con-chip-txt');
      const isText = con?.type === 'text', isDbl = con?.type === 'double';
      if (img) { img.classList.toggle('dc-hide', isText); img.src = isDbl ? con.a.src : (con && !isText) ? con.src : ''; }
      if (img2) { img2.classList.toggle('dc-hide', !isDbl); img2.src = isDbl ? con.b.src : ''; }
      if (tx) {
        tx.style.display = isText ? 'block' : 'none';
        tx.textContent = isText ? con.text.replace(/\s+/g, ' ').slice(0, 14) : '';
        if (isText) { tx.style.background = con.bg; tx.style.color = con.fg; }
      }
    }
    if (!quiet) setWriteStatus(!con ? modeHint() : con.type === 'text' ? '글자콘만 등록됩니다.' : con.type === 'double' ? '더블콘: 디시콘 두 개가 한 댓글로 등록됩니다.' : '디시콘은 글 없이 디시콘만 등록됩니다.');
  }

  // 디시콘 선택: 더블콘이 켜져 있으면 두 번 골라 한 댓글로 묶는다
  function pickDccon(c) {
    if (dcconDouble) {
      if (!dblFirst) {
        dblFirst = c;
        const chip = overlay?.querySelector('#dc-preview-con-chip');
        if (chip) {
          chip.style.display = 'flex';
          const [img, img2] = chip.querySelectorAll('img');
          img?.classList.remove('dc-hide'); if (img) img.src = c.src;
          img2?.classList.add('dc-hide');
          const tx = chip.querySelector('#dc-preview-con-chip-txt'); if (tx) tx.style.display = 'none';
        }
        return setDcconMsg('첫 번째 디시콘을 골랐어요. 두 번째 디시콘을 골라주세요.');
      }
      const a = dblFirst; dblFirst = null;
      dcconPushRecent(a); dcconPushRecent(c);
      setSelectedCon({ type: 'double', a, b: c, src: a.src, title: `${a.title} + ${c.title}` });
      setDcconMsg(''); closeDcconPanel();
      return;
    }
    dcconPushRecent(c);
    setSelectedCon(c); closeDcconPanel();
  }
  function toggleDcconDouble() {
    dcconDouble = !dcconDouble;
    const hadFirst = !!dblFirst; dblFirst = null;
    overlay?.querySelector('#dc-preview-con-dbl')?.classList.toggle('on', dcconDouble);
    if (hadFirst || selectedCon?.type === 'double') setSelectedCon(null, true);
    setDcconMsg(dcconDouble ? '더블콘: 디시콘을 두 개 골라주세요. (첫 번째, 두 번째 순서로 나란히 등록돼요)' : '');
  }

  const syncConOpen = () => overlay?.classList.toggle('dc-con-open', ['#dc-preview-con-panel', '#dc-preview-txt-panel'].some(sel => overlay.querySelector(sel)?.style.display === 'block'));
  // 댓글을 쓰는 중이 아닐 때 디시콘/글자콘 창을 열면 창이 화면 밑에 가려지므로, 아래 여유 공간(dc-con-open)을 열고 입력창이 보이게 올려 준다.
  function revealConPanel() {
    const writer = overlay?.querySelector('#dc-preview-writer');
    if (!writer || !overlay.classList.contains('dc-con-open')) return;
    const act = document.activeElement;
    if (act && writer.contains(act) && /^(?:TEXTAREA|INPUT)$/.test(act.tagName)) return;   // 입력 중이면 기존 입력 동작이 위치를 맞춘다
    requestAnimationFrame(() => requestAnimationFrame(() => { if (overlay?.classList.contains('dc-con-open')) raiseCommentWriterToMax(writer, { kick: false }); }));
  }
  function closeDcconPanel() {
    const panel = overlay?.querySelector('#dc-preview-con-panel');
    if (panel) panel.style.display = 'none';
    setSettingOpen(false);
    closeTxtPanel();
    syncConOpen();
  }
  function closeTxtPanel() {
    const panel = overlay?.querySelector('#dc-preview-txt-panel');
    if (panel) panel.style.display = 'none';
    syncConOpen();
  }

  // 글자콘: 글자·배경색·글자색을 정해 만든다 (서버가 이미지로 만들어 준다)
  // 사이트 규칙: 글자 정리, 5자마다 줄바꿈, 최대 4줄
  const TXT_LINE_MAX = 4, TXT_LINE_CHARS = 5;
  const txtChars = t => (typeof Intl !== 'undefined' && Intl.Segmenter) ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t)].map(x => x.segment) : Array.from(t);
  const TXT_ALLOW = (() => { try { return new RegExp('^[\\p{L}\\p{N}\\p{P}\\p{S}\\p{Zs}]$', 'u'); } catch (_) { return null; } })();
  const txtCharOk = ch => {
    const c = ch.codePointAt(0);
    if (c === 10 || c === 8205 || (c >= 65024 && c <= 65039)) return true;
    if (c === 123 || c === 125 || c === 12644) return false;
    return TXT_ALLOW ? TXT_ALLOW.test(ch) : (c >= 44032 && c <= 55203) || (c >= 12593 && c <= 12643) || (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || (c >= 32 && c <= 126);
  };
  const txtNormalize = t => Array.from(String(t || '').replace(/\r\n|\r/g, '\n').replace(/…/g, '...')).filter(txtCharOk).join('');
  const txtLines = t => txtNormalize(t).split('\n').flatMap(ln => { if (!ln) return ['']; const a = txtChars(ln), o = []; for (let i = 0; i < a.length; i += TXT_LINE_CHARS) o.push(a.slice(i, i + TXT_LINE_CHARS).join('')); return o; });
  let txtGall = null, txtGallFor = '';
  function fitTxt(box, p) {
    // 사이트 txtconFitBox 와 같은 방식: 글자를 .txtcon_meas 로 감싸 실제 크기를 재며 16~72px 이진 탐색
    if (!box.isConnected || !box.offsetParent || !p.firstChild) return;
    p.style.whiteSpace = 'pre-line'; p.style.wordBreak = 'keep-all'; p.style.overflowWrap = 'normal';
    let meas = p.querySelector(':scope > .txtcon_meas');
    if (!meas) { meas = document.createElement('span'); meas.className = 'txtcon_meas'; meas.append(...p.childNodes); p.appendChild(meas); }
    const cs = getComputedStyle(box);
    const pad = (a, b) => (parseFloat(cs[a]) || 0) + (parseFloat(cs[b]) || 0);
    const w = box.clientWidth - pad('paddingLeft', 'paddingRight'), h = box.clientHeight - pad('paddingTop', 'paddingBottom');
    if (w <= 0 || h <= 0) return;
    let lo = 16, hi = 72, best = 16;
    p.style.fontSize = '16px';
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      p.style.fontSize = mid + 'px';
      const r = meas.getBoundingClientRect();
      if (r.width <= w + 0.5 && r.height <= h + 0.5) { best = mid; lo = mid + 1; } else hi = mid - 1;
    }
    p.style.fontSize = best + 'px';
  }
  // 댓글 속 글자콘: 입력창 미리보기와 똑같이 사이트 CSS(.txtdccon/.cbg_*/.ctxt_*)를 입히고 글자 크기를 맞춘다
  let txtCssTried = false;
  function fitCommentTxtCons(root) {
    // root 에 요소 배열을 주면 그 요소들 안에서만 찾는다 (청크를 붙일 때마다 목록 전체를 다시 훑지 않는다)
    const boxes = [];
    for (const sc of (Array.isArray(root) ? root : [root || overlay])) sc?.querySelectorAll?.('.dc-preview-comment-text .txtdccon').forEach(b => boxes.push(b));
    if (!boxes.length) return;
    if (!document.getElementById('dc-preview-txtcss') && !txtCssTried && activePost?.info) {
      txtCssTried = true;
      dcconGM(getMobilePostUrl(activePost.info))
        .then(r => injectTxtCss(new DOMParser().parseFromString(String(r.responseText || ''), 'text/html')))
        .catch(() => {})
        .then(() => requestAnimationFrame(() => { overlay?.querySelectorAll('.txtdccon[data-dc-fit]').forEach(b => delete b.dataset.dcFit); fitCommentTxtCons(); }));
    }
    boxes.forEach(box => {
      if (box.dataset.dcFit === '1') return;
      const p = box.querySelector('p'); if (!p) return;
      fitTxt(box, p);
      if (box.offsetParent) box.dataset.dcFit = '1';
    });
  }
  // 입력 이벤트는 프레임당 한 번만 미리보기를 다시 맞춘다 (타이핑 중 동기 레이아웃 반복 방지)
  let txtPreviewRaf = 0;
  function scheduleTxtPreview() {
    if (txtPreviewRaf) return;
    txtPreviewRaf = requestAnimationFrame(() => { txtPreviewRaf = 0; updateTxtPreview(); });
  }
  function updateTxtPreview() {
    const box = overlay?.querySelector('#dc-txt-box'), p = overlay?.querySelector('#dc-txt-p');
    if (!box || !p) return;
    const hex = id => String(overlay.querySelector(id)?.value || '').replace('#', '').toLowerCase();
    box.className = `written_dccon txtdccon cbg_${hex('#dc-preview-txt-bg') || '3b4890'}`;
    p.className = `ctxt_${hex('#dc-preview-txt-fg') || 'ffffff'}`;
    const lines = txtLines(overlay.querySelector('#dc-preview-txt-input')?.value);
    p.replaceChildren(...lines.flatMap((ln, i) => (i ? [document.createElement('br'), document.createTextNode(ln)] : [document.createTextNode(ln)])));
    fitTxt(box, p);
  }
  // 글자콘 칸의 모양(.txtdccon, .cbg_*, .ctxt_*)은 사이트 CSS 그대로 받아 미리보기 창 안에서만 적용한다.
  let txtCssPromise = null;
  function injectTxtCss(doc) {
    return txtCssPromise || (txtCssPromise = (async () => {
      try {
        const hrefs = [...doc.querySelectorAll('link[rel="stylesheet"][href]')].map(l => { try { return new URL(l.getAttribute('href'), 'https://m.dcinside.com/').href; } catch (_) { return ''; } })
          .filter(u => /^https:\/\/[\w.-]*dcinside\.com\//.test(u)).slice(0, 10);
        const texts = await Promise.all(hrefs.map(u => dcconGM(u).then(r => String(r.responseText || '')).catch(() => '')));
        let css = '';
        for (const t of texts) for (const m of t.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
          const sel = m[1].trim();
          if (m[0].length > 600 || /add-txtdccon|txtdccon-make/.test(sel) || !/\.txtdccon(?![\w-])|\.cbg_\w+|\.ctxt_\w+/.test(sel)) continue;
          css += sel.split(',').map(x => '#dc-preview-overlay ' + x.trim()).join(',') + '{' + m[2] + '}\n';
        }
        if (css && !document.getElementById('dc-preview-txtcss')) {
          const st = document.createElement('style'); st.id = 'dc-preview-txtcss'; st.textContent = css;
          (document.head || document.documentElement).appendChild(st);
        }
      } catch (_) {}
      updateTxtPreview();
    })());
  }
  // 글자콘 색상은 원본 사이트가 정해 둔 팔레트(6자리 소문자 hex)만 서버가 받아준다.
  // 글 페이지의 글자콘 창 템플릿에서 팔레트를 읽어 온다.
  let txtPalette = null, txtPaletteLoading = null;
  const parsePalette = (root) => {
    const pick = sel => [...root.querySelectorAll(sel + ' button[data-txtcon-color]')].map(b => String(b.getAttribute('data-txtcon-color') || '').toLowerCase()).filter(v => /^[0-9a-f]{6}$/.test(v));
    const bg = [...new Set(pick('#txtcon_bg_list'))], fg = [...new Set(pick('#txtcon_font_list'))];
    return bg.length && fg.length ? { bg, fg } : null;
  };
  async function loadTxtPalette() {
    const gid = activePost?.info?.id || '';
    if (txtPalette && txtGallFor === gid) return txtPalette;
    if (txtPaletteLoading) return txtPaletteLoading;
    txtPaletteLoading = (async () => {
      try {
        if (!activePost?.info) throw new Error('게시글 정보를 확인할 수 없습니다.');
        const r = await dcconGM(getMobilePostUrl(activePost.info));
        const pdoc = new DOMParser().parseFromString(String(r.responseText || ''), 'text/html');
        const val = id => pdoc.querySelector(id)?.value;
        // 갤러리별 설정: 허용 여부(txtcon_use) / 고정닉 전용(txtcon_target) / 글자 수 제한(txtcon_limit)
        txtGall = { use: val('#txtcon_use') !== '0', target: val('#txtcon_target') === '1', limit: parseInt(val('#txtcon_limit'), 10) || 0 };
        txtGallFor = gid;
        const pal = parsePalette(pdoc);
        injectTxtCss(pdoc);
        if (!pal) throw new Error('글자콘 색상표를 찾지 못했습니다. 이 갤러리는 글자콘을 지원하지 않을 수 있어요.');
        txtPalette = pal; return pal;
      } finally { txtPaletteLoading = null; }
    })();
    return txtPaletteLoading;
  }
  function renderTxtPalette(pal) {
    const fill = (id, list, hid, def) => {
      const box = overlay?.querySelector(id), hidden = overlay?.querySelector(hid);
      if (!box || !hidden) return;
      const cur = (hidden.value || '').replace('#', '').toLowerCase();
      const sel = list.includes(cur) ? cur : def;
      hidden.value = '#' + sel;
      box.replaceChildren(...list.map(hex => {
        const b = document.createElement('button');
        b.type = 'button'; b.style.background = '#' + hex; b.dataset.hex = hex; b.title = '#' + hex;
        if (hex === sel) b.classList.add('on');
        b.addEventListener('click', () => {
          box.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
          hidden.value = '#' + hex; updateTxtPreview();
        });
        return b;
      }));
    };
    fill('#dc-preview-txt-bgs', pal.bg, '#dc-preview-txt-bg', pal.bg[0]);
    fill('#dc-preview-txt-fgs', pal.fg, '#dc-preview-txt-fg', pal.fg[0]);
    updateTxtPreview();
  }
  function toggleTextPanel() {
    const panel = overlay?.querySelector('#dc-preview-txt-panel');
    if (!panel) return;
    if (panel.style.display === 'block') return closeTxtPanel();
    const con = overlay.querySelector('#dc-preview-con-panel');
    if (con) con.style.display = 'none';
    syncConOpen();
    panel.style.display = 'block';
    syncConOpen();
    revealConPanel();
    updateTxtPreview();
    const pm = overlay.querySelector('#dc-preview-txt-palmsg');
    if (pm) { pm.textContent = txtPalette ? '' : '색상표 불러오는 중...'; pm.style.color = 'rgba(255,255,255,.7)'; }
    loadTxtPalette().then(pal => {
      renderTxtPalette(pal);
      const ip = overlay.querySelector('#dc-preview-txt-input');
      if (ip && txtGall?.limit) { ip.maxLength = txtGall.limit; ip.placeholder = `글자콘 내용 입력 (최대 ${txtGall.limit}자)`; }
      if (pm) pm.textContent = txtGall && !txtGall.use ? '이 갤러리는 글자콘을 사용할 수 없습니다.' : (txtGall?.target && writeMode === 'guest' ? '이 갤러리는 고정닉(로그인) 전용입니다.' : '');
    })
      .catch(err => { if (pm) { pm.textContent = err.message || '색상표를 불러오지 못했습니다.'; pm.style.color = '#ffb3b3'; } });
  }
  function applyTextCon() {
    const text = txtNormalize(overlay?.querySelector('#dc-preview-txt-input')?.value).trim();
    if (!text) return setWriteStatus('글자콘 내용을 입력해 주세요.', true);
    if (!txtPalette) return setWriteStatus('글자콘 색상표를 아직 불러오지 못했습니다. 잠시 뒤 다시 눌러주세요.', true);
    if (txtGall && !txtGall.use) return setWriteStatus('이 갤러리는 글자콘을 사용할 수 없습니다.', true);
    if (txtGall?.target && writeMode === 'guest') return setWriteStatus('이 갤러리는 고정닉(로그인) 전용 글자콘입니다.', true);
    const max = txtGall?.limit || 20;
    if (text.replace(/\n/g, '').length > max) return setWriteStatus(`글자콘은 최대 ${max}자까지 입력할 수 있습니다.`, true);
    if (txtLines(text).length > TXT_LINE_MAX) return setWriteStatus(`글자콘은 최대 ${TXT_LINE_MAX}줄까지 입력할 수 있습니다.`, true);
    setSelectedCon({
      type: 'text', text,
      bg: overlay.querySelector('#dc-preview-txt-bg')?.value || '#000000',
      fg: overlay.querySelector('#dc-preview-txt-fg')?.value || '#ffffff'
    });
    closeTxtPanel();
  }

  function toggleDcconBig() {
    dcconBig = !dcconBig;
    overlay?.querySelector('#dc-preview-con-big')?.classList.toggle('on', dcconBig);
    setDcconMsg(dcconBig ? '대왕콘: 선택한 디시콘이 크게 등록됩니다. (디시의 사용 조건을 채워야 적용돼요)' : '');
  }

  // 화면에 보이는 칸만 이미지를 불러와 움직이게 한다. 벗어난 칸은 비워서 gif 수십 개가 동시에 돌지 않게 한다.
  let dcconIO = null;
  function renderDcconGrid(list) {
    dcconCurrent = list;
    const grid = overlay?.querySelector('#dc-preview-con-grid');
    if (!grid) return;
    dcconIO?.disconnect(); dcconIO = null;
    const useIO = typeof IntersectionObserver === 'function';
    if (useIO) {
      dcconIO = new IntersectionObserver(entries => {
        for (const en of entries) {
          const im = en.target;
          if (en.isIntersecting) { if (!im.getAttribute('src')) im.src = im.dataset.src; }
          else if (im.getAttribute('src')) im.removeAttribute('src');
        }
      }, { root: grid, rootMargin: '40px' });
    }
    const favIds = new Set(dcconStoreGet('fav').map(dcconConId));
    grid.replaceChildren(...list.map((c, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'dc-preview-con-item'; b.dataset.conPick = String(i); b.title = c.title;
      const im = document.createElement('img');
      im.alt = ''; im.decoding = 'async'; im.draggable = false;
      if (useIO) { im.dataset.src = c.src; dcconIO.observe(im); } else { im.src = c.src; im.loading = 'lazy'; }
      b.appendChild(im);
      const star = document.createElement('span');
      star.className = 'dc-star' + (favIds.has(dcconConId(c)) ? ' on' : '');
      star.dataset.conStar = String(i);
      b.appendChild(star);
      return b;
    }));
    grid.scrollTop = 0;
  }

  const dcconThumb = p => String(p.thumb || '').replace(/^\/\//, 'https://');
  // 대표 이미지가 없거나 못 불러온 탭은, 묶음을 열지 않아도 첫 콘을 백그라운드로 받아 얼굴로 쓴다. (동시 3개씩, 탭마다 1회만)
  const dcconFacePending = [];
  let dcconFaceRunning = 0;
  function dcconFaceFill(b, p, key) {
    if (p._faceTried) return;
    p._faceTried = true;
    dcconFacePending.push({ b, p, key });
    setTimeout(dcconFacePump, 80);   // 탭이 화면에 붙은 뒤에 시작
  }
  function dcconFacePump() {
    while (dcconFaceRunning < 3 && dcconFacePending.length) {
      const { b, p, key } = dcconFacePending.shift();
      if (!b.isConnected || dcconKey() !== key) continue;
      dcconFaceRunning++;
      loadDcconDetail(p, key).then(list => {
        if (!list?.[0]?.src) return;
        p.thumb = list[0].src; p._faceSwap = true;
        if (b.isConnected) setDcconTabFace(b, p);
      }).catch(() => {}).finally(() => { dcconFaceRunning--; dcconFacePump(); });
    }
  }
  function setDcconTabFace(b, p) {
    const src = dcconThumb(p);
    b.replaceChildren();
    if (!src) { b.classList.add('thumb'); dcconFaceFill(b, p, dcconKey()); return; }
    const im = document.createElement('img');
    im.alt = ''; im.decoding = 'async'; im.draggable = false; im.src = src;
    im.addEventListener('error', () => {
      b.replaceChildren();
      if (!p._faceSwap) { p.thumb = ''; dcconFaceFill(b, p, dcconKey()); }
    }, { once: true });
    b.classList.add('thumb'); b.appendChild(im);
  }
  function makeDcconTab(p) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.conPkg = p.idx; b.title = p.title; b.setAttribute('aria-label', p.title);
    setDcconTabFace(b, p);
    return b;
  }

  // ── 디시콘 패널 v2: 최근 사용 / 즐겨찾기 / 월간·주간·일간 목록 ──
  const DCC_LIST_MAX = 40;
  // 월간/주간/일간 목록의 원문 주소. (비어 있으면 안내만 보여 준다)
  // 원문 loadHotDccon(t) 이 쓰는 주소: GET https://json2.dcinside.com/json1/dccon_{day|week|month}_top100.php (JSONP, 콜백 dccon_{t}, v=연월일시)
  const DCCON_RANK_URL = {
    day: 'https://json2.dcinside.com/json1/dccon_day_top100.php',
    week: 'https://json2.dcinside.com/json1/dccon_week_top100.php',
    month: 'https://json2.dcinside.com/json1/dccon_month_top100.php'
  };
  let dcconFavOnly = false, dcconRankOpen = false, dcconRankPeriod = 'day';
  const dcconRankCache = {};

  const dcconConId = c => `${c.pkg || ''}:${c.idx || c.src}`;
  function dcconStoreGet(name) {
    try {
      const k = `dcc_con_${name}_${dcconKey()}`;
      const raw = typeof GM_getValue === 'function' ? GM_getValue(k, '[]') : localStorage.getItem(k);
      const a = JSON.parse(raw || '[]');
      return Array.isArray(a) ? a : [];
    } catch (_) { return []; }
  }
  function dcconStoreSet(name, arr) {
    try {
      const k = `dcc_con_${name}_${dcconKey()}`, v = JSON.stringify(arr.slice(0, DCC_LIST_MAX));
      if (typeof GM_setValue === 'function') GM_setValue(k, v); else localStorage.setItem(k, v);
    } catch (_) {}
  }
  const dcconSlim = c => ({ pkg: c.pkg, idx: c.idx, title: c.title, src: c.src });
  function dcconPushRecent(c) {
    if (!c || !c.src) return;
    const id = dcconConId(c);
    const list = dcconStoreGet('recent').filter(x => dcconConId(x) !== id);
    list.unshift(dcconSlim(c));
    dcconStoreSet('recent', list);
  }
  function markConTab(id) {
    overlay?.querySelectorAll('#dc-preview-con-tabs [data-con-pkg]').forEach(b => b.classList.toggle('on', b.dataset.conPkg === String(id)));
  }
  function makeRecentTab() {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.conPkg = '__recent'; b.title = '최근 쓴 디시콘'; b.setAttribute('aria-label', '최근 쓴 디시콘');
    b.className = 'dc3-recent thumb'; b.innerHTML = '<img alt="" src="https://nstatic.dcinside.com/dc/m/img/dccon/current_layer_smile.png">';
    return b;
  }
  function showRecentPack() {
    const st = dcconStates[dcconKey()];
    st.activePkg = '__recent';
    markConTab('__recent');
    const list = dcconStoreGet('recent');
    renderDcconGrid(list);
    setDcconMsg(list.length ? '' : '최근 쓴 디시콘이 아직 없어요.');
  }
  function syncFavSwitch() { overlay?.querySelector('#dc-preview-con-fav')?.classList.toggle('on', dcconFavOnly); }
  function toggleFavOnly() {
    if (leaveDcconSetting()) return;
    dcconFavOnly = !dcconFavOnly;
    syncFavSwitch();
    if (dcconRankOpen) setRankOpen(false);
    if (dcconFavOnly) {
      markConTab('');
      const list = dcconStoreGet('fav');
      renderDcconGrid(list);
      setDcconMsg(list.length ? '' : '즐겨찾기한 디시콘이 없어요. 디시콘 오른쪽 아래 별을 눌러 추가해 보세요.');
    } else {
      const st = dcconStates[dcconKey()];
      showDcconPackage(st.activePkg || st.pkgs?.[0]?.idx || '__recent');
    }
  }
  function toggleFavCon(i) {
    const c = dcconCurrent[i];
    if (!c) return;
    const id = dcconConId(c);
    const list = dcconStoreGet('fav');
    const at = list.findIndex(x => dcconConId(x) === id);
    if (at >= 0) list.splice(at, 1); else list.unshift(dcconSlim(c));
    dcconStoreSet('fav', list);
    if (dcconFavOnly && at >= 0) { renderDcconGrid(list); setDcconMsg(list.length ? '' : '즐겨찾기한 디시콘이 없어요.'); return; }
    overlay?.querySelector(`#dc-preview-con-grid [data-con-star="${i}"]`)?.classList.toggle('on', at < 0);
  }

  // 집 모양 버튼: 월간/주간/일간 대왕콘 목록 (탭·그리드 자리에 대신 보여 준다)
  function setRankOpen(on) {
    dcconRankOpen = !!on;
    const q = sel => overlay?.querySelector(sel);
    q('#dc-preview-con-home')?.classList.toggle('on', dcconRankOpen);
    if (q('#dc-preview-con-rank')) q('#dc-preview-con-rank').style.display = dcconRankOpen ? 'block' : 'none';
    if (q('#dc-preview-con-grid')) q('#dc-preview-con-grid').style.display = dcconRankOpen ? 'none' : '';
    if (dcconRankOpen) setDcconMsg('');
  }
  function toggleRankPanel() {
    if (leaveDcconSetting()) return;
    if (dcconRankOpen) { setRankOpen(false); return; }
    if (dcconFavOnly) { dcconFavOnly = false; syncFavSwitch(); }
    setRankOpen(true);
    showRank(dcconRankPeriod);
  }
  function parseDcconRank(html, baseUrl) {
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    const out = [], seen = new Set();
    const abs = u => { try { return new URL(u, baseUrl).href; } catch (_) { return ''; } };
    doc.querySelectorAll('.popular-dccon-lst li').forEach(li => {
      const a = li.querySelector('a[href], a[onclick]'), im = li.querySelector('img');
      if (!a || !im) return;
      const src = [im.getAttribute('data-original'), im.getAttribute('data-src'), im.getAttribute('src')].find(v => v && !/^data:/.test(v)) || '';
      if (!src) return;
      const href = abs(a.getAttribute('href') && !/^javascript/i.test(a.getAttribute('href')) ? a.getAttribute('href') : 'https://m.dcinside.com/dcconShop/dcconList');
      if (seen.has(src)) return; seen.add(src);
      out.push({ title: norm(li.querySelector('.tit')?.textContent || im.getAttribute('alt') || '') || '디시콘', nick: norm(li.querySelector('.nick')?.textContent || ''), thumb: abs(src), href });
    });
    doc.querySelectorAll(out.length ? 'a.__none__' : 'a[href]').forEach(a => {
      const im = a.querySelector('img');
      if (!im) return;
      const src = [im.getAttribute('data-original'), im.getAttribute('data-src'), im.getAttribute('src')].find(v => v && !/^data:/.test(v)) || '';
      if (!src) return;
      const href = abs(a.getAttribute('href'));
      if (!href || seen.has(href)) return;
      seen.add(href);
      const title = norm(a.getAttribute('title') || im.getAttribute('alt') || a.textContent || '') || '디시콘';
      out.push({ title, thumb: abs(src), href });
    });
    return out.slice(0, 60);
  }
  // 응답은 JSONP(dccon_day({...}) 형태). 래퍼를 벗겨 JSON 으로 읽고, 필드 이름이 달라도 찾을 수 있게 넓게 본다.
  function unwrapJsonp(text) {
    const t = String(text || '').trim().replace(/^﻿/, '');
    const m = t.match(/^[\w$.]+\s*\(([\s\S]*)\)\s*;?\s*$/);
    return m ? m[1] : t;
  }
  function findRankArray(v, depth = 0) {
    if (Array.isArray(v)) return v.length && v.some(x => x && typeof x === 'object') ? v : null;
    if (!v || typeof v !== 'object' || depth > 3) return null;
    for (const k of ['list', 'data', 'items', 'result', 'rows', 'dccon', 'top100']) { const r = findRankArray(v[k], depth + 1); if (r) return r; }
    for (const k of Object.keys(v)) { const r = findRankArray(v[k], depth + 1); if (r) return r; }
    // {"0":{...},"1":{...}} 처럼 번호 키로 온 목록
    const vals = Object.values(v);
    return vals.length > 1 && vals.every(x => x && typeof x === 'object' && !Array.isArray(x)) ? vals : null;
  }
  const pickStr = (o, keys) => { for (const k of keys) { const v = o[k]; if (typeof v === 'string' && v.trim()) return v.trim(); if (typeof v === 'number') return String(v); } return ''; };
  function rankThumbUrl(v) {
    v = String(v || '').trim();
    if (!v) return '';
    if (/^https?:\/\//i.test(v)) return v;
    if (/^\/\//.test(v)) return 'https:' + v;
    if (/^\//.test(v)) return 'https://m.dcinside.com' + v;
    if (/dccon\.php/.test(v)) return 'https://dcimg5.dcinside.com/' + v.replace(/^\/+/, '');
    return /^[\w%=+\-]{16,}$/.test(v) ? `https://dcimg5.dcinside.com/dccon.php?no=${v}` : '';   // 경로 해시만 온 경우
  }
  function parseRankJson(text) {
    const json = parseJsonMaybe(unwrapJsonp(text));
    const arr = json && findRankArray(json);
    if (!arr) return [];
    const out = [], seen = new Set();
    for (const o of arr) {
      if (!o || typeof o !== 'object') continue;
      let thumb = '';
      for (const k of ['main_img_path', 'main_img', 'list_img', 'img_path', 'path', 'img', 'image', 'thumb', 'thumbnail', 'src', 'url', 'icon', 'main_path']) {
        thumb = rankThumbUrl(o[k]); if (thumb) break;
      }
      if (!thumb) for (const [k, v] of Object.entries(o)) { if (/img|image|thumb|path|src/i.test(k) && typeof v === 'string') { thumb = rankThumbUrl(v); if (thumb) break; } }
      if (!thumb) continue;
      const title = pickStr(o, ['title', 'package_name', 'pkg_name', 'dccon_title', 'dccon_name', 'name', 'subject']);
      const nick = pickStr(o, ['nick', 'nickname', 'seller', 'seller_name', 'writer', 'maker', 'user_nick', 'author']);
      const idx = pickStr(o, ['package_idx', 'pkg_idx', 'idx', 'no', 'package', 'dccon_idx', 'id']);
      const own = pickStr(o, ['link', 'href', 'link_url']);
      const href = /^https?:\/\//.test(own) ? own : 'https://m.dcinside.com/dcconShop/dcconList';
      const key = idx || thumb;
      if (seen.has(key)) continue; seen.add(key);
      out.push({ title: norm(title) || '디시콘', nick: norm(nick), thumb, href, idx, raw: o });
    }
    return out.slice(0, 60);
  }
  async function loadDcconRank(period) {
    const base = DCCON_RANK_URL[period];
    if (!base) throw new Error('NO_URL');
    const hit = dcconRankCache[period];
    if (hit && Date.now() - hit.t < 300000) return hit.list;
    const d = new Date(), v = `${d.getFullYear()}${d.getMonth()}${d.getDate()}${d.getHours()}`;   // 원문과 같은 캐시 키(시간 단위)
    const url = `${base}?v=${v}&jsoncallback=dccon_${period}`;
    const r = await dcconGM(url, { headers: { Accept: 'application/javascript, application/json, text/javascript, */*', Referer: 'https://m.dcinside.com/' } });
    const body = String(r.responseText || '');
    const fail = (msg) => new Error(msg);
    if (r.status < 200 || r.status >= 300) throw fail(`목록을 불러오지 못했습니다. (응답 ${r.status})`);
    let list = parseRankJson(body);
    if (!list.length) list = parseDcconRank(body, url);   // HTML 로 온 경우
    if (!list.length) throw fail('목록을 읽지 못했습니다. 응답 형식이 예상과 달라요.');
    dcconRankCache[period] = { t: Date.now(), list };
    return list;
  }
  async function showRank(period) {
    dcconRankPeriod = DCCON_RANK_URL[period] !== undefined ? period : 'day';
    overlay?.querySelectorAll('#dc-preview-con-rank [data-con-rank]').forEach(b => b.classList.toggle('on', b.dataset.conRank === dcconRankPeriod));
    const box = overlay?.querySelector('#dc-preview-con-rank-list');
    if (!box) return;
    // 일간/주간/월간 탭을 누르면 목록이 '불러오는 중...' 한 줄로 바뀌며 높이가 확 줄어 화면이 밀린다.
    // 바뀌는 동안 목록 높이를 고정하고, 끝나면 스크롤 위치도 원래대로 되돌린다.
    const panelEl = overlay.querySelector('#dc-preview-panel');
    const keepTop = panelEl ? panelEl.scrollTop : 0;
    const keepH = box.offsetHeight;
    if (keepH > 0) box.style.minHeight = keepH + 'px';
    const restoreScroll = () => { if (panelEl && Math.abs(panelEl.scrollTop - keepTop) > 1) panelEl.scrollTop = keepTop; };
    const releaseLock = () => { box.style.minHeight = ''; restoreScroll(); };
    const note = t => {
      const d = document.createElement('div'); d.id = 'dc-preview-con-rank-msg'; d.textContent = t;
      box.replaceChildren(d);
      restoreScroll();
    };
    note('불러오는 중...');
    try {
      const list = await loadDcconRank(dcconRankPeriod);
      dcconRankItems = list;
      if (!dcconRankOpen) { box.style.minHeight = ''; return; }
      if (dcconRankPeriod !== period) return;   // 그 사이 다른 탭을 눌렀다면 그쪽 결과가 그린다
      const row = document.createElement('div');
      row.className = 'dc3-rank-row';
      list.forEach((p, i) => {
        const a = document.createElement('a');
        a.className = 'dc3-rank-item'; a.href = p.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.dataset.conRankinfo = String(i);
        const wrap = document.createElement('span'); wrap.className = 'dc3-rank-img';
        const no = document.createElement('span'); no.className = 'dc3-rank-no'; no.textContent = String(i + 1);
        const im = document.createElement('img'); im.alt = ''; im.loading = 'lazy'; im.decoding = 'async'; im.src = p.thumb;
        wrap.append(no, im);
        const tt = document.createElement('span'); tt.className = 'dc3-rank-tt'; tt.textContent = p.title;
        a.append(wrap, tt);
        if (p.nick) { const nk = document.createElement('span'); nk.className = 'dc3-rank-sub'; nk.textContent = p.nick; a.appendChild(nk); }
        row.appendChild(a);
      });
      box.replaceChildren(row);
      releaseLock();
    } catch (err) {
      note(err.message === 'NO_URL'
        ? '인기 목록 주소가 설정되지 않았습니다.'
        : (err.message || '목록을 불러오지 못했습니다.'));
      releaseLock();
    }
  }

  async function showDcconPackage(idx) {
    if (dcconRankOpen) setRankOpen(false);
    if (dcconFavOnly) { dcconFavOnly = false; syncFavSwitch(); }
    if (String(idx) === '__recent') return showRecentPack();
    const key = dcconKey(), st = dcconStates[key];
    const pkg = (st.pkgs || []).find(p => p.idx === String(idx));
    if (!pkg) return;
    st.activePkg = pkg.idx;
    overlay?.querySelectorAll('#dc-preview-con-tabs [data-con-pkg]').forEach(b => b.classList.toggle('on', b.dataset.conPkg === pkg.idx));
    setDcconMsg('불러오는 중...');
    try {
      const list = await loadDcconDetail(pkg, key);
      if (dcconKey() !== key || st.activePkg !== pkg.idx) return;   // 그 사이 모드를 바꿨거나 다른 탭을 눌렀다
      renderDcconGrid(list);
      setDcconMsg('');
      if (!dcconThumb(pkg) && list[0]) {   // 목록에 대표 이미지가 없던 묶음은 첫 콘으로 채운다
        pkg.thumb = list[0].src;
        const tb = overlay?.querySelector(`#dc-preview-con-tabs [data-con-pkg="${pkg.idx}"]`);
        if (tb) setDcconTabFace(tb, pkg);
      }
    } catch (err) {
      if (dcconKey() === key && st.activePkg === pkg.idx) { renderDcconGrid([]); setDcconMsg(err.message || '디시콘을 불러오지 못했습니다.', true); }
    }
  }

  // 지금 모드의 디시콘 목록으로 탭과 그리드를 채운다. (패널을 열 때, 패널이 열린 채 모드를 바꿀 때)
  async function fillDcconPanel() {
    const key = dcconKey(), st = dcconStates[key];
    const tabs = overlay?.querySelector('#dc-preview-con-tabs');
    if (!tabs) return;
    setSettingOpen(false);
    tabs.replaceChildren();
    renderDcconGrid([]);
    setDcconMsg(key === 'guest' ? '유동 디시콘 목록을 불러오는 중...' : '디시콘 목록을 불러오는 중...');
    try {
      const pkgs = await loadDcconPackages(activePost?.info, key);
      if (dcconKey() !== key) return;
      tabs.replaceChildren(makeRecentTab(), ...pkgs.map(makeDcconTab));
      const wantRecent = st.activePkg === '__recent' || (!st.activePkg && dcconStoreGet('recent').length > 0);
      await showDcconPackage(wantRecent ? '__recent' : pkgs.some(p => p.idx === st.activePkg) ? st.activePkg : pkgs[0].idx);
    } catch (err) {
      if (dcconKey() === key) {
        setDcconMsg(err.message || '디시콘 목록을 불러오지 못했습니다.', true);
        showConRestore(key === 'member');
      }
    }
  }

  // 목록 오류 때 고닉이면 '사용안함 디시콘 복구' 버튼을 둔다
  function showConRestore(withRestore) {
    const msgEl = overlay?.querySelector('#dc-preview-con-msg');
    if (!msgEl) return;
    overlay.querySelector('#dc-preview-con-load-dbg')?.remove();
    if (!withRestore) return;
    const box = document.createElement('div');
    box.id = 'dc-preview-con-load-dbg';
    box.style.cssText = 'margin:10px 12px 0;text-align:left;';
    const bt = document.createElement('button');
    bt.type = 'button'; bt.textContent = '사용안함 디시콘 복구';
    bt.style.cssText = 'all:unset;display:block;margin:0 auto 8px;padding:9px 16px;border-radius:8px;background:#3b4890;color:#fff;font-size:13px;font-weight:bold;cursor:pointer;text-align:center;';
    bt.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); restoreUnusedDccons(); });
    box.appendChild(bt);
    msgEl.insertAdjacentElement('afterend', box);
  }

  // 원문 '디시콘 설정'의 사용안함 목록에서 콘을 골라 저장할 때 보내는 요청과 같다:
  //   POST /dccon/loadDcconSetting mode=unuse_list  → 목록 받기
  //   POST /dccon/settingSave dccon_mode=setting_save&save_type=notuse&data[]=번호…  (사용 가능 개수 maxCnt - useCnt 이내)
  let restoringCon = false;
  async function restoreUnusedDccons() {
    if (restoringCon) return;
    restoringCon = true;
    try {
      setDcconMsg('사용안함 디시콘 목록을 불러오는 중...');
      const ctx = await dcconContext(activePost?.info, 'member');
      const r1 = await dcconPost(ctx, 'https://m.dcinside.com/dccon/loadDcconSetting', 'mode=unuse_list', 'text/html,*/*');
      const html = String(r1.responseText || '');
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const ids = [...doc.querySelectorAll('input[name="package_idx[]"]')].map(b => String(b.getAttribute('data-package-idx') || b.value || '').trim()).filter(Boolean);
      const maxCnt = parseInt(doc.querySelector('#maxCnt')?.value, 10), useCnt = parseInt(doc.querySelector('#useCnt')?.value, 10) || 0;
      if (!ids.length) throw new Error('사용안함 목록에서 되돌릴 디시콘을 찾지 못했습니다.');
      const room = Number.isFinite(maxCnt) ? Math.max(0, maxCnt - useCnt) : ids.length;
      if (!room) throw new Error(`사용 가능 개수(${maxCnt}개)를 이미 다 썼습니다.`);
      const take = ids.slice(0, room);
      let ok = true;
      try { ok = window.confirm(`사용안함 디시콘 ${ids.length}개 중 ${take.length}개를 다시 사용으로 되돌립니다.\n계속할까요?`); } catch (_) {}
      if (!ok) { setDcconMsg(''); return; }
      setDcconMsg('복구하는 중...');
      const body = new URLSearchParams();
      body.append('dccon_mode', 'setting_save'); body.append('save_type', 'notuse');
      take.forEach(id => body.append('data[]', id));
      const r2 = await dcconPost(ctx, 'https://m.dcinside.com/dccon/settingSave', body.toString(), '*/*');
      if (r2.status < 200 || r2.status >= 300) throw new Error(`복구 요청이 거절됐어요. (응답 ${r2.status})`);
      const st = dcconStates.member;
      st.pkgs = null; st.error = ''; st.detail = new Map(); st.activePkg = '';
      await fillDcconPanel();
    } catch (err) {
      setDcconMsg(err?.message || '복구하지 못했습니다.', true);
      showConRestore(false);
    } finally { restoringCon = false; }
  }

  // ── 인기 디시콘 → 사이트의 '디시콘 보기' 창 ──
  // 본문·댓글에서 디시콘(img.written_dccon)을 누르면 사이트가 직접 '디시콘 보기' 창을 띄운다.
  // 인기 목록의 디시콘을 누르면 그 묶음의 디시콘 번호(detail)를 하나 구해, 같은 모양의 img.written_dccon 을 눌러 주어 사이트가 같은 창을 띄우게 한다.
  // 창이 미리보기 위로 올라오는 것은 기존 보정(liftSiteLayers)이 맡는다.
  let dcconRankItems = [], rankViewBusy = false;
  const rankDetailCache = new Map();
  const firstDetailIdxOf = json => {
    const isIdx = v => /^\d+$/.test(String(v ?? '').trim());
    const arrs = [];
    const walk = (v, d) => { if (d > 4 || !v || typeof v !== 'object') return; if (Array.isArray(v)) { arrs.push(v); v.slice(0, 3).forEach(x => walk(x, d + 1)); } else Object.values(v).forEach(x => walk(x, d + 1)); };
    walk(json, 0);
    for (const arr of arrs) for (const o of arr) {
      if (!o || typeof o !== 'object') continue;
      for (const k of ['detail_idx', 'idx', 'no']) if (isIdx(o[k])) return String(o[k]).trim();
    }
    return '';
  };
  async function rankDetailIdx(p) {
    const raw = p.raw || {};
    for (const k of ['detail_idx', 'main_detail_idx', 'dccon_detail_idx', 'first_detail_idx']) if (/^\d+$/.test(String(raw[k] ?? ''))) return String(raw[k]);
    if (!p.idx) return '';
    if (rankDetailCache.has(p.idx)) return rankDetailCache.get(p.idx);
    let id = '';
    // 1) 디시콘 샵(누구나 볼 수 있는 묶음 상세)
    try {
      const r = await dcconGM('https://dccon.dcinside.com/index/package_detail', {
        method: 'POST', data: `package_idx=${encodeURIComponent(p.idx)}`,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, text/javascript, */*; q=0.01', Origin: 'https://dccon.dcinside.com', Referer: 'https://dccon.dcinside.com/' }
      });
      if (r.status >= 200 && r.status < 300) id = firstDetailIdxOf(parseJsonMaybe(String(r.responseText || '').trim()));
    } catch (_) {}
    // 2) 모바일 디시콘 창(내가 쓸 수 있는 묶음일 때만 받아진다)
    if (!id) {
      try {
        const ctx = await dcconContext(activePost?.info, dcconKey());
        const r = await dcconPost(ctx, 'https://m.dcinside.com/dccon/getDccon_tab', `idx=${encodeURIComponent(p.idx)}`, 'text/html,*/*');
        const boxes = r.status >= 200 && r.status < 300 ? parseDcconBoxes(new DOMParser().parseFromString(String(r.responseText || ''), 'text/html')) : new Map();
        const items = boxes.get(String(p.idx)) || (boxes.size === 1 ? [...boxes.values()][0] : null);
        if (items?.length) id = String(items[0].idx);
      } catch (_) {}
    }
    if (id) rankDetailCache.set(p.idx, id);
    return id;
  }
  // 인기 디시콘 정보 창(사이트의 '디시콘 보기' 창을 못 띄울 때): 큰 그림·이름·제작자와 '디시콘샵에서 보기' 버튼
  function showRankInfoCard(p) {
    document.getElementById('dc-preview-con-info')?.remove();
    const mk = (tag, css, text) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (text) e.textContent = text; return e; };
    const wrap = mk('div', 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);');
    wrap.id = 'dc-preview-con-info'; wrap.setAttribute('data-dcar', '');
    const lt = document.documentElement.getAttribute('data-dcc-theme') === 'light';   // 라이트 모드면 밝은 카드
    const card = mk('div', 'width:min(86vw,320px);box-sizing:border-box;padding:18px 16px 14px;border-radius:18px;background:' + (lt ? '#fff' : '#1b1b1f') + ';color:' + (lt ? '#222' : '#eee') + ';text-align:center;font:14px/1.5 system-ui,-apple-system,"Noto Sans KR",sans-serif;' + (lt ? 'box-shadow:none;outline:1px solid rgba(0,0,0,.14);' : 'box-shadow:0 10px 34px rgba(0,0,0,.5);'));   /* 라이트: 그림자 없음 */
    const im = mk('img', 'display:block;width:160px;height:160px;margin:0 auto 12px;object-fit:contain;border-radius:10px;background:' + (lt ? '#eee' : '#111') + ';');
    im.alt = ''; im.src = p.thumb;
    card.append(im, mk('div', 'font-size:16px;font-weight:700;word-break:keep-all;', p.title || '디시콘'));
    if (p.nick) card.appendChild(mk('div', 'margin-top:2px;font-size:13px;color:' + (lt ? '#666' : '#bbb') + ';', p.nick));
    const row = mk('div', 'display:flex;gap:8px;margin-top:16px;');
    const btn = (label, bg, fn) => { const b = mk('button', 'all:unset;flex:1;box-sizing:border-box;padding:10px 0;border-radius:12px;text-align:center;font-size:14px;font-weight:600;cursor:pointer;color:#fff;background:' + bg, label); b.type = 'button'; b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fn(); }); return b; };
    const close = () => wrap.remove();
    row.append(btn('닫기', lt ? '#8a8a94' : '#3a3a42', close), btn('디시콘샵에서 보기', '#4a5fc2', () => { try { window.open(p.href, '_blank', 'noopener'); } catch (_) {} close(); }));
    card.appendChild(row);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    wrap.appendChild(card);
    document.body.appendChild(wrap);
  }
  // 사이트는 디시콘을 누르면 먼저 작은 '디시콘 보기' 메뉴를 띄우고, 그걸 한 번 더 눌러야 디시콘 정보 창이 열린다.
  // 인기콘은 누르는 것 자체가 '정보 보기'이므로, 그 메뉴가 나타나는 즉시 대신 눌러서 정보 창으로 바로 넘어간다(메뉴는 그려지기 전에 눌린다).
  // 눌러 주기 전에 이미 보이던 같은 글자는 제외하고, 3초 안에 못 찾으면 아무것도 하지 않는다(메뉴가 그대로 남아 직접 누를 수 있다).
  function armConViewAuto(timeout = 3000) {
    const norm = (t) => String(t || '').replace(/\s+/g, '');
    const findAll = () => {
      const out = [];
      for (const el of document.querySelectorAll('a,button,li,span,div,p,em,strong,label,[role="button"]')) {
        if (el.children.length > 2 || norm(el.textContent) !== '디시콘보기' || !el.getClientRects().length) continue;
        if (el.closest('#dc-preview-con-info')) continue;
        out.push(el);
      }
      return out;
    };
    const before = new Set(findAll());
    let done = false, mo = null, timer = 0, poll = 0;
    const stop = () => { done = true; mo?.disconnect(); clearTimeout(timer); clearInterval(poll); };
    const tryClick = () => {
      if (done) return;
      const hit = findAll().find((el) => !before.has(el));
      if (!hit) return;
      stop();
      try { hit.click(); } catch (_) {}
    };
    try {
      mo = new MutationObserver(tryClick);
      mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    } catch (_) {}
    poll = setInterval(tryClick, 120);
    timer = setTimeout(stop, timeout);
  }
  async function openRankSiteView(i) {
    const p = dcconRankItems[i];
    if (!p || rankViewBusy) return;
    rankViewBusy = true;
    try {
      setDcconMsg('디시콘 정보를 불러오는 중...');
      const detail = await rankDetailIdx(p);
      if (!detail) {   // 사이트 창에 필요한 번호를 못 구해도 새 탭으로 튕기지 않고, 가진 정보로 정보 창을 띄운다(디시콘샵은 그 안의 버튼으로)
        setDcconMsg('');
        showRankInfoCard(p);
        return;
      }
      setDcconMsg('');
      // 눌러 줄 이미지는 미리보기 안이 아니라 body 에 둔다: 사이트는 눌린 이미지 근처에 창을 만들므로, 미리보기 안에 두면 창이 미리보기 레이아웃 안에 끼어 들어가 화면이 깨진다.
      // (id 가 dc- 로 시작해서 사이트 창 보정 대상에서는 빠진다. 사이트가 만든 창은 body 에 생기고 기존 보정이 맨 앞으로 올린다.)
      let im = document.getElementById('dc-preview-con-viewer');
      if (!im) {
        im = document.createElement('img');
        im.id = 'dc-preview-con-viewer'; im.className = 'written_dccon'; im.alt = ''; im.draggable = false;
        im.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none;';
        document.body.appendChild(im);
      }
      im.src = p.thumb; im.alt = p.title; im.title = p.title;
      im.setAttribute('conalt', p.title); im.setAttribute('detail', detail);
      armConViewAuto();   // 뜨는 '디시콘 보기' 메뉴를 대신 눌러 정보 창으로 바로 넘어간다
      try { im.click(); } catch (_) {}   // 사이트가 본문·댓글 디시콘을 누를 때와 같은 '디시콘 보기' 메뉴를 띄운다
      // 번호를 구하느라 시간이 걸렸을 수 있으니, 사이트 창 보정이 새 창을 놓치지 않게 보정 타이머를 다시 켠다 (인기 목록 영역에 클릭 이벤트만 흘려 보낸다)
      try { overlay?.querySelector('#dc-preview-con-rank-list')?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); } catch (_) {}
    } finally { rankViewBusy = false; }
  }

  // ── 디시콘 설정 (톱니바퀴) ──
  // 원문 디시콘 창의 톱니바퀴처럼 '사용중 / 사용안함' 디시콘 묶음을 보여 주고, 골라서 사용 여부를 바꾼다. (계정에 저장되는 설정이라 고닉 모드 전용)
  //   사용안함 목록: POST /dccon/loadDcconSetting mode=unuse_list  (사용 가능 개수 #maxCnt / #useCnt 도 함께 온다)
  //   사용중 목록:   이미 받아 둔 디시콘 창 목록(/dccon/getDccon)을 그대로 쓴다
  //   저장:          POST /dccon/settingSave dccon_mode=setting_save&save_type=notuse|use&data[]=번호…
  let dcconSetTab = 'use', dcconSetBusy = false, dcconSetDirty = false;
  const dcconSetSel = new Set();
  let dcconSetData = { use: [], unuse: [], maxCnt: null, useCnt: null, head: '', known: false };
  const isSettingOpen = () => overlay?.querySelector('#dc-preview-con-set')?.style.display === 'block';

  function setSettingMsg(msg, isError = false) {
    const el = overlay?.querySelector('#dc-preview-con-set-msg');
    if (!el) return;
    el.textContent = msg || '';
    el.style.display = msg ? 'block' : 'none';
    el.style.color = isError ? '#ffb3b3' : '#aaa';
  }
  function setSettingOpen(on) {
    on = !!on;
    const q = sel => overlay?.querySelector(sel);
    const win = q('#dc-preview-con-set');
    if (!win) return;
    win.style.display = on ? 'block' : 'none';
    q('#dc-preview-con-shop')?.classList.toggle('on', on);
    if (on && dcconRankOpen) setRankOpen(false);
    for (const sel of ['#dc-preview-con-tabsrow', '#dc-preview-con-grid']) { const el = q(sel); if (el) el.style.display = on ? 'none' : ''; }
    const msg = q('#dc-preview-con-msg');
    if (msg) msg.style.display = on ? 'none' : (msg.textContent ? 'block' : 'none');
    if (!on) { dcconSetSel.clear(); setSettingMsg(''); }
  }
  // 설정창에서 값이 바뀌었으면 닫을 때 디시콘 목록(탭)을 새로 채운다
  function closeDcconSetting() {
    const dirty = dcconSetDirty; dcconSetDirty = false;
    setSettingOpen(false);
    if (dirty && overlay?.querySelector('#dc-preview-con-panel')?.style.display === 'block') fillDcconPanel();
  }
  // 다른 버튼(즐겨찾기·인기 목록)을 눌렀을 때: 설정창을 닫는다. 바뀐 값이 있어 목록을 새로 채우는 중이면 true (그 클릭은 여기서 마친다)
  function leaveDcconSetting() {
    if (!isSettingOpen()) return false;
    if (dcconSetDirty) { closeDcconSetting(); return true; }
    setSettingOpen(false);
    return false;
  }

  function parseDcconSettingList(html) {
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    const items = [], seen = new Set();
    doc.querySelectorAll('input[name="package_idx[]"]').forEach(inp => {
      const id = String(inp.getAttribute('data-package-idx') || inp.value || '').trim();
      if (!id || seen.has(id)) return;
      seen.add(id);
      const row = inp.closest('li') || inp.parentElement;
      const im = row?.querySelector('img');
      const thumb = im ? ([im.getAttribute('data-original'), im.getAttribute('data-src'), im.getAttribute('src')].find(v => v && !/^data:/.test(v)) || '') : '';
      const title = norm(row?.querySelector('.tit,.title,.name,strong')?.textContent || im?.getAttribute('alt') || row?.textContent || '');
      items.push({ id, title: (title || `디시콘 ${id}`).slice(0, 40), thumb: thumb.replace(/^\/\//, 'https://') });
    });
    const maxCnt = parseInt(doc.querySelector('#maxCnt')?.value, 10), useCnt = parseInt(doc.querySelector('#useCnt')?.value, 10);
    return { items, maxCnt: Number.isFinite(maxCnt) ? maxCnt : null, useCnt: Number.isFinite(useCnt) ? useCnt : null, known: !!doc.querySelector('#maxCnt,#useCnt') };
  }
  async function loadDcconSettingData() {
    const ctx = await dcconContext(activePost?.info, 'member');
    const r = await dcconPost(ctx, 'https://m.dcinside.com/dccon/loadDcconSetting', 'mode=unuse_list', 'text/html,*/*');
    const html = String(r.responseText || '');
    const head = html.replace(/\s+/g, ' ').slice(0, 300);
    if (r.status < 200 || r.status >= 300) { const e = new Error(`설정 목록을 불러오지 못했어요. (응답 ${r.status})`); throw e; }
    const un = parseDcconSettingList(html);
    const pk = await loadDcconPackages(activePost?.info, 'member').catch(() => []);
    dcconSetData = { use: pk.map(p => ({ id: String(p.idx), title: p.title, thumb: dcconThumb(p) })), unuse: un.items, maxCnt: un.maxCnt, useCnt: un.useCnt, head, known: un.known };
  }

  function syncSettingSave() {
    const sv = overlay?.querySelector('#dc-preview-con-set-save');
    if (!sv) return;
    sv.disabled = dcconSetBusy || !dcconSetSel.size;
    sv.textContent = (dcconSetTab === 'use' ? '사용안함으로 변경' : '사용으로 변경') + (dcconSetSel.size ? ` (${dcconSetSel.size})` : '');
  }
  function renderDcconSetting() {
    const q = sel => overlay?.querySelector(sel);
    overlay?.querySelectorAll('#dc-preview-con-set [data-con-settab]').forEach(b => b.classList.toggle('on', b.dataset.conSettab === dcconSetTab));
    const d = dcconSetData, list = dcconSetTab === 'use' ? d.use : d.unuse;
    const info = q('#dc-preview-con-set-info');
    if (info) {
      const cnt = (d.maxCnt != null && d.useCnt != null) ? ` (사용중 ${d.useCnt} / 최대 ${d.maxCnt}개)` : '';
      info.textContent = (dcconSetTab === 'use' ? '체크한 디시콘을 사용안함으로 바꿉니다.' : '체크한 디시콘을 다시 사용으로 바꿉니다.') + cnt;
    }
    const box = q('#dc-preview-con-set-list');
    if (box) {
      if (!list.length) {
        const e = document.createElement('div');
        e.className = 'dc3-setempty'; e.textContent = dcconSetTab === 'use' ? '사용중인 디시콘이 없어요.' : '사용안함 디시콘이 없어요.';
        box.replaceChildren(e);
      } else {
        box.replaceChildren(...list.map(p => {
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'dc3-setrow' + (dcconSetSel.has(p.id) ? ' on' : ''); b.dataset.conSetrow = p.id;
          const im = document.createElement('img');
          im.alt = ''; im.decoding = 'async'; im.loading = 'lazy'; im.draggable = false; if (p.thumb) im.src = p.thumb;
          const tt = document.createElement('span'); tt.className = 'dc3-settit'; tt.textContent = p.title;
          const ck = document.createElement('span'); ck.className = 'dc3-setchk';
          b.append(im, tt, ck);
          return b;
        }));
        box.scrollTop = 0;
      }
    }
    syncSettingSave();
  }

  async function toggleDcconSetting() {
    if (isSettingOpen()) return closeDcconSetting();
    setSettingOpen(true);
    const body = overlay?.querySelector('#dc-preview-con-set-body');
    if (dcconKey() !== 'member') {
      if (body) body.style.display = 'none';
      return setSettingMsg('디시콘 설정은 로그인한 고닉 모드에서만 쓸 수 있어요. 고닉으로 바꾼 뒤 다시 눌러 주세요.');
    }
    if (body) body.style.display = '';
    dcconSetTab = 'use'; dcconSetSel.clear();
    dcconSetData = { use: [], unuse: [], maxCnt: null, useCnt: null, head: '', known: false };
    renderDcconSetting();
    setSettingMsg('불러오는 중...');
    try { await loadDcconSettingData(); }
    catch (err) {
      if (isSettingOpen()) { if (body) body.style.display = 'none'; setSettingMsg(err?.message || '설정 목록을 불러오지 못했어요.', true); }
      return;
    }
    if (!isSettingOpen() || dcconKey() !== 'member') return;
    renderDcconSetting();
    // 사용안함 목록 응답이 예상한 모양이 아니면(개수 칸도 목록도 없음) 원인 확인용으로 앞부분을 보여 준다
    if (!dcconSetData.known && !dcconSetData.unuse.length) setSettingMsg('사용안함 목록을 읽지 못했어요. 응답 형식이 예상과 달라요.', true, { head: dcconSetData.head });
    else setSettingMsg('');
  }

  async function saveDcconSetting() {
    if (dcconSetBusy) return;
    const toUse = dcconSetTab === 'unuse', d = dcconSetData, ids = [...dcconSetSel];
    if (!ids.length) return setSettingMsg('바꿀 디시콘을 먼저 골라주세요.', true);
    if (toUse && d.maxCnt != null && d.useCnt != null) {
      const room = Math.max(0, d.maxCnt - d.useCnt);
      if (ids.length > room) return setSettingMsg(room ? `사용 가능 개수가 ${room}개 남았어요. ${room}개 이하로 골라주세요.` : `사용 가능 개수(${d.maxCnt}개)를 이미 다 썼어요.`, true);
    }
    let ok = true;
    try { ok = window.confirm(`선택한 디시콘 ${ids.length}개를 ${toUse ? '사용' : '사용안함'}으로 바꿀까요?`); } catch (_) {}
    if (!ok) return;
    dcconSetBusy = true; syncSettingSave(); setSettingMsg('저장하는 중...');
    try {
      const ctx = await dcconContext(activePost?.info, 'member');
      const body = new URLSearchParams();
      body.append('dccon_mode', 'setting_save'); body.append('save_type', toUse ? 'notuse' : 'use');
      ids.forEach(id => body.append('data[]', id));
      const r = await dcconPost(ctx, 'https://m.dcinside.com/dccon/settingSave', body.toString(), '*/*');
      if (r.status < 200 || r.status >= 300) throw new Error(`저장 요청이 거절됐어요. (응답 ${r.status})`);
      const cj = parseJsonMaybe(String(r.responseText || '').trim());
      if (cj && typeof cj === 'object' && (cj.result === false || cj.result === 'fail')) throw new Error(String(cj.cause || cj.msg || '저장하지 못했어요.'));
      const st = dcconStates.member;
      st.pkgs = null; st.error = ''; st.detail = new Map(); st.activePkg = '';
      dcconSetDirty = true; dcconSetSel.clear();
      await loadDcconSettingData();
      // 서버가 실제로 바꿨는지 새 목록으로 확인한다
      const still = new Set((toUse ? dcconSetData.unuse : dcconSetData.use).map(p => p.id));
      const stuck = ids.filter(id => still.has(id)).length;
      if (stuck === ids.length) setSettingMsg('저장 요청은 받아들여졌지만 목록이 바뀌지 않았어요.', true);
      else setSettingMsg(`${ids.length - stuck}개를 ${toUse ? '사용' : '사용안함'}으로 바꿨어요.` + (stuck ? ` (${stuck}개는 그대로예요)` : ''));
    } catch (err) {
      setSettingMsg(err?.message || '저장하지 못했어요.', true);
    } finally {
      dcconSetBusy = false;
      if (isSettingOpen()) renderDcconSetting();
    }
  }

  async function toggleDcconPanel() {
    const panel = overlay?.querySelector('#dc-preview-con-panel');
    if (!panel) return;
    if (panel.style.display === 'block') return closeDcconPanel();
    closeTxtPanel();
    panel.style.display = 'block';
    syncConOpen();
    revealConPanel();
    await fillDcconPanel();
  }

  // 고닉 ↔ 유동 전환: 모드마다 쓸 수 있는 디시콘이 다르므로, 고른 디시콘(글자콘 제외)은 비우고 열린 패널은 새 모드 목록으로 바꾼다.
  function syncDcconToMode() {
    if (!selectedCon || selectedCon.type !== 'text') setSelectedCon(null, true);
    dblFirst = null;
    if (overlay?.querySelector('#dc-preview-con-panel')?.style.display === 'block') fillDcconPanel();
  }

  async function writePreviewComment(info, text, parentId, guestNick, guestPw, human, targetPage = 1, con = null, replyRootId = '', noWarm = false, editId = '') {
    // 답글에 다는 답글. 디시 원래 화면의 요청 형식을 따른다.
    //  - 글자 댓글: mode=com_mention, comment_no=답하는 대상 답글 번호, reple_id=0 (서버가 @닉네임 멘션을 붙임)
    //  - 디시콘:    먼저 글자 댓글과 같은 com_mention 으로 보내고, 서버가 거부하면 디시 원래 화면 방식(com_write, 원댓글 번호 + reple_id)으로 한 번 더 보낸다.
    const isNested = !!replyRootId && replyRootId !== String(parentId || '');
    const useMention = isNested;
    // 원본 사이트 캡처 결과: 원댓글에 다는 답글 = mode=com_reple, comment_no=원댓글 번호, reple_id=0
    const useReple = !!parentId && !isNested;
    // 닉네임+비밀번호가 있으면 로그인 여부와 상관없이 비로그인(쿠키 없음)으로 작성한다.
    // 인증 실패 시 로그인 계정으로 대신 작성되는 일이 없도록 폴백하지 않는다.
    const guestMode = !!(guestNick && guestPw);
    // 입력하는 동안 미리 받아 둔 인증 키가 있으면 그대로 쓴다 (등록 직전 왕복 1회 절약)
    let auth = null, usedWarm = false;
    const warm = noWarm ? null : takeWarmAuth(info, guestMode);
    if (warm) { try { auth = await warm; usedWarm = true; } catch (_) { auth = null; } }
    if (!auth) auth = guestMode
      ? await getGuestWriteAuth(info, 'com_submit', true)
      : await getCommentWriteAuth(info, 'com_submit', true);

    try {
      const isBot = navigator.webdriver || (typeof PW.isBotWebGL === 'function' && PW.isBotWebGL());
      if (!isBot && auth.blockKey) {
        if (guestMode) {
          auth.jar.set('cmtw_chk', auth.blockKey);
        } else {
          const exp = new Date(Date.now() + 3 * 60 * 1000).toUTCString();
          document.cookie = `cmtw_chk=${auth.blockKey}; path=/; expires=${exp}; domain=.dcinside.com;`;
        }
      }
    } catch (_) {}

    // 원본 사이트는 디시콘 등록 직전에 /dccon/dccon_chk 로 사용 가능 여부를 먼저 확인한다.
    let memoText = text, detailIdx = (con && con.type !== 'text' && con.type !== 'double') ? con.idx : '';
    const runChk = async (c) => {
      const chk = await authedRequest({
        method: 'POST', sameOrigin: true, url: 'https://m.dcinside.com/dccon/dccon_chk', referrer: auth.postUrl,
        data: new URLSearchParams({ detail_idx: c.idx, package_idx: c.pkg, gall_id: info.id, mode: 'comment' }).toString(), timeout: 15000, urgent: true,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Accept: 'application/json, text/javascript, */*; q=0.01', 'X-CSRF-TOKEN': auth.csrf, 'X-Requested-With': 'XMLHttpRequest', Origin: 'https://m.dcinside.com', Referer: auth.postUrl }
      }, COMMENT_GAP, guestMode ? auth.jar : null);
      return parseJsonMaybe(String(chk.responseText || chk.response || '').trim());
    };
    const chkFailed = cj => !!cj && typeof cj === 'object' && (cj.result === false || (typeof cj.result === 'string' && cj.result !== 'ok'));
    const chkMsg = cj => String(cj.cause || cj.msg || '이 디시콘은 사용할 수 없습니다.') + ' (디시콘 확인 단계)';
    const goodTag = cj => (cj && typeof cj.img_tag === 'string' && /^\s*<img/i.test(cj.img_tag)) ? cj.img_tag : '';
    // 원본 사이트는 디시콘 등록 직전에 /dccon/dccon_chk 로 사용 가능 여부와 공식 메모(img_tag)를 받는다.
    if (con && con.type !== 'text') {
      try {
        if (con.type === 'double') {
          const c1 = await runChk(con.a), c2 = await runChk(con.b);
          const bad = [c1, c2].find(chkFailed);
          if (bad) return { ok: false, message: chkMsg(bad) };
          memoText = dblFirstTag(goodTag(c1) || dcconImgTag(con.a)) + (goodTag(c2) || dcconImgTag(con.b));
        } else {
          const cj = await runChk(con);
          if (goodTag(cj)) memoText = goodTag(cj);
          if (chkFailed(cj)) return { ok: false, message: chkMsg(cj) };
        }
      } catch (_) { /* 확인 요청이 실패해도 등록은 시도한다 */ }
    }
    if (con?.type === 'double') {
      if (memoText === text) memoText = dblFirstTag(dcconImgTag(con.a)) + dcconImgTag(con.b);
      detailIdx = `${con.a.idx}|dccon|${con.b.idx}`;   // 원본 사이트 형식: 첫번째|dccon|두번째
    }

    // 원댓글에 다는 답글도 reple_id 에 원댓글 번호를 보내야 대댓글로 등록된다 (비우면 일반 댓글이 됨)
    const params = new URLSearchParams({
      comment_memo: memoText, comment_nick: guestNick || '', comment_pw: guestPw || ((guestNick || con) ? '' : 'undefined'),
      mode: editId ? 'com_modify' : (useReple ? 'com_reple' : (useMention ? 'com_mention' : 'com_write')), comment_no: editId || parentId || '', bw_alert: '', id: info.id, no: info.no, best_chk: '',
      board_id: auth.boardId || '', reple_id: (useMention || useReple) ? '0' : '', cpage: String(Math.max(1, Number(targetPage) || 1)), con_key: auth.blockKey
    });
    if (con?.type === 'text') {
      // 원본 사이트: 메모=글자, detail_idx 는 빈 값, 색은 '#' 없는 소문자 6자리
      const hex = v => String(v || '').replace('#', '').toLowerCase();
      params.set('detail_idx', '');
      params.set('txtcon_bcolor', hex(con.bg)); params.set('txtcon_fcolor', hex(con.fg));
      if (!useMention && !useReple) params.delete('cpage');
    } else if (con) {
      params.set('detail_idx', detailIdx);
      if (!useMention && !useReple) params.delete('cpage');   // 원본 사이트는 디시콘 등록 때 cpage·package_idx 를 보내지 않는다
      if (dcconBig) params.set('use_bigdccon', '1');
    }
    if (auth.robot?.name) params.set(auth.robot.name, '1');
    else for (const [k, v] of (auth.extraFields || [])) if (k !== '_token') params.set(k, v);

    Object.entries({
      use_gall_nickname: '', 'cf-turnstile-response': human?.token || '', ts_state: human?.state || '',
      ts_focus_ms: String(human?.focusMs ?? ''), ts_token_ms: String(human?.tokenMs ?? ''), ts_err: ''
    }).forEach(([k, v]) => params.set(k, v));

    let res = await authedRequest({
      method: 'POST', sameOrigin: true, url: 'https://m.dcinside.com/ajax/comment-write', referrer: auth.postUrl, data: params.toString(), timeout: 20000, urgent: true,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-CSRF-TOKEN': auth.csrf, 'X-Requested-With': 'XMLHttpRequest', Origin: 'https://m.dcinside.com', Referer: auth.postUrl }
    }, COMMENT_GAP, guestMode ? auth.jar : null);

    let raw = res.responseText || res.response || '';
    let parsed = parseCommentWriteResponse(raw);
    // 대댓글 디시콘이 com_mention 으로 명확히 거부되면(ok === false) 원래 화면 방식으로 한 번만 다시 보낸다.
    if (isNested && con && parsed.ok === false) {
      params.set('mode', 'com_write'); params.set('comment_no', replyRootId); params.set('reple_id', String(parentId));
      res = await authedRequest({
        method: 'POST', sameOrigin: true, url: 'https://m.dcinside.com/ajax/comment-write', referrer: auth.postUrl, data: params.toString(), timeout: 20000, urgent: true,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-CSRF-TOKEN': auth.csrf, 'X-Requested-With': 'XMLHttpRequest', Origin: 'https://m.dcinside.com', Referer: auth.postUrl }
      }, COMMENT_GAP, guestMode ? auth.jar : null);
      raw = res.responseText || res.response || '';
      parsed = parseCommentWriteResponse(raw);
    }
    if (usedWarm && parsed.ok === false && !HUMAN_REQ_RE.test(parsed.message || '')) {   // 미리 받은 키로 실패하면 새 키로 한 번만 다시 (사람 확인 요구는 제외)
      return writePreviewComment(info, text, parentId, guestNick, guestPw, human, targetPage, con, replyRootId, true, editId);
    }
    let refreshed = false, page = null;
    // 등록 응답에 갱신된 댓글 목록이 그대로 실려 오면 그걸 쓰고 목록 재요청을 생략한다.
    // (내 댓글이 들어 있고, 지금 화면보다 줄지 않았을 때만 신뢰 → 일부만 온 응답으로 목록이 덮이는 일 방지)
    if (parsed.ok) {
      try {
        const pr = parseCommentPage(raw, targetPage);
        const prev = displayedCommentState?.comments ? countComments(displayedCommentState.comments).total : 0;
        // 내 댓글 글자가 보이거나(글자 댓글), 댓글 수가 지금 화면보다 늘었으면(디시콘처럼 글자 비교가 안 되는 경우) 믿는다 → 목록 재요청 생략
        const total = pr.comments.length ? countComments(pr.comments).total : 0;
        if (pr.comments.length && total >= prev && (containsCommentText(pr.comments, text) || total > prev)) {
          const seen = new Set();
          const comments = pr.comments.filter(c => dedupeComment(c, seen));
          const cur = Math.max(1, pr.currentPage || targetPage);
          page = { comments, currentPage: cur, totalPages: Math.max(1, pr.totalPages || cur), found: pr.found || 0, loading: false, error: '' };
          clearCommentCacheForPost(info);
          setCache(commentCache, commentPageKey(info, cur), page);
          refreshed = true;
        }
      } catch (_) { page = null; }
    }
    if (parsed.ok === null) {
      try {
        clearCommentCacheForPost(info);
        const check = await fetchCommentPageCached(info, targetPage, true, 0, true);
        refreshed = true;
        if (containsCommentText(check.comments, text)) parsed = { ok: true, message: '' };
      } catch (_) {}
      if (parsed.ok === null) parsed = { ok: false, message: parsed.message };
    }
    return parsed.ok
      ? { ok: true, message: parsed.message, refreshed, page }
      : { ok: false, message: (parsed.message || (editId ? '댓글 수정에 실패했습니다.' : '댓글 등록에 실패했습니다.')) + (con ? ` (HTTP ${res.status || '?'})` : '') };
  }

  // ── UI & 렌더링 ──

  // 확대 이미지(라이트박스): 두 손가락으로 이미지만 확대/축소, 확대 중엔 한 손가락으로 이동
  const LB = { s: 1, x: 0, y: 0, mode: '', d0: 0, s0: 1, x0: 0, y0: 0, mx: 0, my: 0, sx: 0, sy: 0, moved: false };
  const lbClamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  function lbApply(img, anim) {
    if (!img) return;
    const w = img.clientWidth * LB.s, h = img.clientHeight * LB.s;
    const mx = Math.max(0, (w - window.innerWidth) / 2), my = Math.max(0, (h - window.innerHeight) / 2);
    LB.x = lbClamp(LB.x, -mx, mx); LB.y = lbClamp(LB.y, -my, my);
    img.style.transition = anim ? 'transform .2s ease' : 'none';
    img.style.transform = `translate3d(${LB.x}px,${LB.y}px,0) scale(${LB.s})`;
  }
  function lbReset(img, anim) { LB.s = 1; LB.x = 0; LB.y = 0; LB.mode = ''; LB.moved = false; lbApply(img, anim); }

  function closeLightbox(fromPop) {
    if (fromPop !== true) pvRemoveLayer('lightbox');
    if (!lightbox) return;
    lightbox.style.display = 'none';
    const img = lightbox.querySelector('img');
    if (img) { lbReset(img, false); img.removeAttribute('src'); }
  }

  function bindLightboxGestures() {
    const img = () => lightbox.querySelector('img');
    const mid = (t) => ({ x: (t[0].clientX + t[1].clientX) / 2 - window.innerWidth / 2, y: (t[0].clientY + t[1].clientY) / 2 - window.innerHeight / 2 });
    lightbox.addEventListener('touchstart', (e) => {
      if (e.target.closest('#dc-preview-lightbox-close')) return;
      if (e.touches.length === 2) {
        const m = mid(e.touches);
        Object.assign(LB, { mode: 'pinch', d0: touchDist(e.touches), s0: LB.s, x0: LB.x, y0: LB.y, mx: m.x, my: m.y, moved: true });
      } else if (e.touches.length === 1) {
        Object.assign(LB, { mode: 'pan', sx: e.touches[0].clientX, sy: e.touches[0].clientY, x0: LB.x, y0: LB.y, moved: false });
      }
    }, { passive: true });
    lightbox.addEventListener('touchmove', (e) => {
      if (e.cancelable) e.preventDefault();
      const el = img();
      if (LB.mode === 'pinch' && e.touches.length >= 2 && LB.d0 > 0) {
        const m = mid(e.touches);
        const s = lbClamp(LB.s0 * touchDist(e.touches) / LB.d0, 1, 6);
        const px = (LB.mx - LB.x0) / LB.s0, py = (LB.my - LB.y0) / LB.s0;   // 처음 손가락 사이에 있던 이미지 위의 점
        LB.s = s; LB.x = m.x - px * s; LB.y = m.y - py * s;
        lbApply(el, false);
      } else if (LB.mode === 'pan' && e.touches.length === 1 && LB.s > 1.02) {
        const dx = e.touches[0].clientX - LB.sx, dy = e.touches[0].clientY - LB.sy;
        if (Math.abs(dx) > 6 || Math.abs(dy) > 6) LB.moved = true;
        LB.x = LB.x0 + dx; LB.y = LB.y0 + dy;
        lbApply(el, false);
      }
    }, { passive: false });
    const end = (e) => {
      if (e.touches.length === 1 && LB.mode === 'pinch') {
        // 두 손가락 중 하나만 뗀 경우: 남은 손가락으로 이어서 이동
        Object.assign(LB, { mode: 'pan', sx: e.touches[0].clientX, sy: e.touches[0].clientY, x0: LB.x, y0: LB.y });
      }
      if (e.touches.length === 0) {
        if (LB.s < 1.05) lbReset(img(), true);
        else lbApply(img(), true);
        LB.mode = '';
      }
    };
    lightbox.addEventListener('touchend', end, { passive: true });
    lightbox.addEventListener('touchcancel', end, { passive: true });
    lightbox.addEventListener('click', (e) => {
      if (e.target.closest('#dc-preview-lightbox-close')) { closeLightbox(); return; }
      if (LB.moved) { LB.moved = false; return; }                       // 확대/이동 직후의 손가락 뗌은 무시
      if (LB.s > 1.02) { lbReset(img(), true); return; }                // 확대 상태에서 탭하면 원래 크기로
      closeLightbox();
    });
  }

  function openLightbox(src) {
    if (!src) return;
    ensureStyles();
    if (!pvLayers.includes('lightbox')) pvPush('lightbox');
    if (!lightbox) {
      lightbox = document.createElement('div');
      lightbox.id = 'dc-preview-lightbox';
      lightbox.innerHTML = '<button type="button" id="dc-preview-lightbox-close" aria-label="닫기">×</button><img alt="확대 이미지" draggable="false">';
      document.body.appendChild(lightbox);
      bindLightboxGestures();
    }
    const img = lightbox.querySelector('img');
    lbReset(img, false);
    img.src = src;
    lightbox.style.display = 'flex';
  }

  function ensureStyles() {
    if (document.getElementById('dc-preview-style')) return;
    // 끌어서 닫는 동안 --dc-tint를 매 프레임 바꾸는데, 상속되는 변수면 본문/댓글 전체 요소의 스타일을 매번 다시 계산한다.
    // 상속을 끄면 오버레이 자신만 갱신된다 (끝단에서 당길 때 프리징의 주원인).
    try { CSS.registerProperty({ name: '--dc-tint', syntax: '*', inherits: false }); CSS.registerProperty({ name: '--dc-tint-o', syntax: '<number>', inherits: false, initialValue: '0.14' }); } catch (_) {}
    const style = document.createElement('style');
    style.id = 'dc-preview-style';
    style.textContent = `
      a[data-dc-preview-read="1"] .subjectin, a.subjectin[data-dc-preview-read="1"], a.subject[data-dc-preview-read="1"], .gall_tit a[data-dc-preview-read="1"] { color:#8f5fd6 !important; }
      html.dcc[data-dcc-theme="dark"] ul.gall-detail-lst a[data-dc-preview-read="1"] .subjectin { color:#b69cff !important; }
      html.dcc[data-dcc-theme="light"] ul.gall-detail-lst a[data-dc-preview-read="1"] .subjectin { color:#7a3fc4 !important; }
      /* 미리보기가 열려 있는 동안 기존 화면의 하단 버튼(플로팅 바·글쓰기·ON/OFF)은 중심으로 축소되며 투명해져 사라진다. 닫히면 바운스로 나타난다 */
      html.dc-preview-on #dcc-floating-nav, html.dc-preview-on #dcc-write-fab, html.dc-preview-on [data-dcar="1"] { pointer-events:none!important; }
      html.dc-pv-hidden #dcc-floating-nav, html.dc-pv-hidden #dcc-write-fab, html.dc-pv-hidden [data-dcar="1"], html.dc-pv-hidden [data-dcar-wave] { visibility:hidden!important; }   /* 애니메이션이 끝난 뒤에는 아예 렌더링하지 않는다 (뒤에서 블러가 계속 그려지지 않게) */
      #dc-preview-overlay { position:fixed; top:0; left:0; width:100%; height:100%; z-index:2147483646; display:none; align-items:stretch; justify-content:center; opacity:0; transition:opacity .22s ease; touch-action:pan-x pan-y; }
      /* 열리는 애니메이션 동안엔 블러(backdrop-filter) 없이 어두운 막만 쓰고, 끝난 뒤(.dc-settled)에 블러를 켠다: 전체 화면 블러가 페이드/슬라이드와 겹치면 프레임이 크게 떨어진다 */
      #dc-preview-overlay::before { content:''; position:absolute; inset:0; z-index:0; pointer-events:none; background:rgba(12,12,16,0); transition:background-color .2s ease; }
      #dc-preview-overlay.dc-settled::before { background:rgba(12,12,16,0); -webkit-backdrop-filter:blur(14px) saturate(125%); backdrop-filter:blur(14px) saturate(125%); }
      #dc-preview-overlay.dc-typing::before, #dc-preview-overlay.dc-con-open::before { -webkit-backdrop-filter:none; backdrop-filter:none; background:rgb(12,12,16); bottom:-480px; }   /* 입력 중엔 불투명 + 아래로 넓혀, 파이어폭스 하단 탭 막대·키보드 위 틈으로 뒤 페이지가 비치지 않게 한다 */
      #dc-preview-overlay::after { content:''; position:absolute; inset:0; z-index:0; pointer-events:none; background:#000; opacity:var(--dc-tint-o, .14); will-change:opacity; display:none; }   /* 색을 바꾸지 않고 opacity만 바꿔 매 프레임 repaint 없이 합성만 한다 */
      #dc-preview-overlay.dc-visible { display:flex; opacity:1; }
      #dc-preview-overlay:not(.dc-visible) { pointer-events:none; }   /* 닫는 즉시 아래 본문이 터치/스크롤을 받는다 */
      #dc-preview-panel {
        position:relative; z-index:1; width:100%; height:var(--dc-ph,100%); overflow-y:auto; overflow-x:hidden;
        overscroll-behavior:none; -webkit-overflow-scrolling:touch; touch-action:pan-x pan-y; -webkit-text-size-adjust:100%; text-size-adjust:100%;   /* 세로 스크롤은 브라우저 네이티브, 좌우 이동은 JS가 transform으로 처리 */
        color:#f3f5f8; background:none;   /* 창 전체 배경은 #dc-preview-overlay::before/::after 한 겹만 쓴다 (패널 배경 제거) */
        transform:translateY(18px); transition:transform .26s cubic-bezier(.22,1,.36,1);
        padding:max(18px,env(safe-area-inset-top)) 17px max(120px,calc(env(safe-area-inset-bottom) + 96px));
      }
      #dc-preview-overlay.dc-visible #dc-preview-panel { transform:translateY(0); }
      #dc-preview-overlay.dc-closing #dc-preview-panel { transform:translateY(0); transition:none; }
      #dc-preview-overlay.dc-closing { transition:opacity .11s ease-out; }   /* 닫을 때는 더 빨리 투명해진다 (열 때는 기존 .22s) */
      /* 맨 아래에서 위로 당겼다 놓으면 댓글 새로고침: 안내 알약(당기는 동안·새로고침 중에만 보인다) */
      #dc-preview-pull-hint { position:absolute; left:50%; bottom:max(22px,calc(env(safe-area-inset-bottom) + 14px)); z-index:3; transform:translate(-50%,6px); width:40px; height:40px; padding:0; display:flex; align-items:center; justify-content:center; border-radius:999px; line-height:1; color:rgba(255,255,255,.92); background:none; border:0; box-shadow:none; opacity:0; visibility:hidden; pointer-events:none; transition:opacity .18s ease, transform .18s ease, visibility 0s linear .18s; }
      #dc-preview-pull-hint[data-state="ready"], #dc-preview-pull-hint[data-state="busy"] { opacity:1; visibility:visible; transform:translate(-50%,0); transition-delay:0s; }
      #dc-preview-pull-hint svg { width:26px; height:26px; filter:drop-shadow(0 1px 3px rgba(0,0,0,.55)); fill:none; stroke:currentColor; stroke-width:2.2; stroke-linecap:round; stroke-linejoin:round; }
      #dc-preview-pull-hint[data-state="busy"] svg { animation:dc-pull-spin .8s linear infinite; }
      @keyframes dc-pull-spin { to { transform:rotate(360deg); } }
      #dc-preview-overlay.dc-typing #dc-preview-pull-hint, #dc-preview-overlay.dc-room #dc-preview-pull-hint, #dc-preview-overlay.dc-con-open #dc-preview-pull-hint { display:none; }
      #dc-preview-overlay:not(.dc-settled) #dc-preview-panel { will-change:transform; }
      #dc-preview-panel * { box-sizing:border-box; }
      /* 본문 위(갤러리 제목·글 제목·정보 줄)는 스크립트 레이아웃 없이 원문 CSS가 정한다. 패널의 좌우 안쪽 간격(17px)만 걷어 내서 원문 상자의 자체 간격이 두 번 겹치지 않게 한다. */
      #dc-preview-header { touch-action:pan-x pan-y; user-select:none; }
      #dc-preview-gallery { color:#fff; }
      #dc-preview-header.dc-pv-orig { margin:0 -17px; }
      #dc-preview-header .dc-pv-infowrap { margin:0; padding:0; }
      #dc-preview-header .dc-pv-anc, #dc-preview-header .gall-tit-box { background:none !important; box-shadow:none !important; }
      #dc-preview-header img { max-width:100%; }
      #dc-preview-title { color:rgba(255,255,255,.96); overflow-wrap:anywhere; }   /* 원문 제목 상자가 있으면 비어 있어 안 보인다 */
      #dc-preview-title:empty { display:none; }
      .dc-preview-comment-writer { display:flex; align-items:center; flex-wrap:wrap; gap:5px; color:rgba(255,255,255,.88); font-size:12px; font-weight:500; line-height:1.45; overflow-wrap:anywhere; }
      .dc-preview-comment-author-wrap { display:inline-flex; align-items:center; flex-wrap:wrap; gap:4px; }
      .dc-preview-ip-tag { color:rgba(255,255,255,.68); font-size:11px; }
      /* 원문 정보 줄(닉네임·시간·조회·추천): 원문 CSS가 그리게 두고 바깥 상자만 비운다 */
      #dc-preview-info { margin:0 -17px; }
      #dc-preview-info:empty { display:none; }
      /* 우리 바깥 래퍼만 비우고, 원문 클래스(.gallview-tit-box·조상 상자)의 여백·안쪽 간격·높이는 원문 CSS 그대로 둔다. 배경·그림자만 지운다. */
      #dc-preview-info .dc-pv-infowrap { margin:0; padding:0; }
      #dc-preview-info .dc-pv-anc, #dc-preview-info .gallview-tit-box { background:none !important; box-shadow:none !important; }
      #dc-preview-info img { max-width:100%; }
      #dc-preview-panel [data-dc-gallog] :is(.nickname,.nick,.gall_writer,.writer,.ub-writer,.user_nick), #dc-preview-panel .dc-preview-comment-author-wrap[data-dc-gallog], #dc-preview-panel a[data-dc-gallog], #dc-preview-panel .dc-preview-comment-author-wrap { cursor:pointer; }
      .dc-preview-comment-writer img { max-height:18px; width:auto; vertical-align:middle; display:inline-block; }
      #dc-preview-content { color:rgba(255,255,255,.96); font-size:15px; line-height:1.75; overflow:visible; overflow-wrap:anywhere; }
      #dc-preview-content img { max-width:100%; height:auto; border-radius:10px; }
      #dc-preview-content img[data-dc-zoomable="1"], .dc-preview-comment-text img[data-dc-zoomable="1"] { cursor:zoom-in; }
      #dc-preview-content a[data-dc-blockimg] { display:flex; align-items:center; justify-content:center; gap:8px; box-sizing:border-box; width:100%; min-height:96px; margin:8px 0; padding:14px 16px; border:1px solid rgba(255,255,255,.26); border-radius:14px; background:rgba(255,255,255,.07); color:rgba(255,255,255,.9); font-size:14px; font-weight:600; line-height:1.4; text-align:center; text-decoration:none; cursor:pointer; -webkit-tap-highlight-color:transparent; }   /* 차단 배너: 원문 그림은 테두리·글자 색이 미리보기와 안 맞아, 같은 유리 톤의 배너로 그린다 */
      #dc-preview-content a[data-dc-blockimg] > img { display:none!important; }
      #dc-preview-content a[data-dc-blockimg]::after { content:'매니저 차단 이미지 · 눌러서 보기'; }
      #dc-preview-content a[data-dc-blockimg]:active { background:rgba(255,255,255,.14); }
      #dc-preview-content :is(video,iframe) { display:block; width:100%; max-width:100%; height:auto; margin:12px auto; border:0; border-radius:10px; background:rgba(0,0,0,.45); }
      #dc-preview-content video { object-fit:contain; position:static; transform:none; }
      #dc-preview-content video::-webkit-media-controls, #dc-preview-content video::-webkit-media-controls-enclosure, #dc-preview-content video::-webkit-media-controls-panel { display:flex!important; opacity:1!important; visibility:visible!important; }
      /* 영상 프레임은 패널 좌우 여백(17px)을 모두 걷어내 화면 양끝까지 꽉 채운다. 세로·정사각 영상도 높이 상한을 키워 폭이 줄지 않게 한다 */
      #dc-preview-content { --dc-bleed:17px; }
      #dc-preview-content .dc-vwrap { position:relative; display:flex; justify-content:center; margin:0 calc(var(--dc-bleed) * -1); overflow:visible; }
      #dc-preview-content .dc-vwrap video { margin:12px auto; }
      /* 좌우 더블탭 ±3초 건너뛰기 안내 */
      #dc-preview-content .dc-vseek { position:absolute; top:50%; transform:translateY(-50%); padding:8px 14px; border-radius:999px; background:rgba(0,0,0,.5); color:#fff; font-size:14px; font-weight:700; line-height:1; pointer-events:none; opacity:0; transition:opacity .18s ease; z-index:2; }
      #dc-preview-content .dc-vseek[data-side="-1"] { left:14%; }
      #dc-preview-content .dc-vseek[data-side="1"] { right:14%; }
      #dc-preview-content .dc-vseek.on { opacity:1; transition:none; }
      #dc-preview-content .dc-vplay { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:56px; height:56px; padding:0 0 0 4px; border:0; border-radius:50%; background:rgba(0,0,0,.55); color:#fff; font-size:22px; line-height:56px; text-align:center; cursor:pointer; z-index:2; }
      #dc-preview-content iframe { aspect-ratio:16/9; width:calc(100% + var(--dc-bleed) * 2); max-width:none; margin-left:calc(var(--dc-bleed) * -1); margin-right:calc(var(--dc-bleed) * -1); }
      #dc-preview-content iframe[data-dc-short="1"]:not([data-dc-ar]) { width:min(100%,360px); aspect-ratio:9/16; margin-left:auto; margin-right:auto; }
      /* 영상 비율은 JS가 --dc-ar(가로/세로)로 알려 준다: 가로 영상은 폭을 꽉 채우고, 세로·정사각 영상은 화면 높이를 넘지 않는 폭으로 가운데 정렬 */
      #dc-preview-content :is(video,iframe)[data-dc-ar] {
        --dc-max-h:min(90vh,1200px);
        aspect-ratio:var(--dc-ar); width:min(100%,calc(var(--dc-max-h) * var(--dc-ar))); height:auto; max-height:var(--dc-max-h);
      }
      #dc-preview-content iframe[data-dc-ar] { width:min(calc(100% + var(--dc-bleed) * 2),calc(var(--dc-max-h) * var(--dc-ar))); }
      #dc-preview-content iframe[data-dc-ar]:not([data-dc-orient="landscape"]) { margin-left:auto; margin-right:auto; }
      @supports (height:1dvh) { #dc-preview-content :is(video,iframe)[data-dc-ar] { --dc-max-h:min(90dvh,1200px); } }
      /* 영상 프레임 경계: 눈에 잘 안 띄는 회색 가는 테두리 + 은은한 그림자 */
      #dc-preview-content :is(video,iframe) { border:1px solid rgba(165,170,180,.26); box-shadow:0 4px 14px rgba(0,0,0,.4), 0 1px 3px rgba(0,0,0,.32); }
      .dc-preview-comment-text video { display:block; max-width:100%; max-height:50vh; height:auto; border-radius:8px; margin:6px 0; }
      #dc-preview-content a, .dc-preview-comment-text a { color:#d8e6ff; text-decoration:underline; }
      #dc-preview-content table { max-width:100%; display:block; overflow-x:auto; }
      #dc-preview-comments { margin-top:28px; padding-top:18px; border-top:1px solid rgba(255,255,255,.16); }
      #dc-preview-comment-heading { display:flex; align-items:center; flex-wrap:wrap; gap:6px; font-size:15px; margin:0 0 14px; color:#fff; }
      #dc-preview-comment-heading small { color:rgba(255,255,255,.7); font-size:12px; font-weight:500; }
      #dc-preview-comment-notice { margin-top:12px; color:rgba(255,255,255,.7); font-size:12px; }
      #dc-preview-comment-notice:empty { display:none; }
      /* 원문 댓글 페이지 표시: .paging.alg-ct (가운데 ‹ 1/2 ›, 오른쪽 N페이지 선택) */
      #dc-preview-comment-pager { position:relative; display:flex; align-items:center; justify-content:center; min-height:44px; margin-top:14px; }
      #dc-preview-comment-pager:empty { display:none; }
      #dc-preview-comment-pager .dc-pg-ctr { display:flex; align-items:center; justify-content:center; gap:14px; }
      #dc-preview-comment-pager .dc-pg-num { min-width:var(--dco-pg-numMin); text-align:center; font-size:var(--dco-pg-numFs); line-height:1; letter-spacing:var(--dco-pg-numLs); color:rgba(255,255,255,.62); }
      #dc-preview-comment-pager .dc-pg-num strong { font-weight:var(--dco-pg-strongFw); font-size:var(--dco-pg-strongFs); color:#eee; }
      #dc-preview-comment-pager .dc-pg-arrow { all:unset; position:relative; box-sizing:border-box; width:32px; height:32px; cursor:pointer; -webkit-tap-highlight-color:transparent; }
      html.dco-pg-geo #dc-preview-comment-pager .dc-pg-prev { width:var(--dco-pg-prevW); height:var(--dco-pg-prevH); }
      html.dco-pg-geo #dc-preview-comment-pager .dc-pg-next { width:var(--dco-pg-nextW); height:var(--dco-pg-nextH); }
      /* 원문 실측 간격·화살표 스프라이트가 있으면 그대로 쓴다 */
      html.dco-pg-geo #dc-preview-comment-pager .dc-pg-ctr { gap:0; }
      html.dco-pg-geo #dc-preview-comment-pager .dc-pg-num { margin:0 var(--dco-pg-numMr, 0px) 0 var(--dco-pg-numMl, 0px); }
      html.dco-pg-geo #dc-preview-comment-pager .dc-pg-prev { margin-right:var(--dco-pg-prevMx, 0px); }
      html.dco-pg-geo #dc-preview-comment-pager .dc-pg-next { margin-left:var(--dco-pg-nextMx, 0px); }
      html.dco-pg-sprite #dc-preview-comment-pager .dc-pg-prev::after { border:0; transform:translate(-50%,-50%); width:var(--dco-pg-prevAW, var(--dco-pg-prevW)); height:var(--dco-pg-prevAH, var(--dco-pg-prevH)); background:var(--dco-pg-prevImg) var(--dco-pg-prevPos) / var(--dco-pg-prevSize) no-repeat; }
      html.dco-pg-sprite #dc-preview-comment-pager .dc-pg-next::after { border:0; transform:translate(-50%,-50%); width:var(--dco-pg-nextAW, var(--dco-pg-nextW)); height:var(--dco-pg-nextAH, var(--dco-pg-nextH)); background:var(--dco-pg-nextImg) var(--dco-pg-nextPos) / var(--dco-pg-nextSize) no-repeat; }
      #dc-preview-rec-area #dc-preview-nonrecommend .dc-rec-count { font-size:var(--dco-non-fs, var(--dco-rec-fs)); }
      #dc-preview-comment-pager .dc-pg-arrow::after { content:""; position:absolute; left:50%; top:50%; width:8px; height:8px; border:solid #eee; border-width:0 0 2px 2px; transform:translate(-30%,-50%) rotate(45deg); }
      #dc-preview-comment-pager .dc-pg-next::after { transform:translate(-70%,-50%) rotate(-135deg); }
      #dc-preview-comment-pager .dc-pg-arrow:disabled { opacity:.3; cursor:default; }
      #dc-preview-comment-pager .dc-pg-rt { position:absolute; right:0; top:50%; transform:translateY(-50%); }
      #dc-preview-comment-pager .dc-pg-selbox { position:relative; display:inline-block; padding-right:18px; }
      #dc-preview-comment-pager .dc-pg-selbox::after { content:""; position:absolute; right:3px; top:50%; width:6px; height:6px; border:solid #eee; border-width:0 2px 2px 0; transform:translateY(-70%) rotate(45deg); pointer-events:none; }
      #dc-preview-comment-pager .dc-pg-sellabel { font-size:var(--dco-pg-selFs); letter-spacing:var(--dco-pg-selLs); color:#ddd; }
      #dc-preview-comment-pager .dc-pg-sel { position:absolute; inset:0; width:100%; height:100%; opacity:0; font-size:16px; cursor:pointer; }
      #dc-preview-comment-list.dc-many > .dc-preview-comment { content-visibility:auto; contain-intrinsic-size:auto 76px; }   /* 한 번 그려진 높이는 브라우저가 기억한다 */
      .dc-preview-comment { padding:11px 12px; margin-bottom:8px; border-radius:12px; background:rgba(14,14,18,.35); border:1px solid rgba(255,255,255,.12); }
      .dc-preview-comment:last-child { margin-bottom:0; }
      .dc-preview-comment-writer { margin-bottom:6px; }
      .dc-preview-comment-delete { margin-left:auto; padding:0 2px; border:0 !important; background:none !important; box-shadow:none !important; color:rgba(255,255,255,.55); font-size:15px; line-height:1; cursor:pointer; flex:none; }
      .dc-preview-comment-edit { margin-left:auto; padding:0 2px; border:0 !important; background:none !important; box-shadow:none !important; color:rgba(255,255,255,.55); font-size:15px; line-height:1; cursor:pointer; flex:none; }
      .dc-preview-comment-edit + .dc-preview-comment-delete { margin-left:0; }
      .dc-preview-comment-delete:hover, .dc-preview-comment-delete:active { color:#ff9e9e; }
      .dc-preview-del-box { display:flex; align-items:center; gap:6px; margin-top:8px; padding:7px 9px; border-radius:8px; background:rgba(0,0,0,.35); border:1px solid rgba(255,255,255,.16); font-size:12px; color:rgba(255,255,255,.9); }
      .dc-preview-del-box input { flex:1; min-width:0; height:30px; padding:0 8px; border-radius:6px; border:1px solid rgba(255,255,255,.22); background:rgba(0,0,0,.35); color:#fff; font-size:12px; outline:none; }
      .dc-preview-del-box button { flex:none; height:30px; padding:0 10px; border-radius:6px; border:1px solid rgba(255,255,255,.2); font-size:11px; font-weight:700; cursor:pointer; }
      .dc-preview-del-confirm { background:rgba(190,65,65,.75); color:#fff; }
      .dc-preview-del-cancel { background:rgba(255,255,255,.08); color:rgba(255,255,255,.85); }
      .dc-preview-comment-text { color:rgba(255,255,255,.95); font-size:13px; line-height:1.6; white-space:pre-wrap; overflow-wrap:anywhere; }
      .dc-preview-comment-text img { display:inline-block; max-width:min(180px,55%); max-height:180px; width:auto; height:auto; object-fit:contain; vertical-align:middle; margin:3px 2px; }
      .dc-preview-comment-text img[data-dc-dccon="1"] { display:inline-block !important; width:auto !important; height:auto !important; max-width:min(120px,calc(50% - 1px)) !important; max-height:120px !important; margin:2px 0 !important; padding:0 !important; vertical-align:top !important; }
      .dc-preview-comment-text .txtdccon { white-space:normal; line-height:normal; margin:2px 0; }
      .dc-preview-comment-text iframe { width:100%; aspect-ratio:16/9; height:auto; border:0; }
      .dc-preview-replies { margin:10px 0 2px 8px; padding-left:12px; border-left:2px solid rgba(255,255,255,.3); }
      .dc-preview-reply { padding:9px 10px; margin-bottom:6px; border-radius:10px; background:rgba(14,14,18,.28); border:1px solid rgba(255,255,255,.09); }
      .dc-preview-reply:last-child { margin-bottom:0; }
      .dc-preview-reply > .dc-preview-comment-writer::before { content:'↳ '; color:rgba(255,255,255,.65); }
      #dc-preview-status { padding:35px 10px; text-align:center; color:rgba(255,255,255,.88); font-size:14px; }
      #dc-preview-actions { display:flex; flex-wrap:wrap; gap:10px; margin-top:24px; margin-bottom:28px; }
      #dc-preview-recommend, #dc-preview-nonrecommend { display:inline-flex; align-items:center; justify-content:center; gap:6px; min-height:42px; padding:10px 18px; border-radius:11px; border:1px solid rgba(170,200,255,.65); background:rgba(80,115,175,.72); color:#fff; font-family:inherit; font-size:13px; font-weight:700; line-height:1; cursor:pointer; -webkit-tap-highlight-color:transparent; touch-action:manipulation; transition:transform .2s cubic-bezier(.22,1.38,.36,1), background .2s ease, opacity .2s ease; }
      #dc-preview-nonrecommend { border-color:rgba(255,170,170,.55); background:rgba(150,62,62,.6); }
      #dc-preview-recommend:active, #dc-preview-nonrecommend:active { transform:scale(.95); }
      #dc-preview-recommend:disabled, #dc-preview-nonrecommend:disabled { opacity:.6; cursor:default; transform:none; }
      #dc-preview-recommend[data-done="1"], #dc-preview-nonrecommend[data-done="1"] { background:rgba(20,20,26,.78); border-color:rgba(255,255,255,.25); }
      #dc-preview-recommend .dc-rec-count:empty, #dc-preview-nonrecommend .dc-rec-count:empty { display:none; }
      #dc-preview-rec-status { flex:1 0 100%; order:3; font-size:12px; line-height:1.45; color:rgba(255,255,255,.8); }
      #dc-preview-rec-status:empty { display:none; }
      #dc-preview-original { display:inline-flex; align-items:center; justify-content:center; min-height:42px; padding:10px 16px; border-radius:11px; color:#fff !important; background:rgba(20,20,26,.78) !important; border:1px solid rgba(255,255,255,.25) !important; text-decoration:none !important; font-size:13px !important; font-weight:700 !important; }
      #dc-preview-lightbox { position:fixed; inset:0; z-index:2147483647; display:none; align-items:center; justify-content:center; padding:16px; background:rgba(0,0,0,.88); cursor:zoom-out; touch-action:none; overflow:hidden; user-select:none; -webkit-user-select:none; }
      #dc-preview-lightbox img { max-width:100%; max-height:100%; object-fit:contain; border-radius:6px; transform-origin:50% 50%; will-change:transform; -webkit-user-drag:none; -webkit-touch-callout:none; }
      #dc-preview-lightbox-close { position:fixed; top:max(14px,env(safe-area-inset-top)); right:16px; width:34px; height:34px; border:1px solid rgba(255,255,255,.25); border-radius:999px; background:rgba(0,0,0,.55); color:#fff; font-size:20px; cursor:pointer; }
      #dc-preview-writer { margin-top:16px; padding:13px; border:1px solid rgba(255,255,255,.15); border-radius:13px; background:rgba(10,10,14,.38); scroll-margin-top:12px; scroll-margin-bottom:24px; }
      #dc-preview-overlay.dc-typing #dc-preview-panel, #dc-preview-overlay.dc-room #dc-preview-panel, #dc-preview-overlay.dc-con-open #dc-preview-panel { padding-bottom:var(--dc-vvh, 70vh); }
      #dc-preview-writer { contain:layout style; }
      #dc-preview-writer[data-inline="1"] { margin:10px 0 2px; padding:10px; border-radius:11px; border-color:rgba(170,200,255,.38); background:rgba(40,52,78,.5); }
      #dc-preview-reply-target { display:none; margin-bottom:9px; padding:8px 10px; border-radius:8px; background:rgba(120,160,220,.14); color:#dce8ff; font-size:12px; }
      #dc-preview-reply-target button { float:right; border:0; background:transparent; color:#fff; font-size:12px; }
      #dc-preview-comment-input { display:block; width:100%; min-height:76px; resize:none; border:1px solid rgba(255,255,255,.2); border-radius:9px; padding:10px; color:#fff; background:rgba(0,0,0,.25); font:inherit; font-size:13px; line-height:1.5; outline:none; }
      #dc-preview-comment-input:focus, #dc-preview-guest-nick:focus, #dc-preview-guest-pw:focus { border-color:rgba(170,200,255,.7); }
      #dc-preview-mode { flex:none; min-width:54px; min-height:36px; padding:8px 12px; border-radius:8px; border:1px solid rgba(255,255,255,.22); color:#fff; font-size:12px; font-weight:700; background:rgba(80,115,175,.65); }
      #dc-preview-mode[data-mode="member"] { background:rgba(170,110,50,.7); }
      #dc-preview-nick-row { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin:0 0 8px; }
      #dc-preview-guest-fields { display:contents; }
      #dc-preview-guest-pw { transition:opacity .18s ease, transform .18s ease, visibility .18s; }
      #dc-preview-guest-pw.dc-pw-hide { opacity:0; transform:translateX(-8px); visibility:hidden; pointer-events:none; }
      #dc-preview-guest-fields input { min-width:0; width:100%; box-sizing:border-box; height:36px; padding:0 9px; line-height:normal; border:1px solid rgba(255,255,255,.18); border-radius:8px; color:#fff; background:rgba(0,0,0,.25); font-family:inherit; font-size:12px; font-weight:400; letter-spacing:normal; outline:none; }
      #dc-preview-writer-actions { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:9px; }
      #dc-preview-write-status { flex:1 1 auto; min-width:0; color:rgba(255,255,255,.72); font-size:11px; line-height:1.4; overflow-wrap:anywhere; }
      #dc-preview-write-status[data-err="1"] { color:#ffb3b3; }
      #dc-preview-submit { flex:none; min-width:76px; min-height:36px; padding:8px 13px; border:1px solid rgba(255,255,255,.22); border-radius:8px; color:#fff; background:rgba(80,115,175,.65); font-size:12px; font-weight:700; }
      #dc-preview-submit:disabled { opacity:.45; }
      #dc-preview-verify { display:none; margin-top:10px; padding:10px; border-radius:9px; background:rgba(0,0,0,.25); color:#fff; font-size:12px; line-height:1.5; }
      #dc-preview-verify a { display:inline-block; margin-top:7px; color:#dce8ff; text-decoration:underline; }
      /* 버튼 위에서 손가락이 움직이기 시작하면(스크롤·당기기) 눌림 표시를 끈다: 가볍게 눌렀다 뗄 때만 버튼으로 동작 */
      #dc-preview-overlay.dc-ctl-moving #dc-preview-recommend:active, #dc-preview-overlay.dc-ctl-moving #dc-preview-nonrecommend:active { transform:none; }
      #dc-preview-overlay.dc-ctl-moving .dc-preview-comment-delete:hover, #dc-preview-overlay.dc-ctl-moving .dc-preview-comment-delete:active { color:rgba(255,255,255,.55); }
      /* 댓글 카드 자체가 답글 버튼: 누르면 그 댓글 밑에 답글 입력창이 붙는다 */
      .dc-preview-comment[data-reply-id], .dc-preview-reply[data-reply-id] { cursor:pointer; -webkit-tap-highlight-color:rgba(255,255,255,.08); }
      .dc-preview-comment #dc-preview-writer, .dc-preview-reply #dc-preview-writer { cursor:auto; -webkit-tap-highlight-color:transparent; }
      .dc-preview-comment-writer { margin-bottom:4px; }
      .dc-preview-comment-text:empty { display:none; }
      #dc-preview-con-bar { display:flex; align-items:center; gap:8px; margin-top:9px; min-height:36px; }
      #dc-preview-con-bar #dc-preview-con-chip { flex:0 1 auto; min-width:0; overflow:hidden; }
      #dc-preview-con-bar #dc-preview-mode { margin-left:auto; }
      #dc-preview-con-toggle, #dc-preview-txt-toggle { flex:none; min-height:36px; padding:8px 12px; border-radius:8px; border:1px solid rgba(255,255,255,.22); color:#fff; font-size:12px; font-weight:700; background:rgba(255,255,255,.08); }
      #dc-preview-con-chip { display:none; align-items:center; gap:6px; min-width:0; padding:2px 6px 2px 4px; border-radius:8px; background:rgba(255,255,255,.08); }
      #dc-preview-con-chip img.dc-hide { display:none !important; }
      #dc-preview-con-chip img { display:block !important; width:32px !important; height:32px !important; object-fit:contain; }
      #dc-preview-con-clear { flex:none; border:0; background:transparent; color:#fff; font-size:12px; padding:4px 6px; }
      #dc-preview-con-panel { display:none; margin-top:8px; padding:8px; border:1px solid rgba(255,255,255,.15); border-radius:9px; background:rgba(0,0,0,.25); }
      #dc-preview-con-tabs { display:flex; gap:6px; overflow-x:auto; padding-bottom:6px; -webkit-overflow-scrolling:touch; overscroll-behavior-x:contain; scrollbar-width:none; }
      #dc-preview-con-tabs::-webkit-scrollbar { display:none; }
      #dc-preview-con-tabs button { flex:none; max-width:130px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:5px 10px; border-radius:999px; border:1px solid rgba(255,255,255,.18); color:rgba(255,255,255,.8); background:rgba(255,255,255,.06); font-size:11px; }
      #dc-preview-con-tabs button.thumb { width:42px; height:42px; max-width:none; padding:3px; border-radius:10px; display:flex; align-items:center; justify-content:center; }
      #dc-preview-con-tabs button.thumb img { width:100%; height:100%; object-fit:contain; pointer-events:none; }
      #dc-preview-con-tabs button.on { color:#fff; background:rgba(80,115,175,.65); border-color:rgba(170,200,255,.6); }
      #dc-preview-con-grid { contain:layout paint; transform:translateZ(0); display:grid; grid-template-columns:repeat(auto-fill,minmax(64px,1fr)); gap:6px; max-height:200px; overflow-y:auto; overscroll-behavior:contain; -webkit-overflow-scrolling:touch; }
      #dc-preview-con-grid .dc-preview-con-item { contain:layout paint style; padding:2px; border:1px solid transparent; border-radius:8px; background:transparent; aspect-ratio:1; }
      #dc-preview-con-grid .dc-preview-con-item:active { background:rgba(255,255,255,.16); }
      #dc-preview-con-grid img { backface-visibility:hidden; display:block !important; width:100% !important; height:100% !important; max-width:none !important; object-fit:contain; }
      #dc-preview-con-bar button.on, #dc-preview-con-head button.on { background:rgba(80,115,175,.65); border-color:rgba(170,200,255,.6); }
      #dc-preview-con-head { display:flex; align-items:center; gap:8px; margin-bottom:8px; }
      #dc-preview-con-head button, #dc-preview-con-head a { flex:none; min-height:32px; padding:6px 11px; border-radius:8px; border:1px solid rgba(255,255,255,.22); color:#fff; font-size:12px; font-weight:700; background:rgba(255,255,255,.08); text-decoration:none; display:inline-flex; align-items:center; }
      #dc-preview-con-chip-txt { display:none; max-width:120px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:4px 8px; border-radius:6px; font-size:12px; font-weight:800; }
      #dc-preview-txt-panel { display:none; margin-top:4px; padding:4px 6px; border:1px solid rgba(255,255,255,.15); border-radius:9px; background:rgba(0,0,0,.25); }
      #dc-preview-txt-input { display:block; width:100%; min-height:34px; resize:none; border:1px solid rgba(255,255,255,.2); border-radius:8px; padding:4px 8px; line-height:1.35; color:#fff; background:rgba(0,0,0,.25); font:inherit; font-size:13px; outline:none; box-sizing:border-box; }
      #dc-preview-txt-colors { display:flex; flex-direction:row; align-items:flex-start; gap:8px; margin-top:4px; font-size:10px; line-height:1; color:rgba(255,255,255,.8); }
      #dc-preview-txt-colors .dc-txt-col { flex:none; text-align:center; }
      #dc-preview-txt-colors .dc-txt-pal { gap:2px; padding:0; flex-direction:column; flex-wrap:nowrap; align-items:center; }
      #dc-preview-txt-colors .dc-txt-pal button { flex:none; }
      .dc-txt-pal { display:flex; flex-wrap:wrap; gap:4px; }
      .dc-txt-pal button { width:18px; height:18px; padding:0; border-radius:6px; border:2px solid rgba(255,255,255,.25); }
      .dc-txt-pal button.on { border-color:#fff; box-shadow:0 0 0 2px rgba(80,115,175,.9); }
      #dc-preview-txt-colors input[type=color] { width:34px; height:28px; padding:0; border:1px solid rgba(255,255,255,.25); border-radius:6px; background:transparent; }
      #dc-preview-txt-side { flex:1 1 0; min-width:0; display:flex; flex-direction:row; align-items:flex-start; gap:8px; }
      #dc-txt-box, .dc-preview-comment-text .txtdccon { contain:layout style; }
      #dc-preview-txt-preview { display:flex; justify-content:center; align-items:flex-start; flex:1 1 0; min-width:0; margin:0; }
      #dc-preview-txt-apply { flex:none; align-self:flex-start; display:block; margin:0; width:auto; min-height:24px; padding:1px 14px; border-radius:8px; border:1px solid rgba(255,255,255,.22); color:#fff; font-size:12px; font-weight:700; background:rgba(80,115,175,.65); }
      #dc-preview-con-msg { display:none; margin-top:6px; font-size:11px; line-height:1.4; overflow-wrap:anywhere; }

      /* 리퀴드 글라스: 미리보기 창 안의 버튼을 한 가지 유리 질감으로 통일한다. 유리 질감은 그라데이션(빛 반사) + 안쪽 하이라이트/그림자 + 얇은 테두리로 낸다. 스크롤 성능 때문에 버튼마다 backdrop-filter를 걸지는 않는다 (켜고 싶으면 아래 --lg-bf 를 blur(8px) saturate(150%) 로 바꾸면 된다). 파란색=확정/선택, 빨간색=비추천/삭제, 주황색=고닉 모드 */
      #dc-preview-overlay {
        --lg-fill:linear-gradient(155deg, rgba(255,255,255,.28) 0%, rgba(255,255,255,.09) 42%, rgba(255,255,255,.03) 62%, rgba(255,255,255,.17) 100%);
        --lg-edge:rgba(255,255,255,.30);
        --lg-shadow:inset 0 1px 1px rgba(255,255,255,.6), inset 0 -1px 1px rgba(255,255,255,.14), inset 0 0 14px rgba(255,255,255,.07), 0 6px 16px rgba(0,0,0,.26);
        --lg-tint:rgba(255,255,255,0);
        --lg-bf:none;
      }
      #dc-preview-overlay #dc-preview-recommend,
      #dc-preview-overlay #dc-preview-nonrecommend,
      #dc-preview-overlay #dc-preview-original,
      #dc-preview-overlay #dc-preview-mode,
      #dc-preview-overlay #dc-preview-submit,
      #dc-preview-overlay #dc-preview-con-toggle,
      #dc-preview-overlay #dc-preview-txt-toggle,
      #dc-preview-overlay #dc-preview-con-head button,
      #dc-preview-overlay #dc-preview-con-head a,
      #dc-preview-overlay #dc-preview-txt-apply,
      #dc-preview-overlay .dc-preview-page-btn,
      #dc-preview-overlay #dc-preview-con-tabs button,
      #dc-preview-overlay .dc-preview-del-box button {
        background:var(--lg-fill), var(--lg-tint); border:1px solid var(--lg-edge); border-radius:999px;
        box-shadow:var(--lg-shadow); color:#fff; text-shadow:0 1px 2px rgba(0,0,0,.35);
        -webkit-backdrop-filter:var(--lg-bf); backdrop-filter:var(--lg-bf);
        transition:transform .18s cubic-bezier(.2,.9,.3,1.15), filter .14s ease;
      }
      #dc-preview-overlay #dc-preview-recommend:active,
      #dc-preview-overlay #dc-preview-nonrecommend:active,
      #dc-preview-overlay #dc-preview-original:active,
      #dc-preview-overlay #dc-preview-mode:active,
      #dc-preview-overlay #dc-preview-submit:active,
      #dc-preview-overlay #dc-preview-con-toggle:active,
      #dc-preview-overlay #dc-preview-txt-toggle:active,
      #dc-preview-overlay #dc-preview-con-head button:active,
      #dc-preview-overlay #dc-preview-con-head a:active,
      #dc-preview-overlay #dc-preview-txt-apply:active,
      #dc-preview-overlay .dc-preview-page-btn:active,
      #dc-preview-overlay #dc-preview-con-tabs button:active,
      #dc-preview-overlay .dc-preview-del-box button:active { transform:scale(.95); filter:brightness(1.22); }
      #dc-preview-overlay #dc-preview-txt-apply { min-width:50px; min-height:28px; padding:4px 12px; border:0 !important; border-radius:0; background:#3b4890 !important; box-shadow:none !important; -webkit-backdrop-filter:none !important; backdrop-filter:none !important; color:#fff; font-size:14px; font-weight:700; text-shadow:none; }
      #dc-preview-overlay #dc-preview-txt-apply::before, #dc-preview-overlay #dc-preview-txt-apply::after { display:none !important; }
      #dc-preview-overlay #dc-preview-con-head #dc-preview-con-home, #dc-preview-overlay #dc-preview-con-head #dc-preview-con-shop { border:0 !important; border-radius:0 !important; box-shadow:none !important; -webkit-backdrop-filter:none !important; backdrop-filter:none !important; filter:none !important; padding:0 !important; min-height:0 !important; width:22px !important; height:22px !important; background-color:transparent !important; background-image:url(https://nstatic.dcinside.com/dc/m/img/dark/sp/sp_image_dark.png?0622) !important; background-repeat:no-repeat !important; background-size:140px auto !important; }
      #dc-preview-overlay #dc-preview-con-head #dc-preview-con-home { background-position:-29px -405px !important; }
      #dc-preview-overlay #dc-preview-con-head #dc-preview-con-home.on { background-position:-29px -429px !important; }
      #dc-preview-overlay #dc-preview-con-head #dc-preview-con-shop { background-position:-51.5px -405px !important; }
      #dc-preview-overlay #dc-preview-con-head #dc-preview-con-big { color:#999 !important; padding:0 !important; text-decoration:underline !important; }
      #dc-preview-overlay #dc-preview-con-head #dc-preview-con-big.on { color:#aab4ff !important; }
      /* 더블콘·즐겨찾기 토글은 원문처럼 평평하게: 유리 버튼의 그라데이션 테두리·안쪽 빛·그림자를 걷어낸다 */
      #dc-preview-overlay #dc-preview-con-head #dc-preview-con-dbl, #dc-preview-overlay #dc-preview-con-head #dc-preview-con-fav,
      #dc-preview-overlay #dc-preview-con-head #dc-preview-con-dbl:active, #dc-preview-overlay #dc-preview-con-head #dc-preview-con-fav:active,
      #dc-preview-overlay #dc-preview-con-head #dc-preview-con-dbl.on, #dc-preview-overlay #dc-preview-con-head #dc-preview-con-fav.on,
      #dc-preview-overlay #dc-preview-con-head #dc-preview-con-big, #dc-preview-overlay #dc-preview-con-head #dc-preview-con-big:active, #dc-preview-overlay #dc-preview-con-head #dc-preview-con-big.on {
        background:none !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; text-shadow:none !important;
        -webkit-backdrop-filter:none !important; backdrop-filter:none !important; filter:none !important; min-height:0 !important;
      }
      #dc-preview-overlay #dc-preview-original { background:var(--lg-fill), var(--lg-tint) !important; border:1px solid var(--lg-edge) !important; box-shadow:var(--lg-shadow) !important; color:#fff !important; }
      #dc-preview-overlay #dc-preview-recommend,
      #dc-preview-overlay #dc-preview-mode,
      #dc-preview-overlay #dc-preview-submit,
      #dc-preview-overlay #dc-preview-txt-apply,
      #dc-preview-overlay .dc-preview-page-btn.is-active,
      #dc-preview-overlay #dc-preview-con-tabs button.on,
      #dc-preview-overlay #dc-preview-con-bar button.on,
      #dc-preview-overlay #dc-preview-con-head button.on { --lg-tint:rgba(88,140,235,.46); --lg-edge:rgba(190,215,255,.55); }
      #dc-preview-overlay #dc-preview-nonrecommend,
      #dc-preview-overlay .dc-preview-del-confirm { --lg-tint:rgba(235,85,85,.44); --lg-edge:rgba(255,190,190,.5); }
      #dc-preview-overlay #dc-preview-mode[data-mode="member"] { --lg-tint:rgba(235,150,60,.46); --lg-edge:rgba(255,215,170,.55); }
      #dc-preview-overlay #dc-preview-recommend[data-done="1"], #dc-preview-overlay #dc-preview-nonrecommend[data-done="1"] { --lg-tint:rgba(18,20,28,.5); --lg-edge:rgba(255,255,255,.22); }
      #dc-preview-overlay #dc-preview-con-tabs button.thumb { border-radius:12px; }
      #dc-preview-overlay #dc-preview-recommend:disabled,
      #dc-preview-overlay #dc-preview-nonrecommend:disabled,
      #dc-preview-overlay #dc-preview-original:disabled,
      #dc-preview-overlay #dc-preview-mode:disabled,
      #dc-preview-overlay #dc-preview-submit:disabled,
      #dc-preview-overlay #dc-preview-con-toggle:disabled,
      #dc-preview-overlay #dc-preview-txt-toggle:disabled,
      #dc-preview-overlay #dc-preview-con-head button:disabled,
      #dc-preview-overlay #dc-preview-con-head a:disabled,
      #dc-preview-overlay #dc-preview-txt-apply:disabled,
      #dc-preview-overlay .dc-preview-page-btn:disabled,
      #dc-preview-overlay #dc-preview-con-tabs button:disabled,
      #dc-preview-overlay .dc-preview-del-box button:disabled { filter:none; transform:none; }
      /* 삭제·취소 버튼: 유리 효과 없이 무광 사각형 */
      #dc-preview-overlay .dc-preview-del-box button.dc-preview-del-confirm, #dc-preview-overlay .dc-preview-del-box button.dc-preview-del-cancel { border:0 !important; border-radius:0 !important; box-shadow:none !important; text-shadow:none !important; -webkit-backdrop-filter:none !important; backdrop-filter:none !important; filter:none !important; }
      #dc-preview-overlay .dc-preview-del-box button.dc-preview-del-confirm::before, #dc-preview-overlay .dc-preview-del-box button.dc-preview-del-confirm::after, #dc-preview-overlay .dc-preview-del-box button.dc-preview-del-cancel::before, #dc-preview-overlay .dc-preview-del-box button.dc-preview-del-cancel::after { display:none !important; }
      #dc-preview-overlay .dc-preview-del-box button.dc-preview-del-confirm { background:#a63f3f !important; color:#fff !important; }
      #dc-preview-overlay .dc-preview-del-box button.dc-preview-del-cancel { background:#3b3e4a !important; color:#e4e6ee !important; }
      #dc-preview-overlay .dc-preview-del-box button.dc-preview-del-confirm:active { transform:none; background:#8f3434 !important; }
      #dc-preview-overlay .dc-preview-del-box button.dc-preview-del-cancel:active { transform:none; background:#4a4e5c !important; }
      html[data-dcc-theme="light"] #dc-preview-overlay .dc-preview-del-box button.dc-preview-del-confirm { background:#e6a3a3 !important; color:#6d1414 !important; }
      html[data-dcc-theme="light"] #dc-preview-overlay .dc-preview-del-box button.dc-preview-del-cancel { background:#dcdee6 !important; color:#33333a !important; }
      html[data-dcc-theme="light"] #dc-preview-overlay .dc-preview-del-box button.dc-preview-del-confirm:active { background:#d98f8f !important; }
      html[data-dcc-theme="light"] #dc-preview-overlay .dc-preview-del-box button.dc-preview-del-cancel:active { background:#cbced8 !important; }
      /* 버튼 위에서 손가락이 움직이는 중(스크롤·당기기)에는 눌림 표시를 끈다 */
      #dc-preview-overlay.dc-ctl-moving #dc-preview-recommend:active,
      #dc-preview-overlay.dc-ctl-moving #dc-preview-nonrecommend:active,
      #dc-preview-overlay.dc-ctl-moving #dc-preview-original:active,
      #dc-preview-overlay.dc-ctl-moving #dc-preview-mode:active,
      #dc-preview-overlay.dc-ctl-moving #dc-preview-submit:active,
      #dc-preview-overlay.dc-ctl-moving #dc-preview-con-toggle:active,
      #dc-preview-overlay.dc-ctl-moving #dc-preview-txt-toggle:active,
      #dc-preview-overlay.dc-ctl-moving #dc-preview-con-head button:active,
      #dc-preview-overlay.dc-ctl-moving #dc-preview-con-head a:active,
      #dc-preview-overlay.dc-ctl-moving #dc-preview-txt-apply:active,
      #dc-preview-overlay.dc-ctl-moving .dc-preview-page-btn:active,
      #dc-preview-overlay.dc-ctl-moving #dc-preview-con-tabs button:active,
      #dc-preview-overlay.dc-ctl-moving .dc-preview-del-box button:active { transform:none; filter:none; }
      /* 같은 유리 질감: 확대 이미지 닫기 버튼, 영상 재생 버튼, 당겨서 새로고침 안내 */
      #dc-preview-lightbox #dc-preview-lightbox-close { background:var(--lg-fill, linear-gradient(155deg, rgba(255,255,255,.28), rgba(255,255,255,.05))), rgba(20,22,30,.4); border:1px solid rgba(255,255,255,.34); box-shadow:inset 0 1px 1px rgba(255,255,255,.6), inset 0 -1px 1px rgba(255,255,255,.14), 0 6px 16px rgba(0,0,0,.35); text-shadow:0 1px 2px rgba(0,0,0,.4); }
      #dc-preview-overlay #dc-preview-content .dc-vplay { background:var(--lg-fill), rgba(20,22,30,.38); border:1px solid var(--lg-edge); box-shadow:var(--lg-shadow); text-shadow:0 1px 2px rgba(0,0,0,.4); }
      #dc-preview-overlay #dc-preview-pull-hint { background:none; border:0; box-shadow:none; }

      /* 닉네임 줄(입력창 바로 위)과 디시콘/글자콘 아이콘 버튼 */
      #dc-preview-member-nick { display:none; align-items:center; gap:6px; min-width:0; margin:0; box-sizing:border-box; height:36px; padding:0 9px; border:1px solid rgba(255,255,255,.18); border-radius:8px; color:#fff; background:rgba(0,0,0,.25); font-family:inherit; font-size:12px; font-weight:400; letter-spacing:normal; line-height:normal; }
      #dc-preview-member-nick svg { flex:none; width:14px; height:14px; opacity:.8; }
      #dc-preview-member-nick-txt { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      #dc-preview-member-nick[data-empty="1"] #dc-preview-member-nick-txt { font-weight:400; opacity:.7; }
      #dc-preview-overlay #dc-preview-con-toggle, #dc-preview-overlay #dc-preview-txt-toggle { display:inline-flex; align-items:center; justify-content:center; width:40px; min-width:40px; padding:0; }
      #dc-preview-con-toggle svg, #dc-preview-txt-toggle svg { display:block; width:20px; height:20px; pointer-events:none; }

      /* 아이콘만 남기기: 테두리·배경 없이 크게, 색은 원문(디시 파랑/추천 빨강) 기준 */
      #dc-preview-overlay #dc-preview-con-bar #dc-preview-con-toggle,
      #dc-preview-overlay #dc-preview-con-bar #dc-preview-txt-toggle { width:44px; min-width:44px; min-height:44px; padding:0; border:0 !important; background:none !important; box-shadow:none !important; -webkit-backdrop-filter:none !important; backdrop-filter:none !important; }
      #dc-preview-overlay #dc-preview-con-bar #dc-preview-con-toggle::before, #dc-preview-overlay #dc-preview-con-bar #dc-preview-con-toggle::after,
      #dc-preview-overlay #dc-preview-con-bar #dc-preview-txt-toggle::before, #dc-preview-overlay #dc-preview-con-bar #dc-preview-txt-toggle::after { display:none !important; }
      #dc-preview-con-toggle svg, #dc-preview-txt-toggle svg { width:34px; height:34px; }
      #dc-preview-overlay #dc-preview-con-bar #dc-preview-con-toggle.on, #dc-preview-overlay #dc-preview-con-bar #dc-preview-txt-toggle.on { background:none !important; border:0 !important; filter:drop-shadow(0 0 5px rgba(150,170,255,.9)); }
      #dc-preview-overlay #dc-preview-actions #dc-preview-nonrecommend::before, #dc-preview-overlay #dc-preview-actions #dc-preview-nonrecommend::after { display:none !important; }
      #dc-preview-member-nick img { flex:none; height:14px; width:auto; }
      #dc-preview-member-nick { cursor:default; }

      /* 스크린샷 기준 배치: 추천 영역(댓글 위), 도구 줄, 입력창 하단 아이콘 */
      #dc-preview-rec-area { margin:20px 0 8px; }
      #dc-preview-rec-main { display:flex; justify-content:center; align-items:center; gap:70px; padding:0 76px; }
      #dc-preview-overlay #dc-preview-rec-area #dc-preview-recommend, #dc-preview-overlay #dc-preview-rec-area #dc-preview-nonrecommend { position:relative; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:1px; flex:none; width:64px; height:64px; min-height:0; padding:0; border:0 !important; border-radius:50%; color:#fff !important; font-size:12px; font-weight:800; line-height:1.1; box-shadow:none !important; -webkit-backdrop-filter:none !important; backdrop-filter:none !important; }
      #dc-preview-overlay #dc-preview-rec-area #dc-preview-recommend { background:#3b4890 !important; }
      #dc-preview-overlay #dc-preview-rec-area #dc-preview-nonrecommend { background:#8f9097 !important; }
      #dc-preview-overlay #dc-preview-rec-area #dc-preview-recommend::before, #dc-preview-overlay #dc-preview-rec-area #dc-preview-recommend::after,
      #dc-preview-overlay #dc-preview-rec-area #dc-preview-nonrecommend::before, #dc-preview-overlay #dc-preview-rec-area #dc-preview-nonrecommend::after { display:none !important; }
      #dc-preview-rec-area #dc-preview-recommend svg, #dc-preview-rec-area #dc-preview-nonrecommend svg { width:28px; height:28px; flex:none; pointer-events:none; }
      #dc-preview-rec-area .dc-rec-count { position:absolute; font-size:var(--dco-rec-fs); font-weight:300; line-height:1; color:#b9bacb; }
      #dc-preview-rec-area #dc-preview-recommend .dc-rec-count { right:calc(100% + 12px); top:6px; }
      #dc-preview-rec-area #dc-preview-nonrecommend .dc-rec-count { left:calc(100% + 12px); top:50%; transform:translateY(-50%); }
      #dc-preview-rec-area #dc-preview-recommend[data-done="1"], #dc-preview-rec-area #dc-preview-nonrecommend[data-done="1"] { opacity:.5; }
      #dc-preview-rec-member { position:absolute; right:calc(100% + 12px); top:36px; display:none; align-items:center; gap:4px; color:#b9bacb; font-size:var(--dco-mem-fs); font-weight:300; line-height:1; white-space:nowrap; }
      #dc-preview-rec-member img { height:16px; width:auto; }
      #dc-preview-rec-member b { font-weight:300; }
      #dc-preview-rec-tools { display:flex; align-items:center; justify-content:space-between; gap:4px; margin:18px 0 0; padding:8px 10px; border:1px solid rgba(255,255,255,.22); overflow-x:auto; scrollbar-width:none; }
      #dc-preview-rec-tools::-webkit-scrollbar { display:none; }
      #dc-preview-overlay #dc-preview-rec-tools button { flex:none; display:inline-flex; align-items:center; gap:5px; min-height:36px; padding:2px 4px; border:0 !important; background:none !important; box-shadow:none !important; -webkit-backdrop-filter:none !important; backdrop-filter:none !important; color:#a7a8b2; font-size:13px; font-weight:400; -webkit-tap-highlight-color:transparent; }
      #dc-preview-rec-tools button svg { width:26px; height:26px; flex:none; pointer-events:none; }
      #dc-preview-rec-area #dc-preview-rec-status { margin-top:8px; font-size:12px; line-height:1.45; color:rgba(255,255,255,.8); }
      #dc-preview-overlay #dc-preview-con-bar #dc-preview-submit { min-width:76px; min-height:40px; border:0 !important; border-radius:0; background:#3b4890 !important; box-shadow:none !important; -webkit-backdrop-filter:none !important; backdrop-filter:none !important; color:#fff; font-size:14px; font-weight:700; }
      #dc-preview-overlay #dc-preview-con-bar #dc-preview-submit::before, #dc-preview-overlay #dc-preview-con-bar #dc-preview-submit::after { display:none !important; }

      /* 원문 스크린샷 비율에 맞춘 크기·배치, 고닉/유동 아이콘 */
      #dc-preview-rec-area { margin:16px 0 6px; }
      #dc-preview-rec-main { gap:19px; padding:0; }
      #dc-preview-overlay #dc-preview-rec-area #dc-preview-recommend, #dc-preview-overlay #dc-preview-rec-area #dc-preview-nonrecommend { width:54px; height:54px; gap:0; font-size:11px; }
      #dc-preview-rec-area #dc-preview-recommend svg, #dc-preview-rec-area #dc-preview-nonrecommend svg { width:24px; height:24px; }
      #dc-preview-rec-area .dc-rec-count { font-size:var(--dco-rec-fs); }   /* 원문 실측값 그대로 (임의 기본값 없음) */
      #dc-preview-rec-area #dc-preview-recommend .dc-rec-count { right:calc(100% + 9px); top:calc(50% - 15px); }
      #dc-preview-rec-area #dc-preview-nonrecommend .dc-rec-count { left:calc(100% + 9px); }
      #dc-preview-rec-member { right:calc(100% + 9px); top:calc(50% + 2px); font-size:var(--dco-mem-fs); gap:3px; }
      #dc-preview-rec-member img { height:13px; }
      #dc-preview-rec-tools { width:fit-content; max-width:100%; margin:14px auto 0; padding:8px 10px; gap:12px; justify-content:center; }
      #dc-preview-overlay #dc-preview-rec-tools button { gap:4px; min-height:0; padding:0; font-size:12px; }
      #dc-preview-rec-tools button svg { width:19px; height:19px; }
      #dc-preview-con-bar { gap:15px; margin-top:6px; padding-top:8px; border-top:1px solid rgba(255,255,255,.14); }
      #dc-preview-overlay #dc-preview-con-bar #dc-preview-con-toggle, #dc-preview-overlay #dc-preview-con-bar #dc-preview-txt-toggle { width:auto; min-width:0; min-height:32px; padding:0; }
      #dc-preview-con-toggle svg { width:38px; height:32px; }
      #dc-preview-txt-toggle svg { width:28px; height:28px; }
      #dc-preview-overlay #dc-preview-con-bar #dc-preview-mode { min-width:0; min-height:32px; padding:0 2px; border:0 !important; background:none !important; box-shadow:none !important; -webkit-backdrop-filter:none !important; backdrop-filter:none !important; display:inline-flex; align-items:center; justify-content:center; }
      #dc-preview-overlay #dc-preview-con-bar #dc-preview-mode::before, #dc-preview-overlay #dc-preview-con-bar #dc-preview-mode::after { display:none !important; }
      #dc-preview-overlay #dc-preview-con-bar #dc-preview-mode { position:relative; width:64px; min-width:64px; height:32px; padding:0; overflow:visible; }
      #dc-preview-mode .dc-mic { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); display:flex; align-items:center; justify-content:center; white-space:nowrap; pointer-events:none; will-change:transform,opacity; }
      #dc-preview-mode img { display:block; height:30px; width:auto; pointer-events:none; }
      #dc-preview-mode .dc-ip { color:#b9bacb; font-size:15px; font-weight:600; font-variant-numeric:tabular-nums; letter-spacing:-.2px; pointer-events:none; }
      #dc-preview-overlay #dc-preview-con-bar #dc-preview-submit { min-width:50px; min-height:28px; padding:4px 12px; font-size:14px; }

      /* 아이콘을 원문(m.dcinside.com) 스프라이트로 교체 */
      #dc-preview-overlay .dc-sp { display:block; flex:none; background-repeat:no-repeat; pointer-events:none; }
      /* 개념/비추 원 버튼: sp_reco_circle_dark (56×56, 글자 포함) */
      #dc-preview-overlay #dc-preview-rec-area #dc-preview-recommend,
      #dc-preview-overlay #dc-preview-rec-area #dc-preview-nonrecommend { width:56px; height:56px; background-color:transparent !important; background-repeat:no-repeat !important; background-size:295px auto !important; background-image:url(https://nstatic.dcinside.com/dc/m/img/dark/sp/sp_reco_circle_dark.png) !important; }
      #dc-preview-overlay #dc-preview-rec-area #dc-preview-recommend { background-position:-177px 0.5px !important; }
      #dc-preview-overlay #dc-preview-rec-area #dc-preview-nonrecommend { background-position:-238px 0.5px !important; }
      #dc-preview-overlay #dc-preview-rec-area .dc-rec-label { display:none; }
      #dc-preview-rec-member .dc-gonick { display:block; flex:none; width:14px; height:13px; background:url(https://nstatic.dcinside.com/dc/svg/sp_gallercon.svg?1028-4) 0.5px -15.5px / 101px auto no-repeat; }
      /* 실베추·펌·공유·스크랩·신고: sp_reco_icon_dark */
      #dc-preview-rec-tools .dc-sp { background-image:url(https://nstatic.dcinside.com/dc/m/img/dark/sp/sp_reco_icon_dark.png); background-size:80px auto; }
      #dc-preview-rec-tools [data-tool="hotrec"] .dc-sp { width:20px; height:20px; background-position:-22px 0; }
      #dc-preview-rec-tools [data-tool="repost"] .dc-sp { width:20px; height:20px; background-position:-22px -20px; }
      #dc-preview-rec-tools [data-tool="share"] .dc-sp { width:16px; height:19px; background-position:-43.5px 0; }
      #dc-preview-rec-tools [data-tool="scrap"] .dc-sp { width:22px; height:18px; background-position:0 -21.5px; }
      #dc-preview-rec-tools [data-tool="report"] .dc-sp { width:18px; height:20px; background-position:-61.5px 0; }
      /* 입력줄 디시콘·글자콘·보이스: sp_write_form_icon_dark */
      #dc-preview-con-bar .dc-sp { background-image:url(https://nstatic.dcinside.com/dc/m/img/dark/sp/sp_write_form_icon_dark.png?0615-2); background-size:150px auto; }
      #dc-preview-con-bar #dc-preview-con-toggle .dc-sp { width:35px; height:29px; background-position:-38px 0; }
      #dc-preview-con-bar #dc-preview-txt-toggle .dc-sp { width:28px; height:28px; background-position:-121px -115px; }
      /* 댓글 삭제 ×: sp_header_dark (18×18) */
      #dc-preview-overlay .dc-preview-comment-delete { position:relative; width:24px; height:18px; padding:0 !important; font-size:0 !important; color:transparent !important; }
      #dc-preview-overlay .dc-preview-comment-edit { position:relative; width:24px; height:18px; padding:0 !important; font-size:0 !important; color:transparent !important; }
      #dc-preview-overlay .dc-preview-comment-delete::before { content:''; position:absolute; top:-8px; bottom:-8px; left:-4px; right:-4px; }
      #dc-preview-overlay .dc-preview-comment-edit::before { content:''; position:absolute; top:-8px; bottom:-8px; left:-4px; right:-4px; }
      #dc-preview-overlay .dc-preview-comment-delete::after { content:''; position:absolute; left:50%; top:50%; width:18px; height:18px; margin:-9px 0 0 -9px; background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 18 18'%3E%3Cpath d='M5 5l8 8M13 5l-8 8' fill='none' stroke='white' stroke-opacity='.4' stroke-width='1.2' stroke-linecap='round'/%3E%3C/svg%3E") center / 18px 18px no-repeat; }   /* 원형 테두리가 있는 스프라이트 대신 X만 그린다 */
      #dc-preview-overlay .dc-preview-comment-edit::after { content:''; position:absolute; left:50%; top:50%; width:18px; height:18px; margin:-9px 0 0 -9px; background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 18 18'%3E%3Cpath d='M3.5 14.5l.7-3.2 7.8-7.8a1.5 1.5 0 0 1 2.1 2.1l-7.8 7.8z M10.6 5.4l2 2' fill='none' stroke='white' stroke-opacity='.4' stroke-width='1.2' stroke-linecap='round'/%3E%3C/svg%3E") center / 18px 18px no-repeat; }   /* 원형 테두리가 있는 스프라이트 대신 X만 그린다 */
      /* 답글 화살표 ↳: sp_arrow_dark (9×9) */
      #dc-preview-overlay .dc-preview-reply > .dc-preview-comment-writer::before { content:''; display:block; flex:none; width:9px; height:9px; margin-right:2px; background:url(https://nstatic.dcinside.com/dc/svg/sp_arrow_dark.svg) -18px -53px / 100px auto no-repeat; }

      /* ═══ 댓글 점 세개(…) 메뉴 ═══ */
      .dc-preview-comment-more { margin-left:auto; flex:none; position:relative; width:26px; height:18px; padding:0 !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; cursor:pointer; -webkit-tap-highlight-color:transparent; background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 18 18'%3E%3Ccircle cx='3' cy='9' r='1.5' fill='white' fill-opacity='.6'/%3E%3Ccircle cx='9' cy='9' r='1.5' fill='white' fill-opacity='.6'/%3E%3Ccircle cx='15' cy='9' r='1.5' fill='white' fill-opacity='.6'/%3E%3C/svg%3E") center / 18px 18px no-repeat !important; }
      .dc-preview-comment-more::before { content:''; position:absolute; top:-9px; bottom:-9px; left:-6px; right:-6px; }
      .dc-preview-comment-edit, .dc-preview-comment-delete { display:none !important; }   /* 수정·삭제는 … 메뉴 안에서 (메뉴가 이 버튼들을 대신 누른다) */
      .dcm-memo-tag { flex:none; max-width:46%; padding:0 6px; border-radius:6px; background:rgba(255,214,102,.16); color:#ffd666; font-size:11px; line-height:17px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .dcm-blocked > .dc-preview-comment-writer { opacity:.55; }
      .dcm-blocked > .dc-preview-comment-text { max-height:0; overflow:hidden; visibility:hidden; margin:0; padding:0; }
      .dcm-blocked-note { display:flex; align-items:center; gap:8px; margin-top:2px; color:rgba(255,255,255,.55); font-size:12px; }
      .dcm-blocked-note .dcm-show { height:22px; padding:0 9px !important; border:1px solid rgba(255,255,255,.22) !important; border-radius:6px !important; background:rgba(255,255,255,.08) !important; box-shadow:none !important; color:rgba(255,255,255,.85); font-size:11px; cursor:pointer; }
      #dc-cmt-menu { position:fixed; top:0; left:0; right:0; bottom:0; z-index:2147483647; display:none; -webkit-tap-highlight-color:transparent; font-family:inherit; }
      #dc-cmt-menu.dcm-on { display:block; }
      #dc-cmt-menu * { box-sizing:border-box; }
      #dc-cmt-menu .dcm-dim { position:absolute; top:0; left:0; right:0; bottom:0; background:rgba(0,0,0,.62); opacity:0; transition:opacity .16s ease; }
      #dc-cmt-menu.dcm-open .dcm-dim { opacity:1; }
      #dc-cmt-menu .dcm-wrap { position:absolute; top:0; left:0; right:0; bottom:0; display:flex; align-items:center; justify-content:center; padding:calc(env(safe-area-inset-top, 0px) + 14px) 22px calc(env(safe-area-inset-bottom, 0px) + 14px); pointer-events:none; }
      #dc-cmt-menu .dcm-box { width:min(100%, 440px); max-height:100%; display:flex; flex-direction:column; pointer-events:auto; opacity:0; transform:translateY(10px) scale(.97); transition:opacity .16s ease, transform .2s cubic-bezier(.22,1,.36,1); }
      #dc-cmt-menu.dcm-open .dcm-box { opacity:1; transform:none; }
      #dc-cmt-menu .dcm-x { flex:none; align-self:flex-end; width:40px; height:40px; margin:0 4px 6px 0; padding:0; border:0; border-radius:50%; background:none; color:#fff; display:flex; align-items:center; justify-content:center; cursor:pointer; }
      #dc-cmt-menu .dcm-sheet { flex:1 1 auto; min-height:0; overflow-y:auto; overscroll-behavior:contain; -webkit-overflow-scrolling:touch; padding:20px 16px 16px; border-radius:28px; background:#222b3c; color:#e8ecf4; font-size:16px; line-height:1.4; box-shadow:0 18px 60px rgba(0,0,0,.5); touch-action:pan-y; }
      #dc-cmt-menu .dcm-head { display:flex; align-items:baseline; flex-wrap:wrap; gap:2px 12px; padding:0 4px; }
      #dc-cmt-menu .dcm-author { display:inline-flex; align-items:center; flex-wrap:wrap; gap:4px; font-size:17px; font-weight:500; color:#eef1f7; }
      #dc-cmt-menu .dcm-author.dcm-link { cursor:pointer; }
      #dc-cmt-menu .dcm-author .dc-preview-ip-tag { color:#8e99ac; font-size:inherit; }
      #dc-cmt-menu .dcm-cnt { color:#8e99ac; font-size:16px; white-space:nowrap; }
      #dc-cmt-menu .dcm-cnt:empty { display:none; }
      #dc-cmt-menu .dcm-author img { max-height:18px; width:auto; vertical-align:middle; }
      #dc-cmt-menu .dcm-chev { flex:none; color:#c3ccdb; }
      #dc-cmt-menu .dcm-text { margin:8px 4px 14px; font-size:16px; line-height:1.5; color:#f1f4fa; display:-webkit-box; -webkit-line-clamp:6; -webkit-box-orient:vertical; overflow:hidden; white-space:pre-wrap; overflow-wrap:anywhere; }
      #dc-cmt-menu .dcm-head + .dcm-actions { margin-top:14px; }
      #dc-cmt-menu .dcm-actions { display:flex; margin-bottom:12px; padding:4px; border-radius:18px; background:#19212f; }
      #dc-cmt-menu .dcm-actions button { flex:1 1 0; height:50px; margin:0; padding:0; border:0; border-radius:14px; background:none; color:#e8ecf4; font-size:16px; display:flex; align-items:center; justify-content:center; gap:7px; cursor:pointer; }
      #dc-cmt-menu .dcm-actions button:active { background:rgba(255,255,255,.08); }
      #dc-cmt-menu button:disabled { opacity:.35; cursor:default; }
      #dc-cmt-menu .dcm-row { display:flex; align-items:center; width:100%; height:56px; margin:0 0 12px; padding:0 18px; border:0; border-radius:18px; background:#19212f; color:#e8ecf4; font-size:17px; text-align:left; cursor:pointer; }
      #dc-cmt-menu .dcm-row:active { background:#202a3b; }
      #dc-cmt-menu .dcm-row.dcm-center { justify-content:center; gap:8px; }
      #dc-cmt-menu .dcm-row:last-child { margin-bottom:0; }
      #dc-cmt-menu .dcm-grow { flex:1; }
      #dc-cmt-menu .dcm-memo-prev { max-width:55%; margin-right:8px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:#ffd666; font-size:14px; }
      #dc-cmt-menu .dcm-block { margin:0 0 12px; padding:16px 14px 12px; border-radius:20px; background:#19212f; }
      #dc-cmt-menu .dcm-block:last-child { margin-bottom:0; }
      #dc-cmt-menu .dcm-head + .dcm-block { margin-top:14px; }
      #dc-cmt-menu .dcm-block-title { margin:0 4px 12px; font-size:17px; color:#e8ecf4; }
      #dc-cmt-menu .dcm-krow { display:flex; align-items:center; gap:14px; margin:6px 0 0; }
      #dc-cmt-menu .dcm-chip { flex:none; min-width:76px; padding:5px 12px; border-radius:6px; background:#222b3c; color:#a9b3c4; font-size:14px; text-align:center; }
      #dc-cmt-menu .dcm-val { min-width:0; font-size:16px; color:#eef1f7; overflow-wrap:anywhere; }
      #dc-cmt-menu .dcm-val.dcm-miss { color:#8e99ac; font-size:14px; }
      #dc-cmt-menu .dcm-btns { display:flex; gap:10px; margin:8px 0 14px; }
      #dc-cmt-menu .dcm-btns:last-child { margin-bottom:4px; }
      #dc-cmt-menu .dcm-btns button { flex:1 1 0; min-width:0; height:46px; margin:0; padding:0 6px; border:1px solid rgba(255,255,255,.07); border-radius:12px; background:#141b27; color:#dfe5ef; font-size:16px; cursor:pointer; }
      #dc-cmt-menu .dcm-btns button.on { background:#2d4f86; border-color:#5683cf; color:#fff; }
      #dc-cmt-menu .dcm-btns3 { margin-top:12px; }
      #dc-cmt-menu .dcm-input { display:block; width:100%; height:48px; margin:0; padding:0 14px; border:1px solid rgba(255,255,255,.1); border-radius:12px; background:#141b27; color:#eef1f7; font-size:16px; outline:none; }
      #dc-cmt-menu .dcm-input::placeholder { color:#7a8599; }
      html[data-dcc-theme="light"] .dc-preview-comment-more { background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 18 18'%3E%3Ccircle cx='3' cy='9' r='1.5' fill='black' fill-opacity='.5'/%3E%3Ccircle cx='9' cy='9' r='1.5' fill='black' fill-opacity='.5'/%3E%3Ccircle cx='15' cy='9' r='1.5' fill='black' fill-opacity='.5'/%3E%3C/svg%3E") !important; }
      html[data-dcc-theme="light"] .dcm-memo-tag { background:rgba(255,190,40,.22); color:#7a5600; }
      html[data-dcc-theme="light"] .dcm-blocked-note { color:#666670; }
      html[data-dcc-theme="light"] .dcm-blocked-note .dcm-show { border-color:#c4c4cc !important; background:#fff !important; color:#333; }
      html[data-dcc-theme="light"] #dc-cmt-menu .dcm-dim { background:rgba(0,0,0,.4); }
      html[data-dcc-theme="light"] #dc-cmt-menu .dcm-sheet { background:#f6f7fa; color:#17171b; box-shadow:0 18px 60px rgba(0,0,0,.28); }
      html[data-dcc-theme="light"] #dc-cmt-menu .dcm-author, html[data-dcc-theme="light"] #dc-cmt-menu .dcm-text, html[data-dcc-theme="light"] #dc-cmt-menu .dcm-val, html[data-dcc-theme="light"] #dc-cmt-menu .dcm-block-title { color:#17171b; }
      html[data-dcc-theme="light"] #dc-cmt-menu .dcm-author .dc-preview-ip-tag, html[data-dcc-theme="light"] #dc-cmt-menu .dcm-cnt { color:#6b7280; }
      html[data-dcc-theme="light"] #dc-cmt-menu .dcm-chev { color:#555a66; }
      html[data-dcc-theme="light"] #dc-cmt-menu .dcm-actions, html[data-dcc-theme="light"] #dc-cmt-menu .dcm-row, html[data-dcc-theme="light"] #dc-cmt-menu .dcm-block { background:#e8eaf0; }
      html[data-dcc-theme="light"] #dc-cmt-menu .dcm-actions button, html[data-dcc-theme="light"] #dc-cmt-menu .dcm-row { color:#17171b; }
      html[data-dcc-theme="light"] #dc-cmt-menu .dcm-actions button:active, html[data-dcc-theme="light"] #dc-cmt-menu .dcm-row:active { background:rgba(0,0,0,.06); }
      html[data-dcc-theme="light"] #dc-cmt-menu .dcm-chip { background:#f6f7fa; color:#555a66; }
      html[data-dcc-theme="light"] #dc-cmt-menu .dcm-memo-prev { color:#7a5600; }
      html[data-dcc-theme="light"] #dc-cmt-menu .dcm-btns button { background:#fff; border-color:#d4d7e0; color:#17171b; }
      html[data-dcc-theme="light"] #dc-cmt-menu .dcm-btns button.on { background:#3b4890; border-color:#3b4890; color:#fff; }
      html[data-dcc-theme="light"] #dc-cmt-menu .dcm-input { background:#fff; border-color:#d4d7e0; color:#17171b; }
      /* ═══ 라이트 모드(야간모드 꺼짐): 미리보기를 밝은 막 + 검은 글자로 ═══ */
      html[data-dcc-theme="light"] #dc-preview-overlay::before { background:rgba(255,255,255,0); }
      html[data-dcc-theme="light"] #dc-preview-overlay.dc-settled::before { background:rgba(255,255,255,0); -webkit-backdrop-filter:blur(14px) saturate(125%); backdrop-filter:blur(14px) saturate(125%); }
      html[data-dcc-theme="light"] #dc-preview-overlay.dc-typing::before, html[data-dcc-theme="light"] #dc-preview-overlay.dc-con-open::before { -webkit-backdrop-filter:none; backdrop-filter:none; background:rgb(244,244,248); bottom:-480px; }
      html[data-dcc-theme="light"] #dc-preview-overlay::after { display:none; }   /* 어두운 색막 제거: 블러만 남긴다 */
      html[data-dcc-theme="light"] #dc-preview-panel { color:#17171b; }
      html[data-dcc-theme="light"] #dc-preview-gallery, html[data-dcc-theme="light"] #dc-preview-title, html[data-dcc-theme="light"] #dc-preview-content, html[data-dcc-theme="light"] #dc-preview-comment-heading, html[data-dcc-theme="light"] .dc-preview-comment-text { color:#17171b; }
      html[data-dcc-theme="light"] .dc-preview-comment-writer { color:#2c2c33; }
      html[data-dcc-theme="light"] .dc-preview-ip-tag { color:#666670; }
      html[data-dcc-theme="light"] #dc-preview-comment-heading small, html[data-dcc-theme="light"] #dc-preview-comment-notice, html[data-dcc-theme="light"] #dc-preview-write-status { color:#55555f; }
      html[data-dcc-theme="light"] #dc-preview-write-status[data-err="1"] { color:#c62828; }
      html[data-dcc-theme="light"] #dc-preview-comment-input::placeholder, html[data-dcc-theme="light"] #dc-preview-guest-fields input::placeholder { color:#7a7a86; opacity:1; }
      html[data-dcc-theme="light"] #dc-preview-status, html[data-dcc-theme="light"] #dc-preview-rec-status, html[data-dcc-theme="light"] #dc-preview-rec-area #dc-preview-rec-status { color:#33333a; }
      html[data-dcc-theme="light"] #dc-preview-content a, html[data-dcc-theme="light"] .dc-preview-comment-text a { color:#1c4ccf; }
      html[data-dcc-theme="light"] #dc-preview-content :is(video,iframe) { border-color:rgba(0,0,0,.18); box-shadow:0 4px 14px rgba(0,0,0,.18), 0 1px 3px rgba(0,0,0,.14); }
      html[data-dcc-theme="light"] #dc-preview-comments { border-top-color:rgba(0,0,0,.16); }
      html[data-dcc-theme="light"] .dc-preview-comment { background:rgba(255,255,255,.66); border-color:rgba(0,0,0,.12); }
      html[data-dcc-theme="light"] .dc-preview-reply { background:rgba(255,255,255,.5); border-color:rgba(0,0,0,.09); }
      html[data-dcc-theme="light"] .dc-preview-replies { border-left-color:rgba(0,0,0,.28); }
      html[data-dcc-theme="light"] .dc-preview-comment[data-reply-id], html[data-dcc-theme="light"] .dc-preview-reply[data-reply-id] { -webkit-tap-highlight-color:rgba(0,0,0,.08); }
      html[data-dcc-theme="light"] .dc-preview-comment-delete:hover, html[data-dcc-theme="light"] .dc-preview-comment-delete:active { color:#c33; }
      html[data-dcc-theme="light"] #dc-preview-overlay .dc-preview-reply > .dc-preview-comment-writer::before { filter:invert(1) brightness(.55); }
      html[data-dcc-theme="light"] #dc-preview-overlay .dc-preview-comment-delete::after { background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 18 18'%3E%3Cpath d='M5 5l8 8M13 5l-8 8' fill='none' stroke='black' stroke-opacity='.45' stroke-width='1.2' stroke-linecap='round'/%3E%3C/svg%3E"); }   /* invert 필터 대신 라이트용 SVG */
      html[data-dcc-theme="light"] #dc-preview-overlay .dc-preview-comment-edit::after { background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 18 18'%3E%3Cpath d='M3.5 14.5l.7-3.2 7.8-7.8a1.5 1.5 0 0 1 2.1 2.1l-7.8 7.8z M10.6 5.4l2 2' fill='none' stroke='black' stroke-opacity='.45' stroke-width='1.2' stroke-linecap='round'/%3E%3C/svg%3E"); }   /* invert 필터 대신 라이트용 SVG */
      /* 댓글 페이지 표시 */
      html[data-dcc-theme="light"] #dc-preview-comment-pager .dc-pg-num { color:#55555f; }
      html[data-dcc-theme="light"] #dc-preview-comment-pager .dc-pg-num strong { color:#111; }
      html[data-dcc-theme="light"] #dc-preview-comment-pager .dc-pg-arrow::after { border-color:#222; }
      html[data-dcc-theme="light"] #dc-preview-comment-pager .dc-pg-selbox::after { border-color:#222; }
      html[data-dcc-theme="light"] #dc-preview-comment-pager .dc-pg-sellabel { color:#2c2c33; }
      html[data-dcc-theme="light"].dco-pg-sprite #dc-preview-comment-pager .dc-pg-arrow::after { filter:invert(1) brightness(.55); }
      /* 추천 영역·도구 줄·입력줄 아이콘(다크 스프라이트의 밝은 아이콘을 어둡게) */
      html[data-dcc-theme="light"] #dc-preview-rec-area .dc-rec-count, html[data-dcc-theme="light"] #dc-preview-rec-member { color:#4a4b58; }
      html[data-dcc-theme="light"] #dc-preview-rec-tools { border-color:rgba(0,0,0,.2); }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-rec-tools button { color:#3d3e48; }
      html[data-dcc-theme="light"] [data-dc-x] { position:relative; z-index:3; filter:brightness(0) invert(1) drop-shadow(0 0 1.5px #000) drop-shadow(0 0 2px rgba(0,0,0,.8)) !important; opacity:1 !important; visibility:visible !important; }   /* 사이트 창 X 버튼 */
      html[data-dcc-theme="light"] #dc-preview-overlay .dc-sp:not(#x) { filter:invert(1) brightness(.5); }
      /* 입력줄 아이콘(디시콘·글자콘·마이크): 위 규칙은 흰 아이콘을 새까맣게 뒤집었다 → 뒤집은 뒤 절반 투명으로 회색 */
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-bar #dc-preview-txt-toggle .dc-sp { filter:invert(1) opacity(.5); }
      /* 디시콘 아이콘은 회색으로 뒤집지 않고 원래 색 그대로 (밝은 배경에서도 보이게 얇은 윤곽만) */
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-bar #dc-preview-con-toggle .dc-sp { filter:drop-shadow(0 0 .6px rgba(0,0,0,.55)); }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-rec-area #dc-preview-recommend, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-rec-area #dc-preview-nonrecommend { filter:none; }
      html[data-dcc-theme="light"] #dc-preview-con-bar { border-top-color:rgba(0,0,0,.14); }
      html[data-dcc-theme="light"] #dc-preview-mode .dc-ip { color:#4a4b58; }
      html[data-dcc-theme="light"] #dc-preview-member-nick svg { filter:invert(1); }
      /* 유리 버튼: 밝은 유리 + 검은 글자 */
      html[data-dcc-theme="light"] #dc-preview-overlay {
        --lg-fill:linear-gradient(155deg, rgba(255,255,255,.85) 0%, rgba(255,255,255,.5) 55%, rgba(255,255,255,.72) 100%);
        --lg-edge:rgba(0,0,0,.18);
        --lg-shadow:inset 0 1px 1px rgba(255,255,255,.9), 0 3px 10px rgba(0,0,0,.12);
      }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-original, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-head button, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-head a, html[data-dcc-theme="light"] #dc-preview-overlay .dc-preview-page-btn,
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-tabs button, html[data-dcc-theme="light"] #dc-preview-overlay .dc-preview-del-box button { color:#1a1a1f !important; text-shadow:none !important; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-tabs button { color:#2c2c33 !important; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-recommend, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-mode, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-submit, html[data-dcc-theme="light"] #dc-preview-overlay .dc-preview-page-btn.is-active,
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-tabs button.on, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-bar button.on, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-head button.on { --lg-tint:rgba(88,140,235,.38); --lg-edge:rgba(40,80,190,.45); }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-nonrecommend, html[data-dcc-theme="light"] #dc-preview-overlay .dc-preview-del-confirm { --lg-tint:rgba(235,85,85,.34); --lg-edge:rgba(190,50,50,.45); }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-tabs button.on, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-head button.on, html[data-dcc-theme="light"] #dc-preview-overlay .dc-preview-page-btn.is-active { color:#14307a !important; }
      html[data-dcc-theme="light"] #dc-preview-overlay .dc-preview-del-confirm { color:#6d1414 !important; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-original { background:var(--lg-fill), var(--lg-tint) !important; border-color:var(--lg-edge) !important; color:#1a1a1f !important; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-head #dc-preview-con-big { color:#5a5a64 !important; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-head #dc-preview-con-big.on { color:#2f43a3 !important; }
      html[data-dcc-theme="light"] .dc-preview-del-box { background:rgba(255,255,255,.75); border-color:rgba(0,0,0,.16); color:#222; }
      html[data-dcc-theme="light"] .dc-preview-del-box input { background:#fff; border-color:rgba(0,0,0,.25); color:#111; }
      html[data-dcc-theme="light"] .dc-preview-del-cancel { background:rgba(0,0,0,.06); color:#33333a; }
      /* 입력창·패널 */
      html[data-dcc-theme="light"] #dc-preview-writer { background:rgba(255,255,255,.62); border-color:rgba(0,0,0,.14); }
      html[data-dcc-theme="light"] #dc-preview-writer[data-inline="1"] { background:rgba(232,238,255,.85); border-color:rgba(60,90,200,.38); }
      html[data-dcc-theme="light"] #dc-preview-reply-target { background:rgba(60,100,200,.12); color:#23408f; }
      html[data-dcc-theme="light"] #dc-preview-reply-target button { color:#222; }
      html[data-dcc-theme="light"] #dc-preview-comment-input, html[data-dcc-theme="light"] #dc-preview-guest-fields input, html[data-dcc-theme="light"] #dc-preview-member-nick, html[data-dcc-theme="light"] #dc-preview-txt-input { color:#111; background:rgba(255,255,255,.9); border-color:rgba(0,0,0,.22); }
      html[data-dcc-theme="light"] #dc-preview-comment-input:focus, html[data-dcc-theme="light"] #dc-preview-guest-nick:focus, html[data-dcc-theme="light"] #dc-preview-guest-pw:focus { border-color:rgba(40,80,200,.7); }
      html[data-dcc-theme="light"] #dc-preview-con-panel, html[data-dcc-theme="light"] #dc-preview-txt-panel { background:rgba(255,255,255,.6); border-color:rgba(0,0,0,.15); }
      /* 디시콘 창 라이트 모드: 하드코딩된 검은 배경·밝은 글자를 밝은 색으로 */
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel { background:#f4f4f6; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-top, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-ranktabs, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-settabs, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-slidewrap { border-bottom-color:#d8d8de; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-ranktabs, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-settabs { background:#ececf0; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-slidewrap, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-arrow { background:#e6e6ea; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-arrow.prev { border-right-color:#d0d0d6; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-arrow.next { border-left-color:#d0d0d6; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-tabs button { border-right-color:#d0d0d6; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-rank, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-rank-list, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-grid, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-set, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-set-list, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-btm { background:#f4f4f6; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-dbl, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-tlabel, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-rank-item, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-rank-tt, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-settit { color:#25252b; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-rank-sub { color:#666; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-big { color:#666; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-big.on { color:#3b4890; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-tbtn { background:#c4c4cc; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-tbtn::after { background:#fff; box-shadow:0 1px 2px rgba(0,0,0,.25); }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-fav.on .dc3-tbtn { background:#3b4890; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-ranktabs button, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-settabs button { color:#777; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-ranktabs button.on, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-settabs button.on { color:#3b4890; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-rank-img::after { border-color:#d0d0d6; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-btm, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-set-btm { border-top-color:#dcdce2; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-close { border-color:#bbb; background:#fff; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-close:active { background:#eee; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-close svg { stroke:#666; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-msg, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-rank-msg, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-set-msg, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-setempty, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-set-info { color:#666; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-setrow { border-top-color:#e2e2e8; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-setrow img { border-color:#d0d0d6; background:#fff; }
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-sp, html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc3-arrow::after { filter:invert(1) brightness(.45); }   /* 어두운 모드용 밝은 아이콘 → 어둡게 */
      html[data-dcc-theme="light"] #dc-preview-overlay #dc-preview-con-panel .dc-star:not(.on) { filter:invert(1) brightness(.5); }
      html[data-dcc-theme="light"] #dc-preview-con-chip { background:rgba(0,0,0,.06); }
      html[data-dcc-theme="light"] #dc-preview-con-clear { color:#222; }
      html[data-dcc-theme="light"] #dc-preview-con-grid .dc-preview-con-item:active { background:rgba(0,0,0,.1); }
      html[data-dcc-theme="light"] #dc-preview-txt-colors { color:#33333a; }
      html[data-dcc-theme="light"] #dc-preview-verify { background:rgba(0,0,0,.06); color:#17171b; }
      html[data-dcc-theme="light"] #dc-preview-verify a { color:#1c4ccf; }
      html[data-dcc-theme="light"] #dc-preview-pull-hint { color:#33333a; }
      html[data-dcc-theme="light"] #dc-preview-pull-hint svg { filter:none; }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // ═══ 댓글 점 세개(…) 메뉴 ═══
  // 디시 앱의 댓글 메뉴: 답글·복사·작성글 / 이용자 메모 / 닉네임·IP(식별코드) 차단 / 댓글 수정·삭제.
  // 차단은 사이트 원본 차단 설정(localStorage: block_commonSetting / block_galleryTitle / block_gallerySetting_<갤러리ID>)에 등록한다. 메모는 이 스크립트 안에서만 쓴다.
  const CMT_MEMO_KEY = 'dcc_pv_usermemo_v1';
  const SITE_BLOCK_COMMON = 'block_commonSetting', SITE_BLOCK_TITLES = 'block_galleryTitle', SITE_BLOCK_GALL = 'block_gallerySetting_';
  const SITE_BLOCK_FIELD = { nick: 'Nick', uid: 'Id', ip: 'Ip' };   // 사이트 설정의 필드 이름 (차단 닉네임 / 차단 식별 코드 / 차단 IP)
  const cmtByEl = new WeakMap();       // 댓글 줄 요소 → 댓글 데이터
  let cmtMemos = null, cmtMenuEl = null, cmtMenuCtx = null;

  const CMT_ICONS = {
    reply: '<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 3v6a2 2 0 0 0 2 2h9"/><path d="M12 8l3 3-3 3"/></svg>',
    copy: '<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"/><path d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/></svg>',
    search: '<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="9" r="5.5"/><path d="M13.2 13.2L17 17"/></svg>',
    chev: '<svg class="dcm-chev" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 4l6 6-6 6"/></svg>',
    edit: '<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4H5.5A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16h9a1.5 1.5 0 0 0 1.5-1.5V11"/><path d="M8 12l.5-2.5 6-6a1.6 1.6 0 0 1 2.2 2.2l-6 6z"/></svg>',
    trash: '<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h12M8 6V4h4v2M6 6l.7 10h6.6L14 6M9 9v5M11 9v5"/></svg>',
    x: '<svg viewBox="0 0 20 20" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16"/></svg>'
  };

  const cmtLoad = key => { try { return JSON.parse(String(dualGet(key) || 'null')); } catch (_) { return null; } };
  const siteLoad = key => { try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v && typeof v === 'object' ? v : null; } catch (_) { return null; } };
  const siteSave = (key, obj) => { try { localStorage.setItem(key, JSON.stringify(obj)); return true; } catch (_) { return false; } };
  const cmtMemoMap = () => cmtMemos || (cmtMemos = (() => { const v = cmtLoad(CMT_MEMO_KEY); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; })());
  const cmtSaveMemos = () => dualSet(CMT_MEMO_KEY, JSON.stringify(cmtMemoMap()));
  const cmtGallId = () => String(activePost?.info?.id || '');
  const cmtNick = c => c.nick || '';
  const cmtUserKey = c => c.uid ? 'u:' + c.uid : c.ip ? 'i:' + c.ip : cmtNick(c) ? 'n:' + cmtNick(c) : '';
  // scope: 'all' = 전체 갤 차단, 'gall' = 지금 갤러리만
  const cmtSiteKey = scope => scope === 'all' ? SITE_BLOCK_COMMON : SITE_BLOCK_GALL + cmtGallId();
  const cmtFindBlock = (t, v, scope) => { const arr = siteLoad(cmtSiteKey(scope))?.[SITE_BLOCK_FIELD[t]]; return Array.isArray(arr) ? arr.indexOf(v) : -1; };
  function cmtIsBlocked(c) {
    const hit = (key) => {
      const st = siteLoad(key);
      if (!st || st.Switch !== 'ON') return false;   // 사이트에서 차단 기능을 끈 설정은 쓰지 않는다
      const has = (field, v) => !!v && Array.isArray(st[field]) && st[field].includes(v);
      return has('Nick', cmtNick(c)) || has('Ip', c.ip) || has('Id', c.uid);
    };
    return hit(SITE_BLOCK_COMMON) || (!!cmtGallId() && hit(SITE_BLOCK_GALL + cmtGallId()));
  }

  // 댓글 줄에 이용자 메모 태그를 달고, 차단한 이용자의 댓글은 본문을 접는다 (보기 버튼으로 펼칠 수 있다)
  function cmtDecorate(item) {
    const c = cmtByEl.get(item);
    if (!c) return;
    const writer = item.querySelector(':scope > .dc-preview-comment-writer');
    if (writer) {
      let tag = writer.querySelector(':scope > .dcm-memo-tag');
      const memo = cmtMemoMap()[cmtUserKey(c)] || '';
      if (memo) {
        if (!tag) {
          tag = document.createElement('span'); tag.className = 'dcm-memo-tag';
          const anchor = writer.querySelector(':scope > .dc-preview-comment-author-wrap');
          if (anchor) anchor.after(tag); else writer.prepend(tag);
        }
        tag.textContent = memo;
      } else if (tag) tag.remove();
    }
    const blocked = cmtIsBlocked(c) && !item.dataset.dcmShow;
    item.classList.toggle('dcm-blocked', blocked);
    let note = item.querySelector(':scope > .dcm-blocked-note');
    if (blocked && !note && writer) {
      note = document.createElement('div'); note.className = 'dcm-blocked-note';
      const msg = document.createElement('span'); msg.textContent = '차단한 이용자의 댓글입니다.';
      const show = document.createElement('button'); show.type = 'button'; show.className = 'dcm-show'; show.textContent = '보기';
      show.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); item.dataset.dcmShow = '1'; cmtDecorate(item); });
      note.append(msg, show);
      writer.after(note);
    } else if (!blocked && note) note.remove();
  }
  function cmtRefreshAll(resetShow) {
    overlay?.querySelectorAll('#dc-preview-comment-list .dc-preview-comment, #dc-preview-comment-list .dc-preview-reply').forEach(it => {
      if (resetShow) delete it.dataset.dcmShow;
      cmtDecorate(it);
    });
  }

  const cmtPlainText = item => {
    const box = item?.querySelector(':scope > .dc-preview-comment-text');
    if (!box) return '';
    const clone = box.cloneNode(true);
    clone.querySelectorAll('br').forEach(b => b.replaceWith('\n'));
    clone.querySelectorAll('img').forEach(im => im.replaceWith('[디시콘]'));
    clone.querySelectorAll('video,iframe').forEach(n => n.remove());
    return String(clone.textContent || '').replace(/\u00a0/g, ' ').trim();
  };
  async function cmtCopy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (_) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      (cmtMenuEl || document.body).appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy'); ta.remove(); return !!ok;
    } catch (_) { return false; }
  }
  // 작성글: 이 갤러리에서 닉네임으로 글쓴이 검색
  const cmtPostsUrl = c => {
    const gid = cmtGallId(), q = cmtNick(c);
    return gid && q ? `https://m.dcinside.com/board/${encodeURIComponent(gid)}?s_type=name&serval=${encodeURIComponent(q)}&recommend=&headid=` : '';
  };

  function ensureCmtMenu() {
    if (cmtMenuEl) return cmtMenuEl;
    ensureStyles();
    cmtMenuEl = document.createElement('div');
    cmtMenuEl.id = 'dc-cmt-menu';
    cmtMenuEl.innerHTML = '<div class="dcm-dim"></div><div class="dcm-wrap"><div class="dcm-box"><button type="button" class="dcm-x" aria-label="닫기">' + CMT_ICONS.x + '</button><div class="dcm-sheet" role="dialog" aria-modal="true"></div></div></div>';
    document.body.appendChild(cmtMenuEl);
    cmtMenuEl.addEventListener('click', onCmtMenuClick);
    for (const ev of ['touchstart', 'touchmove', 'touchend', 'pointerdown']) cmtMenuEl.addEventListener(ev, e => e.stopPropagation(), { passive: true });   // 아래 페이지의 스와이프 등으로 번지지 않게
    return cmtMenuEl;
  }

  function openCmtMenu(btn) {
    const item = btn.closest('.dc-preview-comment,.dc-preview-reply');
    const c = item && cmtByEl.get(item);
    if (!c) return;
    cmtMemos = null;   // 다른 탭에서 바꾼 목록도 반영
    ensureCmtMenu();
    cmtMenuCtx = { item, c, rootId: item.dataset.replyRoot || '', text: cmtPlainText(item) };
    renderCmtMenu();
    cmtMenuEl.classList.add('dcm-on');
    void cmtMenuEl.offsetWidth;
    cmtMenuEl.classList.add('dcm-open');
    if (!pvLayers.includes('cmtmenu')) pvPush('cmtmenu');
  }
  function closeCmtMenu(fromPop) {
    if (fromPop !== true) pvRemoveLayer('cmtmenu');
    cmtMenuCtx = null;
    if (cmtMenuEl) cmtMenuEl.classList.remove('dcm-on', 'dcm-open');
  }

  function cmtHeadEl(ctx) {
    const c = ctx.c;
    const head = document.createElement('div'); head.className = 'dcm-head';
    const au = document.createElement('span'); au.className = 'dcm-author';
    au.innerHTML = c.writerHtml || '';
    if (c.uid) au.querySelectorAll('.dc-preview-ip-tag').forEach(n => n.remove());   // 고정닉은 식별코드를 아래 차단 칸에 따로 보여 준다
    if (!au.textContent.trim() && !au.querySelector('img')) au.textContent = c.writerLabel || '댓글';
    if (c.uid) { au.dataset.dcm = 'gallog'; au.classList.add('dcm-link'); au.insertAdjacentHTML('beforeend', CMT_ICONS.chev); }
    head.appendChild(au);
    if (c.uid) {   // 고정닉: 닉네임 옆에 '글 N / 댓글 N'
      const cn = document.createElement('span'); cn.className = 'dcm-cnt';
      const fill = v => { cn.textContent = v ? `글 ${v.posts} / 댓글 ${v.cmts}` : ''; };
      if (nickCountVal.has(c.uid)) fill(nickCountVal.get(c.uid));
      else nickLoadCounts(c.uid).then(fill);
      head.appendChild(cn);
    }
    return head;
  }

  function renderCmtMenu() {
    const ctx = cmtMenuCtx;
    if (!ctx || !cmtMenuEl) return;
    const sheet = cmtMenuEl.querySelector('.dcm-sheet');
    const keep = sheet.scrollTop;
    const c = ctx.c;
    const frag = document.createDocumentFragment();
    frag.appendChild(cmtHeadEl(ctx));
    if (ctx.text) { const tx = document.createElement('div'); tx.className = 'dcm-text'; tx.textContent = ctx.text; frag.appendChild(tx); }

    const acts = document.createElement('div'); acts.className = 'dcm-actions';
    acts.innerHTML = `<button type="button" data-dcm="reply"${c.id ? '' : ' disabled'}>${CMT_ICONS.reply}<span>답글</span></button><button type="button" data-dcm="copy"${ctx.text ? '' : ' disabled'}>${CMT_ICONS.copy}<span>복사</span></button><button type="button" data-dcm="posts"${cmtPostsUrl(c) ? '' : ' disabled'}>${CMT_ICONS.search}<span>작성글</span></button>`;
    frag.appendChild(acts);

    const ukey = cmtUserKey(c);
    if (ukey) {
      const row = document.createElement('button'); row.type = 'button'; row.className = 'dcm-row'; row.dataset.dcm = 'memo';
      row.innerHTML = `<span class="dcm-grow">이용자 메모</span><span class="dcm-memo-prev"></span>${CMT_ICONS.chev}`;
      row.querySelector('.dcm-memo-prev').textContent = cmtMemoMap()[ukey] || '';
      frag.appendChild(row);
    }

    const entries = [];
    if (cmtNick(c)) entries.push(['nick', '닉네임', cmtNick(c)]);
    if (c.uid || c.member) entries.push(['uid', '식별코드', c.uid || '']);
    else if (c.ip) entries.push(['ip', 'IP', c.ip]);
    if (entries.length) {
      const box = document.createElement('div'); box.className = 'dcm-block';
      const title = document.createElement('div'); title.className = 'dcm-block-title'; title.textContent = '차단';
      box.appendChild(title);
      for (const [t, label, v] of entries) {
        const kr = document.createElement('div'); kr.className = 'dcm-krow';
        const chip = document.createElement('span'); chip.className = 'dcm-chip'; chip.textContent = label;
        const val = document.createElement('span'); val.className = 'dcm-val'; val.textContent = v || '확인 못 함';
        if (!v) val.classList.add('dcm-miss');
        kr.append(chip, val);
        const btns = document.createElement('div'); btns.className = 'dcm-btns';
        for (const scope of ['gall', 'all']) {
          const b = document.createElement('button'); b.type = 'button'; b.dataset.dcm = 'block'; b.dataset.t = t; b.dataset.v = v; b.dataset.scope = scope;
          const on = cmtFindBlock(t, v, scope) >= 0;
          b.classList.toggle('on', on);
          b.textContent = scope === 'gall' ? (on ? '현재 갤 해제' : '현재 갤 차단') : (on ? '전체 갤 해제' : '전체 갤 차단');
          if (!v || (scope === 'gall' && !cmtGallId())) b.disabled = true;
          btns.appendChild(b);
        }
        box.append(kr, btns);
      }
      frag.appendChild(box);
    }

    const canEdit = !!(c.id && c.canModify && (!c.modifyUntil || Date.now() < c.modifyUntil));
    const canDel = !!(c.id && c.canDelete !== false);
    if (canEdit) { const b = document.createElement('button'); b.type = 'button'; b.className = 'dcm-row dcm-center'; b.dataset.dcm = 'edit'; b.innerHTML = `${CMT_ICONS.edit}<span>댓글 수정</span>`; frag.appendChild(b); }
    if (canDel) { const b = document.createElement('button'); b.type = 'button'; b.className = 'dcm-row dcm-center'; b.dataset.dcm = 'del'; b.innerHTML = `${CMT_ICONS.trash}<span>댓글 삭제</span>`; frag.appendChild(b); }

    sheet.replaceChildren(frag);
    sheet.scrollTop = keep;
  }

  // 이용자 메모 편집 화면 (같은 창 안에서 바뀐다)
  function renderCmtMemo() {
    const ctx = cmtMenuCtx;
    if (!ctx || !cmtMenuEl) return;
    const sheet = cmtMenuEl.querySelector('.dcm-sheet');
    const ukey = cmtUserKey(ctx.c);
    const cur = cmtMemoMap()[ukey] || '';
    const frag = document.createDocumentFragment();
    frag.appendChild(cmtHeadEl(ctx));
    const title = document.createElement('div'); title.className = 'dcm-block-title dcm-memo-title'; title.textContent = '이용자 메모';
    const input = document.createElement('input');
    input.type = 'text'; input.className = 'dcm-input'; input.maxLength = 30; input.value = cur; input.placeholder = '이 이용자 옆에 보일 메모 (최대 30자)';
    input.setAttribute('enterkeyhint', 'done');
    const btns = document.createElement('div'); btns.className = 'dcm-btns dcm-btns3';
    const mk = (act, label, cls) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.dcm = act; b.textContent = label; if (cls) b.className = cls; return b; };
    btns.append(mk('memo-cancel', '취소'));
    if (cur) btns.append(mk('memo-del', '메모 삭제'));
    btns.append(mk('memo-save', '저장', 'on'));
    const save = () => { const v = norm(input.value).slice(0, 30); const m = cmtMemoMap(); if (v) m[ukey] = v; else delete m[ukey]; cmtSaveMemos(); cmtRefreshAll(false); renderCmtMenu(); };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
    ctx.saveMemo = save;
    const box = document.createElement('div'); box.className = 'dcm-block';
    box.append(title, input, btns);
    frag.appendChild(box);
    sheet.replaceChildren(frag);
    input.focus();
  }

  function cmtToggleBlock(t, v, scope) {
    if (!t || !v) return;
    const field = SITE_BLOCK_FIELD[t];
    const gid = cmtGallId();
    if (!field || (scope !== 'all' && !gid)) return;
    const key = cmtSiteKey(scope);
    const st = siteLoad(key) || {};
    const arr = Array.isArray(st[field]) ? st[field] : [];
    const i = arr.indexOf(v);
    if (i >= 0) arr.splice(i, 1);
    else {
      // 사이트 차단 설정과 같은 제한: 20자 이내, 항목당 최대 100개
      if (v.length > 20) { alert('20 자 이상 입력할수 없습니다.'); return; }
      if (arr.length > 99) { alert('100개까지 등록 가능합니다.'); return; }
      arr.push(v);
    }
    if (arr.length) st[field] = arr; else delete st[field];
    if (!st.Switch) st.Switch = 'ON';
    if (!siteSave(key, st)) return;
    if (scope !== 'all') {   // 사이트의 '설정된 갤러리' 목록에도 올려 둔다
      const titles = siteLoad(SITE_BLOCK_TITLES) || {};
      if (!titles[gid]) { titles[gid] = { id: gid, name: normalizeGalleryName(activePost?.galleryName, gid) }; siteSave(SITE_BLOCK_TITLES, titles); }
    }
    cmtRefreshAll(true);
    renderCmtMenu();
    nickPopRender();
  }

  // 메뉴가 열린 뒤 목록이 다시 그려졌어도 번호로 지금 화면의 댓글을 찾는다
  function cmtLiveBtn(ctx, kind) {
    const id = ctx.c.id;
    if (!id || !/^\d+$/.test(id)) return null;
    const live = overlay?.querySelector(`#dc-preview-comment-list [data-comment-id="${id}"]`) || ctx.item;
    const found = live?.querySelector(`:scope > .dc-preview-comment-writer ${kind === 'edit' ? '.dc-preview-comment-edit' : '.dc-preview-comment-delete'}`);
    return found || (kind === 'edit' ? { dataset: { editId: id }, remove() {} } : null);
  }

  function onCmtMenuClick(e) {
    e.stopPropagation();
    const ctx = cmtMenuCtx;
    if (!ctx) return;
    const t = e.target;
    if (t.closest('.dcm-x') || t.classList.contains('dcm-dim')) { e.preventDefault(); return closeCmtMenu(); }
    const b = t.closest('[data-dcm]');
    if (!b || b.disabled) return;
    e.preventDefault();
    const act = b.dataset.dcm, c = ctx.c;
    if (act === 'reply') { closeCmtMenu(); return setReplyTarget(c.id, ctx.item.dataset.replyWriter || c.writerLabel, ctx.rootId); }
    if (act === 'copy') {
      const span = b.querySelector('span');
      return cmtCopy(ctx.text).then(ok => {
        if (!span) return;
        span.textContent = ok ? '복사됨' : '복사 실패';
        setTimeout(() => { if (span.isConnected) span.textContent = '복사'; }, 1100);
      });
    }
    if (act === 'posts') { const u = cmtPostsUrl(c); if (u) window.open(u, '_blank', 'noopener'); return; }
    if (act === 'gallog') { if (c.uid) window.open('https://m.dcinside.com/gallog/' + encodeURIComponent(c.uid), '_blank', 'noopener'); return; }   // 모바일 갤로그
    if (act === 'memo') return renderCmtMemo();
    if (act === 'memo-cancel') return renderCmtMenu();
    if (act === 'memo-save') return ctx.saveMemo?.();
    if (act === 'memo-del') { const m = cmtMemoMap(); delete m[cmtUserKey(c)]; cmtSaveMemos(); cmtRefreshAll(false); return renderCmtMenu(); }
    if (act === 'block') return cmtToggleBlock(b.dataset.t, b.dataset.v, b.dataset.scope);
    if (act === 'edit') { const btn = cmtLiveBtn(ctx, 'edit'); closeCmtMenu(); return btn && setEditTarget(btn); }
    if (act === 'del') { const btn = cmtLiveBtn(ctx, 'del'); closeCmtMenu(); return btn && handleCommentDeleteClick(btn); }
  }

  // ═══ 닉네임 메뉴 ═══ PC 사이트에서 닉네임을 누르면 나오는 메뉴(게시물·댓글 수 / 갤로그 / 작성글 검색 / 이용자 메모 / 차단(닉네임) / 차단(식별 코드·IP))를
  // 미리보기의 글쓴이와 댓글 닉네임에서도 똑같이 띄운다. 메모·차단은 위 댓글 메뉴와 같은 저장소를 쓴다.
  let nickPopEl = null, nickPopCtx = null;
  const nickCounts = new Map();   // 식별코드 → Promise<{posts, cmts}|null>
  const nickCountVal = new Map(); // 식별코드 → 이미 읽은 {posts, cmts} (메뉴를 다시 그릴 때 바로 쓴다)
  const NICK_WRITER_SEL = '.nickname,.nick,.gall_writer,.writer,.ub-writer,.user_nick,[data-uid],[data-nick],[data-dc-gallog]';
  const NICK_CSS = `
    #dc-nick-pop { position:fixed; top:0; left:0; right:0; bottom:0; z-index:2147483647; display:none; -webkit-tap-highlight-color:transparent; font-family:inherit; }
    #dc-nick-pop.dcn-on { display:block; }
    #dc-nick-pop * { box-sizing:border-box; }
    #dc-nick-pop .dcn-back { position:absolute; top:0; left:0; right:0; bottom:0; background:transparent; }
    #dc-nick-pop .dcn-box { position:absolute; width:272px; max-width:calc(100% - 16px); max-height:calc(100% - 16px); overflow-y:auto; overscroll-behavior:contain; -webkit-overflow-scrolling:touch; border:2px solid #3b3b3b; background:#141414; color:#e9e9e9; font-size:16px; line-height:1.3; box-shadow:0 10px 30px rgba(0,0,0,.6); }
    #dc-nick-pop .dcn-head { display:flex; align-items:center; flex-wrap:wrap; gap:2px 4px; padding:13px 16px; font-size:18px; color:#fff; overflow-wrap:anywhere; }
    #dc-nick-pop .dcn-head img { max-height:18px; width:auto; vertical-align:middle; }
    #dc-nick-pop .dcn-head .dc-preview-ip-tag { color:#9d9d9d; font-size:inherit; }
    #dc-nick-pop .dcn-memo-tag { margin-left:6px; padding:1px 6px; border-radius:4px; background:rgba(255,214,102,.16); color:#ffd666; font-size:12px; }
    #dc-nick-pop .dcn-cnt { padding:10px 16px 12px; border-top:2px solid #3b3b3b; }
    #dc-nick-pop .dcn-cnt > div { display:flex; justify-content:space-between; line-height:1.75; font-size:15px; }
    #dc-nick-pop .dcn-cnt b { font-weight:400; color:#e0562b; }
    #dc-nick-pop .dcn-row { display:flex; align-items:center; width:100%; min-height:52px; margin:0; padding:0 16px; border:0; border-top:2px solid #3b3b3b; border-radius:0; background:#262626; color:#e9e9e9; font-size:16px; text-align:left; cursor:pointer; }
    #dc-nick-pop .dcn-row:active, #dc-nick-pop .dcn-item:active { background:#333; }
    #dc-nick-pop .dcn-row.dcn-open { background:#303030; }
    #dc-nick-pop .dcn-lbl { flex:1; min-width:0; }
    #dc-nick-pop .dcn-arr { flex:none; width:0; height:0; margin-left:8px; border-left:10px solid #a9a9a9; border-top:6px solid transparent; border-bottom:6px solid transparent; transition:transform .12s ease; }
    #dc-nick-pop .dcn-row.dcn-open .dcn-arr { transform:rotate(90deg); }
    #dc-nick-pop .dcn-sub { border-top:2px solid #3b3b3b; background:#1b1b1b; padding:4px 0; }
    #dc-nick-pop .dcn-val { padding:8px 16px 4px 28px; color:#9d9d9d; font-size:13px; overflow-wrap:anywhere; }
    #dc-nick-pop .dcn-item { display:flex; align-items:center; justify-content:space-between; gap:8px; width:100%; min-height:46px; margin:0; padding:0 16px 0 28px; border:0; border-radius:0; background:none; color:#dcdcdc; font-size:15px; text-align:left; cursor:pointer; }
    #dc-nick-pop .dcn-item.on { color:#8fb4ff; }
    #dc-nick-pop button:disabled { opacity:.35; cursor:default; }
    #dc-nick-pop .dcn-memo { padding:10px 16px 12px 28px; }
    #dc-nick-pop .dcn-input { display:block; width:100%; height:42px; margin:0 0 10px; padding:0 10px; border:1px solid #4a4a4a; border-radius:6px; background:#0e0e0e; color:#fff; font-size:16px; outline:none; }
    #dc-nick-pop .dcn-input::placeholder { color:#7b7b7b; }
    #dc-nick-pop .dcn-btns { display:flex; gap:8px; }
    #dc-nick-pop .dcn-btns button { flex:1 1 0; min-width:0; height:40px; margin:0; padding:0 4px; border:1px solid #4a4a4a; border-radius:6px; background:#222; color:#e2e2e2; font-size:15px; cursor:pointer; }
    #dc-nick-pop .dcn-btns button.on { background:#2d4f86; border-color:#5683cf; color:#fff; }
    html[data-dcc-theme="light"] #dc-nick-pop .dcn-box { border-color:#c9c9d0; background:#fff; color:#17171b; box-shadow:0 10px 30px rgba(0,0,0,.25); }
    html[data-dcc-theme="light"] #dc-nick-pop .dcn-head { color:#17171b; }
    html[data-dcc-theme="light"] #dc-nick-pop .dcn-head .dc-preview-ip-tag, html[data-dcc-theme="light"] #dc-nick-pop .dcn-val { color:#6b7280; }
    html[data-dcc-theme="light"] #dc-nick-pop .dcn-memo-tag { background:rgba(122,86,0,.12); color:#7a5600; }
    html[data-dcc-theme="light"] #dc-nick-pop .dcn-cnt, html[data-dcc-theme="light"] #dc-nick-pop .dcn-row, html[data-dcc-theme="light"] #dc-nick-pop .dcn-sub { border-top-color:#d4d7e0; }
    html[data-dcc-theme="light"] #dc-nick-pop .dcn-row { background:#f0f1f5; color:#17171b; }
    html[data-dcc-theme="light"] #dc-nick-pop .dcn-row:active, html[data-dcc-theme="light"] #dc-nick-pop .dcn-item:active { background:#e2e4ec; }
    html[data-dcc-theme="light"] #dc-nick-pop .dcn-row.dcn-open { background:#e6e8f0; }
    html[data-dcc-theme="light"] #dc-nick-pop .dcn-arr { border-left-color:#666; }
    html[data-dcc-theme="light"] #dc-nick-pop .dcn-sub { background:#fafafc; }
    html[data-dcc-theme="light"] #dc-nick-pop .dcn-item { color:#222; }
    html[data-dcc-theme="light"] #dc-nick-pop .dcn-item.on { color:#2a4bb5; }
    html[data-dcc-theme="light"] #dc-nick-pop .dcn-input { background:#fff; border-color:#c9c9d0; color:#17171b; }
    html[data-dcc-theme="light"] #dc-nick-pop .dcn-btns button { background:#fff; border-color:#c9c9d0; color:#17171b; }
    html[data-dcc-theme="light"] #dc-nick-pop .dcn-btns button.on { background:#3b4890; border-color:#3b4890; color:#fff; }
  `;
  const nickNode = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  function ensureNickPop() {
    if (nickPopEl) return nickPopEl;
    if (!document.getElementById('dc-nick-pop-style')) {
      const st = document.createElement('style'); st.id = 'dc-nick-pop-style'; st.textContent = NICK_CSS;
      (document.head || document.documentElement).appendChild(st);
    }
    nickPopEl = document.createElement('div');
    nickPopEl.id = 'dc-nick-pop';
    nickPopEl.innerHTML = '<div class="dcn-back"></div><div class="dcn-box" role="menu"></div>';
    document.body.appendChild(nickPopEl);
    nickPopEl.addEventListener('click', onNickPopClick);
    for (const ev of ['touchstart', 'touchmove', 'touchend', 'pointerdown']) nickPopEl.addEventListener(ev, e => e.stopPropagation(), { passive: true });   // 아래 페이지의 스와이프 등으로 번지지 않게
    return nickPopEl;
  }

  // ── 누른 곳에서 닉네임 정보 얻기 ──
  const nickGallogUid = url => {
    try {
      const segs = new URL(url, 'https://m.dcinside.com').pathname.split('/').filter(Boolean);
      const v = decodeURIComponent(segs[0] === 'gallog' ? (segs[1] || '') : (segs[0] || ''));
      return /^[A-Za-z0-9_-]{2,30}$/.test(v) && !isIpLike(v) ? v : '';
    } catch (_) { return ''; }
  };
  function nickInfoFromComment(c) {
    return { nick: cmtNick(c), uid: c.uid || '', ip: c.uid ? '' : (c.ip || ''), member: !!(c.uid || c.member), headHtml: c.writerHtml || '', imgs: [] };
  }
  function nickInfoFromEl(el) {
    const clone = el.cloneNode(true);
    clone.querySelectorAll('script,style,button,.blind,.date,.gall_date,.time').forEach(n => n.remove());
    const label = norm(clone.textContent).replace(/^작성자\s*[:·-]?\s*/, '');
    const holder = el.closest('[data-dc-gallog]') || el.querySelector('[data-dc-gallog]');
    const uidAttr = norm(el.getAttribute('data-uid') || el.closest('[data-uid]')?.getAttribute('data-uid') || el.querySelector('[data-uid]')?.getAttribute('data-uid') || '');
    let uid = /^[A-Za-z0-9_-]{2,30}$/.test(uidAttr) && !isIpLike(uidAttr) ? uidAttr : '';
    if (!uid && holder) uid = nickGallogUid(holder.getAttribute('data-dc-gallog') || '');
    const ipAttr = norm(el.getAttribute('data-ip') || el.querySelector('[data-ip]')?.getAttribute('data-ip') || '').replace(/^\(|\)$/g, '');
    const ipM = label.match(/[(（]\s*(\d{1,3}(?:\.\d{1,3}){1,3}|[0-9a-f:]{4,})\s*[)）]\s*$/i);
    const ip = uid ? '' : ((ipM && ipM[1]) || (ipAttr && isIpLike(ipAttr) ? ipAttr : ''));
    let nick = norm(el.getAttribute('data-nick') || '');
    if (!nick) nick = label.replace(/(?:\s*[(（][^)）]*[)）])+\s*$/, '');
    const member = !!uid || !!el.querySelector('.gonick,.sp-nick,img[src*="fix_nik"],img[src*="gonick"]');
    const imgs = [...clone.querySelectorAll('img')].map(im => im.getAttribute('src') || im.getAttribute('data-src') || '').filter(s => /^(?:https?:)?\/\//.test(s));
    return { nick, uid, ip, member, headHtml: '', imgs };
  }
  function nickPlainPostWriter() {
    const d = document.createElement('div'); d.innerHTML = activePost?.writer || '';
    return norm(d.textContent).replace(/(?:\s*[(（][^)）]*[)）])+\s*$/, '');
  }
  function nickHeaderWriterEl(t, box) {
    let el = t.closest(NICK_WRITER_SEL);
    if (el && box.contains(el)) {
      let p = el;
      while ((p = p.parentElement?.closest(NICK_WRITER_SEL)) && box.contains(p)) el = p;   // 가장 바깥 닉네임 요소
      return el;
    }
    const li = t.closest('li');
    if (li && box.contains(li) && li.closest('.ginfo2,.ginfo,[class*="ginfo"]')) {
      const w = nickPlainPostWriter();
      const tx = norm(li.textContent).replace(/(?:\s*[(（][^)）]*[)）])+\s*$/, '');
      if (w && tx && (tx === w || tx.startsWith(w))) return li;
    }
    return null;
  }
  function nickTargetFromEvent(t) {
    const aw = t.closest('.dc-preview-comment-author-wrap');
    if (aw) {
      const item = aw.closest('.dc-preview-comment,.dc-preview-reply');
      const c = item && cmtByEl.get(item);
      if (c) return { anchor: aw, info: nickInfoFromComment(c) };
    }
    const box = t.closest('#dc-preview-info');
    if (box) {
      const el = nickHeaderWriterEl(t, box);
      if (el) return { anchor: el, info: nickInfoFromEl(el) };
    }
    return null;
  }

  // ── 게시물·댓글 수 (갤로그 페이지에서 읽는다) ──
  function parseGallogCounts(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const pick = re => {
      for (const el of doc.querySelectorAll('a,li,span,em,strong,dt,dd,p,div,button,h3')) {
        const tx = norm(el.textContent);
        if (tx.length > 24) continue;
        const m = tx.match(re);
        if (m) return m[1];
      }
      return '';
    };
    let posts = pick(/^(?:게시글|게시물)\s*\(?\s*([\d,]+)\s*\)?$/), cmts = pick(/^댓글\s*\(?\s*([\d,]+)\s*\)?$/);
    if (!posts || !cmts) {
      const body = norm(doc.body?.textContent || '');
      if (!posts) posts = (body.match(/(?:게시글|게시물)\s*\(?\s*([\d,]+)/) || [])[1] || '';
      if (!cmts) cmts = (body.match(/댓글\s*\(?\s*([\d,]+)/) || [])[1] || '';
    }
    return posts || cmts ? { posts: posts || '-', cmts: cmts || '-' } : null;
  }
  function nickLoadCounts(uid) {
    if (!nickCounts.has(uid)) {
      const enc = encodeURIComponent(uid);
      const p = (async () => {
        for (const url of [`https://gallog.dcinside.com/${enc}`, `https://m.dcinside.com/gallog/${enc}`]) {
          try {
            const res = await runQueuedRequest({ method: 'GET', url, timeout: 12000, headers: { Accept: 'text/html,application/xhtml+xml' } }, REQUEST_GAP, false);
            const r = parseGallogCounts(String(res.responseText || ''));
            if (r) return r;
          } catch (_) {}
        }
        return null;
      })();
      nickCounts.set(uid, p);
      p.then(v => { if (v) nickCountVal.set(uid, v); else nickCounts.delete(uid); });   // 실패하면 다음에 다시 시도
    }
    return nickCounts.get(uid);
  }

  // ── 열기·닫기·자리잡기 ──
  function openNickPop(anchor, info) {
    if (!info || !anchor) return;
    cmtMemos = null;   // 다른 탭에서 바꾼 메모도 반영
    ensureNickPop();
    const r = anchor.getBoundingClientRect();
    const ctx = nickPopCtx = { info, open: '', counts: info.uid ? undefined : null, rect: { left: r.left, top: r.top, bottom: r.bottom }, dir: '' };
    nickPopRender();
    nickPopEl.classList.add('dcn-on');
    nickPlace();
    if (!pvLayers.includes('nickpop')) pvPush('nickpop');
    if (info.uid) nickLoadCounts(info.uid).then(v => { if (nickPopCtx !== ctx) return; ctx.counts = v; nickPopRender(); nickPlace(); });
  }
  function closeNickPop(fromPop) {
    if (fromPop !== true) pvRemoveLayer('nickpop');
    nickPopCtx = null;
    if (nickPopEl) nickPopEl.classList.remove('dcn-on');
  }
  function nickPlace() {
    const ctx = nickPopCtx;
    if (!ctx || !nickPopEl) return;
    const box = nickPopEl.querySelector('.dcn-box');
    const vw = nickPopEl.clientWidth || window.innerWidth, vh = nickPopEl.clientHeight || window.innerHeight;
    const w = box.offsetWidth, h = box.offsetHeight, r = ctx.rect, m = 8;
    if (!ctx.dir) ctx.dir = (r.bottom + 4 + h <= vh - m || r.top < vh - r.bottom) ? 'down' : 'up';   // 아래 자리가 모자라고 위가 더 넓을 때만 위로
    let top = ctx.dir === 'down' ? r.bottom + 4 : r.top - 4 - h;
    top = Math.max(m, Math.min(top, vh - h - m));
    const left = Math.max(m, Math.min(r.left, vw - w - m));
    box.style.left = left + 'px'; box.style.top = top + 'px';
  }

  // ── 그리기 ──
  function nickSub(key) {
    const ctx = nickPopCtx, i = ctx.info;
    const sub = nickNode('div', 'dcn-sub');
    const item = (label, data, cls) => {
      const b = nickNode('button', 'dcn-item' + (cls ? ' ' + cls : '')); b.type = 'button';
      for (const k in data) b.dataset[k] = data[k];
      b.appendChild(nickNode('span', '', label));
      sub.appendChild(b);
      return b;
    };
    const enc = encodeURIComponent(i.uid || '');
    if (key === 'gallog') {
      item('갤로그 홈', { dcn: 'open', url: `https://m.dcinside.com/gallog/${enc}` });
      item('작성한 글', { dcn: 'open', url: `https://gallog.dcinside.com/${enc}/posting` });
      item('작성한 댓글', { dcn: 'open', url: `https://gallog.dcinside.com/${enc}/comment` });
    } else if (key === 'posts') {
      const u = cmtPostsUrl({ nick: i.nick });
      const b = item(`이 갤러리에서 '${i.nick}' 검색`, { dcn: 'open', url: u || '' });
      if (!u) b.disabled = true;
      if (i.uid) item('갤로그의 작성글 (전체 갤러리)', { dcn: 'open', url: `https://gallog.dcinside.com/${enc}/posting` });
    } else if (key === 'memo') {
      const ukey = cmtUserKey(i), cur = cmtMemoMap()[ukey] || '';
      const wrap = nickNode('div', 'dcn-memo');
      const input = nickNode('input', 'dcn-input');
      input.type = 'text'; input.maxLength = 30; input.value = cur; input.placeholder = '이 이용자 옆에 보일 메모 (최대 30자)';
      input.setAttribute('enterkeyhint', 'done');
      input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); nickSaveMemo(input.value); } });
      const btns = nickNode('div', 'dcn-btns');
      const mk = (act, label, cls) => { const b = nickNode('button', cls || '', label); b.type = 'button'; b.dataset.dcn = act; return b; };
      if (cur) btns.append(mk('memo-del', '메모 삭제'));
      btns.append(mk('memo-save', '저장', 'on'));
      wrap.append(input, btns);
      sub.appendChild(wrap);
    } else {
      const t = key === 'bnick' ? 'nick' : key === 'bid' ? 'uid' : 'ip';
      const v = t === 'nick' ? i.nick : t === 'uid' ? i.uid : i.ip;
      const val = nickNode('div', 'dcn-val', v || '확인 못 함');
      sub.appendChild(val);
      for (const scope of ['gall', 'all']) {
        const on = !!v && cmtFindBlock(t, v, scope) >= 0;
        const b = item(scope === 'gall' ? (on ? '현재 갤 차단 해제' : '현재 갤 차단') : (on ? '전체 갤 차단 해제' : '전체 갤 차단'),
          { dcn: 'block', t, v: v || '', scope }, on ? 'on' : '');
        if (!v || (scope === 'gall' && !cmtGallId())) b.disabled = true;
      }
    }
    return sub;
  }
  function nickPopRender() {
    const ctx = nickPopCtx;
    if (!ctx || !nickPopEl) return;
    const box = nickPopEl.querySelector('.dcn-box');
    const keep = box.scrollTop;
    const i = ctx.info;
    const frag = document.createDocumentFragment();

    const head = nickNode('div', 'dcn-head');
    if (i.headHtml) {
      head.innerHTML = i.headHtml;
      if (i.uid) head.querySelectorAll('.dc-preview-ip-tag').forEach(n => n.remove());   // 고정닉은 식별코드를 따로 보여 준다
    }
    if (!head.textContent.trim() && !head.querySelector('img')) {
      head.textContent = (i.nick || '이용자') + (i.ip ? `(${i.ip})` : '');
      for (const src of (i.imgs || []).slice(0, 3)) { const im = document.createElement('img'); im.src = src; head.appendChild(im); }
    }
    const memo = cmtMemoMap()[cmtUserKey(i)] || '';
    if (memo) head.appendChild(nickNode('span', 'dcn-memo-tag', memo));
    frag.appendChild(head);

    if (i.uid && ctx.counts !== null) {
      const cnt = nickNode('div', 'dcn-cnt');
      const row = (label, v) => { const r = nickNode('div'); r.append(nickNode('span', '', label), nickNode('b', '', v)); return r; };
      cnt.append(row('게시물', ctx.counts ? ctx.counts.posts : '…'), row('댓글', ctx.counts ? ctx.counts.cmts : '…'));
      frag.appendChild(cnt);
    }

    const addRow = (key, label) => {
      const open = ctx.open === key;
      const b = nickNode('button', 'dcn-row' + (open ? ' dcn-open' : '')); b.type = 'button';
      b.dataset.dcn = 'sec'; b.dataset.k = key;
      b.append(nickNode('span', 'dcn-lbl', label), nickNode('i', 'dcn-arr'));
      frag.appendChild(b);
      if (open) frag.appendChild(nickSub(key));
    };
    if (i.uid) addRow('gallog', '갤로그');
    addRow('posts', '작성글 검색');
    if (cmtUserKey(i)) addRow('memo', '이용자 메모');
    if (i.nick) addRow('bnick', '차단(닉네임)');
    if (i.uid || i.member) addRow('bid', '차단(식별 코드)');
    else if (i.ip) addRow('bip', '차단(IP)');

    box.replaceChildren(frag);
    box.scrollTop = keep;
  }
  function nickSaveMemo(raw) {
    const ctx = nickPopCtx; if (!ctx) return;
    const ukey = cmtUserKey(ctx.info); if (!ukey) return;
    const v = norm(raw).slice(0, 30), m = cmtMemoMap();
    if (v) m[ukey] = v; else delete m[ukey];
    cmtSaveMemos(); cmtRefreshAll(false);
    ctx.open = '';
    nickPopRender(); nickPlace();
  }
  function onNickPopClick(e) {
    e.stopPropagation();
    const ctx = nickPopCtx;
    if (!ctx) return;
    const t = e.target;
    if (t.classList.contains('dcn-back')) { e.preventDefault(); return closeNickPop(); }
    const b = t.closest('[data-dcn]');
    if (!b || b.disabled) return;
    e.preventDefault();
    const act = b.dataset.dcn;
    if (act === 'sec') {
      ctx.open = ctx.open === b.dataset.k ? '' : b.dataset.k;
      nickPopRender(); nickPlace();
      if (ctx.open === 'memo') nickPopEl.querySelector('.dcn-input')?.focus();
      return;
    }
    if (act === 'open') { if (b.dataset.url) window.open(b.dataset.url, '_blank', 'noopener'); return closeNickPop(); }
    if (act === 'block') return cmtToggleBlock(b.dataset.t, b.dataset.v, b.dataset.scope);
    if (act === 'memo-save') return nickSaveMemo(nickPopEl.querySelector('.dcn-input')?.value || '');
    if (act === 'memo-del') return nickSaveMemo('');
  }

  function renderSingleComment(comment, depth = 0, rootId = '') {
    const item = document.createElement('div');
    item.className = depth > 0 ? 'dc-preview-reply' : 'dc-preview-comment';
    item.dataset.commentId = comment.id || '';

    const writer = document.createElement('div');
    writer.className = 'dc-preview-comment-writer';
    const authorSpan = document.createElement('span');
    authorSpan.className = 'dc-preview-comment-author-wrap';
    authorSpan.innerHTML = comment.writerHtml || comment.writerLabel;
    if (comment.uid) authorSpan.dataset.dcGallog = 'https://gallog.dcinside.com/' + encodeURIComponent(comment.uid);
    writer.appendChild(authorSpan);

    if (comment.date) {
      const dateSpan = document.createElement('span');
      dateSpan.textContent = `· ${comment.date}`;
      writer.appendChild(dateSpan);
    }
    if (comment.id) {
      // '답글' 버튼 대신 댓글 카드 자체가 답글 대상: 카드를 누르면 setReplyTarget (클릭 핸들러 참고)
      item.dataset.replyId = comment.id; item.dataset.replyWriter = comment.writerLabel || '댓글';
      if (depth > 0 && rootId) item.dataset.replyRoot = rootId;   // 답글에 다는 답글: 원댓글 번호
      // 수정 버튼: 원문처럼 내 댓글이고 수정 가능 시간이 남았을 때만
      if (comment.canModify && (!comment.modifyUntil || Date.now() < comment.modifyUntil)) {
        const editBtn = document.createElement('button');
        editBtn.type = 'button'; editBtn.className = 'dc-preview-comment-edit';
        editBtn.dataset.editId = comment.id;
        editBtn.setAttribute('aria-label', '댓글 수정'); editBtn.title = '댓글 수정'; editBtn.textContent = '✎';
        writer.appendChild(editBtn);
      }
      // 삭제 버튼: 남의 고닉 댓글에는 원문처럼 붙이지 않는다 (고닉은 비밀번호로 지우지 않는다)
      if (comment.canDelete !== false) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button'; delBtn.className = 'dc-preview-comment-delete';
        delBtn.dataset.deleteId = comment.id; delBtn.dataset.deleteGuest = comment.isGuest ? '1' : '0';
        delBtn.setAttribute('aria-label', '댓글 삭제'); delBtn.title = '댓글 삭제'; delBtn.textContent = '×';
        writer.appendChild(delBtn);
      }
    }

    // 점 세개(…) 메뉴 버튼: 디시 앱처럼 댓글 오른쪽 끝. 수정·삭제는 이 메뉴 안에서 한다 (위의 ✎·× 버튼은 화면에서 감추고 메뉴가 대신 누른다)
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button'; moreBtn.className = 'dc-preview-comment-more';
    moreBtn.setAttribute('aria-label', '댓글 메뉴'); moreBtn.title = '댓글 메뉴';
    writer.appendChild(moreBtn);
    cmtByEl.set(item, comment);

    const content = document.createElement('div');
    content.className = 'dc-preview-comment-text';
    content.innerHTML = comment.contentHtml || '';
    item.append(writer, content);
    cmtDecorate(item);   // 이용자 메모 표시 · 차단한 이용자는 접기

    if (comment.replies?.length) {
      const replyRoot = document.createElement('div');
      replyRoot.className = 'dc-preview-replies';
      for (const r of comment.replies) replyRoot.appendChild(renderSingleComment(r, depth + 1, rootId || comment.id));
      item.appendChild(replyRoot);
    }
    return item;
  }

  function countComments(comments) {
    let total = 0, replies = 0;
    const walk = (list, depth) => {
      for (const c of list) { total++; if (depth > 0) replies++; if (c.replies?.length) walk(c.replies, depth + 1); }
    };
    walk(comments, 0);
    return { total, replies };
  }

  // 원문(m.dcinside.com) 댓글 페이지 표시와 같은 구조: 가운데 `‹ 1/2 ›`, 오른쪽 "N페이지" 선택 상자
  function renderCommentPager(currentPage, totalPages, isLoading) {
    const pager = overlay?.querySelector('#dc-preview-comment-pager');
    if (!pager) return;
    pager.replaceChildren();
    const cur = Math.max(1, Number(currentPage) || 1);
    const total = Math.max(cur, Number(totalPages) || 1);
    if (total <= 1 && cur <= 1) return;

    const ctr = document.createElement('div'); ctr.className = 'dc-pg-ctr';
    const mkArrow = (cls, page, disabled, label) => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = `dc-pg-arrow ${cls}`; btn.setAttribute('aria-label', label);
      btn.disabled = disabled || isLoading;
      btn.dataset.commentPage = String(page);
      return btn;
    };
    const num = document.createElement('span'); num.className = 'dc-pg-num';
    const strong = document.createElement('strong'); strong.textContent = String(cur);
    num.append(strong, `/${total}`);
    ctr.append(mkArrow('dc-pg-prev', Math.max(1, cur - 1), cur <= 1, '이전 페이지'), num, mkArrow('dc-pg-next', Math.min(total, cur + 1), cur >= total, '다음 페이지'));

    const rt = document.createElement('div'); rt.className = 'dc-pg-rt';
    const box = document.createElement('div'); box.className = 'dc-pg-selbox';
    const label = document.createElement('span'); label.className = 'dc-pg-sellabel'; label.textContent = `${cur}페이지`;
    const sel = document.createElement('select'); sel.id = 'dc-preview-comment-page-select'; sel.className = 'dc-pg-sel';
    sel.setAttribute('aria-label', '댓글 페이지 선택'); sel.disabled = isLoading;
    for (let p = 1; p <= total; p++) {
      const o = document.createElement('option'); o.value = String(p); o.textContent = `${p}\u200E 페이지`; if (p === cur) o.selected = true;
      sel.appendChild(o);
    }
    box.append(label, sel); rt.appendChild(box);
    pager.append(ctr, rt);
  }

  function updateComments(state = {}) {
    if (!overlay) return;
    displayedCommentState = state;
    const heading = overlay.querySelector('#dc-preview-comment-heading');
    const list = overlay.querySelector('#dc-preview-comment-list');
    const notice = overlay.querySelector('#dc-preview-comment-notice');
    if (!heading || !list || !notice) return;

    const comments = Array.isArray(state.comments) ? state.comments : [];
    const { total, replies } = countComments(comments);
    const curPage = Math.max(1, Number(state.currentPage || selectedCommentPage || 1));
    const totalPages = Math.max(curPage, Number(state.totalPages || 1));

    heading.textContent = `댓글 (${total})`;
    if (replies > 0) { const small = document.createElement('small'); small.textContent = `대댓글 ${replies}`; heading.appendChild(small); }

    // 목록을 비우면 문서 높이가 순식간에 줄어 스크롤이 맨 위로 밀려난다.
    // 비우기 전 스크롤 위치와 목록 높이를 기억해 두고, 새 목록이 다 그려질 때까지 높이를 고정해 제자리를 유지한다.
    const panelEl = overlay.querySelector('#dc-preview-panel');
    const keepTop = panelEl ? panelEl.scrollTop : 0;
    parkWriter();   // 목록을 비우기 전에 댓글 밑에 붙어 있던 입력창을 대피시킨다
    list.style.minHeight = keepTop > 0 ? list.offsetHeight + 'px' : '';
    const token = ++commentRenderToken;
    const unlockList = () => {
      if (token !== commentRenderToken || !list.isConnected) return;
      if (state.loading) return;   // 로딩 중이면 다음 갱신까지 유지 (그 갱신이 다시 잡아 둔다)
      list.style.minHeight = '';
    };
    list.replaceChildren();
    if (!comments.length) {
      const empty = document.createElement('div'); empty.className = 'dc-preview-comment-text';
      empty.textContent = state.message || (state.loading ? `${curPage}페이지 댓글을 불러오는 중...` : '댓글이 없거나 표시할 댓글을 찾지 못했습니다.');
      list.appendChild(empty);
    } else {
      // 댓글이 많으면 한 번에 만들지 않고 앞부분만 먼저 그린 뒤 프레임마다 나눠 붙인다 (열 때 끊김 방지)
      const FIRST = 5, STEP = 24;   // 첫 5개만 먼저 그리고 나머지는 프레임마다 나눠 붙인다
      const frag = document.createDocumentFragment();
      for (const c of comments.slice(0, FIRST)) frag.appendChild(renderSingleComment(c));
      const firstNodes = Array.from(frag.children);
      list.classList.toggle('dc-many', comments.length > 25);   // 댓글이 많을 때만 화면 밖 댓글의 레이아웃·그리기를 건너뛴다
      list.appendChild(frag);
      requestAnimationFrame(() => { fitCommentTxtCons(firstNodes); if (comments.length <= FIRST) unlockList(); });
      let i = FIRST;
      const pump = () => {
        if (token !== commentRenderToken || !list.isConnected) return;
        if (i >= comments.length) { placeWriter(); unlockList(); return; }
        const f = document.createDocumentFragment();
        for (const c of comments.slice(i, i + STEP)) f.appendChild(renderSingleComment(c));
        i += STEP;
        const nodes = Array.from(f.children);
        list.appendChild(f);
        requestAnimationFrame(() => fitCommentTxtCons(nodes));
        requestAnimationFrame(pump);
      };
      if (comments.length > FIRST) requestAnimationFrame(pump);
    }
    placeWriter();  // 답글 대상 댓글이 아직 있으면 그 밑에 다시 붙인다
    if (panelEl && keepTop > 0 && Math.abs(panelEl.scrollTop - keepTop) > 1) panelEl.scrollTop = keepTop;   // 혹시 밀렸다면 즉시 되돌린다
    if (!comments.length) unlockList();

    renderCommentPager(curPage, totalPages, !!state.loading);
    const notes = [];
    if (state.loading && comments.length) notes.push(`${curPage}페이지 댓글을 불러오는 중...`);
    else if (state.error && comments.length) notes.push(`댓글을 불러오지 못했습니다. (${state.error})`);
    notice.textContent = notes.join(' ');
  }

  function createOverlay() {
    if (overlay) return overlay;
    ensureStyles();
    bindViewportEvents();

    overlay = document.createElement('div');
    overlay.id = 'dc-preview-overlay';
    overlay.innerHTML = `
      <div id="dc-preview-panel">
        <div id="dc-preview-header"><div id="dc-preview-gallery"></div></div>
        <div id="dc-preview-status">게시글을 불러오는 중...</div>
        <div id="dc-preview-result" style="display:none">
          <div id="dc-preview-title"></div>
          <div id="dc-preview-info"></div>
          <div id="dc-preview-content"></div>
          <div id="dc-preview-rec-area">
            <div id="dc-preview-rec-main">
              <button type="button" id="dc-preview-recommend" aria-label="개념 추천" title="추천"><span class="dc-rec-label">개념</span><span class="dc-rec-count"></span><span id="dc-preview-rec-member" title="고정닉 추천"><span class="dc-gonick" aria-hidden="true"></span><b></b></span></button>
              <button type="button" id="dc-preview-nonrecommend" aria-label="비추천" title="비추천"><span class="dc-rec-label">비추</span><span class="dc-rec-count"></span></button>
            </div>
            <div id="dc-preview-rec-tools">
              <button type="button" data-tool="hotrec" aria-label="실베추"><span class="dc-sp" aria-hidden="true"></span><span>실베추</span></button>
              <button type="button" data-tool="repost" aria-label="펌"><span class="dc-sp" aria-hidden="true"></span><span>펌</span></button>
              <button type="button" data-tool="share" aria-label="공유"><span class="dc-sp" aria-hidden="true"></span><span>공유</span></button>
              <button type="button" data-tool="scrap" aria-label="스크랩"><span class="dc-sp" aria-hidden="true"></span><span>스크랩</span></button>
              <button type="button" data-tool="report" aria-label="신고"><span class="dc-sp" aria-hidden="true"></span><span>신고</span></button>
            </div>
            <div id="dc-preview-rec-status" role="status" aria-live="polite"></div>
          </div>
          <div id="dc-preview-comments">
            <h3 id="dc-preview-comment-heading"></h3>
            <div id="dc-preview-comment-list"></div>
            <div id="dc-preview-comment-notice"></div>
            <div id="dc-preview-comment-pager"></div>
            <div id="dc-preview-writer">
              <div id="dc-preview-reply-target">
                <span id="dc-preview-reply-target-text"></span>
                <button type="button" id="dc-preview-cancel-reply">취소</button>
              </div>
              <div id="dc-preview-nick-row">
                <div id="dc-preview-member-nick" title="로그인 계정으로 작성됩니다"><img src="https://nstatic.dcinside.com/dc/w/images/fix_nik.gif" alt="고정닉"><span id="dc-preview-member-nick-txt"></span></div>
                <div id="dc-preview-guest-fields">
                  <input id="dc-preview-guest-nick" type="text" maxlength="20" autocomplete="off" placeholder="닉네임">
                  <input id="dc-preview-guest-pw" type="password" maxlength="20" autocomplete="new-password" placeholder="비밀번호">
                </div>
              </div>
              <textarea id="dc-preview-comment-input" maxlength="2000" placeholder="댓글을 입력하세요."></textarea>
              <div id="dc-preview-con-bar">
                <button type="button" id="dc-preview-con-toggle" aria-label="디시콘" title="디시콘"><span class="dc-sp" aria-hidden="true"></span></button>
                <button type="button" id="dc-preview-txt-toggle" aria-label="글자콘" title="글자콘"><span class="dc-sp" aria-hidden="true"></span></button>
                <div id="dc-preview-con-chip"><img alt=""><img alt="" class="dc-hide"><span id="dc-preview-con-chip-txt"></span><button type="button" id="dc-preview-con-clear" aria-label="디시콘 선택 취소">✕</button></div>
                <button type="button" id="dc-preview-mode" data-mode="guest" aria-label="고닉/유동 전환"><span class="dc-ip">유동</span></button>
                <button type="button" id="dc-preview-submit">등록</button>
              </div>
              <div id="dc-preview-con-panel">
                <style id="dc-con-v3-css">
                /* 원문(m.dcinside.com) 디시콘 창 CSS 수치를 그대로 옮김: .dccon-top-menu-wrap / .dccon-top-slide-wrap / .dccon-img-lst */
                #dc-preview-overlay #dc-preview-con-panel { padding:0; margin:8px 0 0; border:0; border-radius:0; background:#111; overflow:hidden; font-family:Helvetica,"Apple SD Gothic Neo","Malgun Gothic",sans-serif; }
                #dc-preview-con-panel .dc3-top { display:flex; align-items:center; flex-wrap:nowrap; padding:8px; letter-spacing:-1px; border-bottom:1px solid #333; position:relative; box-sizing:border-box; }
                #dc-preview-con-panel .dc3-top > * { flex-shrink:0; }
                #dc-preview-con-panel .dc3-top button, #dc-preview-con-panel .dc3-top a { all:unset; box-sizing:border-box; cursor:pointer; -webkit-tap-highlight-color:transparent; }
                #dc-preview-con-panel .dc3-chkbox { margin-right:4px; font-size:0; }
                #dc-preview-con-panel #dc-preview-con-dbl { position:relative; display:inline-block; padding:0 18px 0 0; font-size:13px; line-height:18px; color:#eee; letter-spacing:-1px; font-family:Helvetica,sans-serif; }
                #dc-preview-con-panel #dc-preview-con-dbl::before { position:absolute; top:1px; right:0; content:""; width:14px; height:14px; background:#82848c; border-radius:50%; }
                #dc-preview-con-panel #dc-preview-con-dbl::after { position:absolute; top:4.5px; right:2px; content:""; width:10px; height:8px; background:url(https://nstatic.dcinside.com/dc/m/img/checkbox_rtg.png) no-repeat; background-size:10px 8px; }
                #dc-preview-con-panel #dc-preview-con-dbl.on::before { background:#3b4890; }
                #dc-preview-con-panel #dc-preview-con-fav { display:inline-flex; align-items:center; margin-right:4px; font-family:Helvetica,sans-serif; font-size:0; }
                #dc-preview-con-panel .dc3-tlabel { font-size:13px; padding-right:2px; color:#eee; letter-spacing:-1px; }
                #dc-preview-con-panel .dc3-tbtn { position:relative; display:block; width:38px; height:20px; background:#555; border-radius:20px; }
                #dc-preview-con-panel .dc3-tbtn::after { content:""; position:absolute; top:2px; left:2px; width:16px; height:16px; background:#ddd; border-radius:100px; transition:.15s ease-out; }
                #dc-preview-con-panel #dc-preview-con-fav.on .dc3-tbtn { background:#3b4890; }
                #dc-preview-con-panel #dc-preview-con-fav.on .dc3-tbtn::after { transform:translateX(18px); }
                #dc-preview-con-panel .dc3-rt { display:inline-flex; align-items:center; margin-left:auto; }
                #dc-preview-con-panel #dc-preview-con-big { text-decoration:underline; color:#999; font-size:12px; margin-right:8px; font-family:Helvetica,sans-serif; line-height:1; }
                #dc-preview-con-panel #dc-preview-con-big.on { color:#aab4ff; }
                #dc-preview-con-panel .dc3-sp { display:block; width:22px; height:22px; background:url(https://nstatic.dcinside.com/dc/m/img/dark/sp/sp_image_dark.png?0622) no-repeat; background-size:140px auto; font-size:0; }
                #dc-preview-con-panel #dc-preview-con-home { margin-right:6px; background-position:-29px -405px; }
                #dc-preview-con-panel #dc-preview-con-home.on { background-position:-29px -429px; }
                #dc-preview-con-panel #dc-preview-con-shop { background-position:-51.5px -405px; }
                #dc-preview-con-panel .dc3-slidewrap { position:relative; padding:0 36px; box-sizing:border-box; border-bottom:1px solid #333; overflow:hidden; background:#252525; height:36px; }
                #dc-preview-con-panel .dc3-arrow { z-index:1; position:absolute; top:0; display:block; width:35px; height:35px; background:#252525; font-size:0; line-height:0; padding:0; border:0; cursor:pointer; }
                #dc-preview-con-panel .dc3-arrow.prev { left:0; border-right:1px solid #333; }
                #dc-preview-con-panel .dc3-arrow.next { right:0; border-left:1px solid #333; }
                #dc-preview-con-panel .dc3-arrow::after { content:""; display:block; position:absolute; left:50%; top:50%; width:13px; height:22px; transform:scale(1.2) translate(-40%,-40%); background:url(https://nstatic.dcinside.com/dc/m/img/dark/sp/sp_write_form_icon_dark.png?0615-2) no-repeat; background-size:150px auto; }
                #dc-preview-con-panel .dc3-arrow.prev::after { background-position:-59px -30px; }
                #dc-preview-con-panel .dc3-arrow.next::after { background-position:-74.5px -30px; }
                #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-tabs { display:flex; gap:0; padding:0; margin:0; overflow-x:auto; overscroll-behavior-x:contain; scrollbar-width:none; -webkit-overflow-scrolling:touch; box-sizing:border-box; height:36px; }
                #dc-preview-con-panel #dc-preview-con-tabs::-webkit-scrollbar { display:none; }
                #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-tabs button { all:unset; flex:none; position:relative; box-sizing:border-box; width:35px; height:35px; max-width:none; padding:0; border:0; border-right:1px solid #333; border-radius:0; display:inline-flex; align-items:center; justify-content:center; overflow:hidden; cursor:pointer; background:transparent; }
                #dc-preview-con-panel #dc-preview-con-tabs button img { width:100%; height:100%; object-fit:cover; display:block; pointer-events:none; }
                #dc-preview-con-panel #dc-preview-con-tabs button.dc3-recent img { opacity:.7; object-fit:contain; }
                #dc-preview-con-panel #dc-preview-con-tabs button.on::after { content:""; position:absolute; left:0; top:0; width:100%; height:100%; box-sizing:border-box; border:2px solid #3b4890; pointer-events:none; }
                #dc-preview-con-panel #dc-preview-con-rank { display:none; background:#111; }
                #dc-preview-con-panel .dc3-ranktabs { display:flex; background:#1b1b1b; border-bottom:1px solid #333; margin:0; padding:0; }
                #dc-preview-overlay #dc-preview-con-panel .dc3-ranktabs button { all:unset; flex:1; box-sizing:border-box; text-align:center; padding:11px 0 10px; font-size:14px; color:#aaa; letter-spacing:-1px; cursor:pointer; }
                #dc-preview-overlay #dc-preview-con-panel .dc3-ranktabs button.on { color:#8d98e8; font-weight:bold; }
                #dc-preview-con-panel #dc-preview-con-rank-list { overflow-x:auto; overflow-y:hidden; overscroll-behavior:contain; -webkit-overflow-scrolling:touch; touch-action:pan-x; scrollbar-width:none; padding:12px; box-sizing:border-box; }
                #dc-preview-con-panel #dc-preview-con-rank-list::-webkit-scrollbar { display:none; }
                #dc-preview-con-panel .dc3-rank-row { display:grid; grid-auto-flow:column; grid-template-rows:repeat(2,auto); grid-auto-columns:100px; gap:14px 12px; width:max-content; padding-bottom:2px; }
                #dc-preview-con-panel .dc3-rank-row::-webkit-scrollbar { display:none; }
                #dc-preview-con-panel .dc3-rank-item { display:block; width:100px; min-width:0; text-align:center; text-decoration:none; color:#eee; font-size:0; line-height:0; }
                #dc-preview-con-panel .dc3-rank-img { position:relative; display:block; width:100px; height:100px; margin:0; padding:0; }
                #dc-preview-con-panel .dc3-rank-img img { width:100px; height:100px; display:block; object-fit:cover; }
                #dc-preview-con-panel .dc3-rank-img::after { content:""; position:absolute; left:0; top:0; width:100px; height:100px; box-sizing:border-box; border:1px solid #444; }
                #dc-preview-overlay #dc-preview-con-panel .dc3-rank-no { position:absolute; top:0; left:0; right:auto; bottom:auto; margin:0; z-index:2; display:flex; align-items:center; justify-content:center; width:24px; height:24px; padding:0; box-sizing:border-box; font-size:12px; font-weight:bold; color:#d31900; background:#fff; border:1px solid #d31900; line-height:1; }
                #dc-preview-con-panel .dc3-rank-tt { display:block; margin-top:8px; font-size:14px; line-height:1.5; font-weight:bold; color:#eee; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
                #dc-preview-con-panel .dc3-rank-sub { display:block; font-size:14px; line-height:1.5; color:#ccc; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
                #dc-preview-con-panel #dc-preview-con-btm { display:flex; justify-content:center; padding:10px 0 12px; background:#111; border-top:1px solid #2a2a2a; }
                #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-close { all:unset; box-sizing:border-box; width:26px; height:26px; border-radius:50%; border:1px solid #444; background:#222; display:flex; align-items:center; justify-content:center; cursor:pointer; }
                #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-close:active { background:#2c2c2c; }
                #dc-preview-con-panel #dc-preview-con-close svg { width:12px; height:12px; fill:none; stroke:#999; stroke-width:1.7; stroke-linecap:round; }
                #dc-preview-con-panel #dc-preview-con-rank-msg { padding:28px 8px; font-size:13px; line-height:1.6; color:#bbb; text-align:center; }
                #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-grid { display:block; font-size:0; line-height:0; max-height:311px; overflow-y:auto; overscroll-behavior:contain; -webkit-overflow-scrolling:touch; padding:0; gap:0; background:#111; }
                #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-grid .dc-preview-con-item { all:unset; position:relative; display:inline-block; width:25%; aspect-ratio:1/1; box-sizing:border-box; padding:10px; vertical-align:top; text-align:center; font-size:0; line-height:0; overflow:hidden; cursor:pointer; -webkit-tap-highlight-color:transparent; contain:none; }
                #dc-preview-con-panel #dc-preview-con-grid .dc-preview-con-item img { position:relative; display:block !important; width:100% !important; height:100% !important; max-width:none !important; object-fit:contain; box-sizing:border-box; border:1px solid #3a3a3a; }
                #dc-preview-con-panel #dc-preview-con-grid .dc-preview-con-item:active img { border:2px solid #3b4890; }
                #dc-preview-con-panel #dc-preview-con-grid .dc-star { position:absolute; display:inline-block; width:23%; height:23%; max-width:45px; max-height:45px; right:11px; bottom:20px; z-index:1; background:url(https://nstatic.dcinside.com/dc/m/img/dark/icon_bookmark_dark.png) no-repeat left top / contain; filter:drop-shadow(0 -1px 1px rgba(0,0,0,.2)); opacity:.65; }
                #dc-preview-con-panel #dc-preview-con-grid .dc-star.on { background-image:url(https://nstatic.dcinside.com/dc/m/img/dark/icon_bookmark_on_dark.png); }
                #dc-preview-con-panel #dc-preview-con-msg { padding:60px 12px; text-align:center; font-size:14px; letter-spacing:-1px; color:#aaa; }
                /* 디시콘 설정(톱니바퀴) */
                #dc-preview-con-panel #dc-preview-con-set { display:none; background:#111; }
                #dc-preview-overlay #dc-preview-con-panel .dc3-settabs { display:flex; background:#1b1b1b; border-bottom:1px solid #333; margin:0; padding:0; }
                #dc-preview-overlay #dc-preview-con-panel .dc3-settabs button { all:unset; flex:1; box-sizing:border-box; text-align:center; padding:11px 0 10px; font-size:14px; color:#aaa; letter-spacing:-1px; cursor:pointer; }
                #dc-preview-overlay #dc-preview-con-panel .dc3-settabs button.on { color:#8d98e8; font-weight:bold; }
                #dc-preview-con-panel #dc-preview-con-set-info { padding:10px 12px 8px; font-size:12px; line-height:1.5; color:#999; letter-spacing:-.5px; }
                #dc-preview-con-panel #dc-preview-con-set-list { max-height:260px; overflow-y:auto; overscroll-behavior:contain; -webkit-overflow-scrolling:touch; background:#111; }
                #dc-preview-overlay #dc-preview-con-panel .dc3-setrow { all:unset; display:flex; align-items:center; gap:10px; width:100%; box-sizing:border-box; padding:8px 12px; border-top:1px solid #222; cursor:pointer; -webkit-tap-highlight-color:transparent; }
                #dc-preview-con-panel .dc3-setrow img { flex:none; width:40px; height:40px; object-fit:cover; border:1px solid #3a3a3a; background:#1b1b1b; }
                #dc-preview-con-panel .dc3-settit { flex:1; min-width:0; font-size:14px; color:#eee; letter-spacing:-1px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
                #dc-preview-con-panel .dc3-setchk { position:relative; flex:none; width:18px; height:18px; }
                #dc-preview-con-panel .dc3-setchk::before { content:""; position:absolute; left:0; top:0; width:18px; height:18px; background:#82848c; border-radius:50%; }
                #dc-preview-con-panel .dc3-setchk::after { content:""; position:absolute; left:4px; top:5px; width:10px; height:8px; background:url(https://nstatic.dcinside.com/dc/m/img/checkbox_rtg.png) no-repeat; background-size:10px 8px; }
                #dc-preview-con-panel .dc3-setrow.on .dc3-setchk::before { background:#3b4890; }
                #dc-preview-con-panel .dc3-setempty { padding:36px 12px; text-align:center; font-size:14px; letter-spacing:-1px; color:#aaa; }
                #dc-preview-con-panel #dc-preview-con-set-btm { display:flex; justify-content:center; padding:10px 12px; border-top:1px solid #2a2a2a; }
                #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-set-save { all:unset; box-sizing:border-box; min-width:150px; padding:9px 16px; text-align:center; background:#3b4890; color:#fff; font-size:14px; font-weight:bold; letter-spacing:-1px; cursor:pointer; }
                #dc-preview-overlay #dc-preview-con-panel #dc-preview-con-set-save:disabled { opacity:.4; cursor:default; }
                #dc-preview-con-panel #dc-preview-con-set-msg { display:none; padding:12px; font-size:13px; line-height:1.6; text-align:center; letter-spacing:-.5px; color:#aaa; }
                #dc-preview-con-panel #dc-preview-con-set-msg pre { margin:10px 0 0; padding:8px; text-align:left; font:11px/1.45 ui-monospace,Menlo,Consolas,monospace; white-space:pre-wrap; word-break:break-all; max-height:140px; overflow:auto; background:rgba(0,0,0,.4); color:#ffd9d9; border-radius:6px; user-select:text; -webkit-user-select:text; }
              </style>
                <div id="dc-preview-con-head" class="dc3-top">
                  <div class="dc3-chkbox"><button type="button" id="dc-preview-con-dbl" aria-label="더블콘">더블콘</button></div>
                  <button type="button" id="dc-preview-con-fav" aria-label="즐겨찾기만 보기"><span class="dc3-tlabel">즐겨찾기</span><span class="dc3-tbtn"></span></button>
                  <div class="dc3-rt">
                    <button type="button" id="dc-preview-con-big" aria-label="대왕콘">대왕콘</button>
                    <button type="button" id="dc-preview-con-home" class="dc3-sp" aria-label="디시콘 인기 목록"></button>
                    <a id="dc-preview-con-shop" class="dc3-sp" href="https://m.dcinside.com/dcconShop/dcconList" target="_blank" rel="noopener noreferrer" aria-label="디시콘 설정" title="디시콘 설정"></a>
                  </div>
                </div>
                <div id="dc-preview-con-tabsrow" class="dc3-slidewrap">
                  <button type="button" class="dc3-arrow prev" id="dc-preview-con-prev" aria-label="이전"></button>
                  <div id="dc-preview-con-tabs"></div>
                  <button type="button" class="dc3-arrow next" id="dc-preview-con-next" aria-label="다음"></button>
                </div>
                <div id="dc-preview-con-rank">
                  <div class="dc3-ranktabs"><button type="button" data-con-rank="day">일간 인기</button><button type="button" data-con-rank="week">주간 인기</button><button type="button" data-con-rank="month">월간 인기</button></div>
                  <div id="dc-preview-con-rank-list"></div>
                </div>
                <div id="dc-preview-con-set">
                  <div id="dc-preview-con-set-body">
                    <div class="dc3-settabs"><button type="button" data-con-settab="use">사용중 디시콘</button><button type="button" data-con-settab="unuse">사용안함 디시콘</button></div>
                    <div id="dc-preview-con-set-info"></div>
                    <div id="dc-preview-con-set-list"></div>
                    <div id="dc-preview-con-set-btm"><button type="button" id="dc-preview-con-set-save" disabled>변경</button></div>
                  </div>
                  <div id="dc-preview-con-set-msg"></div>
                </div>
                <div id="dc-preview-con-grid"></div>
                <div id="dc-preview-con-msg"></div>
                <div id="dc-preview-con-btm"><button type="button" id="dc-preview-con-close" aria-label="디시콘 닫기" title="닫기"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
              </div>
              <div id="dc-preview-txt-panel">
                <textarea id="dc-preview-txt-input" rows="1" maxlength="20" placeholder="글자콘 내용 입력 (최대 20자)"></textarea>
                <div id="dc-preview-txt-colors">
                  <div class="dc-txt-col">
                    <div style="margin-bottom:2px">배경</div><div class="dc-txt-pal" id="dc-preview-txt-bgs"></div>
                  </div>
                  <div class="dc-txt-col">
                    <div style="margin-bottom:2px">글자</div><div class="dc-txt-pal" id="dc-preview-txt-fgs"></div>
                  </div>
                  <div id="dc-preview-txt-side">
                    <div id="dc-preview-txt-preview"><div class="written_dccon txtdccon cbg_3b4890" id="dc-txt-box"><p class="ctxt_ffffff" id="dc-txt-p"></p></div></div>
                    <button type="button" id="dc-preview-txt-apply">입력</button>
                  </div>
                  <input type="hidden" id="dc-preview-txt-bg" value="#000000"><input type="hidden" id="dc-preview-txt-fg" value="#ffffff">
                </div>
                <div id="dc-preview-txt-palmsg" style="margin-top:2px;font-size:11px"></div>
              </div>
              <div id="dc-preview-turnstile" style="display:none;margin-top:10px"></div>
              <div id="dc-preview-writer-actions">
                <span id="dc-preview-write-status">${modeHint()}</span>
              </div>
              <div id="dc-preview-verify">
                보안 확인 또는 로그인 확인이 필요할 수 있습니다.
                아래 원문 페이지에서 확인을 완료한 뒤 이 미리보기로 돌아와 다시 등록해주세요.
                <br>
                <a id="dc-preview-verify-link" href="#" target="_blank" rel="noopener noreferrer">원문 페이지에서 확인하기</a>
              </div>
            </div>
          </div>
          <div id="dc-preview-actions" style="visibility:hidden;pointer-events:none;margin-top:12px;margin-bottom:14px;height:21px;overflow:hidden" aria-hidden="true">   <!-- 여백을 반으로 -->   <!-- 버튼만 숨기고 자리(아래 여백)는 그대로 둔다: display:none 으로 없애면 댓글 입력창 상태 문구가 화면 아래에 반쯤 묻힌다 -->
            <a id="dc-preview-original" href="#" target="_blank" rel="noopener noreferrer">원문으로 이동</a>
          </div>
        </div>
      </div>
    `;
    const pullHint = document.createElement('div');
    pullHint.id = 'dc-preview-pull-hint'; pullHint.setAttribute('role', 'status'); pullHint.setAttribute('aria-live', 'polite');
    pullHint.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.93 16A8 8 0 1 1 16 5.07"/><path d="M14.63 1.31L16 5.07L12.06 5.77"/></svg>';
    overlay.appendChild(pullHint);
    document.body.appendChild(overlay);
    syncOverlayViewport();
    applyGuestCred();

    const jumpToPageInput = inputEl => {
      const max = Math.max(1, Number(inputEl?.max) || Number(displayedCommentState?.totalPages) || 1);
      const val = Math.min(max, Math.max(1, parseInt(inputEl?.value, 10) || 1));
      loadCommentPageForActivePost(val);
    };

    const isWriterField = el => !!el && /^(?:TEXTAREA|INPUT)$/.test(el.tagName) && !!el.closest?.('#dc-preview-writer');

    overlay.addEventListener('focusin', e => {
      const target = e.target;
      if (isWriterField(target)) {
        // 입력 중에는 전체 화면 블러(backdrop-filter)를 꺼서 키보드/타이핑 시 재합성 부하를 없앤다.
        overlay.classList.add('dc-typing');
        raiseCommentWriterToMax(target);
      }
      if (target?.id === 'dc-preview-comment-input') {
        if (!tsFirstFocusAt) tsFirstFocusAt = Date.now();
        prewarmWriteAuth();   // 글자를 치기 전, 포커스하는 순간 등록용 인증 키를 미리 받는다
        warmTurnstile();      // 같은 순간 Cloudflare preconnect + Turnstile 스크립트/설정만 미리 받는다
        // 댓글 작성을 시작하는 순간 사람 확인 토큰도 받기 시작한다. (이미 있거나 받는 중이면 startHumanCheck 가 알아서 건너뛴다)
        if (activePost?.info && location.hostname === 'm.dcinside.com') startHumanCheck({ ...activePost.info });
      }
    });

    // 키보드만 내리고(뒤로가기 등) 포커스는 그대로 남아 있는 입력창을 다시 누르면 focusin이 오지 않는다.
    // 이때도 처음 누를 때와 똑같이 화면을 올린다.
    overlay.addEventListener('click', e => {
      const t = e.target;
      if (!isWriterField(t) || document.activeElement !== t || kbIsOpen()) return;
      overlay.classList.add('dc-typing');
      raiseCommentWriterToMax(t);
    });

    overlay.addEventListener('focusout', e => {
      if (!isWriterField(e.relatedTarget)) { overlay.classList.remove('dc-typing', 'dc-room'); }
      flushGuestCred();
    });

    overlay.addEventListener('input', e => {
      const id = e.target?.id;
      // 닉네임/비밀번호는 입력이 멈추면 저장 (키 입력마다 저장하지 않음)
      if (id === 'dc-preview-guest-nick' || id === 'dc-preview-guest-pw') scheduleSaveGuestCred();
      if (id === 'dc-preview-comment-input' && e.target.value) prewarmWriteAuth();
      // 댓글을 치는 동안에는 사람 확인 시작을 계속 뒤로 미룬다
      if (id && id.startsWith('dc-preview-txt-')) scheduleTxtPreview();
    });

    overlay.addEventListener('change', e => {   // 원문처럼 "N페이지" 선택 상자로 이동
      if (e.target?.id !== 'dc-preview-comment-page-select') return;
      loadCommentPageForActivePost(Math.max(1, parseInt(e.target.value, 10) || 1));
    });

    overlay.addEventListener('keydown', e => {
      if (e.target?.id === 'dc-preview-comment-page-input' && e.key === 'Enter') {
        e.preventDefault();
        jumpToPageInput(e.target);
      }
    });

    // 댓글에서 남이 올린 디시콘을 눌러 나오는 '디시콘 보기' 창은 사이트가 만든 레이어라 z-index가 미리보기보다 낮아 뒤에 깔린다.
    // 미리보기 안을 누른 뒤 새로 보이게 된 사이트 레이어만 미리보기보다 앞으로 올린다. 원래 보이던 사이트 고정 UI는 건드리지 않는다.
    (() => {
      const LIFT_Z = '2147483647';
      const skip = el => el === overlay || el.nodeType !== 1 || /^(?:SCRIPT|STYLE|LINK|NOSCRIPT|TEMPLATE)$/.test(el.tagName) || /^(?:dc-|dcc-)/.test(el.id || '');
      const shown = el => {
        try {
          const cs = getComputedStyle(el);
          return cs.display !== 'none' && cs.visibility !== 'hidden' && (cs.position === 'fixed' || cs.position === 'absolute') && el.getClientRects().length > 0;
        } catch (_) { return false; }
      };
      // 올린 레이어의 테두리를 둥글게 깎아 미리보기 위에 얹힌 카드처럼 보이게 한다.
      // 화면 전체를 덮는 어두운 배경 레이어면 그 안의 실제 창(가장 먼저 나오는 화면보다 작은 상자)을 깎는다.
      const RADIUS = '18px';
      // 보정이 바꾼 스타일은 원래 값을 기억해 두고, 보정할 때마다 먼저 되돌린 뒤 '원래 모습' 기준으로 다시 계산한다.
      const origStyle = new WeakMap();
      const setImp = (el, prop, val) => {
        let m = origStyle.get(el);
        if (!m) { m = new Map(); origStyle.set(el, m); }
        if (!m.has(prop)) m.set(prop, [el.style.getPropertyValue(prop), el.style.getPropertyPriority(prop)]);
        el.style.setProperty(prop, val, 'important');
      };
      const revertStyles = root => {
        for (const n of [root, ...root.querySelectorAll('*')]) {
          const m = origStyle.get(n);
          if (!m) continue;
          for (const [prop, [v, pr]] of m) { if (v) n.style.setProperty(prop, v, pr); else n.style.removeProperty(prop); }
          origStyle.delete(n);
          delete n.dataset.dcClear;
        }
      };
      const isLight = () => document.documentElement.getAttribute('data-dcc-theme') === 'light';
      const roundBox = b => {
        setImp(b, 'border-radius', RADIUS);
        setImp(b, 'overflow', 'hidden');
        if (isLight()) {
          // 라이트: 그림자 없음(얇은 윤곽선만). isolation 으로 창을 새 쌓임 맥락으로 만들어, 창 배경색이 안쪽(z-index 가 음수인) 디시콘 그림을 덮지 않게 한다
          setImp(b, 'box-shadow', 'none');
          setImp(b, 'outline', '1px solid rgba(0,0,0,.14)');
          setImp(b, 'isolation', 'isolate');
        } else setImp(b, 'box-shadow', '0 10px 34px rgba(0,0,0,.5), 0 0 0 1px rgba(255,255,255,.1)');
      };
      const parseC = c => {
        const m = /rgba?\(([^)]+)\)/.exec(c || '');
        if (!m) return [0, 0, 0, 0];
        const p = m[1].split(/[,\s/]+/).filter(Boolean).map(parseFloat);
        return [p[0] || 0, p[1] || 0, p[2] || 0, p.length >= 4 && !isNaN(p[3]) ? p[3] : 1];
      };
      const over = (t, b) => {
        const a = t[3] + b[3] * (1 - t[3]);
        if (a <= 0) return [0, 0, 0, 0];
        return [0, 1, 2].map(i => (t[i] * t[3] + b[i] * b[3] * (1 - t[3])) / a).concat(a);
      };
      // 창(box)의 배경이 반투명이면 그 뒤에 비치던 바깥 레이어 색까지 합친 불투명한 색을 미리 구해 둔다. 바깥 배경을 지워도 안쪽 모습이 그대로 남게 하려는 것이다.
      const solidBg = (box, chain) => {
        let c = parseC(getComputedStyle(box).backgroundColor);
        if (c[3] >= 1) return '';
        if (isLight()) { c = over(c, [255, 255, 255, 1]); return `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`; }   // 라이트: 어두운 딤 막 색을 섞지 않고 흰 바탕 위에 올려 깨끗한 밝은 색으로
        for (let n = chain.length - 1; n >= 0 && c[3] < 1; n--) c = over(c, parseC(getComputedStyle(chain[n]).backgroundColor));
        if (c[3] < 1) c = over(c, parseC(getComputedStyle(document.body).backgroundColor));
        if (c[3] < 1) c = over(c, [255, 255, 255, 1]);
        return `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
      };
      let bgStyle = null;
      const markClear = b => {
        if (!bgStyle) {
          bgStyle = document.createElement('style');
          bgStyle.textContent = '[data-dc-clear],[data-dc-clear]::before,[data-dc-clear]::after{transition:none!important;}[data-dc-clear]::before,[data-dc-clear]::after{background:none!important;background-color:transparent!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;}';
          (document.head || document.documentElement).appendChild(bgStyle);
        }
        b.dataset.dcClear = '1';
        setImp(b, 'transition', 'none');
        setImp(b, '-webkit-backdrop-filter', 'none');
        setImp(b, 'backdrop-filter', 'none');
      };
      // 바깥을 완전히 날린다: 창을 감싼 레이어와 화면 크기의 다른 배경 요소는 바탕색·배경 이미지를 모두 투명하게 한다.
      const clearAll = b => {
        markClear(b);
        setImp(b, 'background-color', 'transparent');
        setImp(b, 'background-image', 'none');
      };
      // 창을 못 찾은 경우에만: 반투명한 바탕일 때만 지운다 (불투명하면 그 자체가 창일 수 있다).
      const clearDim = b => {
        markClear(b);
        let a = 1;
        try { a = parseC(getComputedStyle(b).backgroundColor)[3]; } catch (_) {}
        if (a < 1) setImp(b, 'background-color', 'transparent');
      };
      const round = el => {
        revertStyles(el);
        const vw = window.innerWidth, vh = window.innerHeight;
        const full = r => r.width >= vw * 0.96 && r.height >= vh * 0.9;
        if (!full(el.getBoundingClientRect())) { roundBox(el); return; }
        const q = [...el.children].map(c => [c, [el]]);
        while (q.length) {
          const [c, chain] = q.shift();
          if (c.nodeType !== 1 || !shown2(c)) continue;
          const r = c.getBoundingClientRect();
          if (r.width < 40 || r.height < 40) continue;
          if (!full(r)) {
            const solid = solidBg(c, chain);   // 지우기 전에 안쪽 색을 먼저 확정
            chain.forEach(clearAll);
            let n = 0;
            for (const x of el.querySelectorAll('*')) {
              if (++n > 400) break;
              if (x === c || c.contains(x) || chain.includes(x) || !shown2(x)) continue;
              if (full(x.getBoundingClientRect())) clearAll(x);
            }
            roundBox(c);
            if (solid) setImp(c, 'background-color', solid);
            return;
          }
          q.push(...[...c.children].map(x => [x, [...chain, c]]));
        }
        if ([...el.children].some(x => x.nodeType === 1 && shown2(x))) clearDim(el);   // 안쪽 내용이 아직 없으면 아무것도 지우지 않는다 (내용이 오면 다시 계산한다)
      };
      // 라이트 모드: 사이트 창(디시콘 정보 등)의 X 버튼은 어두운 배경용 흰색이라, 배경을 걷어낸 뒤 밝은 미리보기 위에서 안 보였다.
      // 작은 닫기 버튼에 표시를 달아 두면 CSS 가 흰 X + 검은 테두리로 바꿔 어떤 배경에서도 보이게 한다.
      const markCloseBtns = root => {
        try {
          for (const b of root.querySelectorAll('[class*="close"],[class*="btn_x"],[class*="btn_cls"],[aria-label*="닫기"],[title*="닫기"]')) {
            if (b.hasAttribute('data-dc-x')) continue;
            const r = b.getBoundingClientRect();
            if (r.width > 0 && r.width <= 64 && r.height > 0 && r.height <= 64) b.setAttribute('data-dc-x', '1');
          }
        } catch (_) {}
      };
      const shown2 = c => { try { const cs = getComputedStyle(c); return cs.display !== 'none' && cs.visibility !== 'hidden'; } catch (_) { return false; } };
      let seen = new WeakSet(), timers = [];
      // 댓글 속 디시콘을 누르면 사이트가 '디시콘 보기' 창을 body 가 아닌 미리보기(댓글 목록) 안쪽에 만들 수 있다.
      // 그 창도 본문 디시콘의 창과 똑같이 보정하려고, 안쪽에 새로 생긴 떠 있는 창을 body 로 옮긴 뒤 같은 보정(맨 앞으로·배경 정리·둥근 테두리)을 한다.
      const CON_SEL = 'img.written_dccon,img[data-dc-dccon="1"]';
      let deep = false, innerSeen = new WeakSet();
      const innerFloating = el => {
        if (el.nodeType !== 1 || /^(?:SCRIPT|STYLE|LINK|NOSCRIPT|TEMPLATE|IMG)$/.test(el.tagName)) return false;
        if (/(?:^|\s)dc-|^dc-/.test(`${el.id} ${el.className && el.className.baseVal === undefined ? el.className : ''}`)) return false;
        if (el.closest('#dc-preview-writer,#dc-preview-header,#dc-preview-con-panel,.dc-preview-comment-text')) return false;
        if (!/dccon|lywrap|layer|popup|pop_|modal/i.test(`${el.id} ${typeof el.className === 'string' ? el.className : ''}`)) return false;   // 사이트의 디시콘 창처럼 생긴 것만
        try {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || (cs.position !== 'fixed' && cs.position !== 'absolute')) return false;
          const r = el.getBoundingClientRect();
          return r.width >= 100 && r.height >= 100;
        } catch (_) { return false; }
      };
      const lifted = new WeakSet();   // 이미 보정한 사이트 창 (닫히는 중이거나 남아 있어도 '원래 있던 UI'로 오인하지 않는다)
      let lastSnapAt = 0, gestureUntil = 0, ghostBlockUntil = 0;
      // 창이 터치 도중(touchend 등)에 뜨면, 같은 터치에서 이어 나오는 mousedown/mouseup/click 이 위로 올라온 창에 떨어져
      // 사이트가 배경 클릭으로 알고 창을 닫는다(창 모양이 번쩍하고 사라지는 증상). 방금 올린 창으로 가는 그 이벤트만 삼킨다.
      for (const type of ['mousedown', 'mouseup', 'click']) {
        window.addEventListener(type, ev => {
          if (performance.now() > ghostBlockUntil) return;
          let top = ev.target instanceof Element ? ev.target : null;
          while (top && top.parentElement && top.parentElement !== document.body) top = top.parentElement;
          if (top && top.parentElement === document.body && lifted.has(top)) { ev.stopImmediatePropagation(); ev.preventDefault(); }
        }, true);
      }
      const snapshot = e => {
        // 한 번 누를 때 pointerdown → touchstart 가 잇따라 오는데, 두 번째 스냅샷은 첫 이벤트 직후 이미 뜬 창을 '원래 있던 UI'로 기록해 버려 보정이 빠졌다
        const now = performance.now();
        if (now - lastSnapAt < 450) return;
        lastSnapAt = now;
        seen = new WeakSet(); for (const el of document.body.children) if (!skip(el) && !lifted.has(el) && shown(el)) seen.add(el);
        watchBody();
        deep = !!e?.target?.closest?.(`.dc-preview-comment-text ${CON_SEL.split(',').join(',.dc-preview-comment-text ')}`);
        innerSeen = new WeakSet();
        if (deep) for (const el of overlay.querySelectorAll('*')) if (innerFloating(el)) innerSeen.add(el);
      };
      const scan = () => {
        if (!overlay?.classList.contains('dc-visible')) return;
        if (deep) {
          for (const el of [...overlay.querySelectorAll('*')]) {
            if (!overlay.contains(el) || innerSeen.has(el) || !innerFloating(el)) continue;   // 목록은 바깥 요소부터라, 바깥 창을 옮기면 그 안쪽 요소는 건드리지 않는다
            innerSeen.add(el);
            document.body.appendChild(el);   // 변형(transform)이 걸린 미리보기 패널 밖으로 꺼내야 화면 기준으로 뜬다
            seen.delete(el);
          }
        }
        for (const el of document.body.children) {
          if (skip(el) || seen.has(el) || !shown(el)) continue;
          // 방금 누른 손가락의 뒤따르는 mouse/click 이 맨 앞으로 올라온 창에 떨어지면 사이트가 '배경을 눌렀다'고 보고 창을 바로 닫는다 → 잠깐 막는다
          if (!lifted.has(el) && performance.now() - lastSnapAt < 900) ghostBlockUntil = performance.now() + 600;
          if (el.style.zIndex !== LIFT_Z) el.style.setProperty('z-index', LIFT_Z, 'important');
          round(el);
          markCloseBtns(el);
          watchLayer(el);
          trackConView(el);
        }
        bodyMO?.takeRecords(); attrMO?.takeRecords();   // 우리가 바꾼 스타일 때문에 생긴 기록은 버린다 (되먹임 방지)
      };
      // 창 안 내용이 나중에(느린 응답, 이미지 로딩) 바뀌면 보정을 처음부터 다시 한다. 한 번만 보정하던 게 '될 때도 안 될 때도'의 원인이었다.
      const watchLayer = el => {
        if (lifted.has(el)) return;
        lifted.add(el);
        new MutationObserver(() => {
          if (!overlay?.classList.contains('dc-visible') || !shown(el)) return;
          if (el.style.zIndex !== LIFT_Z) el.style.setProperty('z-index', LIFT_Z, 'important');
          round(el);
          markCloseBtns(el);
        }).observe(el, { childList: true, subtree: true });
      };
      // 누른 뒤 6초 동안은 정해진 시각만이 아니라 body 에 창이 생기거나 보이게 되는 순간에도 보정한다
      let bodyMO = null, attrMO = null;
      const scanSoon = () => { if (Date.now() <= gestureUntil) scan(); };   // MutationObserver 는 그리기 전에 불리므로 보정 안 된 모습이 화면에 나가지 않는다
      const watchBody = () => {
        if (!bodyMO) {
          bodyMO = new MutationObserver(scanSoon); bodyMO.observe(document.body, { childList: true });
          attrMO = new MutationObserver(scanSoon);
        }
        for (const el of document.body.children) if (!skip(el)) attrMO.observe(el, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
      };
      const schedule = () => {
        gestureUntil = Date.now() + 6000;
        timers.forEach(clearTimeout);
        timers = [0, 60, 160, 350, 700, 1300, 2500, 4000, 6000].map(ms => setTimeout(scan, ms));
      };
      overlay.addEventListener('pointerdown', snapshot, true);
      overlay.addEventListener('touchstart', snapshot, { capture: true, passive: true });
      overlay.addEventListener('click', schedule, true);
      overlay.addEventListener('touchend', schedule, { capture: true, passive: true });
    })();

    overlay.addEventListener('click', e => {
      if (e.target === overlay) return closePreview();
      if (e.target.closest('#dc-preview-original,#dc-preview-verify-link')) return;

      const moreBtn = e.target.closest('.dc-preview-comment-more');   // 댓글 … 메뉴
      if (moreBtn) { e.preventDefault(); e.stopPropagation(); return openCmtMenu(moreBtn); }

      const editBtn = e.target.closest('.dc-preview-comment-edit');
      if (editBtn) { e.preventDefault(); e.stopPropagation(); return setEditTarget(editBtn); }

      const deleteBtn = e.target.closest('.dc-preview-comment-delete');
      if (deleteBtn) { e.preventDefault(); e.stopPropagation(); return handleCommentDeleteClick(deleteBtn); }

      if (e.target.closest('#dc-preview-recommend')) { e.preventDefault(); e.stopPropagation(); return submitRecommend('up'); }
      if (e.target.closest('#dc-preview-nonrecommend')) { e.preventDefault(); e.stopPropagation(); return submitRecommend('down'); }

      const pageBtn = e.target.closest('[data-comment-page]');
      if (pageBtn && !pageBtn.disabled) {
        e.preventDefault(); e.stopPropagation();
        return loadCommentPageForActivePost(Math.max(1, parseInt(pageBtn.dataset.commentPage, 10) || 1));
      }

      if (e.target.closest('#dc-preview-comment-page-go')) {
        e.preventDefault(); e.stopPropagation();
        return jumpToPageInput(overlay.querySelector('#dc-preview-comment-page-input'));
      }

      if (e.target.closest('#dc-preview-cancel-reply')) { e.preventDefault(); return cancelReplyTarget(); }
      const recTool = e.target.closest('#dc-preview-rec-tools button');
      if (recTool) { e.preventDefault(); e.stopPropagation(); return handleRecTool(recTool.dataset.tool); }
      if (e.target.closest('#dc-preview-txt-toggle')) { e.preventDefault(); e.stopPropagation(); warmWriteTokens(); return toggleTextPanel(); }
      if (e.target.closest('#dc-preview-txt-apply')) { e.preventDefault(); e.stopPropagation(); return applyTextCon(); }
      if (e.target.closest('#dc-preview-con-close')) { e.preventDefault(); e.stopPropagation(); return closeDcconPanel(); }
      if (e.target.closest('#dc-preview-con-dbl')) { e.preventDefault(); e.stopPropagation(); return toggleDcconDouble(); }
      if (e.target.closest('#dc-preview-con-big')) { e.preventDefault(); e.stopPropagation(); return toggleDcconBig(); }
      if (e.target.closest('#dc-preview-con-toggle')) { e.preventDefault(); e.stopPropagation(); warmWriteTokens(); return toggleDcconPanel(); }
      if (e.target.closest('#dc-preview-con-clear')) { e.preventDefault(); e.stopPropagation(); return setSelectedCon(null); }
      if (e.target.closest('#dc-preview-con-fav')) { e.preventDefault(); e.stopPropagation(); return toggleFavOnly(); }
      if (e.target.closest('#dc-preview-con-home')) { e.preventDefault(); e.stopPropagation(); return toggleRankPanel(); }
      if (e.target.closest('#dc-preview-con-shop')) { e.preventDefault(); e.stopPropagation(); return toggleDcconSetting(); }
      const setTab = e.target.closest('[data-con-settab]');
      if (setTab) {
        e.preventDefault(); e.stopPropagation();
        if (!dcconSetBusy) { dcconSetTab = setTab.dataset.conSettab === 'unuse' ? 'unuse' : 'use'; dcconSetSel.clear(); setSettingMsg(''); renderDcconSetting(); }
        return;
      }
      const setRow = e.target.closest('[data-con-setrow]');
      if (setRow) {
        e.preventDefault(); e.stopPropagation();
        if (dcconSetBusy) return;
        const id = setRow.dataset.conSetrow;
        if (dcconSetSel.has(id)) { dcconSetSel.delete(id); setRow.classList.remove('on'); }
        else {
          const d = dcconSetData;
          if (dcconSetTab === 'unuse' && d.maxCnt != null && d.useCnt != null && dcconSetSel.size >= Math.max(0, d.maxCnt - d.useCnt)) { setSettingMsg(`사용 가능 개수가 ${Math.max(0, d.maxCnt - d.useCnt)}개 남아서 더 고를 수 없어요.`, true); return; }
          dcconSetSel.add(id); setRow.classList.add('on');
        }
        setSettingMsg(''); syncSettingSave();
        return;
      }
      if (e.target.closest('#dc-preview-con-set-save')) { e.preventDefault(); e.stopPropagation(); return saveDcconSetting(); }
      if (e.target.closest('#dc-preview-con-prev')) { e.preventDefault(); e.stopPropagation(); overlay.querySelector('#dc-preview-con-tabs')?.scrollBy({ left: -200, behavior: 'smooth' }); return; }
      if (e.target.closest('#dc-preview-con-next')) { e.preventDefault(); e.stopPropagation(); overlay.querySelector('#dc-preview-con-tabs')?.scrollBy({ left: 200, behavior: 'smooth' }); return; }
      const rankInfoBtn = e.target.closest('[data-con-rankinfo]');
      if (rankInfoBtn) { e.preventDefault(); e.stopPropagation(); return openRankSiteView(parseInt(rankInfoBtn.dataset.conRankinfo, 10)); }
      const rankBtn = e.target.closest('[data-con-rank]');
      if (rankBtn) { e.preventDefault(); e.stopPropagation(); return showRank(rankBtn.dataset.conRank); }
      const starBtn = e.target.closest('[data-con-star]');
      if (starBtn) { e.preventDefault(); e.stopPropagation(); return toggleFavCon(parseInt(starBtn.dataset.conStar, 10)); }
      const conTab = e.target.closest('[data-con-pkg]');
      if (conTab) { e.preventDefault(); e.stopPropagation(); return showDcconPackage(conTab.dataset.conPkg); }
      const conPick = e.target.closest('[data-con-pick]');
      if (conPick) {
        e.preventDefault(); e.stopPropagation();
        const c = dcconCurrent[parseInt(conPick.dataset.conPick, 10)];
        if (c) pickDccon(c);
        return;
      }
      if (e.target.closest('#dc-preview-mode')) { e.preventDefault(); e.stopPropagation(); return toggleWriteMode(); }
      if (e.target.closest('#dc-preview-submit')) { e.preventDefault(); return submitPreviewComment(); }

      // 매니저 차단 이미지 배너를 누르면 실제 이미지로 바꾼다 (원문 showBlockImg 와 같은 동작)
      const blockBtn = e.target.closest('a[data-dc-blockimg]');
      if (blockBtn) {
        e.preventDefault(); e.stopPropagation();
        const real = blockBtn.getAttribute('data-dc-blockimg');
        if (real) {
          const im = document.createElement('img');
          applyAttrs(im, { src: real, alt: blockBtn.getAttribute('data-dc-blockimg-alt') || '', loading: 'eager', decoding: 'async', 'data-dc-original-src': real, 'data-dc-zoomable': '1' }, 'max-width:100%;height:auto;');
          blockBtn.replaceWith(im);
        }
        return;
      }

      const zoomImg = e.target.closest('img[data-dc-zoomable="1"]');
      if (zoomImg) { e.preventDefault(); e.stopPropagation(); openLightbox(zoomImg.getAttribute('data-dc-original-src') || zoomImg.src); return; }

      // 댓글 카드 자체를 누르면 그 댓글에 답글을 쓴다. 링크·버튼·입력창, 글자를 드래그해 고르는 중에는 건드리지 않는다.
      // 댓글 속 디시콘(이미지)을 누르면 답글 대상 지정으로 가로채지 않고, 본문처럼 사이트의 '디시콘 보기' 창이 뜨게 그대로 흘려보낸다.
      const card = e.target.closest('.dc-preview-comment[data-reply-id],.dc-preview-reply[data-reply-id]');
      if (card && !e.target.closest('img.written_dccon,img[data-dc-dccon="1"],.txtdccon') && !e.target.closest('#dc-preview-writer,.dc-preview-del-box,a,button,input,textarea,select,label,iframe,video,audio')) {
        if (String(window.getSelection?.()?.toString() || '').trim()) return;
        e.preventDefault(); e.stopPropagation();
        return setReplyTarget(card.dataset.replyId, card.dataset.replyWriter, card.dataset.replyRoot);
      }
    });

    const panel = overlay.querySelector('#dc-preview-panel');

    // ── 젤리 탄성 ──
    // 위/아래 끝에서는 (손가락으로 당길 때도, 관성으로 부딪힐 때도) 벽에 막히지 않고 스프링처럼 늘어났다가
    // 한두 번 출렁이며 제자리로 돌아온다. 패널 transform만 건드리므로 스크롤 위치 계산에는 영향이 없다.
    const SPRING_W = 0.0115;     // 스프링 진동수(rad/ms): 클수록 빠르게 출렁인다
    const H_STIFF = 0.55;        // 좌우 늘어나는 비율(작을수록 딱딱함)
    const H_SPRING_Z = 0.85;     // 좌우 스프링 감쇠비(클수록 덜 출렁인다)
    const SPRING_Z = 0.5;        // 감쇠비: 작을수록 더 출렁인다
    const BOUNCE_GAIN = 0.8;     // 부딪히는 속도 → 늘어나는 정도
    const BOUNCE_VMAX = 2.6;     // 이 속도(px/ms)보다 세게 부딪혀도 더 늘어나지 않는다
    // 위아래(curY)·좌우(curH)를 함께 다루는 2D 오프셋: 어느 각도로 당겨도 같은 저항·스프링·날아가기를 쓴다.
    let refreshHold = 0;   // 새로고침이 끝날 때까지 화면을 붙들어 두는 중이면 0이 아닌 표식
    let curY = 0, curH = 0, pullVel = 0, pullVelH = 0, lastPaintT = 0, lastTintStep = -1, sprVh = 0;   // sprVh: 진행 중인 스프링의 가로 속도
    const soft = d => MAX_DRAG * (1 - Math.exp(-d * 0.9 / MAX_DRAG));   // 당길수록 점점 무거워지는 저항
    const invSoft = d => -MAX_DRAG / 0.9 * Math.log(Math.max(1e-6, 1 - Math.min(d, MAX_DRAG * 0.999) / MAX_DRAG));
    const stopBounce = () => { if (bounceRaf) { cancelAnimationFrame(bounceRaf); bounceRaf = 0; } };
    const paintOffset = (y, h = curH) => {
      if (Math.abs(y - curY) < 0.05 && Math.abs(h - curH) < 0.05 && panel.style.transform) return;   // 같은 위치면 스타일을 다시 쓰지 않는다
      const now = performance.now(), dt = now - lastPaintT;
      if (lastPaintT && dt > 0 && dt < 100) { pullVel = pullVel * 0.6 + ((y - curY) / dt) * 0.4; pullVelH = pullVelH * 0.6 + ((h - curH) / dt) * 0.4; }
      lastPaintT = now; curY = y; curH = h;
      if (panel.style.transition !== 'none') { panel.style.transition = 'none'; panel.style.willChange = 'transform'; }
      panel.style.transform = `translate3d(${h.toFixed(2)}px,${y.toFixed(2)}px,0)`;
      // 막 농도는 0.01 단위로만 갱신 (매 프레임 거의 같은 값을 다시 쓰지 않는다)
      const step = Math.round(Math.max(0.04, 0.14 - Math.hypot(y, h) / 1090) * 50) * 2;   // 0.02 단위: CSS 변수 변경은 하위 전체 스타일 재계산을 부르므로 덜 자주 바꾼다
      if (step !== lastTintStep) { lastTintStep = step; overlay.style.setProperty('--dc-tint-o', String(step / 100)); }
    };
    // 손가락 이동량(raw 벡터)에 저항을 걸어 그린다. 반환값: 당긴 거리(raw)
    const pullTo = (ry, rh) => {
      const hs = rh * H_STIFF, r = Math.hypot(ry, hs);   // 좌우는 같은 손가락 이동량에서 덜 늘어난다(딱딱하게)
      if (r < 1e-6) { paintOffset(0, 0); return 0; }
      const d = Math.min(MAX_DRAG, soft(r));
      paintOffset(ry / r * d, hs / r * d);
      return Math.hypot(ry, rh);   // 닫기 판정용 값은 실제 손가락 이동량 그대로
    };
    // 즉시 원래 상태로 (닫기 직전·스프링이 끝났을 때)
    const clearOffset = () => {
      stopBounce(); curY = curH = 0; lastTintStep = -1; lastPaintT = 0; sprVh = 0;
      panel.style.transition = panel.style.transform = panel.style.willChange = '';
      overlay.style.removeProperty('--dc-tint-o');
    };
    // (y0,h0) 위치에서 속도 (vy0,vh0)(px/ms)로 놓았을 때의 감쇠 스프링 — 0을 지나 살짝 반대쪽으로 출렁였다가 멈춘다
    const springBack = (y0, vy0 = 0, h0 = curH, vh0 = 0) => {
      stopBounce();
      let y = y0, vy = vy0, h = h0, vh = vh0, last = performance.now();
      const step = now => {
        let dt = Math.min(34, Math.max(0, now - last)); last = now;
        while (dt > 0) {   // 프레임이 튀어도 안정적이도록 4ms 이하로 쪼개 적분
          const dd = Math.min(dt, 4); dt -= dd;
          vy += (-SPRING_W * SPRING_W * y - 2 * SPRING_Z * SPRING_W * vy) * dd; y += vy * dd;
          vh += (-SPRING_W * SPRING_W * h - 2 * H_SPRING_Z * SPRING_W * vh) * dd; h += vh * dd;
        }
        if (!overlay.classList.contains('dc-visible') || (Math.abs(y) < 0.25 && Math.abs(vy) < 0.008 && Math.abs(h) < 0.25 && Math.abs(vh) < 0.008)) { bounceRaf = 0; clearOffset(); return; }
        sprVh = vh;
        paintOffset(y, h);
        bounceRaf = requestAnimationFrame(step);
      };
      bounceRaf = requestAnimationFrame(step);
    };
    // 스크롤하던 속도 v(px/ms, +는 아래로)로 끝에 부딪혔다 → 그 속도만큼 늘어났다가 튕겨 돌아온다
    let lastBounceAt = 0;
    const bounceFromEdge = v => {
      if (Math.abs(v) < 0.12 || refreshHold) return;
      lastBounceAt = performance.now();
      // 세로는 부딪힌 세로 속도만으로 따로 계산한다(진행 중이던 세로 스프링 속도와 합산하지 않는다). 가로는 출렁이던 속도를 그대로 둔다.
      springBack(curY, -Math.max(-BOUNCE_VMAX, Math.min(BOUNCE_VMAX, v)) * BOUNCE_GAIN, curH, bounceRaf ? sprVh : 0);
    };
    const releaseVel = () => (performance.now() - lastPaintT < 80 ? pullVel : 0);
    const releaseVelH = () => (performance.now() - lastPaintT < 80 ? pullVelH : 0);
    // 당겨서 닫기: 놓은 속도 그대로 관성을 따라 (당긴 방향으로) 더 날아가며(마찰로 감속) 서서히 사라진 뒤 닫는다
    const FLING_VMIN = 0.7, FLING_VMAX = 4, FLING_TAU = 240, FLING_MS = 150;   // 페이드아웃 300ms → 150ms
    let flingRaf = 0;
    const stopFling = () => { if (flingRaf) { cancelAnimationFrame(flingRaf); flingRaf = 0; } };
    const flingAway = (y0, vy0 = 0, h0 = curH, vh0 = 0) => {
      stopBounce(); stopFling(); releaseBehind();
      // 위아래·좌우를 각각 따로 계산: 각 축은 자기 속도만 쓰고, 그 축의 변위 방향(변위가 없으면 속도 방향)으로 바깥쪽으로 날아간다.
      // 최소 속도(FLING_VMIN)는 변위 비율대로 두 축에 나눠 준다.
      const m = Math.hypot(y0, h0) || 1;
      const axis = (p0, v0, share) => {
        const dir = Math.abs(p0) >= 0.5 ? Math.sign(p0) : (Math.sign(v0) || 1);
        const min = FLING_VMIN * (Math.abs(p0) >= 0.5 ? Math.abs(p0) / m : share);
        return { dir, v: Math.max(min, Math.min(FLING_VMAX, v0 * dir)) };
      };
      const both0 = Math.abs(y0) < 0.5 && Math.abs(h0) < 0.5;
      const sy = both0 ? (Math.abs(vy0) >= Math.abs(vh0) ? 1 : 0) : 0, sh = both0 ? 1 - sy : 0;
      const ay = axis(y0, vy0, sy), ah = axis(h0, vh0, sh);
      const t0 = performance.now();
      overlay.style.transition = 'none';
      const step = now => {
        const el = Math.max(0, now - t0), u = Math.min(1, el / FLING_MS);
        const k = FLING_TAU * (1 - Math.exp(-el / FLING_TAU));
        paintOffset(y0 + ay.dir * ay.v * k, h0 + ah.dir * ah.v * k);
        overlay.style.opacity = String(Math.pow(1 - u, 1.6));   // 초반부터 더 빨리 투명해진다
        if (u >= 1) { flingRaf = 0; overlay.style.opacity = '0'; closePreview(); return; }
        flingRaf = requestAnimationFrame(step);
      };
      flingRaf = requestAnimationFrame(step);
    };

    // ── 제스처 ──
    // native: 평범한 곳에서 시작 → 브라우저 스크롤을 그대로 쓰고, 끝에 닿은 채 더 당기면 패널이 늘어난다.
    // ctrl  : 입력창·버튼 위에서 시작 → '움직임 없이 눌렀다 떼는 탭'일 때만 컨트롤이 동작한다.
    //         손가락이 움직이는 첫 순간부터 컨트롤 동작(눌림 표시·포커스·캐럿 이동·클릭)을 모두 끄고
    //         스크롤/당기기로만 쓴다(native와 똑같이 끝에서 늘어나고, 손을 뗀 뒤에는 관성 스크롤).
    const CTRL_SEL = 'textarea,input,button,select,[role="button"]';
    const KEEP_SEL = '#dc-preview-con-grid,#dc-preview-con-tabs,#dc-preview-con-rank-list';   // 자체 스크롤 목록은 그대로 둔다 ( 디시콘 탭 줄 좌우 스와이프 포함: 탭이 button 이라 컨트롤 제스처로 잡혀 가로 스크롤이 막히던 문제)
    let wcTimer = 0;
    // 댓글 새로고침 제스처: 맨 아래 끝에서 위로 당겨(REFRESH_PULL 이상, 닫기 거리 DISMISS_DISTANCE 미만) 놓으면 현재 댓글 페이지를 새로 불러온다.
    // 더 길게 당기면 기존처럼 닫힌다. 당기는 동안 안내 알약이 뜨고, 구간에 들어서면 아주 짧게 진동한다.
    const REFRESH_PULL = 28;   // 새로고침이 켜지는 최소 당김 거리. 닫기 거리(DISMISS_DISTANCE)까지가 새로고침 구간
    let hintState = '';
    const HINT_TXT = { ready: '↑ 놓으면 댓글 새로고침', busy: '댓글 새로고침 중…' };
    const setHint = st => {
      if (hintState === st) return;
      hintState = st;
      if (st) pullHint.setAttribute('aria-label', HINT_TXT[st]);
      pullHint.dataset.state = st;
      if (st === 'ready') { try { navigator.vibrate?.(8); } catch (_) {} }
    };
    const inRefreshBand = o => !!o && o.ry < 0 && Math.abs(o.ry) > Math.abs(o.rh || 0) && o.excess >= REFRESH_PULL && o.excess < DISMISS_DISTANCE;
    const triggerRefresh = () => {
      if (!activePost?.info || commentSubmitting || hintState === 'busy') return null;
      setHint('busy');
      const job = Promise.resolve(loadCommentPageForActivePost(selectedCommentPage || 1, true)).catch(() => {});
      job.finally(() => setTimeout(() => { if (hintState === 'busy') setHint(''); }, 400));
      return job;
    };
    // 놓았을 때 새로고침이 끝날 때까지 늘어난 화면을 그 자리에 붙들어 두고, 끝나면(안내 화살표가 사라질 때) 스프링으로 돌아온다.
    // 다시 끌거나(드래그) 창이 닫히면 붙들기를 풀고, 15초가 지나도 끝나지 않으면 그냥 돌려보낸다.
    const holdForRefresh = job => {
      const token = ++refreshHold;
      stopBounce();
      const release = () => {
        if (token !== refreshHold) return;
        refreshHold = 0;
        if (overlay.classList.contains('dc-visible') && (curY !== 0 || curH !== 0)) springBack(curY, 0, curH, 0);
      };
      Promise.race([job, new Promise(r => setTimeout(r, 15000))]).then(() => setTimeout(release, 400));
    };
    let g = null, touching = false, hjRaf = 0, hjClickBlockUntil = 0, lastTouchEndAt = 0;
    const stopInertia = () => { if (hjRaf) { cancelAnimationFrame(hjRaf); hjRaf = 0; } panel.style.overflowY = ''; };
    // 좌우 스와이프로 닫기: 위아래 당기기와 완전히 같은 물리(저항·막 농도·스프링 복귀·관성으로 날아가며 페이드)를 쓴다.
    // 360° 자유 스와이프: 각도 구분 없이 모든 터치를 같은 방식으로 처리한다 — 세로 성분은 본문 스크롤(끝에서는 늘어남),
    // 가로 성분은 항상 손가락을 따라 저항을 받으며 움직이고, 놓으면 스프링으로 돌아오거나 충분히 당겼으면 그 방향으로 날아가 닫힌다.
    const releaseBehind = () => { overlay.style.pointerEvents = 'none'; document.documentElement.style.overflow = document.body.style.overflow = ''; };
    const cancelPull = () => {
      dropMove();
      if (g?.on) overlay.classList.remove('dc-ctl-moving');
      if (hintState === 'ready') setHint('');
      g = null;
      if (curY !== 0 || curH !== 0) springBack(curY, 0);
    };

    panel.addEventListener('touchstart', e => {
      if (flingRaf) return;
      dropMove();
      cancelRaise();                // 직접 스크롤을 시작하면 입력창 따라가기를 멈춘다
      touching = true;
      stopInertia();
      clearTimeout(wcTimer); if (panel.style.willChange !== 'transform') panel.style.willChange = 'transform';   // 레이어 미리 승격
      stopBounce();                 // 화면을 터치하는 순간 진행 중이던 탄성(가속도)을 멈추고 0으로 초기화한다
      // 입력(타이핑) 중이든 아니든, 터치를 감지하는 순간 모든 속도/가속도 상태를 초기화한다
      pullVel = pullVelH = 0; lastPaintT = 0; sVel = 0; sN = 0; sT = 0; lastBounceAt = 0;
      overlay.classList.remove('dc-ctl-moving');
      g = null;
      if (e.touches.length !== 1) { cancelPull(); return; }
      const tgt = e.target;
      if (!tgt?.closest || tgt.closest(KEEP_SEL)) return;   // 영상/iframe 위에서도 좌우 스와이프가 동작한다
      const t = e.touches[0], ctrl = tgt.closest(CTRL_SEL);
      g = {
        ctrl: true, rc: !!(ctrl && panel.contains(ctrl)), el: ctrl, tgt, hx: null, hbr: 0, vbr: 0, x0: t.clientX, y0: t.clientY, anchor: t.clientY,
        lastY: t.clientY, lastT: e.timeStamp, v: 0, on: false, dir: 0, excess: 0, base: 0,
        kicked: false, kickTimer: 0, grab: false
      };
      if (curY !== 0 || curH !== 0) {   // 출렁이는 도중 닿았다: 그 위치를 붙잡고 이어서 끌 수 있게 raw 벡터로 환산
        const m = Math.hypot(curY, curH), r = invSoft(m);
        g.vbr = curY / m * r; g.hbr = curH / m * r / H_STIFF; g.grab = true;
      }
      pullVel = pullVelH = 0; lastPaintT = 0;
      // 터치 시작 시점에는 화면을 움직이지 않는다. 손가락 밑의 입력창이 먼저 위로 달아나면
      // 손을 뗄 때 탭이 입력창에 닿지 않아 포커스(키보드)가 안 뜬다. 답글 입력창과 같이 '포커스가 걸린 직후'(focusin)에 올린다.
    }, { passive: true });

    // 세로 스크롤은 브라우저 네이티브(합성 스레드·관성·플링)에 맡기고, JS는 스크롤을 건드리지 않는다.
    // JS가 하는 일: ① 위/아래 끝에서 더 당긴 양 계산(젤리 늘어남) ② 좌우 이동량 계산 → 둘을 합쳐 패널 transform으로 그린다.
    // touchmove는 preventDefault 하지 않으므로 passive 로 받는다. (touch-action:pan-x pan-y → 브라우저가 어느 방향으로 시작해도 세로 스크롤을 처리)
    const H_DEAD = 12, H_DEAD_DIAG = 4;   // 가로 변위는 이만큼(px) 넘게 움직였을 때부터 적용한다 (세로 스크롤 중 손가락이 살짝 흔들려도 패널 레이어를 건드리지 않는다)
    let moveRaf = 0, mvX = 0, mvY = 0, mvPending = false, maxCache = 0, maxAt = 0;
    const applyMove = () => {
      moveRaf = 0;
      if (!mvPending || !g || !g.on) { mvPending = false; return; }
      mvPending = false;
      // 세로: 스크롤 위치는 읽기만 한다. 끝에 닿은 채 더 당기면(= 네이티브가 더 스크롤할 게 없으면) 그만큼 늘어난다.
      const st = panel.scrollTop, nowT = performance.now();
      if (nowT - maxAt > 250) { maxCache = Math.max(0, panel.scrollHeight - panel.clientHeight); maxAt = nowT; }   // 레이아웃 읽기는 250ms에 한 번만
      const max = maxCache;
      const atTop = st <= 1, atBottom = st >= max - 1, dy = mvY - g.anchor;
      let ry = 0;
      if (!g.dir) {
        if ((!atTop && !atBottom) || (dy > 0 && !atTop) || (dy < 0 && !atBottom)) {
          // 네이티브 스크롤 중(또는 끝에서 멀어지는 중): 기준점을 손가락 따라 옮긴다 (당기기는 끝에서 방향을 바꾼 지점부터 잰다)
          g.anchor = mvY;
          if (g.vbr) { g.vbr = Math.abs(g.vbr) < 0.5 ? 0 : g.vbr * 0.8; ry = g.vbr; }   // 출렁이다 붙잡힌 세로 변위는 부드럽게 제자리로
        } else if (Math.abs(dy) >= 4) {
          g.dir = dy > 0 ? 1 : -1; g.base = Math.sign(g.vbr) === g.dir ? Math.abs(g.vbr) : 0; g.vbr = 0;
          stopBounce();
        } else ry = g.vbr;   // 붙잡은 위치 그대로 유지
      }
      if (g.dir) {
        const raw = (mvY - g.anchor) * g.dir + g.base;
        if (raw <= 0) { g.dir = 0; g.anchor = mvY; g.base = 0; }   // 반대로 돌아섬: 네이티브 스크롤이 바로 이어진다
        else ry = g.dir * raw;
      }
      // 가로: 항상 손가락을 따라 저항을 받으며 움직인다
      const dx = g.hbr + (mvX - g.x0);
      let rh;
      if (g.grab) rh = dx;                          // 붙잡고 시작한 경우엔 데드존 없이 이어서
      else {
        if (g.hdead == null) {                      // 대각선·가로 제스처는 데드존을 작게, 거의 세로인 제스처만 크게
          const adx = Math.abs(dx), dead = adx > Math.abs(mvY - g.y0) * 0.35 ? H_DEAD_DIAG : H_DEAD;
          if (adx > dead) g.hdead = dead;
        }
        rh = (g.hdead == null || Math.abs(dx) <= g.hdead) ? 0 : dx - Math.sign(dx) * g.hdead;
      }
      g.ry = ry; g.rh = rh;
      if (ry !== 0 || rh !== 0 || curY !== 0 || curH !== 0) g.excess = pullTo(ry, rh); else g.excess = 0;
      if (hintState !== 'busy') { const want = inRefreshBand(g) ? 'ready' : ''; if (want !== hintState) setHint(want); }
    };
    const flushMove = () => { if (moveRaf) { cancelAnimationFrame(moveRaf); moveRaf = 0; } if (mvPending) applyMove(); };
    const dropMove = () => { if (moveRaf) { cancelAnimationFrame(moveRaf); moveRaf = 0; } mvPending = false; };
    const onMove = (e, t) => {
      if (!g.on) {
        if (Math.hypot(t.clientX - g.x0, t.clientY - g.y0) <= 6) return;   // 6px 넘게 움직여야 탭이 아닌 이동으로 본다
        g.on = true; g.anchor = t.clientY; maxAt = 0; refreshHold = 0; stopBounce(); pullVel = pullVelH = 0; lastPaintT = 0;
        clearTimeout(g.kickTimer); if (g.kicked) cancelRaise();
        overlay.classList.add('dc-ctl-moving');
      }
      mvX = t.clientX; mvY = t.clientY; mvPending = true;
      if (!moveRaf) moveRaf = requestAnimationFrame(applyMove);
      const dt = e.timeStamp - g.lastT;
      if (dt > 0) g.v = g.v * 0.6 + ((g.lastY - t.clientY) / dt) * 0.4;
      g.lastY = t.clientY; g.lastT = e.timeStamp;
    };
    panel.addEventListener('touchmove', e => {
      lastTouchMoveAt = performance.now();   // 별도 리스너를 합쳤다
      if (!g) return;
      if (e.touches.length !== 1) { cancelPull(); return; }
      onMove(e, e.touches[0]);
    }, { passive: true });

    const finishTouch = e => {
      if (flingRaf) return;                        // 닫히며 날아가는 중에는 터치를 받지 않는다
      flushMove();                                 // 아직 반영 안 된 마지막 이동을 먼저 반영
      if (e.touches.length === 0) {
        touching = false; lastTouchEndAt = performance.now();
        clearTimeout(wcTimer);
        const demote = () => { if (touching) return; if (!curY && !curH && !bounceRaf && !hjRaf && !flingRaf) panel.style.willChange = ''; else wcTimer = setTimeout(demote, 800); };
        wcTimer = setTimeout(demote, 1200);
      }
      const s = g;
      if (s) clearTimeout(s.kickTimer);
      if (e.touches.length > 0) { cancelPull(); return; }
      g = null;
      const settle = () => { if (!refreshHold && (curY !== 0 || curH !== 0) && !bounceRaf) springBack(curY, 0); };   // 터치로 멈춰 둔 변위가 남았으면 되돌린다
      if (!s) { settle(); return; }
      if (!s.on) { settle(); return; }             // 가볍게 눌렀다 뗀 탭: 컨트롤 동작을 그대로 둔다
      overlay.classList.remove('dc-ctl-moving');
      hjClickBlockUntil = Date.now() + 450;        // 끌다 뗄 때 생기는 클릭/포커스를 막는다
      if (s.rc && e.cancelable) e.preventDefault();
      const touchEnd = e.type === 'touchend';
      const sv = (touchEnd && Math.abs(s.v) > 0.05 && e.timeStamp - s.lastT < 80) ? s.v : 0;   // 놓는 순간의 스크롤 속도(+ 아래로 스크롤)
      // 놓은 뒤 세로 관성: 브라우저 기본 플링 대신 배율·마찰을 조절한 플링을 쓴다. 끝에 닿으면 튕긴다.
      const runInertia = v => {
        if (!JS_FLING || Math.abs(v) < FLING_TAKEOVER_V) return;   // 기본은 네이티브에 맡긴다
        v = Math.max(-FLING_MAXV, Math.min(FLING_MAXV, v * FLING_GAIN));
        panel.style.overflowY = 'hidden';             // 네이티브 플링과 겹치지 않도록 잠근다 (scrollTop 직접 쓰기는 가능)
        let last = performance.now();
        let max = Math.max(0, panel.scrollHeight - panel.clientHeight), pos = panel.scrollTop;
        const done = () => { hjRaf = 0; panel.style.overflowY = ''; };
        const step = now => {
          const dt = Math.min(48, Math.max(0, now - last)); last = now;
          const next = pos + v * dt;
          if (next <= 0 || next >= max) {
            max = Math.max(0, panel.scrollHeight - panel.clientHeight);
            if (next <= 0 || next >= max) { panel.scrollTop = next <= 0 ? 0 : max; done(); bounceFromEdge(v); return; }
          }
          pos = next; panel.scrollTop = next;
          v *= Math.pow(FLING_FRICTION, dt / 16);
          if (Math.abs(v) < 0.02) { done(); return; }
          hjRaf = requestAnimationFrame(step);
        };
        hjRaf = requestAnimationFrame(step);
      };
      if (curY !== 0 || curH !== 0) {              // 늘어나거나 옆으로 밀린 채 놓았다
        const stretchedY = curY !== 0;
        // 화면상 세로 속도(아래가 +): 끝에서 늘어난 중이면 패널 속도, 본문을 스크롤하던 중이면 손가락 속도(= -스크롤 속도)
        const vy = touchEnd ? (stretchedY ? releaseVel() : -sv) : 0, vh = touchEnd ? releaseVelH() : 0;
        const doRefresh = touchEnd && inRefreshBand(s);
        if (hintState === 'ready') setHint('');
        if (touchEnd && s.excess >= DISMISS_DISTANCE) { flingAway(curY, vy, curH, vh); return; }
        if (doRefresh) { const job = triggerRefresh(); if (job) { holdForRefresh(job); return; } }
        springBack(curY, stretchedY ? vy : 0, curH, vh);
        if (!stretchedY) runInertia(sv);           // 가로 스프링과 동시에 세로 관성이 이어진다
        return;
      }
      settle();
      runInertia(sv);
    };

    panel.addEventListener('touchend', finishTouch, { passive: false });
    panel.addEventListener('touchcancel', finishTouch, { passive: false });
    panel.addEventListener('click', e => {
      if (Date.now() < hjClickBlockUntil) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); }
    }, true);

    // 닉네임(글 헤더·정보 줄·댓글)을 누르면 PC 사이트처럼 닉네임 메뉴를 띄운다 (갤로그는 메뉴 안에서 연다). 댓글 카드의 '답글 대상 선택' 동작보다 먼저 처리한다.
    panel.addEventListener('click', e => {
      const t = e.target;
      if (!t?.closest || t.closest('#dc-preview-writer')) return;
      const hit = nickTargetFromEvent(t);
      if (!hit || !panel.contains(hit.anchor)) return;
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      openNickPop(hit.anchor, hit.info);
    }, true);

    // 손가락으로 스크롤하다 손을 뗀 뒤 브라우저 관성이 끝(맨 위/맨 아래)에 닿으면, 그 속도를 이어받아 젤리처럼 튕긴다
    let sY = panel.scrollTop, sT = 0, sVel = 0, sN = 0;
    panel.addEventListener('scroll', () => {
      const now = performance.now(), y = panel.scrollTop, dt = now - sT, prev = sVel;
      if (!sT || dt > 64 || dt <= 0) { sVel = 0; sN = 0; }   // 프로그램이 한 번에 옮긴 스크롤은 관성이 아니다
      else { sVel = sVel * 0.5 + ((y - sY) / dt) * 0.5; sN++; }
      sY = y; sT = now;
      if (touching || hjRaf || now - lastBounceAt < 150 || sN < 3 || !overlay.classList.contains('dc-visible') || now - lastTouchEndAt > 2500) return;
      const max = panel.scrollHeight - panel.clientHeight;
      const hitTop = y <= 0 && sVel < 0, hitBottom = y >= max - 1 && sVel > 0;
      if (!hitTop && !hitBottom) return;
      const v = Math.abs(prev) > Math.abs(sVel) ? prev : sVel;   // 마지막 한 걸음은 끝에서 잘려 느리게 보이므로 직전 속도도 본다
      sVel = 0; sN = 0;
      if (Math.abs(v) >= 0.2) bounceFromEdge(v);
    }, { passive: true });
    resetPanelMotion = () => {
      refreshHold = 0; cancelRaise(); stopFling(); stopInertia(); dropMove(); clearOffset(); overlay.style.pointerEvents = ''; panel.style.overflowY = '';
      overlay.style.opacity = overlay.style.transition = '';
      g = null; touching = false; if (hintState) setHint('');
      sVel = 0; sN = 0; sT = 0; lastBounceAt = 0; pullVel = pullVelH = 0;
      overlay?.classList.remove('dc-ctl-moving');
    };

    // 두 손가락 확대는 이미지·영상에만 적용한다. 나머지 화면(글자·댓글·버튼)은 확대되지 않는다.
    // 한 손가락이 글자 위에 있어도 다른 손가락(또는 두 손가락 가운데)이 이미지/영상 위면 그 미디어가 확대된다.
    // 영상은 재생 버튼(.dc-vwrap)째 함께 커진다. 손가락을 떼면 원래 크기로 돌아오고, 이미지는 탭하면 기존처럼 확대 이미지 창이 열린다.
    let pz = null;
    const PZ_SEL = 'img,video,.dc-vwrap';
    const pzMid = (t) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 });
    const pzPick = (e) => {
      const t = e.touches;
      for (const n of [t[0].target, t[1].target]) {
        const hit = n?.closest?.(PZ_SEL);
        if (!hit || !panel.contains(hit)) continue;
        // 본문·댓글 속 사진/영상만 확대한다. 디시콘, 아이콘, 버튼·입력창 안 그림, 아주 작은 그림은 확대하지 않는다.
        if (hit.tagName === 'IMG') {
          if (hit.getAttribute('data-dc-dccon') === '1' || hit.classList.contains('written_dccon')) continue;
          if (!hit.closest('#dc-preview-content, .dc-preview-comment-text') || hit.closest('button, #dc-preview-writer, #dc-preview-header')) continue;
          const ir = hit.getBoundingClientRect();
          if (ir.width < 56 || ir.height < 56) continue;
        } else if (!hit.closest('#dc-preview-content, .dc-preview-comment-text')) continue;
        const box = (hit.matches('.dc-vwrap') ? hit.querySelector('video') : null) || hit;   // 영상은 래퍼의 여백이 아니라 영상 자체 영역으로 판단
        const r = box.getBoundingClientRect();
        const inside = (p) => p.clientX >= r.left && p.clientX <= r.right && p.clientY >= r.top && p.clientY <= r.bottom;
        if (inside(t[0]) && inside(t[1])) return hit.closest('.dc-vwrap') || hit;   // 두 손가락이 모두 미디어 안에 있어야 확대
      }
      return null;
    };
    const pzBlock = (e) => { if (e.cancelable) e.preventDefault(); };   // 핀치 중에만 붙였다 떼는 리스너: 브라우저 기본 확대·스크롤을 막는다
    let pzLock = false;   // 미디어 밖에서 두 손가락이 닿은 동안: 화면 확대를 막는다
    const pzUnlock = () => { if (!pzLock) return; pzLock = false; panel.removeEventListener('touchmove', pzBlock, { passive: false }); };
    const pzRelease = () => {
      if (!pz) return;
      const { el } = pz; pz = null; panel.style.overflowY = '';
      panel.removeEventListener('touchmove', pzBlock, { passive: false });
      el.style.transition = 'transform .22s ease'; el.style.transform = '';
      clearTimeout(el._pzT);
      el._pzT = setTimeout(() => { el.style.transition = ''; el.style.transformOrigin = ''; el.style.position = ''; el.style.zIndex = ''; el.style.willChange = ''; }, 260);
    };
    panel.addEventListener('touchstart', e => {
      if (e.touches.length !== 2) return;
      cancelPull();     // 두 손가락일 땐 아래로 끌어 닫기 제스처를 쓰지 않는다 (늘어나 있던 패널은 제자리로)
      const el = pzPick(e);
      if (!el) { if (!pz && !pzLock) { pzLock = true; panel.addEventListener('touchmove', pzBlock, { passive: false }); } return; }
      pzUnlock();
      if (pz) pzRelease();
      clearTimeout(el._pzT);
      const r = el.getBoundingClientRect(), m = pzMid(e.touches);
      el.style.transition = 'none'; el.style.transformOrigin = `${m.x - r.left}px ${m.y - r.top}px`;
      el.style.position = 'relative'; el.style.zIndex = '5'; el.style.willChange = 'transform';
      pz = { el, d0: touchDist(e.touches), m0: m };
      panel.style.overflowY = 'hidden';   // 핀치 중 패널이 같이 스크롤되지 않게
      panel.addEventListener('touchmove', pzBlock, { passive: false });
    }, { passive: true });
    panel.addEventListener('touchmove', e => {
      if (!pz || e.touches.length < 2) return;
      const m = pzMid(e.touches);
      const s = Math.min(5, Math.max(1, touchDist(e.touches) / (pz.d0 || 1)));
      pz.el.style.transform = `translate(${m.x - pz.m0.x}px,${m.y - pz.m0.y}px) scale(${s})`;
    }, { passive: true });
    panel.addEventListener('touchend', e => { if (e.touches.length < 2) { pzRelease(); pzUnlock(); } }, { passive: true });
    panel.addEventListener('touchcancel', () => { pzRelease(); pzUnlock(); }, { passive: true });

    return overlay;
  }

  // 영상/iframe의 비율을 --dc-ar(가로/세로)로 지정한다. 영상은 실제 메타데이터가 오면 정확한 값으로 다시 맞춘다.
  function setMediaRatio(el, w, h) {
    if (!(w > 0 && h > 0)) return;
    const ar = Math.round((w / h) * 10000) / 10000;
    el.style.setProperty('--dc-ar', String(ar));
    el.setAttribute('data-dc-ar', String(ar));
    el.setAttribute('data-dc-orient', ar < 0.95 ? 'portrait' : ar > 1.05 ? 'landscape' : 'square');
  }

  // 사이트 CSS가 기본 컨트롤을 가려도 재생할 수 있도록, 정지 상태에서 보이는 자체 재생 버튼을 붙인다
  function ensurePlayOverlay(video) {
    if (!video.closest('#dc-preview-content') || video.parentElement?.classList.contains('dc-vwrap')) return;
    const wrap = document.createElement('div');
    wrap.className = 'dc-vwrap';
    video.replaceWith(wrap);
    wrap.appendChild(video);
    // 자체 재생 버튼은 쓰지 않는다: 항상 브라우저 기본 컨트롤만 사용
    video.controls = true;

    // 영상 왼쪽/오른쪽을 더블탭하면 3초 뒤로/앞으로 건너뛴다 (이어서 탭하면 계속 건너뛴다)
    // - 아래쪽 컨트롤 바 영역(56px)은 제외: 진행바 조작을 방해하지 않는다
    // - 첫 탭에 기본 동작으로 재생/일시정지가 바뀌므로, 더블탭이 확정되면 탭 전 재생 상태로 되돌린다
    const SEEK_SEC = 3, DBL_MS = 320, DBL_PX = 60, CTRL_ZONE = 56;
    const toast = document.createElement('div');
    toast.className = 'dc-vseek';
    wrap.appendChild(toast);
    let startInfo = null, lastTap = null, chainSum = 0, toastTimer = 0;
    const flash = (side, sum) => {
      toast.dataset.side = String(side);
      toast.textContent = `${sum < 0 ? '−' : '+'}${Math.abs(sum)}초`;
      toast.classList.add('on');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove('on'), 650);
    };
    video.addEventListener('touchstart', e => {
      if (e.touches.length !== 1) { startInfo = null; lastTap = null; return; }
      const t = e.touches[0];
      startInfo = { x: t.clientX, y: t.clientY, paused: video.paused };
    }, { passive: true });
    video.addEventListener('touchend', e => {
      const s = startInfo; startInfo = null;
      if (!s || e.changedTouches.length !== 1) { lastTap = null; return; }
      const t = e.changedTouches[0];
      if (Math.hypot(t.clientX - s.x, t.clientY - s.y) > 12) { lastTap = null; return; }   // 드래그/스와이프는 탭이 아니다
      const r = video.getBoundingClientRect();
      if (t.clientY > r.bottom - CTRL_ZONE) { lastTap = null; return; }
      const side = (t.clientX - r.left) < r.width / 2 ? -1 : 1;
      const now = e.timeStamp;
      if (lastTap && lastTap.side === side && now - lastTap.t < DBL_MS && Math.hypot(t.clientX - lastTap.x, t.clientY - lastTap.y) < DBL_PX) {
        e.preventDefault();   // 두 번째 탭의 기본 동작(재생/정지 토글)을 막는다
        chainSum = lastTap.chain ? chainSum + side * SEEK_SEC : side * SEEK_SEC;
        const dur = video.duration;
        let nt = video.currentTime + side * SEEK_SEC;
        nt = Math.max(0, Number.isFinite(dur) ? Math.min(nt, Math.max(0, dur - 0.05)) : nt);
        video.currentTime = nt;
        if (video.paused !== lastTap.paused) { const r2 = lastTap.paused ? video.pause() : video.play(); if (r2?.catch) r2.catch(() => {}); }
        flash(side, chainSum);
        lastTap = { t: now, x: t.clientX, y: t.clientY, side, paused: lastTap.paused, chain: true };
      } else {
        chainSum = 0;
        lastTap = { t: now, x: t.clientX, y: t.clientY, side, paused: s.paused, chain: false };
      }
    });
  }

  // 업로드 영상이 플레이어 iframe으로 들어오면 iframe 안 영상의 실제 비율을 알 수 없어 16:9 틀에 갇힌다.
  // iframe 페이지를 읽어 영상 주소를 찾으면, iframe 대신 영상을 직접 넣어 실제 비율로 보여 준다. (못 찾으면 iframe 유지)
  const gmGetText = url => new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method: 'GET', url, timeout: 12000, headers: { Referer: location.href },
      onload: r => resolve(String(r.responseText || '')), onerror: () => reject(new Error('fail')), ontimeout: () => reject(new Error('timeout'))
    });
  });

  // 테두리가 있는 블록(링크 카드 등) 안의 글자가 테두리 밖으로 나가면: 글자 크기를 줄이고, 그래도 넘치면 한 줄로 두고 끝을 ...으로 줄인다.
  // 넘치지 않는 글자는 건드리지 않는다.
  function fitBorderedText(root) {
    if (!root?.isConnected) return;
    const sides = ['Top', 'Right', 'Bottom', 'Left'];
    const hasBorder = cs => sides.some(s => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== 'none');
    let budget = 700;   // 아주 긴 글에서 한 번에 너무 많은 요소를 검사하지 않도록 상한
    for (const box of root.querySelectorAll('div,a,table,section,li,p,span,td')) {
      if (!box.childElementCount) continue;
      if (--budget < 0) break;
      const t = norm(box.textContent);
      if (!t || t.length > 800) continue;
      const cs = getComputedStyle(box);
      if (!hasBorder(cs)) continue;
      const br = box.getBoundingClientRect();
      if (br.width <= 0) continue;
      const limit = br.right - (parseFloat(cs.paddingRight) || 0) - (parseFloat(cs.borderRightWidth) || 0);
      const leaves = [...box.querySelectorAll('*')].filter(n => [...n.childNodes].some(c => c.nodeType === 3 && c.textContent.trim()));
      for (const leaf of leaves) {
        const lr = leaf.getBoundingClientRect();
        if (lr.width <= 0 || lr.right <= limit + 1) continue;
        if (getComputedStyle(leaf).display === 'inline') leaf.style.display = 'block';
        leaf.style.boxSizing = 'border-box';
        leaf.style.maxWidth = `${Math.max(20, limit - lr.left)}px`;
        leaf.style.whiteSpace = 'nowrap';
        leaf.style.overflow = 'hidden';
        leaf.style.textOverflow = 'ellipsis';
        let fs = parseFloat(getComputedStyle(leaf).fontSize) || 14;
        const min = Math.max(11, fs * 0.7);
        while (leaf.scrollWidth > leaf.clientWidth + 1 && fs > min) { fs -= 1; leaf.style.fontSize = `${fs}px`; }
      }
    }
  }

  async function resolveIframeVideo(frame) {
    try {
      const base = frame.src;
      const html = await gmGetText(base);
      if (!frame.isConnected) return;
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const v = doc.querySelector('video');
      let raw = v?.getAttribute('src') || v?.querySelector('source[src]')?.getAttribute('src') || v?.getAttribute('data-src') || '';
      if (!raw) raw = (html.match(/https?:\\?\/\\?\/[^"'\s<>\\]+?\.(?:mp4|webm|m3u8)[^"'\s<>\\]*/i) || [''])[0].replace(/\\\//g, '/');
      if (!raw) return;
      const src = safeHttpUrl(new URL(raw, base).href);
      if (!src) return;
      let poster = v?.getAttribute('poster') || doc.querySelector('meta[property="og:image"]')?.getAttribute('content') || '';
      poster = poster ? safeHttpUrl(new URL(poster, base).href) : null;
      const video = document.createElement('video');
      applyAttrs(video, { src, poster: poster || null, controls: '', playsinline: '', 'webkit-playsinline': '', preload: 'metadata' });
      const parent = frame.parentElement;
      frame.replaceWith(video);
      fitMedia(parent);
    } catch (_) { /* 실패하면 iframe 그대로 둔다 */ }
  }

  function fitMedia(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll('video,iframe').forEach(el => {
      if (el.tagName === 'VIDEO') ensurePlayOverlay(el);
      else if (el.closest('#dc-preview-content') && !el.hasAttribute('data-dc-short') && !el.dataset.dcResolved && !/youtube|youtu\.be/i.test(el.src || '')) {
        el.dataset.dcResolved = '1';
        resolveIframeVideo(el);
      }
      const w = parseFloat(el.getAttribute('data-dc-w')), h = parseFloat(el.getAttribute('data-dc-h'));
      const known = w > 0 && h > 0;
      if (known) setMediaRatio(el, w, h);
      if (el.tagName !== 'VIDEO') { if (!known) setMediaRatio(el, 16, 9); return; }

      const fromMeta = () => setMediaRatio(el, el.videoWidth, el.videoHeight);
      if (el.readyState >= 1 && el.videoWidth) return fromMeta();
      el.addEventListener('loadedmetadata', fromMeta, { once: true });
      if (known && !el.getAttribute('poster')) return;
      // 크기를 모르면 포스터 이미지 비율로 먼저 잡고(없으면 16:9), 영상 정보가 오면 정확히 보정
      if (!known) setMediaRatio(el, 16, 9);
      const poster = el.getAttribute('poster');
      if (poster) {
        const im = new Image();
        im.onload = () => { if (!el.videoWidth) setMediaRatio(el, im.naturalWidth, im.naturalHeight); };
        im.src = poster;
      }
    });
  }

  // 원문 갤러리 제목을 못 가져온 상태(불러오는 중 등)에서는 글자만 둔다
  function setGalleryPlain(root, name) {
    root.querySelector('#dc-preview-header')?.classList.remove('dc-pv-orig');
    root.querySelector('#dc-preview-gallery').textContent = name;
  }

  function showStatus(msg, galleryName) {
    const root = createOverlay();
    setGalleryPlain(root, '');   // 원문이 오기 전에는 갤러리 제목을 채우지 않는다
    root.querySelector('#dc-preview-result').style.display = 'none';
    const status = root.querySelector('#dc-preview-status');
    status.style.display = 'block'; status.textContent = msg;
  }

  // '게시글을 불러오는 중...' 창 대신, 목록에서 이미 아는 제목·글쓴이·조회/댓글 수로 글 화면을 바로 띄운다. 본문·댓글은 도착하면 채운다.
  function showPostSkeleton(galleryName, anchor, listMeta = {}) {
    const root = createOverlay();
    const el = anchor?.querySelector?.('.subjectin,.subject-add') || anchor;
    const title = norm(el?.textContent || '');
    if (!title) return false;
    parkWriter();
    setGalleryPlain(root, '');
    root.querySelector('#dc-preview-status').style.display = 'none';
    root.querySelector('#dc-preview-result').style.display = 'block';
    { const t = root.querySelector('#dc-preview-title'); if (t) t.replaceChildren();   // 원문 제목·정보 줄은 도착한 서버 HTML로만 채운다 (미리 그리지 않음)
      const i = root.querySelector('#dc-preview-info'); if (i) i.replaceChildren(); }
    root.querySelector('#dc-preview-content').replaceChildren();
    const cl = root.querySelector('#dc-preview-comment-list'); if (cl) { cl.replaceChildren(); cl.style.minHeight = ''; }
    for (const sel of ['#dc-preview-rec-area', '#dc-preview-comments']) { const n = root.querySelector(sel); if (n) n.style.display = 'none'; }   // 이전 글의 추천/댓글이 비치지 않게 숨겼다가 글이 오면 보인다
    return true;
  }

  function renderPost(post, originalUrl, galleryName, listMeta = {}) {
    const root = createOverlay();
    for (const sel of ['#dc-preview-rec-area', '#dc-preview-comments']) { const n = root.querySelector(sel); if (n) n.style.display = ''; }
    if (post.galleryHtml) { root.querySelector('#dc-preview-header').classList.add('dc-pv-orig'); root.querySelector('#dc-preview-gallery').innerHTML = post.galleryHtml; }   // 원문 갤러리 제목 그대로
    else setGalleryPlain(root, galleryName || post.galleryName || post.info.id);
    root.querySelector('#dc-preview-status').style.display = 'none';
    root.querySelector('#dc-preview-result').style.display = 'block';
    if (!post.views && listMeta.views) post.views = listMeta.views;
    if (!post.commentCount && listMeta.commentCount) post.commentCount = listMeta.commentCount;
    // 서버가 준 원문 정보 줄만 쓴다 (못 가져오면 비워 둔다)
    const infoEl = root.querySelector('#dc-preview-info');
    if (infoEl) infoEl.innerHTML = post.infoHtml || '';
    { const t = root.querySelector('#dc-preview-title');   // 원문 제목 상자를 못 가져왔을 때만 글자 제목
      if (t) { if (infoEl?.querySelector('.tit')) t.replaceChildren(); else t.textContent = cleanPostTitle(post.title, galleryName, post.info.id) || ''; } }
    const contentEl = root.querySelector('#dc-preview-content');
    contentEl.innerHTML = post.contentHtml;
    fitMedia(contentEl);
    // 테두리 글상자 맞춤은 요소마다 스타일/레이아웃을 읽는 무거운 작업이라, 첫 화면이 그려진 뒤 유휴 시간에 돌린다
    const fit = () => { if (contentEl.isConnected) fitBorderedText(contentEl); };
    runIdle(fit, 400);
    setTimeout(() => runIdle(fit, 800), 700);   // 글꼴/이미지가 늦게 자리를 잡은 뒤 한 번 더
    root.querySelector('#dc-preview-original').href = originalUrl;
    root.querySelector('#dc-preview-verify-link').href = originalUrl;
    renderRecommend(post);
    resetCommentWriter();
  }

  let settleTimer = 0, commentRenderToken = 0;
  const nextFrame = () => new Promise(r => requestAnimationFrame(() => r()));
  const runIdle = (fn, timeout = 600) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout }) : setTimeout(fn, 60));

  function openOverlay() {
    pauseReadObserver();
    const root = createOverlay();
    clearTimeout(hideTimer);
    syncOverlayViewport();
    root.style.display = 'flex';
    if (!kbClosedH) kbClosedH = curVvH();   // 처음 열 때 키보드는 닫혀 있다고 보고 기준 높이로 삼는다
    kbH = kbH || loadKbH();
    root.classList.remove('dc-closing');
    resetPanelMotion?.();
    root.querySelector('#dc-preview-panel').scrollTop = 0;
    const cl0 = root.querySelector('#dc-preview-comment-list'); if (cl0) cl0.style.minHeight = '';
    root.classList.remove('dc-settled');
    requestAnimationFrame(() => root.classList.add('dc-visible'));
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => { if (overlay?.classList.contains('dc-visible')) overlay.classList.add('dc-settled'); }, 300);
    document.documentElement.style.overflow = document.body.style.overflow = 'hidden';
    setBottomUiHidden(true);
  }

  // 하단 버튼(플로팅 바·글쓰기·ON/OFF) 숨김/표시: 중심축으로 축소되며(살짝 커졌다가) 급격히 투명해지며 사라지고,
  // 표시할 땐 중심에서 커지며 바운스로 나타난다. transform이 아니라 개별 속성 scale/opacity를 애니메이션하므로 버튼 자체의 눌림(scale) 효과와 겹치지 않는다.
  const BOTTOM_UI_SEL = '#dcc-floating-nav,#dcc-write-fab,[data-dcar="1"]';
  const PV_HIDE_MS = 240, PV_SHOW_MS = 340;
  let bottomUiHidden = false, bottomUiTimer = 0;
  function pvAnimate(el, hide) {
    // 버튼마다 '눈에 보이는 중심'을 확대·축소 기준점으로 잡는다.
    // 플로팅 바는 CSS로 translateX(-50%)를 쓰는데, 개별 scale 속성은 그 이동보다 먼저 적용돼서 기본 기준점(박스 중심)으로 줄이면
    // 바가 오른쪽(글쓰기 버튼 쪽)으로 쏠리며 합쳐져 보인다. 이동량(transform의 translate)만큼 기준점을 옮기면 제자리에서 줄어든다.
    if (!el._dcPvO) {
      let dx = 0, dy = 0;
      try { const m = new DOMMatrix(getComputedStyle(el).transform); dx = m.m41 || 0; dy = m.m42 || 0; } catch (_) {}
      el.style.transformOrigin = `${el.offsetWidth / 2 + dx}px ${el.offsetHeight / 2 + dy}px`;
      el._dcPvO = true;
    }
    const cs = getComputedStyle(el);
    const s0 = parseFloat(cs.scale), curS = Number.isFinite(s0) ? s0 : 1;   // 진행 중이던 애니메이션의 현재 크기·투명도에서 이어서 시작
    const curO = parseFloat(cs.opacity);
    const old = el._dcPv;
    if (old) { old.onfinish = null; old.cancel(); }
    const baseO = parseFloat(getComputedStyle(el).opacity) || 1;   // 취소한 뒤의 원래 투명도
    let a;
    if (hide) {
      // 튀지 않게: 곧바로 줄어들며, 투명도도 크기와 같은 속도로 동시에 0까지 내려간다
      a = el.animate([
        { scale: curS, opacity: old ? curO : baseO, offset: 0 },
        { scale: 0, opacity: 0, offset: 1 }
      ], { duration: PV_HIDE_MS, easing: 'cubic-bezier(.4,0,.8,.6)', fill: 'forwards' });
    } else {
      // 아주 살짝만 넘쳤다가 자리잡는다 (약 5%, 한 번)
      a = el.animate([
        { scale: old ? curS : 0, opacity: old ? curO : 0, offset: 0, easing: 'cubic-bezier(.25,.8,.35,1)' },
        { scale: 1.05, opacity: baseO, offset: 0.62, easing: 'ease-in-out' },
        { scale: 1, opacity: baseO, offset: 1 }
      ], { duration: PV_SHOW_MS });
      a.onfinish = () => { if (el._dcPv === a) { a.cancel(); el._dcPv = null; el.style.transformOrigin = ''; el._dcPvO = false; } };
    }
    el._dcPv = a;
  }
  function setBottomUiHidden(hide) {
    if (hide === bottomUiHidden) return;
    bottomUiHidden = hide;
    const root = document.documentElement;
    clearTimeout(bottomUiTimer);
    if (hide) {
      root.classList.add('dc-preview-on');
      document.querySelectorAll(BOTTOM_UI_SEL).forEach(el => {
        const r = el.getBoundingClientRect();
        if (!el.animate || (!el._dcPv && !(r.width > 0 && r.height > 0))) return;
        pvAnimate(el, true);
      });
      bottomUiTimer = setTimeout(() => { if (bottomUiHidden) root.classList.add('dc-pv-hidden'); }, PV_HIDE_MS + 20);
    } else {
      root.classList.remove('dc-pv-hidden');
      root.classList.remove('dc-preview-on');
      try { DCC_BRIDGE.glassKick?.(); } catch (_) {}   // 숨겨진 동안 멈춰 있던 리퀴드글래스를 곧바로 다시 맞춘다
      document.querySelectorAll(BOTTOM_UI_SEL).forEach(el => { if (el._dcPv) pvAnimate(el, false); });
    }
  }

  function closePreview(fromPop) {
    closeLightbox(true);
    closeCmtMenu(true);
    closeNickPop(true);
    hideConView();
    if (fromPop !== true) pvRemoveLayer('preview');   // 그 위에 쌓인 창의 항목까지 함께 정리
    if (!overlay) return;
    setBottomUiHidden(false);
    flushGuestCred();
    overlay.classList.remove('dc-typing', 'dc-room', 'dc-con-open', 'dc-ctl-moving');
    ++requestSequence; ++commentFetchSeq;
    openingKey = '';
    activePost = replyTarget = editTarget = displayedCommentState = null;
    commentSubmitting = commentDeleting = false; selectedCommentPage = 1;
    clearTimeout(previewWarmTimer); previewWarmTimer = 0;
    resetHumanCheck(); tsFirstFocusAt = 0; humanNeeded = false; warmAuth = null;

    clearTimeout(settleTimer); ++commentRenderToken;
    overlay.classList.remove('dc-visible', 'dc-settled');
    overlay.classList.add('dc-closing');   // 닫힐 때 패널이 아래로 미끄러지던 기존 효과를 끈다(제자리에서 페이드)
    resetPanelMotion?.();
    document.documentElement.style.overflow = document.body.style.overflow = '';
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!overlay || overlay.classList.contains('dc-visible')) return;
      overlay.style.display = 'none';
      // 닫힌 뒤에도 재생 중인 영상/iframe이 남지 않도록, 화면에서 사라진 본문·댓글 DOM을 비운다.
      overlay.querySelector('#dc-preview-content')?.replaceChildren();
      parkWriter();
      const cl = overlay.querySelector('#dc-preview-comment-list');
      if (cl) { cl.replaceChildren(); cl.style.minHeight = ''; }
      resumeReadObserver();
    }, 140);
    try { DCC_BRIDGE.previewClosed(); } catch (_) {}
  }

  // 글을 열 때마다 3초 뒤 미리 보내던 등록용 인증 요청(글 페이지 재요청 + 인증 키)을 끈다. 댓글 입력창에 포커스/입력하면 그때 받는다. 다시 켜려면 true
  const WARM_ON_OPEN = false;
  let previewWarmTimer = 0;
  async function openPreview(url, info, galleryName, anchor, listMeta = {}, opts = {}) {
    const seq = ++requestSequence;
    const key = postKey(info);
    openingKey = key;
    activePost = replyTarget = editTarget = displayedCommentState = null;
    selectedCommentPage = 1;
    const wasOpen = !!overlay?.classList.contains('dc-visible');
    openOverlay();
    if (!pvLayers.includes('preview')) pvPush('preview');
    if (!showPostSkeleton(galleryName || (opts.fromAlarm ? '알림' : ''), anchor, listMeta)) showStatus('게시글을 불러오는 중...', galleryName || (opts.fromAlarm ? '알림' : ''));

    try {
      // 글이 이미 캐시에 있어도 열리는 애니메이션(약 0.26초)이 끝날 때까지 본문/댓글 렌더링을 미룬다.
      // 애니메이션 도중 큰 DOM을 만들면 프레임이 끊긴다. 네트워크가 더 오래 걸리면 추가 지연은 없다.
      const [post] = await Promise.all([
        fetchPostHtml(info, { skipIf: () => openingKey !== key, urgent: true }),
        wasOpen ? null : sleep(270)
      ]);
      if (seq !== requestSequence) return;
      activePost = post;
      // 본문 이미지가 있으면 그 이미지(앞 2장)를 먼저 받고 댓글을 요청한다. 본문 이미지가 없으면 기다림 없이 바로 요청.
      // (디시콘·댓글 이미지는 우선순위 대상이 아니다 — preloadPostImages 는 디시콘을 제외하고 댓글 이미지는 lazy/low)
      const cmtPromise = waitFirstImages(post).then(() => fetchCommentPageCached(info, 1, true, 30000, true));
      cmtPromise.catch(() => {});
      captureMemberNick(post);
      saveReadPost(info);
      // 미리보기가 열리고 3초 뒤, 가벼운 토큰만 미리 받는다 (등록용 인증 키 + Turnstile 스크립트/설정).
      // 챌린지(사람 확인 토큰)는 여기서 돌리지 않는다 — 그건 댓글 입력창에 포커스할 때 시작한다.
      clearTimeout(previewWarmTimer);
      if (WARM_ON_OPEN) previewWarmTimer = setTimeout(() => {
        if (seq !== requestSequence || openingKey !== key || !activePost?.info) return;
        warmWriteTokens();
      }, 3000);
      if (anchor) anchor.setAttribute('data-dc-preview-read', '1');
      // 알림에서 연 글은 현재 보고 있는 갤러리와 무관하므로, 글 페이지에서 읽은 갤러리 이름을 쓴다
      const shownGallery = galleryName || normalizeGalleryName(post.galleryName) || post.info.id;
      renderPost(post, url, shownGallery, listMeta);
      await nextFrame();   // 본문을 먼저 그리고, 댓글은 다음 프레임에 (한 프레임에 몰리지 않게)
      if (seq !== requestSequence) return;
      // 열 때마다 댓글을 새로 받는다. 이전에 받은 댓글이 있으면 먼저 보여주고(깜빡임 방지),
      // 최신 댓글이 도착하면 교체한다.
      const staleFirst = getCache(commentCache, commentPageKey(info, 1));
      updateComments(staleFirst
        ? { ...staleFirst, currentPage: 1, loading: true, error: '' }
        : { comments: [], currentPage: 1, totalPages: 1, loading: true, message: '댓글을 불러오는 중...' });

      try {
        // 이미지를 기다리지 않고, 이미 날아간(또는 도착한) 댓글 요청 결과를 바로 쓴다
        const result = await cmtPromise;
        if (seq === requestSequence) {
          selectedCommentPage = Math.max(1, result.currentPage || 1);
          updateComments({ ...result, loading: false });
          // 열린 뒤 자동으로 사람 확인(Turnstile)을 미리 돌리지 않는다.
          // 글·댓글이 다 뜬 약 2초 뒤에 챌린지가 돌면서 메인 스레드가 약 3초간 멈췄다(스크롤·터치 무반응).
          // 사람 확인은 댓글 입력창에 포커스할 때(focusin) 또는 등록을 누를 때만 시작한다.
          if (opts.focusComments) {
            // 댓글 알림이면 댓글 영역이 보이도록 이동
            const panel = overlay.querySelector('#dc-preview-panel'), cm = overlay.querySelector('#dc-preview-comments');
            if (panel && cm) panel.scrollTo({ top: Math.max(0, cm.offsetTop - 12), behavior: 'smooth' });
          }
        }
      } catch (err) {
        if (seq === requestSequence) {
          const msg = err.message || '댓글을 불러오지 못했습니다.';
          // 갱신에 실패해도 이전에 받은 댓글은 그대로 보여준다.
          updateComments(staleFirst
            ? { ...staleFirst, currentPage: 1, loading: false, error: msg }
            : { comments: [], currentPage: 1, totalPages: 1, loading: false, error: msg, message: msg });
        }
      }
    } catch (err) {
      if (seq === requestSequence) showStatus(err.message || '게시글을 불러오지 못했습니다.', galleryName);
    }
  }

  // ── 글 추천/비추천 (원본 모바일 화면과 같은 요청) ──
  //   추천   : POST /ajax/recommend     type=recommend_join
  //   비추천 : POST /ajax/nonrecommend  type=nonrecommend_join
  const REC_KINDS = {
    up:   { btn: '#dc-preview-recommend',    url: 'https://m.dcinside.com/ajax/recommend',    type: 'recommend_join',    label: '추천',   doneLabel: '추천함',   total: 'total',    done: 'done',    okMsg: '추천했습니다.' },
    down: { btn: '#dc-preview-nonrecommend', url: 'https://m.dcinside.com/ajax/nonrecommend', type: 'nonrecommend_join', label: '비추천', doneLabel: '비추천함', total: 'nonTotal', done: 'nonDone', okMsg: '비추천했습니다.' }
  };
  let recommending = false, recStatusTimer = 0;

  function setRecStatus(message, isError = false, autoClear = 0) {
    const el = overlay?.querySelector('#dc-preview-rec-status');
    if (!el) return;
    clearTimeout(recStatusTimer);
    el.textContent = message || '';
    el.style.color = isError ? '#ffb3b3' : 'rgba(255,255,255,.8)';
    if (message && autoClear) recStatusTimer = setTimeout(() => { if (el.textContent === message) el.textContent = ''; }, autoClear);
  }

  function renderRecommend(post) {
    const rec = post?.recommend || {};
    for (const k of Object.values(REC_KINDS)) {
      const btn = overlay?.querySelector(k.btn);
      if (!btn) continue;
      const done = !!rec[k.done];
      btn.disabled = false;
      btn.dataset.done = done ? '1' : '0';
      btn.querySelector('.dc-rec-label').textContent = done ? '완료' : (k === REC_KINDS.down ? '비추' : '개념');
      btn.querySelector('.dc-rec-count').textContent = rec[k.total] == null ? '' : Number(rec[k.total]).toLocaleString('ko-KR');
      btn.title = done ? k.doneLabel : k.label;
    }
    const mem = overlay?.querySelector('#dc-preview-rec-member');
    if (mem) {
      mem.style.display = rec.member == null ? 'none' : 'inline-flex';
      const b = mem.querySelector('b');
      if (b) b.textContent = rec.member == null ? '' : Number(rec.member).toLocaleString('ko-KR');
    }
    setRecStatus('');
  }

  async function submitRecommend(kind = 'up') {
    const K = REC_KINDS[kind];
    if (recommending || !K || !activePost?.info) return;
    const post = activePost, info = post.info;
    if (post.recommend?.[K.done]) return setRecStatus(`이미 ${K.label}한 글입니다.`, false, 2500);
    recommending = true;
    overlay?.querySelectorAll('#dc-preview-recommend,#dc-preview-nonrecommend').forEach(b => { b.disabled = true; });
    setRecStatus(`${K.label}하는 중...`);
    try {
      let meta = post.formMeta;
      if (!meta?.csrf) meta = (await fetchPostHtml(info)).formMeta;
      if (!meta?.csrf) throw new Error('CSRF 토큰을 찾지 못했습니다. 원문 페이지에서 로그인 상태를 확인해주세요.');
      const postUrl = meta.postUrl || getMobilePostUrl(info);
      // 원본 화면과 같은 요청을 보낸다. 서버가 인증 키를 요구하며 거부하면, 댓글 등록처럼 /ajax/access 로 키를 받아 한 번 더 보낸다.
      const send = async (conKey = '') => {
        const body = { type: K.type, id: info.id, no: info.no };
        if (conKey) body.con_key = conKey;
        const res = await authedRequest({
          method: 'POST', sameOrigin: true, url: K.url, referrer: postUrl, timeout: 15000, urgent: true,
          data: new URLSearchParams(body).toString(),
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Accept: 'application/json, text/javascript, */*; q=0.01',
            'X-CSRF-TOKEN': meta.csrf, 'X-Requested-With': 'XMLHttpRequest', Origin: 'https://m.dcinside.com', Referer: postUrl
          }
        }, COMMENT_GAP, null);
        const raw = String(res.responseText || res.response || '').trim();
        const json = parseJsonMaybe(raw);
        const isObj = !!json && typeof json === 'object';
        const msg = isObj ? ([json.cause, json.msg, json.message].find(v => typeof v === 'string' && v.trim()) || '') : '';
        const okVal = v => v === true || v === 1 || v === '1' || v === 'true' || v === 'success' || v === 'ok';
        const ok = isObj && (okVal(json.result) || okVal(json.success) || okVal(json.status));
        return { ok, msg: msg.trim(), json, raw, status: res.status };
      };
      let r = null;
      const viaFrame = false;   // 원문 화면을 불러와 버튼을 누르는 방식은 쓰지 않는다. 아이콘만 쓰고 추천 요청은 여기서 직접 보낸다.
      r = await send();
      if (!viaFrame && !r.ok && !/이미/.test(r.msg)) {
        // 원본이 어떤 인증 이름을 쓰는지 확정할 수 없어, 후보를 차례로 시도한다
        const tokens = kind === 'up' ? ['recommend', 'recommend_join', 'recomm', 'recomm_join', 'recommend_submit', 'rec_join'] : ['nonrecommend', 'nonrecommend_join', 'nonrecomm', 'nonrecomm_join', 'nonrecommend_submit'];
        for (const tk of tokens) {
          const key = await requestAccessBlockKey(postUrl, meta.csrf, tk, null, true).catch(() => '');
          if (!key) continue;
          try { document.cookie = `cmtw_chk=${key}; path=/; expires=${new Date(Date.now() + 3 * 60 * 1000).toUTCString()}; domain=.dcinside.com;`; } catch (_) {}
          r = await send(key);
          if (r.ok || /이미/.test(r.msg)) break;
        }
      }
      const { json, msg } = r;
      const ok = r.ok;
      const rec = post.recommend || (post.recommend = { total: null, member: null, done: false, nonTotal: null, nonDone: false });
      if (ok) {
        if (json && Number.isFinite(Number(json.recommend ?? json.total ?? json.count)) && kind === 'up') rec[K.total] = Number(json.recommend ?? json.total ?? json.count);
        else if (rec[K.total] != null) rec[K.total] += 1;
        if (kind === 'up' && json?.member && rec.member != null) rec.member += 1;
        rec[K.done] = true;
        if (activePost === post) { renderRecommend(post); setRecStatus(msg || K.okMsg, false, 3500); }
        return;
      }
      // 이미 한 글이면 버튼도 '~함'으로 표시
      if (/이미/.test(msg)) rec[K.done] = true;
      if (activePost === post) {
        renderRecommend(post);
        setRecStatus(msg || `${K.label}하지 못했습니다.`, true);
      }
    } catch (err) {
      if (activePost === post) {
        renderRecommend(post); setRecStatus(err?.message || `${K.label} 중 오류가 발생했습니다.`, true);
      }
    } finally {
      recommending = false;
      if (activePost === post) overlay?.querySelectorAll('#dc-preview-recommend,#dc-preview-nonrecommend').forEach(b => { b.disabled = false; });
    }
  }

  // 공유 줄: 공유만 바로 동작(공유 시트/주소 복사). 나머지는 원문 페이지를 열어 거기서 진행하도록 안내한다.
  async function handleRecTool(kind) {
    const url = overlay?.querySelector('#dc-preview-original')?.href || '';
    if (!activePost?.info || !url) return;
    if (kind === 'share') {
      try { if (navigator.share) { await navigator.share({ title: activePost.title || document.title, url }); return; } }
      catch (err) { if (err?.name === 'AbortError') return; }
      try { await navigator.clipboard.writeText(url); setRecStatus('글 주소를 복사했습니다.', false, 3000); }
      catch (_) { setRecStatus('주소를 복사하지 못했습니다.', true, 3000); }
      return;
    }
    const names = { hotrec: '실베추', repost: '펌', scrap: '스크랩', report: '신고' };
    setRecStatus(`${names[kind] || '이 기능'}은(는) 원문 페이지에서 진행해 주세요.`, false, 4000);
    try { window.open(url, '_blank', 'noopener,noreferrer'); } catch (_) {}
  }

  function setWriteStatus(message, isError = false) {
    const el = overlay?.querySelector('#dc-preview-write-status');
    if (!el) return;
    el.textContent = message || '';
    el.style.color = '';   // 색은 CSS(테마별)가 정한다 — 인라인 흰색이 라이트모드에서 글자를 가렸다
    if (isError) el.setAttribute('data-err', '1'); else el.removeAttribute('data-err');
  }

  const showVerifyHelp = (show = true) => {
    const el = overlay?.querySelector('#dc-preview-verify');
    if (el) el.style.display = show ? 'block' : 'none';
  };

  // 답글을 쓰는 동안 입력창을 대상 댓글 바로 밑에 붙여서, 댓글을 읽으면서 쓸 수 있게 한다.
  function parkWriter() {
    const w = overlay?.querySelector('#dc-preview-writer');
    const home = overlay?.querySelector('#dc-preview-comments');
    if (!w || !home) return;
    if (w.parentElement !== home) moveWriterSafely(() => home.appendChild(w));   // 원래 자리: 댓글 목록 맨 아래
    w.removeAttribute('data-inline');                                            // 원래 모양
  }

  function placeWriter() {
    const w = overlay?.querySelector('#dc-preview-writer');
    if (!w) return;
    const id = (editTarget || replyTarget)?.id;
    const item = id && /^\d+$/.test(id) ? overlay.querySelector(`#dc-preview-comment-list [data-comment-id="${id}"]`) : null;
    const content = item && Array.from(item.children).find(c => c.classList.contains('dc-preview-comment-text'));
    if (!content) { parkWriter(); return; }
    if (content.nextElementSibling !== w) moveWriterSafely(() => content.after(w));
    w.setAttribute('data-inline', '1');
  }

  // DOM을 옮기면 안에 있는 사람 확인(iframe)이 다시 불려오므로, 이미 떠 있던 확인은 비우고 나중에 다시 시작한다.
  function moveWriterSafely(move) {
    // DOM을 옮기면 위젯(iframe)이 다시 불러와지므로 위젯은 비우되, 받아 둔 토큰은 그대로 유지한다.
    const keep = tsToken ? { tsToken, tsState, tsTokenAt, tsRenderedAt, tokenUses } : null;
    if (tsWidgetId !== null || tsToken) resetHumanCheck();
    move();
    if (keep) { tsToken = keep.tsToken; tsState = keep.tsState; tsTokenAt = keep.tsTokenAt; tsRenderedAt = keep.tsRenderedAt; tokenUses = keep.tokenUses; }
  }

  function setReplyTarget(id, writer, rootId = '') {
    if (!id || !/^\d+$/.test(String(id))) return setWriteStatus('이 댓글의 번호를 확인하지 못해 대댓글을 지정할 수 없습니다.', true);
    if (editTarget) { editTarget = null; const i0 = overlay?.querySelector('#dc-preview-comment-input'); if (i0) i0.value = ''; const s0 = overlay?.querySelector('#dc-preview-submit'); if (s0) s0.textContent = '등록'; }
    replyTarget = { id: String(id), writer: norm(writer) || '댓글', rootId: /^\d+$/.test(String(rootId || '')) ? String(rootId) : '' };
    const target = overlay?.querySelector('#dc-preview-reply-target');
    const label = overlay?.querySelector('#dc-preview-reply-target-text');
    if (target && label) { label.textContent = `${replyTarget.writer} 님에게 답글 작성 중`; target.style.display = 'block'; }
    placeWriter();
    const input = overlay?.querySelector('#dc-preview-comment-input');
    if (input) { input.placeholder = `${replyTarget.writer} 님에게 답글을 입력하세요.`; input.focus(); raiseCommentWriterToMax(input); }
    setWriteStatus('대댓글 작성 대상이 지정되었습니다.');
  }

  function findCommentById(list, id) {
    for (const c of (list || [])) {
      if (String(c.id) === String(id)) return c;
      const r = findCommentById(c.replies, id);
      if (r) return r;
    }
    return null;
  }

  // 댓글 수정: 입력창을 그 댓글 밑으로 옮기고 원래 글자를 채운다. 보내면 mode=com_modify 로 등록한다.
  function setEditTarget(btn) {
    const id = btn?.dataset?.editId;
    if (!id || !/^\d+$/.test(id) || !activePost?.info) return;
    const comment = findCommentById(displayedCommentState?.comments, id);
    if (!comment || !comment.canModify) return setWriteStatus('이 댓글은 수정할 수 없습니다.', true);
    if (comment.modifyUntil && Date.now() >= comment.modifyUntil) { btn.remove(); return setWriteStatus('수정 가능한 시간이 지났습니다.', true); }
    let guestNick = '', guestPw = '';
    if (comment.isGuest) {   // 유동 댓글은 쓸 때 정한 비밀번호가 필요하다
      guestPw = window.prompt('댓글 비밀번호를 입력해 주세요.') || '';
      if (!guestPw) return;
      guestNick = norm(String(comment.writerLabel || '').replace(/\s*[(（][^)）]*[)）]\s*$/, '')) || 'ㅇㅇ';
    }
    replyTarget = null;
    editTarget = { id: String(id), text: String(comment.modifyText || '').trim(), guestNick, guestPw };
    const target = overlay?.querySelector('#dc-preview-reply-target');
    const label = overlay?.querySelector('#dc-preview-reply-target-text');
    if (target && label) { label.textContent = '댓글 수정 중'; target.style.display = 'block'; }
    setSelectedCon(null, true); closeDcconPanel();
    placeWriter();
    const input = overlay?.querySelector('#dc-preview-comment-input');
    const submit = overlay?.querySelector('#dc-preview-submit');
    if (submit) submit.textContent = '수정';
    if (input) {
      input.value = comment.modifyText;
      input.placeholder = '수정할 내용을 입력하세요.';
      try { input.dispatchEvent(new Event('input', { bubbles: true })); } catch (_) {}
      input.focus(); raiseCommentWriterToMax(input);
    }
    setWriteStatus('댓글을 수정합니다. 고친 뒤 [수정]을 누르세요.');
  }

  function cancelReplyTarget() {
    const wasEdit = !!editTarget;
    replyTarget = editTarget = null;
    const target = overlay?.querySelector('#dc-preview-reply-target');
    const input = overlay?.querySelector('#dc-preview-comment-input');
    if (target) target.style.display = 'none';
    if (input) { input.placeholder = '댓글을 입력하세요.'; if (wasEdit) input.value = ''; }
    if (wasEdit) { const sb = overlay?.querySelector('#dc-preview-submit'); if (sb) sb.textContent = '등록'; }
    placeWriter();
    setWriteStatus('댓글 작성 모드입니다.');
  }

  function resetCommentWriter() {
    if (!overlay) return;
    // 댓글 내용만 비우고, 닉네임/비밀번호는 저장된 값을 다시 채운다.
    const commentInput = overlay.querySelector('#dc-preview-comment-input');
    if (commentInput) commentInput.value = '';
    setSelectedCon(null, true); closeDcconPanel();
    dcconBig = false; overlay.querySelector('#dc-preview-con-big')?.classList.remove('on');
    dcconDouble = false; dblFirst = null; overlay.querySelector('#dc-preview-con-dbl')?.classList.remove('on');
    applyGuestCred();
    const submit = overlay.querySelector('#dc-preview-submit');
    if (submit) { submit.disabled = false; submit.textContent = '등록'; }
    replyTarget = editTarget = null; commentSubmitting = false; tsFirstFocusAt = 0;
    resetHumanCheck();
    const target = overlay.querySelector('#dc-preview-reply-target');
    if (target) target.style.display = 'none';
    placeWriter();
    showVerifyHelp(false);
    setWriteStatus(modeHint());
  }

  async function submitPreviewComment() {
    if (commentSubmitting) return;
    if (!activePost?.info) return setWriteStatus('게시글 정보를 확인할 수 없습니다.', true);

    const input = overlay?.querySelector('#dc-preview-comment-input');
    const nickInput = overlay?.querySelector('#dc-preview-guest-nick');
    const pwInput = overlay?.querySelector('#dc-preview-guest-pw');
    const submit = overlay?.querySelector('#dc-preview-submit');
    if (!input || !submit) return;

    const con = selectedCon;
    const editing = editTarget;   // 댓글 수정 중이면 원래 댓글의 닉네임/비밀번호(유동)를 쓴다
    const text = con ? dcconMemo(con) : input.value.trim();
    // 고닉(로그인) 모드에서는 입력칸에 값이 있어도 보내지 않는다.
    const isGuestMode = writeMode === 'guest';
    const nick = editing ? editing.guestNick : (isGuestMode ? (nickInput?.value.trim() || '') : '');
    const pw = editing ? editing.guestPw : (isGuestMode ? (pwInput?.value || '') : '');

    if (editing && con) return setWriteStatus('댓글 수정은 글자로만 할 수 있습니다. (디시콘 선택을 해제해 주세요)', true);
    if (!text) { setWriteStatus('댓글 내용을 입력해주세요.', true); return input.focus(); }
    if (editing && text === editing.text) return setWriteStatus('고친 내용이 없습니다.', true);
    if (!con && text.length > 2000) return setWriteStatus('댓글은 2000자 이내로 입력해주세요.', true);
    if (!editing && isGuestMode && (!nick || !pw)) return setWriteStatus('유동 모드는 닉네임과 비밀번호를 모두 입력해야 합니다. (로그인 계정으로 쓰려면 고닉으로 전환)', true);

    // 토큰이 없으면 먼저 받고, 받으면 자동으로 등록한다.
    if (tsToken && Date.now() - tsTokenAt > TOKEN_MAX_AGE) resetHumanCheck();   // 오래된 토큰은 버리고 새로 받는다
    const isAuto = humanAutoRetry; humanAutoRetry = false;
    if (!tsToken && location.hostname === 'm.dcinside.com') {
      tsWaiting = true;
      humanChecking ? setWriteStatus('사람 확인이 끝나면 자동으로 등록됩니다.') : startHumanCheck(activePost.info);
      return;
    }

    const human = tsToken
      ? { token: tsToken, state: tsState, tokenMs: Math.max(0, tsTokenAt - tsRenderedAt), focusMs: Math.max(0, Date.now() - (tsFirstFocusAt || tsRenderedAt)) }
      : { token: '', state: '', tokenMs: '', focusMs: '' };
    let retryWithHuman = false, dropToken = false;
    const targetPage = Math.max(1, Number(selectedCommentPage || 1));

    commentSubmitting = true; submit.disabled = true; submit.textContent = editing ? '수정 중…' : '등록 중…';
    showVerifyHelp(false); setWriteStatus(editing ? '댓글을 수정하고 있습니다.' : '댓글을 등록하고 있습니다.');

    try {
      const result = await writePreviewComment(activePost.info, text, replyTarget?.id || '', nick, pw, human, targetPage, con, replyTarget?.rootId || '', false, editing?.id || '');
      if (!result.ok) {
        const message = result.message || '댓글 등록에 실패했습니다.';
        // 토큰을 보냈는데 실패 → 그 토큰은 버린다(다음 등록 때 새로 받음). 사람 확인 때문이면 지금 새로 받아 한 번만 자동 재등록.
        if (human.token) {
          dropToken = true;
          if (tokenUses > 0 && HUMAN_REQ_RE.test(message)) tokenReusable = false;   // 한 번 쓴 토큰이 거부됨 → 서버는 토큰을 한 번만 허용
          if (!isAuto && HUMAN_REQ_RE.test(message)) {
            resetHumanCheck(); retryWithHuman = true; tsWaiting = true; humanAutoRetry = true;
            setWriteStatus('사람 확인 토큰이 만료돼 새로 받습니다. 끝나면 자동으로 다시 등록합니다.');
            startHumanCheck(activePost.info);
            return;
          }
        } else if (!humanNeeded && HUMAN_REQ_RE.test(message)) {
          humanNeeded = true; retryWithHuman = true; tsWaiting = true; humanAutoRetry = true;
          setWriteStatus('사람 확인이 필요합니다. 확인이 끝나면 자동으로 다시 등록합니다.');
          startHumanCheck(activePost.info);
          return;
        }
        setWriteStatus(message, true);
        if (/인증|보안|captcha|robot|로그인|차단|접근/i.test(message)) showVerifyHelp(true);
        return;
      }

      // 토큰 재사용 여부 학습: 같은 토큰으로 두 번째 성공이면 재사용 가능, 재사용이 거부된 적이 있으면 성공 직후 바로 폐기
      if (human.token) {
        tokenUses++;
        if (tokenUses >= 2) tokenReusable = true;
        else if (tokenReusable === false) dropToken = true;
      }
      // 닉네임/비밀번호는 지우지 않고 유지한다.
      if (con) setSelectedCon(null, true); else input.value = '';
      cancelReplyTarget(); showVerifyHelp(false);
      // 등록 확인 과정에서 이미 목록을 새로 받았다면 다시 요청하지 않는다.
      if (!result.refreshed) clearCommentCacheForPost(activePost.info);

      const info = { ...activePost.info }, seq = requestSequence;
      const applyList = (r) => {
        if (seq === requestSequence && activePost && samePost(activePost.info, info)) {
          selectedCommentPage = Math.max(1, r.currentPage || targetPage);
          updateComments({ ...r, loading: false });
          setWriteStatus(editing ? '댓글이 수정되었습니다.' : '댓글 등록이 완료되었습니다.');
        }
      };
      if (result.page) {
        applyList(result.page);   // 응답에 목록이 있었으면 추가 요청 없이 바로 반영
      } else {
        // 목록 갱신은 기다리지 않고 뒤에서 진행 → 등록 버튼/입력창이 곧바로 풀린다
        setWriteStatus(editing ? '댓글이 수정되었습니다. 목록을 갱신합니다.' : '댓글이 등록되었습니다. 목록을 갱신합니다.');
        fetchCommentPageCached(info, targetPage, !result.refreshed, 0, true)
          .then(applyList)
          .catch(() => {
            if (seq === requestSequence) setWriteStatus('등록 요청은 성공했지만 댓글 목록 갱신에 실패했습니다. 다시 불러와 확인해주세요.', true);
          });
      }
    } catch (err) {
      if (activePost?.info) guestSessionCache.delete(postKey(activePost.info));
      dropToken = !!human.token;
      const message = err?.message || '댓글 등록 중 오류가 발생했습니다.';
      setWriteStatus(message, true);
      if (/인증|보안|captcha|robot|로그인|csrf|토큰|접근/i.test(message)) showVerifyHelp(true);
    } finally {
      commentSubmitting = false; if (dropToken && !retryWithHuman) resetHumanCheck();   // 성공하면 토큰을 유지, 실패했을 때만 폐기 tsFirstFocusAt = Date.now();
      if (submit) { submit.disabled = false; submit.textContent = editTarget ? '수정' : '등록'; }
    }
  }

  function onTitleClick(e) {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    // 목록의 글 한 줄은 어디를 눌러도 똑같이 미리보기가 열린다 (제목·글쓴이/날짜 줄·댓글수·여백 모두).
    // 글 링크가 아닌 링크(글쓴이 프로필 등)와 버튼/입력 요소는 그대로 둔다.
    const tgt = e.target;
    const row = tgt.closest?.('ul.gall-detail-lst > li, table.gall_list tbody > tr');
    let anchor = tgt.closest('a');
    let isTarget;
    if (row && !tgt.closest('button,input,select,textarea,label')) {
      if (anchor && !getPostInfo(anchor.href)) {
        // 제목 오른쪽 빈 영역·댓글수 칸은 주소가 비었거나 '#'인 링크인 경우가 있어 줄 터치로 취급한다.
        const h = (anchor.getAttribute('href') || '').trim();
        if (h && h !== '#' && !/^javascript:/i.test(h) && !anchor.matches('.rt,.lt')) return;
        anchor = null;
      }
      if (!anchor) {
        anchor = [...row.querySelectorAll('a.lt,a.subject,a.subjectin,.gall_tit a[href],a[href]')].find(a => a.href && getPostInfo(a.href)) || null;
      }
      isTarget = !!anchor;
    }
    if (!anchor?.href || !isDcinsideUrl(anchor.href) || (anchor.target && anchor.target !== '_self')) return;
    if (isTarget === undefined) {
      const container = anchor.closest('.gall_tit,.gall_subject,.gall-detail-lnktb');
      isTarget = anchor.matches('a.lt,a.subject,a.subjectin,a.subject-add') || !!(container && container.querySelector('.subjectin,.subject-add'));
    }
    if (!isTarget) return;
    const info = getPostInfo(anchor.href);
    if (!info) return;

    e.preventDefault(); e.stopPropagation();
    // 방금 끝난 좌우 스와이프의 손가락 뗌으로 생긴 클릭이면 미리보기를 열지 않는다
    if (DCC_BRIDGE.swipedRecently()) return;
    // 이 핸들러가 클릭을 가로채므로, 열려 있던 알림창/갤러리 메뉴는 여기서 직접 닫는다
    DCC_BRIDGE.closeFloating();
    openPreview(new URL(anchor.href, location.href).href, info, getGalleryName(info), anchor, extractListMeta(anchor));
  }

  function init() {
    if (!document.body) return requestAnimationFrame(init);
    ensureStyles(); startReadObserver();
    runIdle(() => { try { createOverlay(); } catch (_) {} }, 2500);   // 첫 열기에서 미리보기 DOM을 만드는 비용을 미리 치러 둔다
    document.addEventListener('click', onTitleClick, true);
    window.addEventListener('popstate', onPvPop, true);
    // 누르는 순간 글 본문을 미리 요청해 열리는 속도를 앞당긴다
    // 스크롤하려고 댄 손가락에는 요청을 보내지 않는다: 잠깐(100ms) 가만히 눌렀을 때만 보내고, 움직이거나 스크롤이 시작되면 취소한다.
    let pressTimer = 0, pressX = 0, pressY = 0;
    // 이동/스크롤 감시 리스너는 누르고 있는 동안(타이머가 살아 있는 100ms)에만 건다: 평소 페이지 스크롤·터치 이동마다 문서 전체 리스너가 돌던 것을 없앤다.
    const CAPP = { capture: true, passive: true };
    let moveBound = false;
    const unbindMove = () => {
      if (!moveBound) return; moveBound = false;
      document.removeEventListener('touchmove', onPressMove, CAPP);
      document.removeEventListener('pointermove', onPressMove, CAPP);
      window.removeEventListener('scroll', clearPress, CAPP);
    };
    const bindMove = () => {
      if (moveBound) return; moveBound = true;
      document.addEventListener('touchmove', onPressMove, CAPP);
      document.addEventListener('pointermove', onPressMove, CAPP);
      window.addEventListener('scroll', clearPress, CAPP);
    };
    let pressMoved = false, lastScrollAt = 0;
    window.addEventListener('scroll', () => { lastScrollAt = Date.now(); }, { capture: true, passive: true });
    const clearPress = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = 0; } unbindMove(); };
    const onPressPrefetch = (e) => {
      try {
        if (e.type === 'pointerdown' && e.pointerType === 'touch') return;   // 터치는 touchstart 가 같이 오므로 한 번만 처리한다
        const tgt = e.target;
        if (!tgt?.closest || tgt.closest('#dc-preview-overlay')) return;
        const row = tgt.closest('tr.ub-content,li,.gall-detail-lnktb');
        const a = tgt.closest('a[href]') || row?.querySelector('a.lt,a.subject,a.subjectin,.gall_tit a[href],a[href]');
        if (!a?.href || !isDcinsideUrl(a.href)) return;
        const info = getPostInfo(a.href);
        if (!info) return;
        const p = e.touches?.[0] || e;
        pressX = p.clientX || 0; pressY = p.clientY || 0;
        clearPress(); pressMoved = false;
        pressTimer = setTimeout(() => {   // 드래그·스크롤 중이면 미리 받지 않는다
          pressTimer = 0; unbindMove();
          if (pressMoved || Date.now() - lastScrollAt < 200) return;
          prefetchPost(info);
        }, 120);
        bindMove();
      } catch (_) {}
    };
    const onPressMove = (e) => {
      if (!pressTimer) return;
      const p = e.touches?.[0] || e;
      if (Math.abs((p.clientX || 0) - pressX) > 4 || Math.abs((p.clientY || 0) - pressY) > 4) { pressMoved = true; clearPress(); }
    };
    document.addEventListener('pointerdown', onPressPrefetch, { capture: true, passive: true });
    document.addEventListener('touchstart', onPressPrefetch, { capture: true, passive: true });
    for (const ev of ['pointercancel', 'touchcancel']) document.addEventListener(ev, clearPress, { capture: true, passive: true });
    // 미리보기·확대 이미지 창이 열려 있는 동안엔 화면 전체가 두 손가락으로 확대되지 않게 막는다
    const zoomLocked = () => !!(overlay?.classList.contains('dc-visible') || lightbox?.style.display === 'flex');
    // 문서 전체 touchmove(passive:false)는 모든 스크롤 시작을 메인 스레드 응답에 묶어 버벅임의 근본 원인이 되므로 제거.
    // 두 손가락 확대 방지는 #dc-preview-overlay/#dc-preview-panel 의 touch-action:pan-x pan-y 와 아래 gesture* 이벤트가 맡는다.
    for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) {
      document.addEventListener(ev, e => { if (zoomLocked() && e.cancelable) e.preventDefault(); }, { passive: false, capture: true });
    }
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (nickPopCtx) closeNickPop();
        else if (cmtMenuCtx) closeCmtMenu();
        else if (lightbox?.style.display === 'flex') closeLightbox();
        else if (overlay?.classList.contains('dc-visible')) closePreview();
      }
    });
  }

  init();
})();

})();
