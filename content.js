// ==========================================
// Constants and state
// ==========================================
const LIGHTBOX_IMAGE_SELECTOR = [
  '[data-testid="lightbox-image"]',
  '[role="dialog"] img[src*="feed_fullsize"]',
  '[role="dialog"] img[src*="avatar"]',
  '[role="dialog"] img[src*="banner"]',
  '[role="dialog"] img[src*="cdn.bsky.app/img/"]',
  '[aria-modal="true"] img[src*="feed_fullsize"]',
  '[aria-modal="true"] img[src*="avatar"]',
  '[aria-modal="true"] img[src*="banner"]',
  '[aria-modal="true"] img[src*="cdn.bsky.app/img/"]',
].join(', ');
const LIGHTBOX_ROOT_SELECTOR = '[role="dialog"], [aria-modal="true"]';
const TRANSITION_STYLE = 'transform 0.15s ease-out';
const MIN_SCALE = 0.5;
const MAX_SCALE = 10;
const MIN_IMAGE_DIMENSION_PX = 80;
const DRAG_THRESHOLD_PX = 4;
const CLICK_SUPPRESSION_MS = 250;
const HUD_HIDE_DELAY_MS = 800;
const MAX_WHEEL_DELTA_PX = 240;
const CURSOR_STYLE_ID = 'pz-lightbox-cursor-style';
const ZOOM_HUD_ID = 'pz-zoom-hud';
const INTERACTIVE_ELEMENTS_SELECTOR = ':is(button, [role="button"], a[href], label, summary)';
const FORM_CONTROLS_SELECTOR = ':is(input, select, textarea)';
const EDITABLE_ELEMENTS_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

const state = {
  currentScale: 1,
  isDragging: false,
  hasDragged: false,
  dragStartClientX: 0,
  dragStartClientY: 0,
  startX: 0,
  startY: 0,
  translateX: 0,
  translateY: 0,
  currentImgElement: null,
  currentLightboxRoot: null,
  lastPointerX: 0,
  lastPointerY: 0,
  suppressNextClickUntil: 0,
  transformFrameId: 0,
  domSyncFrameId: 0,
  hudTimerId: 0,
};

// ==========================================
// Cursor scope and zoom HUD
// ==========================================
function ensureCursorStyle() {
  if (document.getElementById(CURSOR_STYLE_ID)) return;

  const style = document.createElement('style');
  style.id = CURSOR_STYLE_ID;
  style.textContent = `
    [data-pz-lightbox-cursor-scope="true"],
    [data-pz-lightbox-cursor-scope="true"] * {
      cursor: default !important;
    }

    [data-pz-lightbox-cursor-scope="true"] ${INTERACTIVE_ELEMENTS_SELECTOR},
    [data-pz-lightbox-cursor-scope="true"] ${INTERACTIVE_ELEMENTS_SELECTOR} *,
    [data-pz-lightbox-cursor-scope="true"] ${FORM_CONTROLS_SELECTOR} {
      cursor: pointer !important;
    }

    [data-pz-lightbox-cursor-scope="true"] [data-pz-cursor-state="grab"] {
      cursor: grab !important;
    }

    [data-pz-lightbox-cursor-scope="true"] [data-pz-cursor-state="grabbing"] {
      cursor: grabbing !important;
    }

    #${ZOOM_HUD_ID} {
      position: fixed;
      left: 50%;
      bottom: 24px;
      transform: translateX(-50%);
      z-index: 2147483647;
      padding: 5px 12px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.82);
      color: #ffffff;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.02em;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.18s ease;
    }

    #${ZOOM_HUD_ID}.pz-zoom-hud--visible {
      opacity: 1;
    }
  `;
  document.documentElement.appendChild(style);
}

function getOrCreateZoomHud() {
  ensureCursorStyle();
  let hud = document.getElementById(ZOOM_HUD_ID);
  if (!hud) {
    hud = document.createElement('div');
    hud.id = ZOOM_HUD_ID;
    hud.setAttribute('aria-live', 'polite');
    (document.body || document.documentElement).appendChild(hud);
  }
  return hud;
}

