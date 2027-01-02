// 화면 그리기, 화면 전환, 이벤트. 배정은 index.html <head>의 스크립트가 끝낸 상태(window.tasteletterAssignment)입니다.
// 이벤트 이름과 속성의 정본은 web/tasteletter-tracking-plan.md 입니다.
(function () {
  'use strict';

  const config = window.TL_CONFIG || {};
  const copy = window.TL_COPY || {};
  const creators = Array.isArray(window.TL_CREATORS) ? window.TL_CREATORS : [];
  // 배정 스크립트가 아예 돌지 못했어도 빈 화면이 되지 않게 저장하지 않는 A로 엽니다.
  const assignment = window.tasteletterAssignment || {
    state: { variant: 'A', creator: null, ctaSent: false, reason: null, notified: false },
    shownCreator: null,
    save() {},
  };
  const state = assignment.state;
  if (!window.tasteletterAssignment) document.documentElement.setAttribute('data-variant', 'A');

  const POSTHOG_SRC = 'vendor/posthog-1.457.11.js';
  const WISHES_VIEWED_MS = 2000;
  // 나머지 위시 첫 줄이 이만큼 보이면 tasteletter_wish_grid_viewed를 보냅니다(트래킹 플랜 11절, 임의로 정한 값).
  const WISH_GRID_VIEWED_RATIO = 0.9;
  const EAGER_IMAGES = 4;

  // ---------- 이벤트 ----------
  // SDK가 준비되기 전 이벤트는 메모리 대기열에 담았다가 준비되면 보냅니다(그전에 페이지를 닫으면 사라집니다).
  let queue = [];
  let posthog = null;

  function track(name, extra, options) {
    if (!config.posthogKey || !config.posthogHost) return;
    // 프로젝트의 GeoIP 변환이 다시 켜져도 위치를 붙이지 않게 합니다
    const props = { variant: state.variant, $geoip_disable: true };
    if (state.variant === 'B') props.creator = state.creator;
    if (extra) {
      for (const k in extra) props[k] = extra[k];
    }
    const opts = { send_instantly: true };
    if (options && options.beacon) opts.transport = 'sendBeacon';
    if (posthog) {
      posthog.capture(name, props, opts);
    } else {
      queue.push([name, props, opts]);
    }
  }

  function loadPosthog() {
    if (!config.posthogKey || !config.posthogHost) return;
    const script = document.createElement('script');
    script.src = POSTHOG_SRC;
    script.async = true;
    script.onload = function () {
      const ph = window.posthog;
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
      const pending = queue;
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
    const node = document.createElement(tag);
    if (className) node.className = className;
    // 문구는 글자 그대로 넣습니다. \n은 CSS(white-space: pre-line)가 줄바꿈으로 보여 줍니다.
    if (text != null) node.textContent = text;
    return node;
  }

  // 조각 배열 문구: 조각마다 글자 그대로 넣고, em 조각은 <strong>으로 감쌉니다(innerHTML을 쓰지 않습니다).
  function fillSegments(node, segments) {
    node.textContent = '';
    segments.forEach(function (seg) {
      if (!seg || typeof seg.text !== 'string') return;
      node.appendChild(seg.em ? el('strong', 'em', seg.text) : document.createTextNode(seg.text));
    });
  }

  function applyCopy() {
    document.querySelectorAll('[data-copy]').forEach(function (node) {
      const text = lookup(node.getAttribute('data-copy'));
      if (typeof text === 'string') node.textContent = text;
      else if (Array.isArray(text)) fillSegments(node, text);
    });
    document.querySelectorAll('[data-href]').forEach(function (node) {
      const url = config[node.getAttribute('data-href')];
      if (url) node.setAttribute('href', url);
      else node.hidden = true;
    });
  }

  // 특징 카드(A, B 공통)
  function renderFeatures() {
    const list = document.getElementById('features');
    ((copy.a && copy.a.features) || []).forEach(function (feature) {
      const item = el('li', 'feature');
      item.appendChild(el('p', 'feature-title', feature.title));
      item.appendChild(el('p', 'feature-body', feature.body));
      list.appendChild(item);
    });
  }

  function wishImage(wish, index) {
    const frame = el('div', 'wish-photo');
    const img = document.createElement('img');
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

  // 이유 + '브랜드 | 상품 이름'
  function wishText(wish) {
    const box = el('div', 'wish-text');
    box.appendChild(el('p', 'wish-reason', wish.reason));
    box.appendChild(el('p', 'wish-meta', wish.brand + ' | ' + wish.name));
    return box;
  }

  // B의 위시는 B일 때만 그립니다(A는 사진을 받지 않습니다).
  // 첫 번째 위시는 첫 화면의 대표 위시로, 나머지는 특징 카드 아래 2열로 보여 줍니다.
  function renderB() {
    const creator = creators.filter(function (c) { return c.id === assignment.shownCreator; })[0];
    if (!creator) return;
    document.getElementById('b-title').textContent = creator.title;
    document.getElementById('b-subtitle').textContent = creator.subtitle;
    document.getElementById('b-grid-title').textContent = creator.moreTitle;

    const featured = creator.wishes[0];
    const featuredBox = document.getElementById('b-featured');
    featuredBox.appendChild(wishImage(featured, 0));
    featuredBox.appendChild(wishText(featured));

    const list = document.getElementById('b-wishes');
    creator.wishes.slice(1).forEach(function (wish, i) {
      const item = el('li', 'wish');
      item.appendChild(wishImage(wish, i + 1));
      item.appendChild(wishText(wish));
      list.appendChild(item);
    });

    const seeAll = document.getElementById('see-all');
    seeAll.addEventListener('click', function () {
      seeAllTapped = true;
      document.getElementById('b-wishes').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    nudgeWhenVisible(seeAll);
    // 첫 줄의 위시 2개는 같은 줄이라 첫 번째만 봅니다.
    if (list.firstElementChild) observeWishGrid(list.firstElementChild);
  }

  // tasteletter_wish_grid_viewed: 나머지 위시 첫 줄이 90% 이상 보일 때, 페이지를 열 때마다 한 번.
  // via는 이번에 페이지를 연 뒤 '다른 위시 보기'를 누른 적이 있으면 button, 아니면 scroll입니다.
  let seeAllTapped = false;

  function observeWishGrid(firstRow) {
    if (!('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(function (entries) {
      const seen = entries.some(function (e) {
        return e.isIntersecting && e.intersectionRatio >= WISH_GRID_VIEWED_RATIO;
      });
      // 다른 앱으로 넘어간 동안 생긴 보임은 세지 않습니다.
      if (!seen || document.visibilityState !== 'visible') return;
      observer.disconnect();
      track('tasteletter_wish_grid_viewed', { via: seeAllTapped ? 'button' : 'scroll' });
    }, { threshold: WISH_GRID_VIEWED_RATIO });
    observer.observe(firstRow);
  }

  // 스크롤 유도: 버튼이 화면에 거의 다 보이면 한 번만 움직입니다(styles.css .is-nudging).
  // 움직임 줄이기를 켠 기기에서는 CSS가 애니메이션을 끕니다.
  function nudgeWhenVisible(button) {
    const nudge = function () { button.classList.add('is-nudging'); };
    if (!('IntersectionObserver' in window)) {
      nudge();
      return;
    }
    const observer = new IntersectionObserver(function (entries) {
      if (!entries.some(function (e) { return e.isIntersecting; })) return;
      observer.disconnect();
      nudge();
    }, { threshold: 0.8 });
    observer.observe(button);
  }

  // ---------- 이유 선택 ----------
  function renderReasons() {
    const box = document.getElementById('reasons');
    const reasons = (copy.after && copy.after.reasons) || [];
    reasons.forEach(function (r) {
      const button = el('button', 'reason', r.label);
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
      const chosen = button.getAttribute('data-reason') === String(id);
      button.disabled = true;
      button.setAttribute('aria-pressed', chosen ? 'true' : 'false');
      if (chosen) button.classList.add('is-selected');
    });
    document.getElementById('reason-thanks').hidden = false;
  }

  function selectReason(id) {
    if (typeof state.reason === 'number') return;
    state.reason = id;
    assignment.save();
    lockReasons(id);
    track('tasteletter_reason_selected', { reason: id });
  }

  // ---------- 출시 알림 ----------
  // 제출할 때만 스티비로 이메일 주소와 광고성 정보 수신 동의를 보냅니다. 쿠키와 이전 주소(Referer)를 붙이지 않아
  // 방문자 번호, 배정, 광고 매개변수는 가지 않습니다. 등록을 마쳤는지만 우리 키에 저장하고(이메일 주소는 저장하지 않음) PostHog 이벤트는 남기지 않습니다.
  // 보내는 값과 응답 읽기는 스티비 "코드로 설치하기"의 스크립트(stb_subscribe_form.js)와 같습니다.
  const EMAIL_TIMEOUT_MS = 10000;
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  let emailSending = false;

  function emailCopy(key) {
    return lookup('after.email.' + key) || '';
  }

  function showEmailMessage(key, kind) {
    const box = document.getElementById('email-message');
    box.textContent = key ? emailCopy(key) : '';
    box.className = 'email-message' + (kind ? ' is-' + kind : '');
    box.hidden = !key;
  }

  function onEmailSubmit(event) {
    event.preventDefault();
    if (emailSending) return;
    const input = document.getElementById('email-input');
    const privacy = document.getElementById('consent-privacy');
    const ad = document.getElementById('consent-ad');
    const email = input.value.trim();
    let error = null;
    let target = null;
    if (!email) { error = 'errorEmpty'; target = input; }
    else if (!EMAIL_PATTERN.test(email)) { error = 'errorFormat'; target = input; }
    else if (!privacy.checked) { error = 'errorPrivacy'; target = privacy; }
    else if (!ad.checked) { error = 'errorAd'; target = ad; }
    input.setAttribute('aria-invalid', target === input ? 'true' : 'false');
    if (error) {
      showEmailMessage(error, 'error');
      target.focus();
      return;
    }
    sendEmail(email);
  }

  // 하단 버튼을 완료 상태('신청이 완료되었어요', 누를 수 없음)로 바꾸고 앱 링크를 진하게 합니다.
  function showNotified() {
    const button = document.getElementById('notify-open');
    button.textContent = emailCopy('done');
    button.disabled = true;
    button.classList.add('is-done');
    document.getElementById('screen-after').classList.add('is-notified');
  }

  // 등록이 끝나면(이미 등록한 주소 포함) 등록 표시를 저장하고 시트를 닫습니다.
  // 다시 방문해도 저장된 표시로 버튼이 완료 상태로 열립니다(저장이 막힌 브라우저는 이번에 보는 동안만).
  function finishEmail() {
    state.notified = true;
    assignment.save();
    showNotified();
    closeSheet();
  }

  function sendEmail(email) {
    emailSending = true;
    const button = document.getElementById('email-submit');
    button.disabled = true;
    showEmailMessage(null);
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(function () { controller.abort(); }, EMAIL_TIMEOUT_MS) : null;
    fetch(config.emailFormUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'email=' + encodeURIComponent(email) + '&receiveMarketingMailAgreed=true',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: controller ? controller.signal : undefined,
    })
      .then(function (res) {
        if (!res.ok) throw new Error('status ' + res.status);
        return res.text();
      })
      .then(function (text) {
        // 실패하면 응답 첫 줄에 <!--@ERROR_MSG:...--> 가 붙습니다.
        if (text.indexOf('@ERROR_MSG') === -1) finishEmail();
        else if (text.indexOf('이미 구독 중인 이메일') !== -1) finishEmail();
        else throw new Error('rejected');
      })
      .catch(function () {
        showEmailMessage('errorSend', 'error');
      })
      .then(function () {
        if (timer) clearTimeout(timer);
        emailSending = false;
        button.disabled = false;
      });
  }

  function setupEmailForm() {
    // 전송 주소가 없으면 시트를 여는 버튼을 보여 주지 않습니다(배포 검사가 막습니다).
    if (!config.emailFormUrl) {
      document.getElementById('notify-open').hidden = true;
      return;
    }
    if (state.notified === true) showNotified();
    document.getElementById('email-form').addEventListener('submit', onEmailSubmit);
    document.getElementById('notify-open').addEventListener('click', openSheet);
    sheet.querySelectorAll('[data-sheet-close]').forEach(function (node) {
      node.addEventListener('click', closeSheet);
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && sheetShown) closeSheet();
    });
  }

  // ---------- 출시 알림 시트 ----------
  // 열 때 기록을 하나 쌓아서, 앱 안 브라우저의 뒤로 가기(화살표, 스와이프)로 시트만 닫히게 합니다.
  // 화면에서 닫으면(어두운 배경, Esc, 제출 완료) 그 기록을 되돌려 뒤로 가기 한 번이 시트에 쓰이지 않게 합니다.
  const sheet = document.getElementById('notify-sheet');
  const sheetPanel = sheet.querySelector('.sheet-panel');
  const SHEET_MS = 250;
  let sheetShown = false;
  let sheetTimer = null;
  let sheetOpener = null;

  // 키보드가 올라오면 시트를 키보드 위로 올립니다(iOS는 고정 요소가 키보드에 가려집니다).
  function syncKeyboard() {
    const vv = window.visualViewport;
    const kb = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
    sheet.style.setProperty('--kb', kb + 'px');
  }

  function setSheet(open) {
    if (open === sheetShown) return;
    sheetShown = open;
    clearTimeout(sheetTimer);
    document.documentElement.classList.toggle('sheet-open', open);
    const vv = window.visualViewport;
    if (open) {
      sheetOpener = document.activeElement;
      sheet.hidden = false;
      syncKeyboard();
      if (vv) vv.addEventListener('resize', syncKeyboard);
      // 다음 프레임에 열어야 아래에서 올라오는 움직임이 보입니다.
      window.requestAnimationFrame(function () {
        sheet.classList.add('is-open');
        // 입력 칸이 아니라 시트에 초점을 둡니다(바로 키보드가 올라오지 않게).
        sheetPanel.focus({ preventScroll: true });
      });
    } else {
      sheet.classList.remove('is-open');
      if (vv) vv.removeEventListener('resize', syncKeyboard);
      if (document.activeElement && sheet.contains(document.activeElement)) document.activeElement.blur();
      sheetTimer = setTimeout(function () { sheet.hidden = true; }, SHEET_MS);
      if (sheetOpener && typeof sheetOpener.focus === 'function') sheetOpener.focus({ preventScroll: true });
    }
  }

  function openSheet() {
    history.pushState({ tlScreen: 'after', tlSheet: true }, '');
    setSheet(true);
  }

  function closeSheet() {
    if (!sheetShown) return;
    if (history.state && history.state.tlSheet) history.back(); // popstate가 시트를 닫습니다
    else setSheet(false);
  }

  // ---------- 화면 전환 ----------
  const mainScreen = document.getElementById('screen-main');
  const afterScreen = document.getElementById('screen-after');

  let mainScrollY = 0;
  let currentScreen = null;

  // 처음 화면으로 돌아오면 보던 위치로 돌아갑니다. 같은 화면 안의 기록 이동(시트 열고 닫기)은 위치를 바꾸지 않습니다.
  function show(screen) {
    if (screen === currentScreen) return;
    currentScreen = screen;
    const after = screen === 'after';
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
      assignment.save();
      track('tasteletter_cta_tapped');
    }
    // 뒤로 가기(앱 안 브라우저의 화살표, 스와이프)로 처음 화면에 돌아오게 기록을 하나 쌓습니다.
    history.pushState({ tlScreen: 'after' }, '');
    show('after');
  }

  window.addEventListener('popstate', function (event) {
    const screen = event.state && event.state.tlScreen === 'after' ? 'after' : 'main';
    setSheet(screen === 'after' && event.state.tlSheet === true);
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
  let wishesTimer = null;
  let wishesRemaining = WISHES_VIEWED_MS;
  let wishesStartedAt = 0;
  let wishesDone = false;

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
    renderFeatures();
    renderReasons();
    setupEmailForm();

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
