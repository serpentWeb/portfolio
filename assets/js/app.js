/* Event-driven motion: one frame per scroll batch, all layout reads before writes. */
const portfolioMotion = (() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const readers = new Set();
  let frame = 0;
  const schedule = () => {
    if (frame || document.hidden) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const writes = [...readers].map(read => read()).filter(Boolean);
      writes.forEach(write => write());
    });
  };
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { cancelAnimationFrame(frame); frame = 0; }
    else schedule();
  });
  const subscribe = read => { readers.add(read); schedule(); return () => readers.delete(read); };
  // Intersection alone doesn't stop work in a background tab.
  const observeActive = (el, change) => {
    let visible = false;
    const update = () => change(visible && !document.hidden && !reduced.matches);
    const io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update(); });
    io.observe(el);
    document.addEventListener('visibilitychange', update);
    reduced.addEventListener('change', update);
    update();
    return () => { io.disconnect(); document.removeEventListener('visibilitychange', update); reduced.removeEventListener('change', update); };
  };
  return { reduced, schedule, subscribe, observeActive };
})();

document.addEventListener('alpine:init', () => {
  Alpine.data('site', () => ({
    menu: false, scrolled: false, lightbox: null,
    init() {
      const backdrop = this.$el.querySelector('.hero-backdrop');
      let lastOpacity = '';
      this.cleanup = portfolioMotion.subscribe(() => {
        const scrolled = window.scrollY > 8;
        const progress = Math.min(1, Math.max(0, window.scrollY / Math.max(320, innerHeight * .75)));
        const opacity = (0.2 * (1 - progress * progress * (3 - 2 * progress))).toFixed(4);
        const updateBackdrop = backdrop && opacity !== lastOpacity;
        if (scrolled === this.scrolled && !updateBackdrop) return;
        return () => {
          this.scrolled = scrolled;
          if (updateBackdrop) { backdrop.style.opacity = opacity; lastOpacity = opacity; }
        };
      });
    },
    destroy() { this.cleanup?.(); },
  }));

  Alpine.data('toc', () => ({
    active: '',
    init() {
      const io = new IntersectionObserver(entries => {
        entries.forEach(en => { if (en.isIntersecting) this.active = en.target.id; });
      }, { rootMargin: '-30% 0px -60% 0px' });
      document.querySelectorAll('.case__body section[id]').forEach(s => io.observe(s));
      this.cleanup = () => io.disconnect();
    },
    destroy() { this.cleanup?.(); },
  }));

  Alpine.data('stage', () => ({
    init() {
      const root = this.$el, pin = root.querySelector('.stage__pin'), card = root.querySelector('.stage__card');
      const title = root.querySelector('.stage__title'), photo = root.querySelector('.stage__photo');
      const shadow = root.querySelector('.stage__shadow'), panel = root.querySelector('.stage__panel');
      const mark = root.querySelector('.stage__mark'), foot = root.querySelector('.stage__foot');
      const wide = matchMedia('(min-width: 960px) and (min-height: 700px)');
      const clamp = v => Math.min(1, Math.max(0, v));
      let enabled = false, visible = false, total = 0, stickyTop = 0, dirty = true, last = '';
      let inset = 0, photoShift = 0, panelLeft = 24, panelWidth = 0;
      const mode = () => {
        const before = root.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(root).marginTop);
        root.style.setProperty('--stage-before', `${before}px`);
        enabled = wide.matches && !portfolioMotion.reduced.matches;
        root.classList.toggle('stage--pin', enabled);
        root.classList.remove('stage--ready');
        [title, photo, shadow, panel, mark, foot].forEach(el => { el.style.removeProperty('transform'); el.style.removeProperty('opacity'); });
        card.style.removeProperty('clip-path');
        panel.style.removeProperty('--panel-left'); panel.style.removeProperty('--panel-width');
        panel.inert = enabled;
        dirty = true; last = '';
        portfolioMotion.schedule();
      };
      const unsubscribe = portfolioMotion.subscribe(() => {
        if (!enabled || !visible) return;
        const measure = dirty;
        if (measure) {
          total = pin.offsetHeight - card.offsetHeight;
          stickyTop = parseFloat(getComputedStyle(card).top) || 0;
          const width = card.clientWidth;
          const menuWidth = document.querySelector('.topbar .wrap').getBoundingClientRect().width;
          const finalWidth = Math.min(menuWidth, width);
          inset = (width - finalWidth) / 2;
          panelLeft = inset + 24; panelWidth = finalWidth * .48 - 36;
          photoShift = inset + finalWidth * .73 - width * .5;
          dirty = false;
        }
        const p = total > 0 ? clamp((stickyTop - pin.getBoundingClientRect().top) / total) : 0;
        const fade = clamp((p - .03) / .3), close = clamp((p - .18) / .46);
        const reveal = clamp((p - .32) / .32), light = clamp(p / .32);
        const key = [fade, close, reveal, light, inset, panelWidth].map(v => v.toFixed(3)).join(':');
        if (key === last && !measure) return;
        last = key;
        return () => {
          if (measure) {
            panel.style.setProperty('--panel-left', `${panelLeft}px`);
            panel.style.setProperty('--panel-width', `${panelWidth}px`);
          }
          // Crop the scene symmetrically without resizing/reflowing its text on each frame.
          card.style.clipPath = `inset(0 ${inset * close}px round 28px)`;
          title.style.opacity = 1 - fade; title.style.transform = `translateY(${-48 * fade}px)`;
          photo.style.transform = `translate(${photoShift * close}px, ${(1 - light) * 10}px) scale(${1 + .24 * close})`;
          shadow.style.opacity = .86 * (1 - light);
          panel.style.opacity = reveal; panel.style.transform = `translateX(${(1 - reveal) * -24}px)`;
          mark.style.opacity = 1 - fade; foot.style.opacity = 1 - fade;
          panel.inert = reveal < .95;
          root.classList.toggle('stage--ready', reveal >= .95);
        };
      });
      const activeCleanup = portfolioMotion.observeActive(root, active => { visible = active; portfolioMotion.schedule(); });
      // CSS loops run only while the panel is visible, the tab is active and motion is allowed.
      const textureCleanup = portfolioMotion.observeActive(panel, active => { root.classList.toggle('stage--texture-active', active); });
      const resize = new ResizeObserver(() => { dirty = true; portfolioMotion.schedule(); });
      resize.observe(pin); resize.observe(card);
      wide.addEventListener('change', mode); portfolioMotion.reduced.addEventListener('change', mode);
      mode();
      this.cleanup = () => { unsubscribe(); activeCleanup(); textureCleanup(); root.classList.remove('stage--texture-active'); resize.disconnect(); wide.removeEventListener('change', mode); portfolioMotion.reduced.removeEventListener('change', mode); };
    },
    destroy() { this.cleanup?.(); },
  }));

  Alpine.data('principleVisual', () => ({
    init() {
      const root = this.$el, scene = root.closest('.about-scene');
      const pin = scene?.querySelector('.about-scene__pin'), card = scene?.querySelector('.about-scene__card');
      const properties = ['--pv-shift', '--pv-lift', '--pv-scale', '--pv-opacity', '--pv-dash-offset'];
      const clamp = value => Math.min(1, Math.max(0, value));
      let active = false, last = '';
      const reset = () => { properties.forEach(name => root.style.removeProperty(name)); last = ''; };
      const stopObserving = portfolioMotion.observeActive(root, on => {
        active = on;
        if (portfolioMotion.reduced.matches) reset();
        portfolioMotion.schedule();
      });
      const unsubscribe = portfolioMotion.subscribe(() => {
        if (!active) return;
        let progress;
        if (scene?.classList.contains('about-scene--pin')) {
          // Keep moving as the parent scene is pinned and the side cards emerge.
          const top = parseFloat(getComputedStyle(card).top) || 0;
          const travel = Math.max(1, pin.offsetHeight - card.offsetHeight);
          progress = clamp(((top - pin.getBoundingClientRect().top) / travel - .56) / .44);
        } else {
          progress = clamp((innerHeight * .92 - root.getBoundingClientRect().top) / (innerHeight * .74));
        }
        const eased = progress * progress * (3 - 2 * progress), key = eased.toFixed(4);
        if (key === last) return;
        last = key;
        return () => {
          root.style.setProperty('--pv-shift', `${((1 - eased) * 8).toFixed(2)}px`);
          root.style.setProperty('--pv-lift', `${((1 - eased) * 4).toFixed(2)}px`);
          root.style.setProperty('--pv-scale', (.94 + eased * .06).toFixed(4));
          root.style.setProperty('--pv-opacity', (.65 + eased * .35).toFixed(4));
          root.style.setProperty('--pv-dash-offset', ((1 - eased) * 24).toFixed(2));
        };
      });
      this.cleanup = () => { unsubscribe(); stopObserving(); reset(); };
    },
    destroy() { this.cleanup?.(); },
  }));

  Alpine.data('aboutScene', () => ({
    init() {
      const root = this.$el, pin = root.querySelector('.about-scene__pin'), card = root.querySelector('.about-scene__card');
      const photo = root.querySelector('.bento__photo'), intro = root.querySelector('.about__intro');
      const sides = [...root.querySelectorAll('.bento__stats, .bento__tiles')];
      const wide = matchMedia('(min-width: 1280px) and (min-height: 800px)');
      const clamp = v => Math.min(1, Math.max(0, v));
      let enabled = false, active = false, dirty = true, top = 0, travel = 1, last = '';
      const mode = () => {
        enabled = wide.matches && !portfolioMotion.reduced.matches;
        root.classList.toggle('about-scene--pin', enabled);
        // Long translations must fit before the scene can be pinned to a viewport.
        const cardsOverflow = () => sides.some(side => [...side.children].some(el =>
          el.offsetTop + el.offsetHeight > side.clientHeight + 1 || el.scrollHeight > el.clientHeight + 1
        ));
        if (enabled && cardsOverflow()) {
          enabled = false;
          root.classList.remove('about-scene--pin');
        }
        [photo, intro, ...sides].filter(Boolean).forEach(el => { el.style.removeProperty('transform'); el.style.removeProperty('opacity'); el.style.removeProperty('clip-path'); });
        dirty = true; last = ''; portfolioMotion.schedule();
      };
      const unsubscribe = portfolioMotion.subscribe(() => {
        if (!enabled || !active) return;
        if (dirty) { top = parseFloat(getComputedStyle(card).top) || 0; travel = Math.max(1, pin.offsetHeight - card.offsetHeight); dirty = false; }
        const p = clamp((top - pin.getBoundingClientRect().top) / travel);
        const fade = clamp((p - .08) / .28), close = clamp((p - .24) / .48), reveal = clamp((p - .52) / .28);
        const key = [fade, close, reveal].map(v => v.toFixed(3)).join(':');
        if (last === key) return;
        last = key;
        return () => {
          if (intro) { intro.style.opacity = 1 - fade; intro.style.transform = `translateY(${-32 * fade}px)`; }
          photo.style.clipPath = `inset(0 ${close * 32.3}% round 22px)`;
          sides.forEach((el, i) => { el.style.opacity = reveal; el.style.transform = `translateX(${(1 - reveal) * (i ? -20 : 20)}px)`; });
        };
      });
      const activeCleanup = portfolioMotion.observeActive(root, value => { active = value; portfolioMotion.schedule(); });
      const resize = new ResizeObserver(() => { dirty = true; portfolioMotion.schedule(); });
      resize.observe(pin); resize.observe(card);
      wide.addEventListener('change', mode); portfolioMotion.reduced.addEventListener('change', mode);
      window.addEventListener('resize', mode, { passive: true });
      document.fonts.ready.then(mode);
      mode();
      this.cleanup = () => { unsubscribe(); activeCleanup(); resize.disconnect(); wide.removeEventListener('change', mode); portfolioMotion.reduced.removeEventListener('change', mode); window.removeEventListener('resize', mode); };
    },
    destroy() { this.cleanup?.(); },
  }));

  Alpine.data('expandingSurface', () => ({
    init() {
      const root = this.$el;
      let active = false, last = '';
      const reset = () => {
        if (!portfolioMotion.reduced.matches) return;
        ['--surface-progress', '--surface-rise', '--surface-video-scale'].forEach(name => root.style.removeProperty(name));
        last = '';
      };
      const unsubscribe = portfolioMotion.subscribe(() => {
        if (!active) return;
        const p = Math.min(1, Math.max(0, 1 - root.getBoundingClientRect().top / innerHeight));
        const eased = p * p * (3 - 2 * p);
        const key = `${eased.toFixed(4)}:${innerHeight}`;
        if (key === last) return;
        last = key;
        return () => {
          // Reveal the full-viewport surface without changing document height or text scale.
          root.style.setProperty('--surface-progress', eased.toFixed(4));
          root.style.setProperty('--surface-rise', `${(1 - eased) * innerHeight * .06}px`);
          root.style.setProperty('--surface-video-scale', (1 + .06 * (1 - eased)).toFixed(4));
        };
      });
      const stopObserving = portfolioMotion.observeActive(root, on => {
        active = on;
        root.classList.toggle('expanding-surface--active', on);
        reset();
        portfolioMotion.schedule();
      });
      this.cleanup = () => { unsubscribe(); stopObserving(); root.classList.remove('expanding-surface--active'); };
    },
    destroy() { this.cleanup?.(); },
  }));

  Alpine.data('backgroundVideo', () => ({
    init() {
      const video = this.$el;
      const speed = () => { video.defaultPlaybackRate = .5; video.playbackRate = .5; };
      let active = false;
      video.muted = true;
      speed();
      video.addEventListener('loadedmetadata', speed);
      // Load on entry, pause offscreen/in background tabs, and keep the poster for reduced motion.
      const stopObserving = portfolioMotion.observeActive(video, on => {
        active = on;
        if (!active) { video.pause(); return; }
        if (!video.hasAttribute('src')) video.src = video.dataset.src;
        speed();
        video.play().then(() => { if (!active) video.pause(); }).catch(() => {});
      });
      this.cleanup = () => { active = false; stopObserving(); video.pause(); video.removeEventListener('loadedmetadata', speed); };
    },
    destroy() { this.cleanup?.(); },
  }));

  Alpine.data('caseVideo', () => ({
    init() {
      const video = this.$el;
      let active = false;
      const stopObserving = portfolioMotion.observeActive(video, on => {
        if (!on) {
          active = false;
          video.pause();
          return;
        }
        if (active) return;
        active = true;
        video.muted = true;
        video.play().then(() => { if (!active) video.pause(); }).catch(() => {});
      });
      this.cleanup = () => { active = false; stopObserving(); video.pause(); };
    },
    destroy() { this.cleanup?.(); },
  }));

  Alpine.data('process', count => ({
    on: 0, auto: false, timer: null, active: false, held: false,
    init() {
      this.cleanup = portfolioMotion.observeActive(this.$el.querySelector('.process__board') || this.$el, active => {
        this.active = active;
        if (active && !this.held) this.start(); else this.stop();
      });
    },
    start() {
      if (this.timer || !this.active || this.held || count < 2) return;
      this.auto = true;
      // Changing the active column restarts its CSS animation; no forced offsetWidth read.
      this.timer = setInterval(() => { this.on = (this.on + 1) % count; }, 6000);
    },
    stop() { clearInterval(this.timer); this.timer = null; this.auto = false; },
    pick(i) { this.held = true; this.on = i; this.stop(); },
    resume() {
      if (this.$el.contains(document.activeElement)) return;
      this.held = false; this.start();
    },
    destroy() { this.stop(); this.cleanup?.(); },
  }));

  Alpine.data('progress', () => ({
    p: 0,
    init() {
      const body = document.querySelector('.case__body');
      if (!body) return;
      this.cleanup = portfolioMotion.subscribe(() => {
        const r = body.getBoundingClientRect(), total = Math.max(1, r.height - innerHeight * .6);
        const p = Math.min(1, Math.max(0, (innerHeight * .4 - r.top) / total));
        return p !== this.p ? () => { this.p = p; } : null;
      });
    },
    destroy() { this.cleanup?.(); },
  }));
});