function showZoomHud() {
  const hud = getOrCreateZoomHud();
  hud.textContent = `${Math.round(state.currentScale * 100)}%`;
  hud.classList.add('pz-zoom-hud--visible');

  if (state.hudTimerId) {
    clearTimeout(state.hudTimerId);
  }
  state.hudTimerId = window.setTimeout(() => {
    state.hudTimerId = 0;
    const currentHud = document.getElementById(ZOOM_HUD_ID);
    if (currentHud) {
      currentHud.classList.remove('pz-zoom-hud--visible');
    }
  }, HUD_HIDE_DELAY_MS);
}

function hideZoomHud() {
  if (state.hudTimerId) {
    clearTimeout(state.hudTimerId);
    state.hudTimerId = 0;
  }
  const hud = document.getElementById(ZOOM_HUD_ID);
  if (hud) {
    hud.classList.remove('pz-zoom-hud--visible');
  }
}

function isInteractiveTarget(target) {
  return target instanceof Element
    && Boolean(target.closest(`${INTERACTIVE_ELEMENTS_SELECTOR}, ${FORM_CONTROLS_SELECTOR}`));
}

function getViewportIntersectionArea(rect) {
  const overlapWidth = Math.max(
    0,
    Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0)
  );
  const overlapHeight = Math.max(
    0,
    Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0)
  );
  return overlapWidth * overlapHeight;
}

function getLightboxImage() {
  const candidates = document.querySelectorAll(LIGHTBOX_IMAGE_SELECTOR);
  let bestCandidate = null;
  let bestArea = -1;

  for (const img of candidates) {
    const style = window.getComputedStyle(img);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      continue;
    }

    const rect = img.getBoundingClientRect();
    if (rect.width < MIN_IMAGE_DIMENSION_PX || rect.height < MIN_IMAGE_DIMENSION_PX) {
      continue;
    }

    const area = getViewportIntersectionArea(rect);
    if (area > bestArea) {
      bestArea = area;
      bestCandidate = img;
    }
  }

  return bestCandidate;
}

function getActiveImageForWrapper(wrapper) {
  const img = state.currentImgElement;
  return img && wrapper.contains(img) ? img : null;
}

function setImageCursorState(img, cursorState) {
  if (!img) return;

  if (cursorState) {
    img.dataset.pzCursorState = cursorState;
  } else {
    delete img.dataset.pzCursorState;
  }
}

function activateLightboxCursorScope(img) {
  ensureCursorStyle();

  const root = img.closest(LIGHTBOX_ROOT_SELECTOR);
  if (!root) return;

  if (state.currentLightboxRoot && state.currentLightboxRoot !== root) {
    delete state.currentLightboxRoot.dataset.pzLightboxCursorScope;
  }

  state.currentLightboxRoot = root;
  state.currentLightboxRoot.dataset.pzLightboxCursorScope = 'true';
}

function clearLightboxCursorScope() {
  if (!state.currentLightboxRoot) return;

  delete state.currentLightboxRoot.dataset.pzLightboxCursorScope;
  state.currentLightboxRoot = null;
}

// ==========================================
// Geometry and zoom calculations
// ==========================================
function isPointInRenderedImage(img, x, y) {
  const bounds = getRenderedImageBounds(img);
  if (!bounds) return true;

  return x >= bounds.left && x <= bounds.right
    && y >= bounds.top && y <= bounds.bottom;
}

// Map the rendered pixels of an object-fit: contain image back into screen-space bounds.
function getRenderedImageBounds(img) {
  if (!img.naturalWidth || !img.naturalHeight) return null;

  const rect = img.getBoundingClientRect();
  const imgRatio = img.naturalWidth / img.naturalHeight;
  const boxRatio = rect.width / rect.height;

  let renderWidth;
  let renderHeight;

  if (imgRatio > boxRatio) {
    renderWidth = rect.width;
    renderHeight = rect.width / imgRatio;
  } else {
    renderHeight = rect.height;
    renderWidth = rect.height * imgRatio;
  }

  const left = rect.left + (rect.width - renderWidth) / 2;
  const top = rect.top + (rect.height - renderHeight) / 2;

  return {
    left,
    top,
    right: left + renderWidth,
    bottom: top + renderHeight,
  };
}

