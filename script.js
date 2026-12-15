  function toggleMenu() {
    document.getElementById('sidebar').classList.toggle('open');
    document.getElementById('overlay').classList.toggle('show');
  }
  function closeMenu() {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('overlay').classList.remove('show');
  }
  // ====== BOOKING: CALENDLY ======
  // Every "Book" button and the Schedule menu item open this Calendly page.
  // To change the booking link later, edit just this one line:
  const CALENDLY_URL = 'https://calendly.com/felipe-gsasoccer/30min';

  // Load Calendly's popup widget once.
  (function loadCalendly() {
    if (document.getElementById('calendly-widget-css')) return;
    const css = document.createElement('link');
    css.id = 'calendly-widget-css';
    css.rel = 'stylesheet';
    css.href = 'https://assets.calendly.com/assets/external/widget.css';
    document.head.appendChild(css);
    const js = document.createElement('script');
    js.src = 'https://assets.calendly.com/assets/external/widget.js';
    js.async = true;
    document.head.appendChild(js);
  })();

  // "Which session are you booking?" is the 2nd question on the Calendly form (a2).
  // Calendly pre-picks a radio answer by its position in the list (1 = first choice):
  //   1 Single session, 2 5 sessions, 3 10 sessions, 4 Small group sessions,
  //   5 Evaluation ( first time )
  // If you add, remove or reorder questions or choices in Calendly, update these numbers.
  const CALENDLY_SESSION_QUESTION = 'a2';
  function sessionForPlan(plan) {
    if (!plan) return '';
    if (plan.indexOf('Evaluation') === 0) return '5';
    if (plan.indexOf('Small Group') === 0) return '4';
    if (plan.indexOf('1-on-1 10-Session') === 0) return '3';
    if (plan.indexOf('1-on-1 5-Session') === 0) return '2';
    if (plan.indexOf('1-on-1 Single') === 0) return '1';
    return ''; // e.g. Camp "Notify me": parent picks on the form
  }

  function openCalendly(plan) {
    let url = CALENDLY_URL + (CALENDLY_URL.indexOf('?') === -1 ? '?' : '&') + 'hide_gdpr_banner=1';
    // The plan the parent picked shows in the booking's details in Calendly.
    if (plan) url += '&utm_source=website&utm_content=' + encodeURIComponent(plan);
    // Pre-pick the answer to "Which session are you booking?" on the Calendly form.
    const session = sessionForPlan(plan);
    if (session) url += '&' + CALENDLY_SESSION_QUESTION + '=' + encodeURIComponent(session);
    if (window.Calendly && typeof window.Calendly.initPopupWidget === 'function') {
      window.Calendly.initPopupWidget({ url: url });
    } else {
      window.open(url, '_blank', 'noopener'); // widget not loaded yet: open the page in a new tab
    }
    return false;
  }

  function openModal(plan) {
    openCalendly(plan);
  }
  function closeModal() {
    document.getElementById('bookingModal').classList.remove('show');
    if (typeof preselectedPick !== 'undefined') preselectedPick = null;
    // Reset back to the intake form after the close animation finishes
    setTimeout(() => {
      document.getElementById('bookingStep1').style.display = '';
      document.getElementById('bookingStep2').style.display = 'none';
      document.getElementById('bookingConfirmed').style.display = 'none';
      document.getElementById('calBookingContainer').style.display = '';
      document.getElementById('calBookingContainer').innerHTML = '';
      document.getElementById('bookingForm').reset();
    }, 300);
  }

  // ====== SCHEDULE / TIME-SLOT PICKER ======
  // Coach's working hours and session spacing — edit these to change availability everywhere.
  const SCHEDULE_START_MIN = 9 * 60 + 30;   // 9:30 AM — first session starts
  const SCHEDULE_END_MIN = 16 * 60 + 30;    // 4:30 PM — last session must finish by this time
  const SESSION_MINUTES = 75;               // length of a session
  const BUFFER_MINUTES = 10;                // gap after a session before the next can start
  // Later sessions: switch to true to open an extra late-afternoon slot (4:35 PM, ends 5:50 PM)
  const LATE_SLOTS_ENABLED = false;
  const LATE_END_MIN = 18 * 60;             // 6:00 PM — latest finish when late slots are on
  // Today's slots that start sooner than this many minutes from now are hidden
  const MIN_NOTICE_MINUTES = 60;

  // Slots: 9:30, 10:55, 12:20, 1:45, 3:10 (last ends 4:25)
  function getDaySlots() {
    const end = LATE_SLOTS_ENABLED ? LATE_END_MIN : SCHEDULE_END_MIN;
    const slots = [];
    for (let t = SCHEDULE_START_MIN; t + SESSION_MINUTES <= end; t += SESSION_MINUTES + BUFFER_MINUTES) {
      slots.push(t);
    }
    return slots;
  }
  // ====== SLOT STATUS (free / pending / booked) ======
  // Statuses come from two places, merged:
  //   1. The "Coach Felipe Bookings" Google Sheet, through BOOKING_API (see
  //      google-apps-script/Code.gs). Website requests land there as pending;
  //      the coach changes Status to booked or cancelled from the Sheets app.
  //   2. bookings.json in this repo (optional manual list), entries like
  //      { "date": "2026-12-12", "time": "09:30", "status": "booked" }
  // Only date, time and status are ever read — never names or phone numbers.
  // Paste the Apps Script Web app URL here once it's deployed:
  const BOOKING_API = '';
  let slotStatus = {};
  const liveCalendars = [];
  function dateKey(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function timeKey(mins) {
    return String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
  }
  function getSlotStatus(date, mins) {
    const st = slotStatus[dateKey(date) + ' ' + timeKey(mins)] || 'free';
    return st === 'pending-local' ? 'pending' : st;
  }
  function fetchSlots(url) {
    return fetch(url, { cache: 'no-store' })
      .then(res => res.ok ? res.json() : { slots: [] })
      .then(data => data.slots || [])
      .catch(() => []);
  }
  function loadStatuses() {
    const sources = [fetchSlots('bookings.json?t=' + Date.now())];
    if (BOOKING_API) sources.push(fetchSlots(BOOKING_API + '?t=' + Date.now()));
    return Promise.all(sources).then(lists => {
      const next = {};
      [].concat(...lists).forEach(s => {
        if (!s || !s.date || !s.time) return;
        const st = String(s.status || '').toLowerCase();
        const key = s.date + ' ' + s.time;
        if (st === 'booked') next[key] = 'booked';
        else if (st === 'pending' && next[key] !== 'booked') next[key] = 'pending';
      });
      // Keep slots this visitor just requested until the sheet catches up
      Object.keys(slotStatus).forEach(k => { if (!next[k] && slotStatus[k] === 'pending-local') next[k] = 'pending-local'; });
      slotStatus = next;
      liveCalendars.forEach(fn => fn());
    });
  }
  loadStatuses();

  function formatTime(mins) {
    const h = Math.floor(mins / 60), m = mins % 60;
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + (m ? ':' + String(m).padStart(2, '0') : '') + ' ' + ampm;
  }

  // Renders a self-contained month calendar + open-times list into `container`,
  // calling onPick(dateLabel, timeLabel) when a time slot is chosen. Every day
  // Mon–Sun is available (per the coach's hours above); only past days are blocked.
  function createCalendarWidget(container, onPick, confirmLabel) {
    confirmLabel = confirmLabel || 'Confirm time';
    const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    let viewYear, viewMonth;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    viewYear = today.getFullYear();
    viewMonth = today.getMonth();
    let selectedDate = new Date(today);

    function render() {
      const firstDay = new Date(viewYear, viewMonth, 1).getDay();
      const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
      const isCurrentMonth = viewYear === today.getFullYear() && viewMonth === today.getMonth();

      let cells = ['S','M','T','W','T','F','S'].map(d => `<div class="cal-dow">${d}</div>`).join('');
      for (let i = 0; i < firstDay; i++) cells += '<div class="cal-day empty"></div>';
      for (let d = 1; d <= daysInMonth; d++) {
        const date = new Date(viewYear, viewMonth, d);
        const isPast = date < today;
        const isSelected = date.getTime() === selectedDate.getTime();
        const isToday = date.getTime() === today.getTime();
        const isFull = !isPast && getDaySlots().every(m => getSlotStatus(date, m) !== 'free');
        cells += `<button type="button" class="cal-day${isPast ? ' disabled' : ''}${isFull ? ' full' : ''}${isSelected ? ' selected' : ''}${isToday && !isSelected ? ' today' : ''}" ${isPast ? 'disabled' : ''} data-d="${d}"${isFull ? ' aria-label="' + d + ', fully booked"' : ''}>${d}</button>`;
      }

      let slots = getDaySlots();
      if (selectedDate.getTime() === today.getTime()) {
        const now = new Date();
        const nowMin = now.getHours() * 60 + now.getMinutes();
        slots = slots.filter(mins => mins >= nowMin + MIN_NOTICE_MINUTES);
      }
      const dateLabel = selectedDate.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
      const STATUS_LABEL = { free: 'Free', pending: 'Pending', booked: 'Booked' };
      const slotsHtml = slots.length
        ? slots.map(mins => {
            const st = getSlotStatus(selectedDate, mins);
            const taken = st !== 'free';
            return `<button type="button" class="cal-slot status-${st}" data-mins="${mins}" ${taken ? 'disabled' : ''} aria-label="${formatTime(mins)}, ${STATUS_LABEL[st]}">${formatTime(mins)}<span class="slot-tag">${STATUS_LABEL[st]}</span></button>`;
          }).join('')
        : '<div class="step2-hint">No more open times today — pick another day.</div>';
      const legendHtml = `<div class="cal-legend">
          <span><i class="dot dot-free"></i>Free</span>
          <span><i class="dot dot-pending"></i>Pending</span>
          <span><i class="dot dot-booked"></i>Booked</span>
        </div>`;

      container.innerHTML = `
        <div class="cal-header">
          <button type="button" class="cal-nav" data-nav="-1" ${isCurrentMonth ? 'disabled' : ''}>‹</button>
          <div class="cal-month-label">${monthNames[viewMonth]} ${viewYear}</div>
          <button type="button" class="cal-nav" data-nav="1">›</button>
        </div>
        <div class="cal-grid">${cells}</div>
        <div class="cal-slots">
          <div class="cal-slots-label">Times — ${dateLabel}</div>
          ${legendHtml}
          <div class="cal-slots-grid">${slotsHtml}</div>
        </div>
      `;

      container.querySelectorAll('.cal-day:not(.empty):not(.disabled)').forEach(btn => {
        btn.addEventListener('click', () => {
          selectedDate = new Date(viewYear, viewMonth, parseInt(btn.dataset.d, 10));
          render();
        });
      });
      container.querySelectorAll('.cal-nav').forEach(btn => {
        btn.addEventListener('click', () => {
          if (btn.disabled) return;
          const delta = parseInt(btn.dataset.nav, 10);
          const next = new Date(viewYear, viewMonth + delta, 1);
          viewYear = next.getFullYear();
          viewMonth = next.getMonth();
          render();
        });
      });
      container.querySelectorAll('.cal-slot:not([disabled])').forEach(btn => {
        btn.addEventListener('click', () => {
          renderConfirm(dateLabel, parseInt(btn.dataset.mins, 10));
        });
      });
    }

    // A tap on a time slot doesn't commit right away — show a confirm/back
    // screen first so an accidental tap never books the wrong time.
    function renderConfirm(dateLabel, mins) {
      const timeLabel = formatTime(mins);
      const pick = { dateLabel: dateLabel, timeLabel: timeLabel, date: dateKey(selectedDate), time: timeKey(mins) };
      container.innerHTML = `
        <div class="cal-confirm">
          <div class="cal-confirm-label">Confirm this time?</div>
          <div class="cal-confirm-datetime">${dateLabel}<br>${timeLabel}</div>
          <div class="modal-actions">
            <button type="button" class="send-btn cal-confirm-btn">${confirmLabel}</button>
            <button type="button" class="cancel-btn cal-back-btn">Choose another time</button>
          </div>
        </div>
      `;
      // Scoped to this widget's own container — createCalendarWidget can have
      // multiple independent instances alive in the DOM at once (sidebar preview,
      // booking form), so a global getElementById could grab the wrong instance.
      container.querySelector('.cal-confirm-btn').addEventListener('click', () => onPick(pick));
      container.querySelector('.cal-back-btn').addEventListener('click', render);
    }
    render();
    liveCalendars.push(() => {
      if (document.body.contains(container) && container.querySelector('.cal-grid')) render();
    });
  }

  // Sidebar "Calendar" — schedule preview with a book-this-slot shortcut
  function openSchedule() {
    closeMenu();
    openCalendly();
  }
  // Old built-in schedule picker, kept in case you switch back from Calendly.
  function openScheduleLegacy() {
    closeMenu();
    document.getElementById('scheduleModal').classList.add('show');
    loadStatuses();
    createCalendarWidget(document.getElementById('calScheduleContainer'), function(pick) {
      closeSchedule();
      openModal('Session request — ' + pick.dateLabel + ' at ' + pick.timeLabel);
      preselectedPick = pick; // skip picking the time a second time
    }, 'Confirm & start booking');
  }
  function closeSchedule() {
    document.getElementById('scheduleModal').classList.remove('show');
  }
  document.getElementById('scheduleModal')?.addEventListener('click', function(e) {
    if (e.target === this) closeSchedule();
  });

  // Booking requests email straight to the coach via FormSubmit.co — a
  // free form-to-email service that needs no backend and no account beyond
  // a one-time confirmation click on the coach's email the very first time
  // it's used.
  const BOOKING_EMAIL = 'coachchucho@gmail.com';

  // Sends one message through FormSubmit and always settles: 'sent' when FormSubmit
  // confirms it, 'slow' when it hasn't answered after 20 seconds (it can be slow,
  // and the email often still arrives), or throws when it reports a failure.
  function postToFormSubmit(fields) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; if (ctrl) ctrl.abort(); }, 20000);
    const request = fetch('https://formsubmit.co/ajax/' + BOOKING_EMAIL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(Object.assign({ _captcha: 'false', _template: 'table' }, fields)),
      signal: ctrl ? ctrl.signal : undefined
    })
      .then(res => res.text().then(body => {
        let json = null;
        try { json = JSON.parse(body); } catch (err) { /* not JSON */ }
        if (!res.ok || (json && (json.success === false || json.success === 'false'))) {
          throw new Error((json && json.message) || 'request failed');
        }
        return 'sent';
      }));
    const slow = new Promise(resolve => setTimeout(() => resolve('slow'), 20500));
    return Promise.race([request, slow])
      .catch(err => { if (timedOut) return 'slow'; throw err; })
      .finally(() => clearTimeout(timer));
  }

  let preselectedPick = null;

  function submitBooking(e) {
    e.preventDefault();
    document.getElementById('bookingStep1').style.display = 'none';
    document.getElementById('bookingStep2').style.display = 'block';

    const bookingInfo = {
      plan: document.getElementById('planLabel').textContent,
      kidsName: document.getElementById('kidsName').value,
      kidsAge: document.getElementById('kidsAge').value,
      positions: document.getElementById('positions').value,
      parentName: document.getElementById('parentName').value,
      phone: document.getElementById('phone').value,
      email: document.getElementById('email').value,
      notes: document.getElementById('notes').value
    };

    bookingInfo.website = (document.getElementById('website') || {}).value || '';

    if (preselectedPick) {
      const pick = preselectedPick;
      preselectedPick = null;
      sendBookingRequest(bookingInfo, pick);
      return;
    }
    loadStatuses();
    createCalendarWidget(document.getElementById('calBookingContainer'), function(pick) {
      sendBookingRequest(bookingInfo, pick);
    }, 'Confirm & send request');
  }

  function sendBookingRequest(info, pick) {
    const container = document.getElementById('calBookingContainer');
    container.style.display = '';
    container.innerHTML = '<div class="step2-hint">Sending your request…</div>';

    const showConfirmed = () => {
      slotStatus[pick.date + ' ' + pick.time] = slotStatus[pick.date + ' ' + pick.time] || 'pending-local';
      liveCalendars.forEach(fn => fn());
      container.style.display = 'none';
      const confirmed = document.getElementById('bookingConfirmed');
      confirmed.textContent = '✓ Requested ' + pick.dateLabel + ' at ' + pick.timeLabel + " — this time now shows as pending. Coach Chucho will reach out to confirm.";
      confirmed.style.display = 'block';
    };
    const showTaken = () => {
      slotStatus[pick.date + ' ' + pick.time] = 'pending';
      container.innerHTML = '';
      const msg = document.createElement('div');
      msg.className = 'step2-hint';
      msg.style.marginBottom = '12px';
      msg.textContent = 'Sorry — ' + pick.dateLabel + ' at ' + pick.timeLabel + ' was just requested by another family. Please pick another time.';
      const cal = document.createElement('div');
      container.appendChild(msg);
      container.appendChild(cal);
      createCalendarWidget(cal, p => sendBookingRequest(info, p), 'Confirm & send request');
    };
    const showError = () => {
      container.innerHTML = '<div class="step2-hint" style="margin-bottom:16px;">Something went wrong sending your request. Please try again below, or message Coach Chucho on Instagram.</div>';
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'send-btn';
      retryBtn.textContent = 'Try again';
      retryBtn.addEventListener('click', () => sendBookingRequest(info, pick));
      container.appendChild(retryBtn);
    };

    const payload = Object.assign({}, info, {
      date: pick.date, time: pick.time, dateLabel: pick.dateLabel, timeLabel: pick.timeLabel
    });

    if (BOOKING_API) {
      // text/plain keeps this a "simple" request, which Google Apps Script accepts from any site
      fetch(BOOKING_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) })
        .then(res => res.json())
        .then(r => {
          if (r && r.ok) showConfirmed();
          else if (r && r.taken) showTaken();
          else throw new Error('rejected');
        })
        .catch(() => sendViaEmail(payload).then(showConfirmed, showError));
    } else {
      sendViaEmail(payload).then(showConfirmed, showError);
    }
  }

  // Backup path: emails the request through FormSubmit.co if the sheet isn't connected.
  function sendViaEmail(p) {
    if (p.website) return Promise.resolve();
    return postToFormSubmit({
        _subject: 'New booking request — ' + p.plan,
        Plan: p.plan,
        'Requested date': p.dateLabel,
        'Requested time': p.timeLabel,
        "Kid's name": p.kidsName,
        "Kid's age": p.kidsAge,
        'Position(s)': p.positions,
        "Parent's name": p.parentName,
        "Parent's phone": p.phone,
        "Parent's email": p.email,
        'Notes': p.notes || '(none)'
    });
  }
  document.getElementById('bookingModal')?.addEventListener('click', function(e) {
    if (e.target === this) closeModal();
  });
  document.querySelectorAll('.faq-q').forEach(q => {
    q.addEventListener('click', () => q.closest('.faq-item').classList.toggle('open'));
  });

  // Parallax glow orbs — drift at different rates as the page scrolls
  const orb1 = document.querySelector('.orb-1');
  const orb2 = document.querySelector('.orb-2');

  let ticking = false;
  let lastScrollY = window.scrollY;
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const y = window.scrollY;
      orb1.style.transform = `translateY(${y * 0.18}px)`;
      orb2.style.transform = `translateY(${y * -0.12}px)`;
      lastScrollY = y;
      ticking = false;
    });
  }, { passive: true });

  // Floating 3D spheres (home page only) — randomized sizes scattered down the full page's
  // empty side margins, bouncing continuously with extra drift/spin layered on as it scrolls.
  // Small spheres sit hazy and subtle in the "back"; large ones are sharp and lively up "front".
  const ballField = document.getElementById('ballField3d');
  const balls3d = [];
  if (ballField) {
    const rand = (min, max) => Math.random() * (max - min) + min;
    const BALL_COUNT = 3;
    const pageHeight = document.body.scrollHeight;

    // Keep the hero photo completely clear — spheres only start appearing once you scroll past it
    const heroEl = document.querySelector('.hero');
    const heroBottom = heroEl ? heroEl.offsetTop + heroEl.offsetHeight : 0;
    const zoneStart = (heroBottom + 110) / pageHeight;
    const zoneEnd = 0.97;

    const TIERS = [
      { min: 40, max: 60, opacity: [0.55, 0.7], blur: 0.5 },
      { min: 60, max: 85, opacity: [0.8, 0.95],  blur: 0 },
      { min: 85, max: 110, opacity: [0.95, 1],   blur: 0 },
    ];

    for (let i = 0; i < BALL_COUNT; i++) {
      const tier = TIERS[i % TIERS.length];
      const size = rand(tier.min, tier.max);
      const top = rand(zoneStart, zoneEnd) * pageHeight;

      const el = document.createElement('div');
      el.className = 'floating-3d ball-3d';
      el.setAttribute('aria-hidden', 'true');
      el.style.width = size + 'px';
      el.style.height = size + 'px';
      el.style.top = top + 'px';
      el.style.left = '0px';
      el.style.opacity = String(rand(tier.opacity[0], tier.opacity[1]));
      if (tier.blur) el.style.filter = `blur(${tier.blur}px)`;
      ballField.appendChild(el);

      balls3d.push({
        el,
        size,
        ampY: rand(14, 32),
        freqY: rand(0.0007, 0.0015),
        phaseY: rand(0, Math.PI * 2),
        freqX: rand(0.00016, 0.00028),
        phaseX: rand(0, Math.PI * 2),
        spin: rand(-0.02, 0.02),
      });
    }
  }

  function animateBalls(timestamp) {
    if (balls3d.length) {
      const vw = window.innerWidth;
      balls3d.forEach(b => {
        const margin = b.size / 2 + 12;
        const rangeX = Math.max(vw - margin * 2, 0);
        const x = margin + ((Math.sin(timestamp * b.freqX + b.phaseX) * 0.5) + 0.5) * rangeX;
        const bounce = Math.sin(timestamp * b.freqY + b.phaseY) * b.ampY;
        const rotate = timestamp * b.spin;
        b.el.style.transform = `translate(${x}px, ${bounce}px) rotate(${rotate}deg)`;
      });
    }
    requestAnimationFrame(animateBalls);
  }
  requestAnimationFrame(animateBalls);

  // Photo galleries: swipe on a phone, or use the arrows. Each arrow hides at the first/last photo.
  document.querySelectorAll('.photo-gallery').forEach((gallery) => {
    const wrap = document.createElement('div');
    wrap.className = 'carousel';
    gallery.parentNode.insertBefore(wrap, gallery);
    const chevron = (d) => '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="' + d + '"/></svg>';
    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'carousel-btn prev';
    prev.setAttribute('aria-label', 'Previous photo');
    prev.innerHTML = chevron('15 18 9 12 15 6');
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'carousel-btn next';
    next.setAttribute('aria-label', 'Next photo');
    next.innerHTML = chevron('9 18 15 12 9 6');
    wrap.appendChild(prev);
    wrap.appendChild(gallery);
    wrap.appendChild(next);

    function step() {
      const photo = gallery.querySelector('.gallery-photo');
      const gap = parseFloat(getComputedStyle(gallery).columnGap) || 16;
      return photo ? photo.getBoundingClientRect().width + gap : gallery.clientWidth * 0.8;
    }
    function updateArrows() {
      const max = gallery.scrollWidth - gallery.clientWidth;
      prev.classList.toggle('is-hidden', gallery.scrollLeft <= 4);
      next.classList.toggle('is-hidden', gallery.scrollLeft >= max - 4);
    }
    prev.addEventListener('click', () => gallery.scrollBy({ left: -step(), behavior: 'smooth' }));
    next.addEventListener('click', () => gallery.scrollBy({ left: step(), behavior: 'smooth' }));
    gallery.addEventListener('scroll', updateArrows, { passive: true });
    window.addEventListener('resize', updateArrows);
    gallery.querySelectorAll('img').forEach((img) => img.addEventListener('load', updateArrows));
    updateArrows();

    // Drift by itself; pause while a parent hovers, touches, uses the arrows
    // or has a photo open full screen, then pick up again a few seconds later.
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) return;
    const SPEED = 32; // pixels per second
    let hovering = false;
    let pausedUntil = 0;
    let pos = gallery.scrollLeft;
    let lastTime = null;
    function pauseFor(ms) { pausedUntil = Math.max(pausedUntil, performance.now() + ms); }
    wrap.addEventListener('mouseenter', () => { hovering = true; });
    wrap.addEventListener('mouseleave', () => { hovering = false; pauseFor(1200); });
    gallery.addEventListener('touchstart', () => pauseFor(4000), { passive: true });
    gallery.addEventListener('touchmove', () => pauseFor(4000), { passive: true });
    gallery.addEventListener('pointerdown', () => pauseFor(4000));
    gallery.addEventListener('wheel', () => pauseFor(4000), { passive: true });
    gallery.addEventListener('focusin', () => pauseFor(6000));
    prev.addEventListener('click', () => pauseFor(5000));
    next.addEventListener('click', () => pauseFor(5000));
    function drift(now) {
      const dt = lastTime === null ? 0 : Math.min((now - lastTime) / 1000, 0.1);
      lastTime = now;
      const paused = hovering || now < pausedUntil ||
        document.body.classList.contains('lightbox-open') || document.hidden;
      const max = gallery.scrollWidth - gallery.clientWidth;
      if (paused || max <= 0) {
        pos = gallery.scrollLeft;
      } else {
        pos += SPEED * dt;
        if (pos >= max - 1) {
          pos = 0;
          pauseFor(1500); // short rest at the first photo before drifting again
        }
        gallery.scrollLeft = pos;
      }
      requestAnimationFrame(drift);
    }
    requestAnimationFrame(drift);
  });

  // Full-screen photo viewer: tap a gallery photo to see it larger.
  // Swipe or use the arrows to move; tap outside the photo, the X or Escape to close.
  (function () {
    const galleries = Array.from(document.querySelectorAll('.photo-gallery'));
    if (!galleries.length) return;
    const chevron = (d) => '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="' + d + '"/></svg>';
    const box = document.createElement('div');
    box.className = 'lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Photo viewer');
    box.innerHTML =
      '<button type="button" class="lightbox-close" aria-label="Close photo">' +
        '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg></button>' +
      '<button type="button" class="lightbox-btn prev" aria-label="Previous photo">' + chevron('15 18 9 12 15 6') + '</button>' +
      '<img class="lightbox-img" alt="">' +
      '<button type="button" class="lightbox-btn next" aria-label="Next photo">' + chevron('9 18 15 12 9 6') + '</button>' +
      '<div class="lightbox-count" aria-live="polite"></div>';
    document.body.appendChild(box);
    const img = box.querySelector('.lightbox-img');
    const prev = box.querySelector('.lightbox-btn.prev');
    const next = box.querySelector('.lightbox-btn.next');
    const closeBtn = box.querySelector('.lightbox-close');
    const count = box.querySelector('.lightbox-count');
    let photos = [];
    let index = 0;
    let lastFocus = null;

    function show(i) {
      index = Math.max(0, Math.min(photos.length - 1, i));
      img.src = photos[index].currentSrc || photos[index].src;
      img.alt = photos[index].alt || '';
      prev.classList.toggle('is-hidden', index === 0);
      next.classList.toggle('is-hidden', index === photos.length - 1);
      count.textContent = (index + 1) + ' / ' + photos.length;
    }
    function open(list, i) {
      photos = list;
      lastFocus = document.activeElement;
      show(i);
      box.classList.add('open');
      document.body.classList.add('lightbox-open');
      closeBtn.focus();
    }
    function close() {
      box.classList.remove('open');
      document.body.classList.remove('lightbox-open');
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }

    galleries.forEach((gallery) => {
      const list = Array.from(gallery.querySelectorAll('img.gallery-photo'));
      list.forEach((photo, i) => {
        photo.setAttribute('tabindex', '0');
        photo.setAttribute('role', 'button');
        photo.setAttribute('aria-label', 'View larger: ' + (photo.alt || 'photo'));
        photo.addEventListener('click', () => open(list, i));
        photo.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(list, i); }
        });
      });
    });

    prev.addEventListener('click', (e) => { e.stopPropagation(); show(index - 1); });
    next.addEventListener('click', (e) => { e.stopPropagation(); show(index + 1); });
    closeBtn.addEventListener('click', (e) => { e.stopPropagation(); close(); });
    box.addEventListener('click', (e) => { if (e.target === box) close(); });
    document.addEventListener('keydown', (e) => {
      if (!box.classList.contains('open')) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') show(index - 1);
      else if (e.key === 'ArrowRight') show(index + 1);
      else if (e.key === 'Tab') {
        const items = [closeBtn, prev, next].filter((b) => !b.classList.contains('is-hidden'));
        const pos = items.indexOf(document.activeElement);
        e.preventDefault();
        items[(pos + (e.shiftKey ? items.length - 1 : 1)) % items.length].focus();
      }
    });

    // Swipe left/right on a phone
    let startX = null, startY = null;
    box.addEventListener('touchstart', (e) => {
      startX = e.touches[0].clientX; startY = e.touches[0].clientY;
    }, { passive: true });
    box.addEventListener('touchend', (e) => {
      if (startX === null) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      startX = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) show(index + (dx < 0 ? 1 : -1));
    }, { passive: true });
  })();

  // Scroll reveal — sections fade/slide in as they enter the viewport
  // FIX: threshold 0.15 meant a section taller than ~6.7x the screen could never be 15% visible and stayed
  // invisible. threshold 0 + a small bottom margin reveals any section as soon as its top edge enters the screen.
  if ('IntersectionObserver' in window) {
    const revealObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('in-view');
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0, rootMargin: '0px 0px -10% 0px' });
    document.querySelectorAll('.reveal').forEach(el => revealObserver.observe(el));
  } else {
    document.querySelectorAll('.reveal').forEach(el => el.classList.add('in-view'));
  }

  // ====== PARENT REVIEWS ======
  // Approved reviews come from the "Reviews" tab of the bookings sheet (via BOOKING_API).
  // New reviews are saved there with Approved = "no" until the coach switches it to "yes".
  function renderReviews(list) {
    const grid = document.getElementById('reviewsGrid');
    const empty = document.getElementById('reviewsEmpty');
    if (!grid) return;
    grid.innerHTML = '';
    (list || []).slice(0, 9).forEach(r => {
      const card = document.createElement('div');
      card.className = 'testi-card';
      const stars = document.createElement('div');
      stars.className = 'stars';
      const n = Math.max(1, Math.min(5, parseInt(r.stars, 10) || 5));
      stars.textContent = '★'.repeat(n) + '☆'.repeat(5 - n);
      stars.setAttribute('aria-label', n + ' out of 5 stars');
      const text = document.createElement('p');
      text.className = 'review-text';
      text.textContent = '“' + String(r.text || '') + '”';
      const who = document.createElement('div');
      who.className = 'testi-author';
      who.textContent = String(r.name || 'Parent') + (r.player ? ' · ' + r.player : '');
      card.append(stars, text, who);
      grid.appendChild(card);
    });
    if (empty) empty.style.display = grid.children.length ? 'none' : '';
  }
  if (document.getElementById('reviewsGrid')) {
    renderReviews([]);
    if (BOOKING_API) {
      fetch(BOOKING_API + '?type=reviews&t=' + Date.now(), { cache: 'no-store' })
        .then(res => res.json())
        .then(d => renderReviews(d.reviews || []))
        .catch(() => {});
    }
  }

  function openReview() {
    document.getElementById('reviewModal').classList.add('show');
  }
  function closeReview() {
    document.getElementById('reviewModal').classList.remove('show');
    setTimeout(() => {
      document.getElementById('reviewStep1').style.display = '';
      document.getElementById('reviewDone').style.display = 'none';
    }, 300);
  }
  document.getElementById('reviewModal')?.addEventListener('click', function(e) {
    if (e.target === this) closeReview();
  });

  function submitReview(e) {
    e.preventDefault();
    const form = document.getElementById('reviewForm');
    const btn = form.querySelector('.send-btn');
    const data = {
      type: 'review',
      name: document.getElementById('reviewName').value.trim(),
      player: document.getElementById('reviewPlayer').value.trim(),
      stars: (form.querySelector('input[name="reviewStars"]:checked') || {}).value || '5',
      text: document.getElementById('reviewText').value.trim(),
      email: document.getElementById('reviewEmail').value.trim(),
      consent: document.getElementById('reviewConsent').checked,
      website: document.getElementById('reviewWebsite').value
    };
    btn.disabled = true;
    btn.textContent = 'Sending…';

    const resetBtn = (label) => {
      btn.disabled = false;
      btn.textContent = label || 'Send review';
    };
    const done = () => {
      document.getElementById('reviewDoneMsg').textContent = '✓ Thanks, ' + data.name + "! Your review was sent. Coach Chucho will read it, and it'll show up here once it's approved.";
      document.getElementById('reviewStep1').style.display = 'none';
      document.getElementById('reviewDone').style.display = 'block';
      clearInline(form);
      form.reset();
      resetBtn();
    };
    const slow = () => {
      resetBtn();
      alertInline(form, 'This is taking longer than usual. Your review may already be on its way, so please wait a minute before you try again.');
    };
    const fail = (err) => {
      resetBtn('Try again');
      const detail = /[?&]debug/.test(location.search) && err ? ' [' + (err.name || '') + ': ' + (err.message || '') + ']' : '';
      alertInline(form, 'Something went wrong sending your review. Please try again, or message Coach Chucho on Instagram.' + detail);
    };

    if (data.website) { done(); return; }
    clearInline(form);
    postToFormSubmit({
      _subject: 'New review from ' + data.name + ' (' + data.stars + ' stars)',
      Name: data.name, Player: data.player || '(not given)', Stars: data.stars,
      Review: data.text, Email: data.email || '(not given)', 'OK to show on site': data.consent ? 'yes' : 'no'
    }).then(result => (result === 'sent' ? done() : slow()), fail);
  }
  function clearInline(form) {
    const el = form.querySelector('.form-error');
    if (el) el.remove();
  }
  function alertInline(form, msg) {
    let el = form.querySelector('.form-error');
    if (!el) {
      el = document.createElement('div');
      el.className = 'step2-hint form-error';
      el.setAttribute('role', 'alert');
      form.querySelector('.modal-actions').before(el);
    }
    el.textContent = msg;
  }
