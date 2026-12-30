// A team view opens the team's latest saved design read-only, from a #view= link or a
// view code typed into the Open dialog. It never reads or writes the browser draft:
// the only thing it stores is the link, in this tab's session storage, so a reload
// stays in the view.
import { savedStatus } from './saved-status.mjs';
import { cardHighlights } from './choices-summary.mjs';
import { renderSavedCard, renderBadge } from './saved-card.mjs';
import { validTime } from './saved-session.mjs';
import { convertToStandard } from './standard-conversion.mjs';
import { forgetStored } from './team-session.mjs';

export const VIEW_SESSION_KEY = 'bespoke-view-session';

// Apply the same privacy boundary to a view response and an older snapshot.
// Never mutate the editable copy that produced the view.
export function viewSelection(selection) {
  const {unspoken, legacySelection, ...shared} = selection;
  if (!shared.team?.spokesperson) return shared;
  const {email, ...spokesperson} = shared.team.spokesperson;
  return {...shared, team: {...shared.team, spokesperson}};
}

// v, s and c carry a snapshot design; e is a retired edit link that opens read-only.
const SNAPSHOT_KINDS = ['v', 's', 'c', 'e'];
const NOTES = {
  incomplete: 'This team view link is incomplete or out of date. Ask your spokesperson for the current one.',
  retry: 'Could not open the team design. Try Refresh in a moment.',
  stale: 'Could not refresh the design. This copy may be out of date. Try Refresh again in a moment.',
  unreadable: 'The team design could not be opened. Ask your spokesperson to save it again.',
  nothingSaved: "Your team has not saved a design yet. Check back after the builder's first save."
};

