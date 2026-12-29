// One short message in view, for good news. Warnings stay in the page-top strip.
// #toast stays rendered (never display:none) so screen readers announce text set into it.
const DEFAULT_MS = 4000;
// Matches the 180ms toast transition in showcase.css.
const FADE_MS = 180;
let hideTimer = null;

function toastElement() {
  let toast = document.getElementById('toast');
  if (!toast) {
    toast = document.createElement('p');
    toast.id = 'toast';
    toast.className = 'toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.append(toast);
  }
  return toast;
}

// The narrow header can wrap onto several lines or scroll away. Leave its
// controls and any unresolved warning above the success message readable.
function positionToast() {
  const toast = document.getElementById('toast');
  if (!toast?.classList.contains('is-visible')) return;
  const below = Math.max(...['.app-bar', '#fileStatus', '#btnCheckStatus'].map(selector =>
    document.querySelector(selector)?.getBoundingClientRect().bottom || 0));
  toast.style.top = Math.max(16, Math.min(Math.ceil(below) + 8, innerHeight - toast.offsetHeight - 8)) + 'px';
}

function stopToast() {
  clearTimeout(hideTimer);
  removeEventListener('scroll', positionToast);
  removeEventListener('resize', positionToast);
  document.getElementById('toast')?.classList.remove('is-visible');
}

export function dismissToast() {
  stopToast();
  const toast = document.getElementById('toast');
  if (toast) toast.textContent = '';
}

export function showToast(message, {ms = DEFAULT_MS} = {}) {
  const toast = toastElement();
  clearTimeout(hideTimer);
  toast.classList.add('is-visible');
  toast.textContent = message;
  positionToast();
  addEventListener('scroll', positionToast, {passive: true});
  addEventListener('resize', positionToast);
  hideTimer = setTimeout(() => {
    stopToast();
    // The words stay while the toast fades out, then the region is emptied.
    hideTimer = setTimeout(() => { toast.textContent = ''; }, FADE_MS);
  }, ms);
}