function clampScale(scale) {
  return Math.max(MIN_SCALE, Math.min(scale, MAX_SCALE));
}

function normalizeWheelDelta(event) {
  let delta = event.deltaY;
  if (event.deltaMode === 1) {
    delta *= 16;
  } else if (event.deltaMode === 2) {
    delta *= 120;
  }
  return Math.max(-MAX_WHEEL_DELTA_PX, Math.min(delta, MAX_WHEEL_DELTA_PX));
}

function getNextScale(oldScale, event) {
  const clampedDelta = normalizeWheelDelta(event);
  if (clampedDelta === 0) return oldScale;

  const sensitivity = event.ctrlKey ? 0.008 : 0.0022;
  return clampScale(oldScale * Math.exp(-clampedDelta * sensitivity));
}

function readVisualTranslate(img) {
  const transform = window.getComputedStyle(img).transform;
  if (!transform || transform === 'none') {
    return { x: 0, y: 0 };
  }

  try {
    const matrix = new DOMMatrix(transform);
    return { x: matrix.e, y: matrix.f };
  } catch {
    return { x: 0, y: 0 };
  }
}

function updateImageCursorAtPoint(img, x, y) {
  setImageCursorState(img, isPointInRenderedImage(img, x, y) ? 'grab' : null);
}

function getZoomReference(img) {
  const rect = img.getBoundingClientRect();
  const visualTranslate = readVisualTranslate(img);

  return {
    rect,
    baseX: rect.left - visualTranslate.x,
    baseY: rect.top - visualTranslate.y,
  };
}

// Convert a screen-space pointer into image-local coordinates before the next scale is applied.
function getRelativeImagePoint({ baseX, baseY }, clientX, clientY, oldScale) {
  return {
    relX: (clientX - baseX - state.translateX) / oldScale,
    relY: (clientY - baseY - state.translateY) / oldScale,
  };
}

function getZoomTranslationDelta(relX, relY, oldScale, nextScale) {
  const deltaScale = nextScale - oldScale;

  return {
    deltaX: relX * deltaScale,
    deltaY: relY * deltaScale,
  };
}

// Keep the pixel under the cursor visually pinned while zoom changes.
function applyZoomDeltaAtPoint(relX, relY, oldScale, nextScale) {
  const { deltaX, deltaY } = getZoomTranslationDelta(relX, relY, oldScale, nextScale);

  state.translateX -= deltaX;
  state.translateY -= deltaY;

  if (state.isDragging) {
    state.startX -= deltaX;
    state.startY -= deltaY;
  }
}

function applyScaleAtPoint(img, clientX, clientY, nextScale, { animate = false } = {}) {
  const oldScale = state.currentScale;
  if (nextScale === oldScale) return false;

  // Disable CSS transition while actively zooming so pointer anchoring reads exact layout coordinates.
  img.style.transition = animate ? TRANSITION_STYLE : 'none';
  const zoomReference = getZoomReference(img);
  const { relX, relY } = getRelativeImagePoint(zoomReference, clientX, clientY, oldScale);

  state.currentScale = nextScale;
  applyZoomDeltaAtPoint(relX, relY, oldScale, nextScale);
  scheduleTransformUpdate();
  showZoomHud();
  return true;
}

function zoomByFactorAtImageCenter(factor) {
  const img = state.currentImgElement;
  if (!img) return;

  const rect = img.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const nextScale = clampScale(state.currentScale * factor);
  applyScaleAtPoint(img, centerX, centerY, nextScale, { animate: false });
}

// ==========================================
// View updates and lifecycle
// ==========================================
function scheduleTransformUpdate() {
  if (state.transformFrameId) return;

  // Coalesce bursts of drag/wheel updates into a single DOM write per frame.
  state.transformFrameId = requestAnimationFrame(() => {
    state.transformFrameId = 0;

    if (!state.currentImgElement) return;

    state.currentImgElement.style.transform = `translate(${state.translateX}px, ${state.translateY}px) scale(${state.currentScale})`;
  });
}

