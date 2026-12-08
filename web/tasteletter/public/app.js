// 화면 그리기, 화면 전환, 이벤트. 배정은 index.html <head>의 스크립트가 끝낸 상태(window.TL)입니다.
// 이벤트 이름과 속성의 정본은 web/tasteletter-tracking-plan.md 입니다.
(function () {
  'use strict';

  var config = window.TL_CONFIG || {};
  var copy = window.TL_COPY || {};
  var creators = Array.isArray(window.TL_CREATORS) ? window.TL_CREATORS : [];
  var TL = window.TL;
  var state = TL.state;

  var POSTHOG_SRC = 'vendor/posthog-1.457.11.js';
  var WISHES_VIEWED_MS = 2000;
  var EAGER_IMAGES = 4;

  // ---------- 이벤트 ----------
  // SDK가 준비되기 전 이벤트는 메모리 대기열에 담았다가 준비되면 보냅니다(그전에 페이지를 닫으면 사라집니다).
  var queue = [];
  var posthog = null;

  function track(name, extra, options) {
    if (!config.posthogKey || !config.posthogHost) return;
    var props = { variant: state.variant };
    if (state.variant === 'B') props.creator = state.creator;
    if (extra) {
      for (var k in extra) props[k] = extra[k];
    }
    var opts = { send_instantly: true };
    if (options && options.beacon) opts.transport = 'sendBeacon';
    if (posthog) {
      posthog.capture(name, props, opts);
    } else {
      queue.push([name, props, opts]);
    }
  }

  function loadPosthog() {
    if (!config.posthogKey || !config.posthogHost) return;
    var script = document.createElement('script');
    script.src = POSTHOG_SRC;
    script.async = true;
    script.onload = function () {
      var ph = window.posthog;
      if (!ph || typeof ph.init !== 'function') return;
      ph.init(config.posthogKey, {
        api_host: config.posthogHost,
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        disable_session_recording: true,
        persistence: 'localStorage',
        mask_personal_data_properties: true,
        person_profiles: 'identified_only',
        advanced_disable_flags: true,
      });
      posthog = ph;
      var pending = queue;
      queue = [];
      pending.forEach(function (e) { posthog.capture(e[0], e[1], e[2]); });
    };
    document.head.appendChild(script);
  }

  // ---------- 그리기 도우미 ----------
  function lookup(path) {
    return path.split('.').reduce(function (obj, key) {
      return obj == null ? undefined : obj[key];
    }, copy);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    // 문구는 글자 그대로 넣습니다. \n은 CSS(white-space: pre-line)가 줄바꿈으로 보여 줍니다.
    if (text != null) node.textContent = text;
    return node;
  }

  function formatPrice(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '원';
  }

  function applyCopy() {
    document.querySelectorAll('[data-copy]').forEach(function (node) {
      var text = lookup(node.getAttribute('data-copy'));
      if (typeof text === 'string') node.textContent = text;
    });
    document.querySelectorAll('[data-href]').forEach(function (node) {
      var url = config[node.getAttribute('data-href')];
      if (url) node.setAttribute('href', url);
      else node.hidden = true;
    });
  }

  function renderA() {
    var list = document.getElementById('a-steps');
    ((copy.a && copy.a.steps) || []).forEach(function (step) {
      var item = el('li', 'step');
      item.appendChild(el('p', 'step-title', step.title));
      item.appendChild(el('p', 'step-body', step.body));
      list.appendChild(item);
    });
  }

  function wishImage(wish, index) {
    var frame = el('div', 'wish-photo');
    var img = document.createElement('img');
    img.alt = wish.name;
    img.decoding = 'async';
    img.loading = index < EAGER_IMAGES ? 'eager' : 'lazy';
    img.onerror = function () {
      // 사진을 못 불러오면 상품 이름을 보여 줍니다.
      frame.textContent = '';
      frame.classList.add('is-broken');
      frame.appendChild(el('span', 'wish-photo-fallback', wish.name));
    };
    img.src = wish.image;
    frame.appendChild(img);
    return frame;
  }

  // B의 위시는 B일 때만 그립니다(A는 사진을 받지 않습니다).
  function renderB() {
    var creator = creators.filter(function (c) { return c.id === TL.shownCreator; })[0];
    if (!creator) return;
    document.getElementById('b-title').textContent = creator.title;
    var list = document.getElementById('b-wishes');
    creator.wishes.forEach(function (wish, i) {
      var item = el('li', 'wish');
      item.appendChild(wishImage(wish, i));
      item.appendChild(el('p', 'wish-reason', wish.reason));
      item.appendChild(el('p', 'wish-meta', wish.name + ' · ' + formatPrice(wish.price)));
      list.appendChild(item);
    });
  }

  // ---------- 이유 선택 ----------
  function renderReasons() {
    var box = document.getElementById('reasons');
    var reasons = (copy.after && copy.after.reasons) || [];
    reasons.forEach(function (r) {
      var button = el('button', 'reason', r.label);
      button.type = 'button';
      button.setAttribute('data-reason', String(r.id));
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', function () { selectReason(r.id); });
      box.appendChild(button);
    });
    if (typeof state.reason === 'number') lockReasons(state.reason);
  }

  // 한 번 고르면 바꿀 수 없습니다. 다시 방문해도 고른 표시를 보여 주고 다시 보내지 않습니다.
  function lockReasons(id) {
    document.querySelectorAll('#reasons .reason').forEach(function (button) {
      var chosen = button.getAttribute('data-reason') === String(id);
      button.disabled = true;
      button.setAttribute('aria-pressed', chosen ? 'true' : 'false');
      if (chosen) button.classList.add('is-selected');
    });
    document.getElementById('reason-thanks').hidden = false;
  }

  function selectReason(id) {
    if (typeof state.reason === 'number') return;
    state.reason = id;
    TL.save();
    lockReasons(id);
    track('tasteletter_reason_selected', { reason: id });
  }

  // ---------- 화면 전환 ----------
  var mainScreen = document.getElementById('screen-main');
  var afterScreen = document.getElementById('screen-after');

  var mainScrollY = 0;

  // 처음 화면으로 돌아오면 보던 위치로 돌아갑니다.
  function show(screen) {
    var after = screen === 'after';
    if (after && !mainScreen.hidden) mainScrollY = window.scrollY;
    mainScreen.hidden = after;
    afterScreen.hidden = !after;
    document.documentElement.setAttribute('data-screen', screen);
    window.scrollTo(0, after ? 0 : mainScrollY);
  }

  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  function onCta() {
    cancelWishesViewed();
    if (!state.ctaSent) {
      state.ctaSent = true;
      TL.save();
      track('tasteletter_cta_tapped');
    }
    // 뒤로 가기(앱 안 브라우저의 화살표, 스와이프)로 처음 화면에 돌아오게 기록을 하나 쌓습니다.
    history.pushState({ tlScreen: 'after' }, '');
    show('after');
  }

  window.addEventListener('popstate', function (event) {
    var screen = event.state && event.state.tlScreen === 'after' ? 'after' : 'main';
    show(screen);
  });

  // ---------- 보임 이벤트 ----------
  // tasteletter_viewed: 첫 화면이 보일 때. 백그라운드에서 열렸다면 보이게 되는 순간.
  function onFirstVisible(callback) {
    if (document.visibilityState === 'visible') {
      callback();
      return;
    }
    function handler() {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', handler);
      callback();
    }
    document.addEventListener('visibilitychange', handler);
  }

  // tasteletter_wishes_viewed: B 화면이 보인 시간이 2초가 될 때. 숨겨진 시간은 빼고, 그전에 버튼을 누르면 보내지 않습니다.
  var wishesTimer = null;
  var wishesRemaining = WISHES_VIEWED_MS;
  var wishesStartedAt = 0;
  var wishesDone = false;

  function startWishesTimer() {
    if (wishesDone || wishesTimer !== null) return;
    wishesStartedAt = Date.now();
    wishesTimer = setTimeout(function () {
      wishesTimer = null;
      wishesDone = true;
      document.removeEventListener('visibilitychange', onWishesVisibility);
      track('tasteletter_wishes_viewed');
    }, wishesRemaining);
  }

  function pauseWishesTimer() {
    if (wishesTimer === null) return;
    clearTimeout(wishesTimer);
    wishesTimer = null;
    wishesRemaining = Math.max(0, wishesRemaining - (Date.now() - wishesStartedAt));
  }

  function onWishesVisibility() {
    if (document.visibilityState === 'visible') startWishesTimer();
    else pauseWishesTimer();
  }

  function cancelWishesViewed() {
    if (wishesDone) return;
    pauseWishesTimer();
    wishesDone = true;
    document.removeEventListener('visibilitychange', onWishesVisibility);
  }

  // ---------- 시작 ----------
  try {
    applyCopy();
    if (state.variant === 'B') renderB();
    else renderA();
    renderReasons();

    document.getElementById('cta').addEventListener('click', onCta);
    document.getElementById('app-link').addEventListener('click', function () {
      // 페이지를 떠나도 도착하게 sendBeacon으로 보냅니다.
      track('tasteletter_app_opened', null, { beacon: true });
    });

    // 새로 열면 항상 첫 화면에서 시작합니다(새로고침 때 남은 기록 무시).
    history.replaceState(null, '');
    show('main');
  } finally {
    document.documentElement.classList.remove('tl-loading');
  }

  onFirstVisible(function () {
    track('tasteletter_viewed');
    if (state.variant === 'B') {
      document.addEventListener('visibilitychange', onWishesVisibility);
      startWishesTimer();
    }
  });

  // 첫 화면을 그린 뒤 SDK를 불러옵니다.
  window.requestAnimationFrame(function () {
    setTimeout(loadPosthog, 0);
  });
})();
