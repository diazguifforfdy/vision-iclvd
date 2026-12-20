(function () {
  'use strict';

  const cfg = window.VISION_CONFIG || {};
  const fallback = cfg.fallbackRelease || {
    tag: 'v1.0.3',
    name: 'Vision ICLVD v1.0.3',
    date: '2026-12-15',
    sizeMB: '150.0 MB',
    downloadUrl: 'https://github.com/diazguifforfdy/vision-iclvd/releases/latest',
    releaseUrl: 'https://github.com/diazguifforfdy/vision-iclvd/releases/latest',
  };

  /* =========================================================================
     Helpers & OS Detection
     ========================================================================= */
  function detectOS() {
    const ua = window.navigator.userAgent || '';
    const platform = window.navigator.platform || '';
    if (/Mac|iPhone|iPad|iPod/i.test(ua) || /Mac/i.test(platform)) {
      return 'mac';
    }
    if (/Linux/i.test(ua) || /Linux/i.test(platform)) {
      return 'linux';
    }
    return 'win';
  }

  function formatDateEs(isoString) {
    if (!isoString) return 'recientemente';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    return new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(d);
  }

  function formatBytesMB(bytes) {
    if (!bytes || typeof bytes !== 'number') return fallback.sizeMB;
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function setDownloadLinks(url) {
    document.querySelectorAll('.js-download-link').forEach((el) => {
      el.setAttribute('href', url);
    });
  }

  /* =========================================================================
     1. Mobile Navigation
     ========================================================================= */
  function initMobileMenu() {
    const toggle = document.getElementById('mobile-menu-toggle');
    const menu = document.getElementById('mobile-menu');
    if (!toggle || !menu) return;

    toggle.addEventListener('click', () => {
      const open = menu.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', String(open));
    });

    menu.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        menu.classList.remove('is-open');
        toggle.setAttribute('aria-expanded', 'false');
      });
    });
  }

  /* =========================================================================
     2. Dynamic GitHub Latest Release & Multi-OS Asset Detection
     ========================================================================= */
  function parseChangelogBullets(markdownBody) {
    if (!markdownBody) return [];
    const lines = markdownBody.split(/\r?\n/);
    const bullets = [];
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (/^[-*]\s+/.test(trimmed)) {
        const clean = trimmed.replace(/^[-*]\s+/, '').trim();
        if (clean.length > 8) bullets.push(clean);
      }
      if (bullets.length >= 7) break;
    }
    return bullets;
  }

  function renderChangelogBullet(text) {
    const li = document.createElement('li');
    const parts = text.split(/(\*\*[^*]+\*\*)/g);
    parts.forEach((part) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        const strong = document.createElement('strong');
        strong.textContent = part.slice(2, -2);
        li.appendChild(strong);
      } else {
        li.appendChild(document.createTextNode(part.replace(/`/g, '')));
      }
    });
    return li;
  }

  function applyReleaseInfo(info) {
    const userOS = detectOS();
    const tag = info.tag || fallback.tag;
    const navBadge = document.getElementById('nav-version-badge');
    const heroLabel = document.getElementById('hero-download-label');
    const heroBtn = document.getElementById('hero-download-btn');
    const metaOS = document.getElementById('meta-os');
    const metaSize = document.getElementById('meta-size');
    const metaDate = document.getElementById('meta-date');
    const changelogTag = document.getElementById('changelog-tag');
    const changelogTitle = document.getElementById('changelog-title');
    const changelogDate = document.getElementById('changelog-date');
    const footerVer = document.getElementById('footer-version-text');

    if (navBadge) navBadge.textContent = tag;

    // Adapta el botón principal según el sistema operativo detectado
    let primaryDownloadUrl = info.downloadUrl || fallback.downloadUrl;
    let osLabel = 'Windows 10 / 11 (64-bit)';

    if (userOS === 'mac') {
      osLabel = 'macOS (Apple Silicon & Intel)';
      if (info.macArmDmg) primaryDownloadUrl = info.macArmDmg;
      else if (info.macDmg) primaryDownloadUrl = info.macDmg;
      if (heroLabel) heroLabel.textContent = `Descargar para Mac .dmg (${tag})`;
    } else if (userOS === 'linux') {
      osLabel = 'Linux (AppImage 64-bit)';
      if (info.linuxAppImage) primaryDownloadUrl = info.linuxAppImage;
      if (heroLabel) heroLabel.textContent = `Descargar para Linux .AppImage (${tag})`;
    } else {
      if (info.winExe) primaryDownloadUrl = info.winExe;
      if (heroLabel) heroLabel.textContent = `Descargar Gratis para Windows (${tag})`;
    }

    if (heroBtn) heroBtn.setAttribute('href', primaryDownloadUrl);
    setDownloadLinks(primaryDownloadUrl);

    if (metaOS) metaOS.textContent = osLabel;
    if (metaSize) metaSize.textContent = info.sizeMB || fallback.sizeMB;
    if (metaDate) metaDate.textContent = formatDateEs(info.date);
    if (changelogTag) changelogTag.textContent = tag;
    if (changelogTitle && info.title) changelogTitle.textContent = info.title;
    if (changelogDate) changelogDate.textContent = `Publicado el ${formatDateEs(info.date)}`;
    if (footerVer) footerVer.textContent = `Última versión estable: ${tag}`;

    // Actualiza enlaces directos a otros sistemas operativos si existen en la página
    const linkWin = document.getElementById('dl-link-win');
    const linkMacArm = document.getElementById('dl-link-mac-arm');
    const linkMacIntel = document.getElementById('dl-link-mac-intel');
    const linkLinux = document.getElementById('dl-link-linux');

    if (linkWin && (info.winExe || info.downloadUrl)) {
      linkWin.setAttribute('href', info.winExe || info.downloadUrl);
    }
    if (linkMacArm && (info.macArmDmg || info.macDmg)) {
      linkMacArm.setAttribute('href', info.macArmDmg || info.macDmg);
      linkMacArm.style.display = 'inline-flex';
    }
    if (linkMacIntel && (info.macIntelDmg || info.macDmg)) {
      linkMacIntel.setAttribute('href', info.macIntelDmg || info.macDmg);
      linkMacIntel.style.display = 'inline-flex';
    }
    if (linkLinux && info.linuxAppImage) {
      linkLinux.setAttribute('href', info.linuxAppImage);
      linkLinux.style.display = 'inline-flex';
    }

    if (info.bullets && info.bullets.length > 0) {
      const list = document.getElementById('changelog-list');
      if (list) {
        list.innerHTML = '';
        info.bullets.forEach((b) => list.appendChild(renderChangelogBullet(b)));
      }
    }
  }

  function compareTagSemver(tagA, tagB) {
    const pa = String(tagA || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(tagB || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i += 1) {
      if ((pa[i] || 0) > (pb[i] || 0)) return 1;
      if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    }
    return 0;
  }

  async function fetchLatestRelease() {
    applyReleaseInfo({
      tag: fallback.tag,
      title: fallback.name.replace(/^Vision ICLVD\s+v[\d.]+\s*[—-]\s*/i, ''),
      date: fallback.date,
      sizeMB: fallback.sizeMB,
      downloadUrl: fallback.winExe || fallback.downloadUrl,
      winExe: fallback.winExe || fallback.downloadUrl,
      macArmDmg: fallback.macArmDmg || null,
      macIntelDmg: fallback.macIntelDmg || null,
      macDmg: fallback.macArmDmg || fallback.macIntelDmg || null,
      linuxAppImage: fallback.linuxAppImage || null,
    });

    if (!cfg.repoOwner || !cfg.repoName) return;

    try {
      const res = await fetch(
        `https://api.github.com/repos/${cfg.repoOwner}/${cfg.repoName}/releases/latest`,
        { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = await res.json();

      // Si GitHub Actions aún está compilando una versión más reciente que /releases/latest,
      // no degradar la página a una versión anterior ni mezclar tags con nombres de archivo.
      if (data.tag_name && fallback.tag && compareTagSemver(data.tag_name, fallback.tag) < 0) {
        const prevRes = await fetch(
          `https://api.github.com/repos/${cfg.repoOwner}/${cfg.repoName}/releases/tags/${encodeURIComponent(data.tag_name)}`,
          { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' }
        );
        if (!prevRes.ok) return;
      }

      const assets = Array.isArray(data.assets) ? data.assets : [];
      const exeAsset = assets.find((a) => /\.exe$/i.test(a.name || '') && !/blockmap/i.test(a.name || ''));
      const macArmDmg = assets.find((a) => /arm64\.dmg$/i.test(a.name || ''));
      const macIntelDmg = assets.find((a) => /\.dmg$/i.test(a.name || '') && !/arm64/i.test(a.name || ''));
      const macGenericDmg = macArmDmg || macIntelDmg || assets.find((a) => /\.dmg$/i.test(a.name || ''));
      const linuxAsset = assets.find((a) => /\.AppImage$/i.test(a.name || ''));

      // Solo aplicar el release remoto cuando ya tiene su instalador compilado y publicado
      if (!exeAsset && !macGenericDmg && !linuxAsset) return;

      applyReleaseInfo({
        tag: data.tag_name || fallback.tag,
        title: (data.name || fallback.name).replace(/^Vision ICLVD\s+v[\d.]+\s*[—-]\s*/i, ''),
        date: data.published_at || fallback.date,
        sizeMB: exeAsset ? formatBytesMB(exeAsset.size) : fallback.sizeMB,
        downloadUrl: exeAsset ? exeAsset.browser_download_url : (fallback.winExe || fallback.downloadUrl),
        winExe: exeAsset ? exeAsset.browser_download_url : null,
        macArmDmg: macArmDmg ? macArmDmg.browser_download_url : null,
        macIntelDmg: macIntelDmg ? macIntelDmg.browser_download_url : null,
        macDmg: macGenericDmg ? macGenericDmg.browser_download_url : null,
        linuxAppImage: linuxAsset ? linuxAsset.browser_download_url : null,
        bullets: parseChangelogBullets(data.body),
      });
    } catch (_) {
      // Mantiene los valores de respaldo si no hay conexión o se excede el rate limit
    }
  }

  /* =========================================================================
     3. Community, Courses Channel & Donation Links from config.js
     ========================================================================= */
  function initConfiguredLinks() {
    const joinBtn = document.getElementById('community-join-btn');
    const communityHint = document.getElementById('community-hint');
    const coursesChannelBtn = document.getElementById('courses-channel-btn');
    const donationLink = document.getElementById('footer-donation-link');

    if (cfg.communityUrl && joinBtn) {
      joinBtn.setAttribute('href', cfg.communityUrl);
      joinBtn.setAttribute('target', '_blank');
      joinBtn.setAttribute('rel', 'noopener noreferrer');
      joinBtn.textContent = cfg.communityLabel || 'Unirme a la Comunidad';
      if (communityHint) {
        communityHint.textContent =
          'Recibe avisos de nuevas versiones, mini cursos y soporte directo junto a otras iglesias.';
      }
    }

    if (cfg.coursesChannelUrl && coursesChannelBtn) {
      coursesChannelBtn.setAttribute('href', cfg.coursesChannelUrl);
      coursesChannelBtn.setAttribute('target', '_blank');
      coursesChannelBtn.setAttribute('rel', 'noopener noreferrer');
      coursesChannelBtn.textContent = 'Ver canal de Mini Cursos en video';
    }

    if (cfg.donationUrl && donationLink) {
      donationLink.setAttribute('href', cfg.donationUrl);
      donationLink.style.display = 'inline';
    }
  }

  /* =========================================================================
     4. Mini Courses Grid & Interactive Modal
     ========================================================================= */
  function initCourses() {
    const grid = document.getElementById('courses-grid');
    const modal = document.getElementById('course-modal');
    const closeBtn = document.getElementById('modal-close-btn');
    const closeFooter = document.getElementById('modal-close-footer');
    const videoWrap = document.getElementById('modal-video-wrap');
    const videoIframe = document.getElementById('modal-video-iframe');
    const titleEl = document.getElementById('modal-course-title');
    const metaEl = document.getElementById('modal-course-meta');
    const summaryEl = document.getElementById('modal-course-summary');
    const stepsEl = document.getElementById('modal-course-steps');

    if (!grid || !Array.isArray(cfg.tutorials)) return;

    function openCourse(course) {
      if (!modal) return;
      if (metaEl) metaEl.textContent = `${course.category} · ${course.duration} · Nivel ${course.level}`;
      if (titleEl) titleEl.textContent = course.title;
      if (summaryEl) summaryEl.textContent = course.summary;

      if (videoWrap && videoIframe) {
        if (course.videoEmbedUrl) {
          videoIframe.src = course.videoEmbedUrl;
          videoWrap.style.display = 'block';
        } else {
          videoIframe.src = '';
          videoWrap.style.display = 'none';
        }
      }

      if (stepsEl) {
        stepsEl.innerHTML = '';
        (course.steps || []).forEach((step, idx) => {
          const li = document.createElement('li');
          const num = document.createElement('span');
          num.className = 'modal-step-idx';
          num.textContent = String(idx + 1);
          const text = document.createElement('span');
          text.textContent = step;
          li.appendChild(num);
          li.appendChild(text);
          stepsEl.appendChild(li);
        });
      }

      modal.classList.add('is-open');
      document.body.style.overflow = 'hidden';
      if (closeBtn) closeBtn.focus();
    }

    function closeCourse() {
      if (!modal) return;
      modal.classList.remove('is-open');
      document.body.style.overflow = '';
      if (videoIframe) videoIframe.src = '';
    }

    grid.innerHTML = '';
    cfg.tutorials.forEach((course) => {
      const card = document.createElement('article');
      card.className = 'course-card';

      const top = document.createElement('div');
      const meta = document.createElement('div');
      meta.className = 'course-meta';

      const cat = document.createElement('span');
      cat.className = 'course-cat';
      cat.textContent = course.category;

      const dur = document.createElement('span');
      dur.textContent = `${course.duration} · ${course.level}`;

      meta.appendChild(cat);
      meta.appendChild(dur);

      const h3 = document.createElement('h3');
      h3.textContent = course.title;

      const p = document.createElement('p');
      p.textContent = course.summary;

      top.appendChild(meta);
      top.appendChild(h3);
      top.appendChild(p);

      const footer = document.createElement('div');
      footer.className = 'course-footer';

      const status = document.createElement('span');
      status.className = 'course-status';
      status.textContent = course.videoEmbedUrl ? 'Video + guía paso a paso' : 'Guía práctica interactiva';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-sm';
      btn.textContent = course.videoEmbedUrl ? 'Ver video y pasos' : 'Abrir guía';
      btn.addEventListener('click', () => openCourse(course));

      footer.appendChild(status);
      footer.appendChild(btn);

      card.appendChild(top);
      card.appendChild(footer);
      grid.appendChild(card);
    });

    if (closeBtn) closeBtn.addEventListener('click', closeCourse);
    if (closeFooter) closeFooter.addEventListener('click', closeCourse);
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeCourse();
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal && modal.classList.contains('is-open')) {
        closeCourse();
      }
    });
  }

  /* =========================================================================
     5. Feedback & Suggestions Form
     ========================================================================= */
  function initFeedbackForm() {
    const form = document.getElementById('feedback-form');
    const copyBtn = document.getElementById('fb-copy-btn');
    const statusBox = document.getElementById('fb-status');
    if (!form || !statusBox) return;

    function buildFormattedText() {
      const church = (document.getElementById('fb-church')?.value || '').trim();
      const type = (document.getElementById('fb-type')?.value || 'Sugerencia').trim();
      const name = (document.getElementById('fb-name')?.value || '').trim();
      const message = (document.getElementById('fb-message')?.value || '').trim();

      return {
        church,
        type,
        name,
        message,
        plain: [
          `[Vision ICLVD — ${type}]`,
          `Iglesia: ${church || 'No especificada'}`,
          name ? `Contacto: ${name}` : null,
          '',
          message,
        ]
          .filter((line) => line !== null)
          .join('\n'),
      };
    }

    function showStatus(msg) {
      statusBox.textContent = msg;
      statusBox.classList.add('is-visible');
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = buildFormattedText();

      if (!data.church || !data.message) {
        showStatus('Por favor escribe el nombre de tu iglesia y tu sugerencia o comentario.');
        return;
      }

      if (cfg.feedbackFormUrl) {
        window.open(cfg.feedbackFormUrl, '_blank', 'noopener,noreferrer');
        showStatus('Abrimos el formulario oficial de sugerencias en una nueva pestaña.');
        return;
      }

      if (cfg.whatsappSupportNumber) {
        const waUrl = `https://wa.me/${cfg.whatsappSupportNumber}?text=${encodeURIComponent(data.plain)}`;
        window.open(waUrl, '_blank', 'noopener,noreferrer');
        showStatus('Listo: abrimos WhatsApp con tu mensaje redactado para enviarlo con un toque.');
        return;
      }

      if (cfg.supportEmail) {
        const subject = encodeURIComponent(`[Vision ICLVD] ${data.type} — ${data.church}`);
        const body = encodeURIComponent(data.plain);
        window.location.href = `mailto:${cfg.supportEmail}?subject=${subject}&body=${body}`;
        showStatus('Abrimos tu aplicación de correo con la sugerencia lista para enviar.');
        return;
      }

      // Fallback universal: abre un Issue prellenado en GitHub o copia al portapapeles
      const title = encodeURIComponent(`[${data.type}] ${data.church}`);
      const body = encodeURIComponent(data.plain);
      const ghUrl = `https://github.com/${cfg.repoOwner}/${cfg.repoName}/issues/new?title=${title}&body=${body}`;
      window.open(ghUrl, '_blank', 'noopener,noreferrer');
      showStatus(
        'Abrimos el buzón de sugerencias en GitHub con tu mensaje prellenado. También puedes usar "Copiar para WhatsApp".'
      );
    });

    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        const data = buildFormattedText();
        if (!data.message) {
          showStatus('Escribe primero tu sugerencia o comentario para copiarlo.');
          return;
        }
        try {
          await navigator.clipboard.writeText(data.plain);
          showStatus('¡Mensaje copiado! Ya puedes pegarlo directamente en el grupo de WhatsApp de la comunidad.');
        } catch (_) {
          showStatus('No se pudo copiar automáticamente; selecciona el texto de tu mensaje y cópialo manualmente.');
        }
      });
    }
  }

  /* =========================================================================
     Bootstrap
     ========================================================================= */
  document.addEventListener('DOMContentLoaded', () => {
    initMobileMenu();
    initConfiguredLinks();
    initCourses();
    initFeedbackForm();
    fetchLatestRelease();
  });
})();