function shareKind(hash) {
  const body = String(hash || '').replace(/^#/, '');
  const eq = body.indexOf('=');
  return eq > 0 ? body.slice(0, eq) : '';
}

export function isSnapshotHash(hash) {
  return SNAPSHOT_KINDS.includes(shareKind(hash));
}

export function isShareHash(hash) {
  return isSnapshotHash(hash) || ['team', 'view'].includes(shareKind(hash));
}

// A builder link or a snapshot in the address bar wins; otherwise a fresh view link,
// then the one this tab already holds.
export function viewLinkToOpen({ hash, startupTeam, startupView, stored }) {
  if (startupTeam || isSnapshotHash(hash)) return '';
  return startupView || stored || '';
}

// Says only what the page learned: the team when the link named one, and the save and
// builder only after an open that answered.
export function viewBannerText({ lesson, savedAt, builder, opened, hasSave = Boolean(savedAt) }) {
  const head = lesson ? `${lesson} team · View only` : 'View only';
  if (!opened) return head;
  if (!hasSave) return `${head} · Nothing saved yet`;
  if (!validTime(savedAt)) return `${head} · Saved design · Built by ${builder}`;
  const saved = new Date(savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  return `${head} · Saved ${saved} · Built by ${builder}`;
}

// True when the page shows the stored design with updates: a v1 save, or a v2 save that conversion changes.
export function viewConverted(catalog, stored) {
  if (!stored) return false;
  if (stored.schema === 'bespoke-selection/v1') return true;
  return Boolean(stored.design) && convertToStandard(catalog, stored.design).changes.length > 0;
}

/**
 * host: { request(action, fields), apply(selection), parseLink(value), generation(),
 *   lessonTitle(id), builder(), enter(lessonId), land(), note(text), render(), storage,
 *   catalog(), design(), choices(), closePreviews() }
 */
export function createTeamView(host) {
  let session = null, label = null, button = null, dismissed = false;
  let requestNumber = 0;
  // Read at click time: renderSavedCard keeps the first draw's handlers.
  const cardHandlers = {
    retry: () => refresh(),
    choices: () => host.choices?.(),
    ok: () => { dismissed = true; host.render(); }
  };

  function stored() {
    try { return host.storage.getItem(VIEW_SESSION_KEY) || ''; }
    catch { return ''; }
  }

  function end() {
    const hadView = Boolean(session?.code);
    session = null;
    try { return forgetStored(host.storage, VIEW_SESSION_KEY); }
    catch { return !hadView; }
  }

  // A newer document in this tab may own the stored link. Discard only
  // this page's access and invalidate any refresh that is still in flight.
  function lock() {
    session = {lessonId: '', value: '', code: '', savedAt: null, phase: 'none', opened: false, hasSave: false};
    host.enter('');
    host.note('Open your team view link again to see the latest saved design.');
    host.render();
  }

  function refuse(current, message) {
    end();
    session = {lessonId: current.lessonId, value: '', code: '', savedAt: null, phase: 'none', opened: false, hasSave: false};
    if (current.hasSave) host.enter(current.lessonId);
    host.note(message);
    return false;
  }

  function failed(current, message) {
    dismissed = false;
    session = {...current, phase: 'failed'};
    host.note(current.hasSave ? NOTES.stale : message);
    return false;
  }

  async function load(firstOpen, answer) {
    const current = session, generation = host.generation();
    const request = ++requestNumber;
    const result = answer || await host.request('open', { lessonId: current.lessonId, editCode: current.code });
    // Two refreshes can target the same session and generation. Only the last
    // request can apply or repaint, whatever order the replies arrive in.
    if (request !== requestNumber || session !== current || host.generation() !== generation) return null;
    if (!result.ok) {
      if (result.error === 'code' || result.httpStatus === 403 || result.httpStatus === 401) {
        return refuse(current, result.error === 'code' && result.message ? result.message : NOTES.incomplete);
      }
      return failed(current, NOTES.retry);
    }
    if (result.access === 'edit') {
      return refuse(current, 'This code is for editing. Ask your spokesperson for the team view link.');
    }
    if (result.selection) {
      try { host.apply(viewSelection(result.selection)); }
      catch (error) {
        console.warn('Team view could not be opened', error);
        return failed(current, NOTES.unreadable);
      }
    }
    let converted = false;
    try { converted = viewConverted(host.catalog?.(), result.selection); }
    catch (error) { console.warn('Team view could not check for updates', error); }
    const hasSave = Boolean(result.selection);
    const changed = current.hasSave !== hasSave || current.revision !== result.revision;
    if (changed) dismissed = false;
    session = { ...current, savedAt: hasSave ? validTime(result.savedAt) : null, revision: result.revision,
      opened: true, phase: 'ready', hasSave, converted };
    if (firstOpen) {
      try { host.storage.setItem(VIEW_SESSION_KEY, current.value); }
      catch { /* The view still works for this page load. */ }
    }
    if (current.hasSave && !hasSave) host.enter(current.lessonId);
    if (changed && hasSave && current.opened) host.closePreviews?.();
    if (hasSave && !current.hasSave) host.land();
    host.note(!hasSave ? NOTES.nothingSaved : firstOpen ? '' :
      changed ? 'The saved design changed. Check the updated slides.' : 'This is still the latest saved design.');
    return true;
  }

  async function open(value, answer) {
    const link = host.parseLink(value);
    if (stored() !== value) end();
    session = { value, lessonId: link?.lessonId || String(value).split('.')[0], code: link?.editCode || '', savedAt: null, opened: false, phase: 'checking', hasSave: false, converted: false };
    dismissed = false;
    host.enter(link?.lessonId || '');
    if (!link) {
      session = { ...session, phase: 'none' };
      host.note(NOTES.incomplete);
      return false;
    }
    return Boolean(await load(true, answer));
  }

  async function refresh() {
    if (!session?.code) return;
    if (await load(!session.opened) !== null) host.render();
  }

  // The banner is a live region: build it once, then change its text only when it differs.
  function draw(banner) {
    if (!button) {
      label = document.createTextNode('');
      button = document.createElement('button');
      Object.assign(button, { type: 'button', id: 'btnViewRefresh', className: 'text-link', textContent: 'Refresh' });
      button.addEventListener('click', refresh);
    }
    if (banner.dataset.kind !== 'view') {
      banner.replaceChildren(label, button);
      banner.dataset.kind = 'view';
      delete banner.dataset.viewText;
    }
    const text = viewBannerText({ lesson: host.lessonTitle(session.lessonId), savedAt: session.savedAt,
      builder: host.builder(), opened: session.opened && session.phase !== 'failed', hasSave: session.hasSave });
    if (banner.dataset.viewText !== text) {
      label.data = text + ' ';
      banner.dataset.viewText = text;
    }
    button.hidden = !session.code || session.phase === 'checking';
    banner.hidden = false;
  }

  // The saved-design card for a view: the same card as the edit page, with no badge and nothing that saves.
  // A malformed save time is left off the card rather than allowed to break the page.
  function status() {
    if (!session || session.phase === 'none') return { card: null, badge: null };
    return savedStatus({
      access: 'view', phase: session.phase, hasSave: session.hasSave, savedAt: validTime(session.savedAt), matchesSave: true,
      saving: false, saveFailed: false, conflict: null, keptChanges: false, converted: session.converted,
      untouchedPresets: true, aheadSaving: false, priorWork: false, dismissed, draftChangedAt: null
    });
  }

  function drawCard({ section, badgeButton }) {
    const { card } = status();
    const highlights = card && session.hasSave ? cardHighlights(host.catalog(), host.design()) : null;
    if (section) renderSavedCard(section, card, highlights, cardHandlers);
    if (badgeButton) renderBadge(badgeButton, null, null);
  }

  const remembered = () => Boolean(session?.code && session.value === stored());
  return { status, drawCard, converted: () => Boolean(session?.converted), active: () => Boolean(session), stored, remembered, end, lock, open, refresh, draw };
}
