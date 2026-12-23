(() => {
  const header = document.querySelector('.site-header');
  const inner = header?.querySelector('.header-inner');
  const menu = document.getElementById('site-menu');
  const menuBtn = header?.querySelector('.menu-button');

  if (header && inner && menu) {
    const hasPopover = Object.hasOwn(HTMLElement.prototype, 'popover');
    let lastWidth = 0;
    let rafId = 0;

    const updateNavLayout = () => {
      const wasWide = header.classList.contains('is-wide');
      const currentWidth = header.clientWidth;

      if (!wasWide && currentWidth <= lastWidth && lastWidth !== 0) return;
      lastWidth = currentWidth;

      const wasOpen = hasPopover && menu.matches(':popover-open');
      header.classList.add('is-measuring', 'is-wide');
      const fits = inner.scrollWidth <= inner.clientWidth + 1;

      if (fits) {
        menu.removeAttribute('popover');
      } else {
        header.classList.remove('is-wide');
        if (hasPopover) {
          menu.setAttribute('popover', 'auto');
          if (wasOpen) {
            try {
              menu.showPopover();
            } catch {}
          }
        }
      }

      requestAnimationFrame(() => header.classList.remove('is-measuring'));
    };

    if (!hasPopover && menuBtn) {
      menuBtn.addEventListener('click', () => menu.classList.toggle('is-fallback-open'));
    }

    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(updateNavLayout);
    });
    ro.observe(header);
    ro.observe(menu);
    updateNavLayout();
  }
})();

(() => {
  const links = [...document.querySelectorAll('.site-menu [data-nav-anchor]')];
  if (!links.length) return;

  const sections = links
    .map((link) => document.getElementById(link.dataset.navAnchor))
    .filter(Boolean);
  if (sections.length !== links.length) return;

  const setActive = (id) => {
    links.forEach((link) => {
      const active = link.dataset.navAnchor === id;
      link.classList.toggle('is-active-section', active);
      if (active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  };

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visible) setActive(visible.target.id);
      },
      { rootMargin: '-25% 0px -55% 0px', threshold: [0, 0.1, 0.25, 0.5] },
    );
    sections.forEach((section) => observer.observe(section));
  }

  const menu = document.getElementById('site-menu');
  links.forEach((link) => {
    link.addEventListener('click', () => {
      setActive(link.dataset.navAnchor);
      if (menu?.matches(':popover-open')) menu.hidePopover();
      menu?.classList.remove('is-fallback-open');
    });
  });

  document.querySelectorAll('.hud-btn-lang').forEach((link) => {
    link.addEventListener('click', () => {
      if (window.location.hash && !link.hash) link.href += window.location.hash;
    });
  });
})();