function resetZoom({ showHud = false } = {}) {
  state.currentScale = 1;
  state.translateX = 0;
  state.translateY = 0;
  state.isDragging = false;
  state.hasDragged = false;

  if (!state.currentImgElement) return;

  state.currentImgElement.style.transition = TRANSITION_STYLE;
  setImageCursorState(state.currentImgElement, null);
  scheduleTransformUpdate();

  if (showHud) {
    showZoomHud();
  }
}

function finishDragging() {
  if (!state.isDragging || !state.currentImgElement) return;

  state.isDragging = false;
  if (state.hasDragged) {
    state.suppressNextClickUntil = Date.now() + CLICK_SUPPRESSION_MS;
  }
  state.hasDragged = false;
  updateImageCursorAtPoint(state.currentImgElement, state.lastPointerX, state.lastPointerY);
  state.currentImgElement.style.transition = 'none';
}

function cleanupCurrentImage() {
  hideZoomHud();
  state.suppressNextClickUntil = 0;

  if (!state.currentImgElement) {
    srcObserver.disconnect();
    clearLightboxCursorScope();
    return;
  }

  resetZoom({ showHud: false });
  srcObserver.disconnect();
  clearLightboxCursorScope();
  state.currentImgElement = null;
}

function handleWheel(wrapper, e) {
  if (isInteractiveTarget(e.target)) return;

  const img = getActiveImageForWrapper(wrapper);
  if (!img || !isPointInRenderedImage(img, e.clientX, e.clientY)) return;

  e.preventDefault();

  const nextScale = getNextScale(state.currentScale, e);
  applyScaleAtPoint(img, e.clientX, e.clientY, nextScale, { animate: false });
}

function handleKeyDown(e) {
  if (!state.currentImgElement) return;
  if (e.metaKey || e.altKey || e.ctrlKey) return;
  if (e.target instanceof Element && e.target.closest(EDITABLE_ELEMENTS_SELECTOR)) return;

  if (e.key === '0' || e.key === 'r' || e.key === 'R') {
    e.preventDefault();
    resetZoom({ showHud: true });
    return;
  }

  if (e.key === '+' || e.key === '=') {
    e.preventDefault();
    zoomByFactorAtImageCenter(1.25);
    return;
  }

  if (e.key === '-' || e.key === '_') {
    e.preventDefault();
    zoomByFactorAtImageCenter(0.8);
  }
}

// ==========================================
// Image event binding
// ==========================================
function createImageMouseMoveHandler(img) {
  return (e) => {
    if (img !== state.currentImgElement || state.isDragging) return;

    updateImageCursorAtPoint(img, e.clientX, e.clientY);
  };
}

function createImageMouseLeaveHandler(img) {
  return () => {
    if (img !== state.currentImgElement) return;

    if (!state.isDragging) {
      setImageCursorState(img, null);
    }
  };
}

function createImageMouseDownHandler(img) {
  return (e) => {
    if (img !== state.currentImgElement) return;
    if (e.button !== 0 || isInteractiveTarget(e.target) || !isPointInRenderedImage(img, e.clientX, e.clientY)) return;

    state.isDragging = true;
    state.hasDragged = false;
    state.dragStartClientX = e.clientX;
    state.dragStartClientY = e.clientY;
    state.startX = e.clientX - state.translateX;
    state.startY = e.clientY - state.translateY;
    setImageCursorState(img, 'grabbing');
    img.style.transition = 'none';
    e.preventDefault();
  };
}

function createImageClickHandler(img) {
  return (e) => {
    if (img !== state.currentImgElement) return;
    if (isInteractiveTarget(e.target) || !isPointInRenderedImage(img, e.clientX, e.clientY)) return;

    e.stopPropagation();
    e.preventDefault();
  };
}

