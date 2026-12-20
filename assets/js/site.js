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
            try { menu.showPopover(); } catch {}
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