/* Scroll reveal and number count-up. Plain JS, no library.
   Elements fade and rise into place once, the first time they enter the viewport.
   Nothing is hidden without JS (the .js class is set in <head>) or with reduced motion. */
(() => {
  const reduce = portfolioMotion.reduced.matches;

  // What reveals, and which groups get a staggered delay between siblings
  const SINGLE = [
    '.section-head', '.work .cards > li', '.process__board', '.bento__stat', '.bento__tile', '.cv > h2', '.cv h3', '.cv li',
    '.contact-footer__invitation > *', '.contact-footer__top > nav', '.contact-footer__bottom', '.contact-footer__wordmark',
    '.outcomes__intro', '.outcomes__item', '.case__hero > *:not(.facts)', '.facts', '.case__layout + .next', '.next a',
    '.prose > section > h2', '.prose > section > p', '.prose > section > ul', '.prose > section > ol',
    '.prose .callout', '.prose table', '.prose .shot', '.prose .shots', '.prose .metric', '.marquee__caption',
  ];
  const STAGGER = ['.work .cards > li', '.prose .metric', '.bento__stat', '.bento__tile', '.contact-footer__invitation > *', '.contact-footer__top > nav'];

  const start = () => {
    document.querySelectorAll(SINGLE.join(',')).forEach((el) => el.classList.add('rv'));
    STAGGER.forEach((sel) => {
      const groups = new Map();
      document.querySelectorAll(sel).forEach((el) => {
        const list = groups.get(el.parentElement) || [];
        list.push(el); groups.set(el.parentElement, list);
      });
      groups.forEach((list) => list.forEach((el, i) => el.style.setProperty('--d', `${Math.min(i % 4, 3) * 90}ms`)));
    });

    const els = [...document.querySelectorAll('.rv')];
    if (reduce || !('IntersectionObserver' in window)) { els.forEach((el) => el.classList.add('in')); return; }

    const reveal = (entries, observer) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        en.target.classList.add('in');
        en.target.querySelectorAll?.('.metric__value').forEach(countUp);
        observer.unobserve(en.target);
      });
    };
    const io = new IntersectionObserver(reveal, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    // The final wordmark can sit at the page edge on mobile: keep the full viewport.
    const footerIO = new IntersectionObserver(reveal, { threshold: 0.08 });
    els.forEach((el) => (el.closest('.contact-footer') ? footerIO : io).observe(el));
  };

  // "119", "4.52", "4,52", "43 of 111", "64/64", "~936": animate the first number, keep the rest
  function countUp(el) {
    if (el.dataset.counted) return;
    el.dataset.counted = '1';
    const text = el.textContent;
    const m = text.match(/\d+(?:[.,]\d+)?/);
    if (!m) return;
    const raw = m[0], sep = raw.includes(',') ? ',' : '.';
    const target = parseFloat(raw.replace(',', '.'));
    const decimals = (raw.split(/[.,]/)[1] || '').length;
    if (!isFinite(target) || target === 0) return;
    const before = text.slice(0, m.index), after = text.slice(m.index + raw.length);
    const t0 = performance.now(), dur = 1200;
    const ease = (x) => 1 - Math.pow(1 - x, 3);
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      const v = (target * ease(k)).toFixed(decimals).replace('.', sep);
      el.textContent = before + v + after;
      if (k < 1 && !done && !document.hidden && !portfolioMotion.reduced.matches) requestAnimationFrame(tick); else el.textContent = text;
    };
    let done = false;
    requestAnimationFrame(tick);
    // Background tabs throttle animation frames; never leave a half-counted number on screen
    setTimeout(() => { done = true; el.textContent = text; }, dur + 150);
  }

  // Words only update while visible, and only when the highlighted count changes.
  const words = () => {
    document.querySelectorAll('[data-words]').forEach(el => {
      const parts = el.textContent.trim().split(/\s+/);
      el.replaceChildren(...parts.flatMap((word, i) => {
        const span = document.createElement('span'); span.textContent = word;
        return i ? [document.createTextNode(' '), span] : [span];
      }));
      const spans = [...el.children];
      let active = false, last = -1;
      const paint = n => { if (n === last) return; last = n; spans.forEach((s, i) => s.classList.toggle('on', i < n)); };
      portfolioMotion.observeActive(el, on => { active = on; if (portfolioMotion.reduced.matches) paint(spans.length); portfolioMotion.schedule(); });
      portfolioMotion.subscribe(() => {
        if (!active) return;
        const top = el.getBoundingClientRect().top;
        const n = Math.round(Math.min(1, Math.max(0, (innerHeight * .85 - top) / (innerHeight * .55))) * spans.length);
        return n !== last ? () => paint(n) : null;
      });
    });
  };
  const decorations = () => {
    document.querySelectorAll('.marquee').forEach(el => {
      portfolioMotion.observeActive(el, active => {
        el.classList.toggle('motion-active', active);
      });
    });
  };
  const boot = () => { start(); words(); decorations(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