function createImageDoubleClickHandler(img) {
  return (e) => {
    if (img !== state.currentImgElement) return;
    if (isInteractiveTarget(e.target) || !isPointInRenderedImage(img, e.clientX, e.clientY)) return;

    e.stopPropagation();
    e.preventDefault();
    resetZoom({ showHud: true });
  };
}

function createWheelHandler(wrapper) {
  return (e) => {
    handleWheel(wrapper, e);
  };
}

// ==========================================
// Lightbox sync
// ==========================================
function attachZoomLogic(img, wrapper) {
  activateLightboxCursorScope(img);

  img.style.transition = TRANSITION_STYLE;
  img.style.transformOrigin = '0 0';

  if (!img.dataset.zoomAttached) {
    img.dataset.zoomAttached = 'true';
    img.addEventListener('mousemove', createImageMouseMoveHandler(img));
    img.addEventListener('mouseleave', createImageMouseLeaveHandler(img));
    img.addEventListener('mousedown', createImageMouseDownHandler(img));
    img.addEventListener('click', createImageClickHandler(img), { capture: true });
    img.addEventListener('dblclick', createImageDoubleClickHandler(img));
  }

  srcObserver.disconnect();
  srcObserver.observe(img, { attributes: true, attributeFilter: ['src'] });

  if (!wrapper.dataset.wheelAttached) {
    wrapper.dataset.wheelAttached = 'true';
    wrapper.addEventListener('wheel', createWheelHandler(wrapper), { passive: false });
  }
}

// React and Bluesky frequently rebuild lightbox nodes, so keep state for only the active image.
function syncLightboxState() {
  const img = getLightboxImage();

  if (!img) {
    cleanupCurrentImage();
    return;
  }

  if (img === state.currentImgElement) {
    activateLightboxCursorScope(img);
    return;
  }

  cleanupCurrentImage();

  const wrapper = img.parentElement;
  if (!wrapper) return;

  state.currentImgElement = img;
  attachZoomLogic(img, wrapper);
}

function scheduleLightboxSync() {
  if (state.domSyncFrameId) return;

  state.domSyncFrameId = requestAnimationFrame(() => {
    state.domSyncFrameId = 0;
    syncLightboxState();
  });
}

// ==========================================
// Observers and global events
// ==========================================
const srcObserver = new MutationObserver((mutations) => {
  for (const mutation of mutations) {
    if (mutation.type === 'attributes' && mutation.attributeName === 'src') {
      resetZoom({ showHud: false });
      return;
    }
  }
});

window.addEventListener('mousemove', (e) => {
  state.lastPointerX = e.clientX;
  state.lastPointerY = e.clientY;

  if (!state.isDragging || !state.currentImgElement) return;

  if (
    !state.hasDragged
    && Math.hypot(e.clientX - state.dragStartClientX, e.clientY - state.dragStartClientY) > DRAG_THRESHOLD_PX
  ) {
    state.hasDragged = true;
  }

  state.translateX = e.clientX - state.startX;
  state.translateY = e.clientY - state.startY;
  scheduleTransformUpdate();
});

window.addEventListener('mouseup', () => {
  finishDragging();
});

window.addEventListener('blur', () => {
  finishDragging();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    finishDragging();
  }
});

// Prevent a drag that finishes outside the image from closing the lightbox via a trailing click.
window.addEventListener('click', (e) => {
  if (!state.currentImgElement) return;

  if (Date.now() < state.suppressNextClickUntil) {
    state.suppressNextClickUntil = 0;
    e.stopPropagation();
    e.preventDefault();
  }
}, { capture: true });

window.addEventListener('keydown', handleKeyDown);

const domObserver = new MutationObserver((mutations) => {
  for (const mutation of mutations) {
    if (mutation.type === 'attributes') {
      if (mutation.target === state.currentImgElement || mutation.target.id === ZOOM_HUD_ID) {
        continue;
      }
    }
    scheduleLightboxSync();
    return;
  }
});

domObserver.observe(document.body, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['style', 'class', 'aria-hidden'],
});
scheduleLightboxSync();
