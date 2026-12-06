const form = document.querySelector('#interpretation-form');
const input = document.querySelector('#interpretation');
const comparison = document.querySelector('#comparison');
const ownResponse = document.querySelector('#own-response');
const ownText = document.querySelector('#own-text');
const photoImage = document.querySelector('#photo');
const previousButton = document.querySelector('#previous');
const nextButton = document.querySelector('#next');
const photoCount = document.querySelector('#photo-count');
const imageDialog = document.querySelector('#image-dialog');
const expandedPhoto = document.querySelector('#expanded-photo');
const responsesContainer = document.querySelector('#responses');
const aboutDialog = document.querySelector('#about-dialog');
const saveCheckbox = document.querySelector('#save-response');
const submissionControls = document.querySelector('#submission-controls');
const submissionStatus = document.querySelector('#submission-status');
const withdrawButton = document.querySelector('#withdraw-submission');
const submissionKey = 'final-project-submissions';
const approvedResponses = new Map();
let storageUsable = false;
try {
  localStorage.setItem('final-project-storage-check', '1');
  localStorage.removeItem('final-project-storage-check');
  storageUsable = true;
} catch { /* private storage is unavailable */ }
const sharedAvailable = (location.protocol === 'http:' || location.protocol === 'https:') && storageUsable;
const states = window.photos.map(() => ({ text: '', share: false, revealed: false, revealedSources: new Set(), responseOrder: null }));
let photoIndex = 0;

function syncPhotoHeight() {
  const height = photoImage.getBoundingClientRect().height;
  if (height > 0) document.documentElement.style.setProperty('--photo-height', `${height}px`);
}

photoImage.addEventListener('load', syncPhotoHeight);
new ResizeObserver(syncPhotoHeight).observe(photoImage);

function savedSubmissions() {
  try {
    return JSON.parse(localStorage.getItem(submissionKey) || '{}');
  } catch {
    return {};
  }
}

function updateSavedSubmission(photo, value) {
  const saved = savedSubmissions();
  if (value) saved[photo] = value;
  else delete saved[photo];
  localStorage.setItem(submissionKey, JSON.stringify(saved));
}

function showSubmissionStatus(message, canWithdraw) {
  submissionControls.hidden = false;
  submissionStatus.textContent = message;
  withdrawButton.hidden = !canWithdraw;
}

function renderSubmissionControls(photo) {
  const saved = savedSubmissions()[photo.src];
  submissionControls.hidden = !saved;
  if (saved) showSubmissionStatus('Your response was sent for review.', true);
  saveCheckbox.disabled = Boolean(saved);
}

async function refreshApprovedResponses(index) {
  if (!sharedAvailable) return;
  const photo = window.photos[index];
  try {
    const response = await fetch(`/api/responses?photo=${encodeURIComponent(photo.src)}`);
    if (!response.ok) throw new Error('Could not load responses');
    approvedResponses.set(photo.src, await response.json());
    if (photoIndex === index) {
      renderSubmissionControls(photo);
      if (states[index].revealed) renderResponses(photo, states[index]);
    }
  } catch { /* shared responses are unavailable in this preview */ }
}

async function submitResponse(photo, text) {
  if (!sharedAvailable) {
    showSubmissionStatus('Sharing is unavailable in this preview. Your response is visible only here.', false);
    return;
  }
  showSubmissionStatus('Sending your response for review…', false);
  try {
    const response = await fetch('/api/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ photo: photo.src, text })
    });
    if (!response.ok) throw new Error('Save failed');
    const saved = await response.json();
    updateSavedSubmission(photo.src, saved);
    if (window.photos[photoIndex] === photo) showSubmissionStatus('Your response was sent for review.', true);
  } catch {
    if (window.photos[photoIndex] === photo) {
      showSubmissionStatus('Your response could not be saved. It is visible only on this screen.', false);
    }
  }
}

function sourceLabel(response, humanNumber) {
  return response.source === 'Human'
    ? `${response.label || `Anon ${humanNumber}`} (Human)`
    : `${response.source} (AI)`;
}

function shuffle(items) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function orderedResponses(photo, state) {
  const occurrences = new Map();
  const entries = photo.responses.concat(approvedResponses.get(photo.src) || [])
    .map((response) => {
      const contentKey = `${response.source}\u0000${response.text}`;
      const occurrence = occurrences.get(contentKey) || 0;
      occurrences.set(contentKey, occurrence + 1);
      return { ...response, key: `${contentKey}\u0000${occurrence}` };
    });
  const available = new Map(entries.map((entry) => [entry.key, entry]));

  if (!state.responseOrder) {
    const humans = shuffle(entries.filter((entry) => entry.source === 'Human'));
    const others = shuffle(entries.filter((entry) => entry.source !== 'Human'));
    if (humans.length === 1 && others.length >= 2) {
      const slot = 1 + Math.floor(Math.random() * (others.length - 1));
      others.splice(slot, 0, humans[0]);
      state.responseOrder = others.map((entry) => entry.key);
    } else {
      state.responseOrder = shuffle(entries).map((entry) => entry.key);
    }
  } else {
    state.responseOrder = state.responseOrder.filter((key) => available.has(key));
    for (const entry of shuffle(entries)) {
      if (!state.responseOrder.includes(entry.key)) state.responseOrder.push(entry.key);
    }
  }

  return state.responseOrder.map((key) => available.get(key));
}

function renderResponses(photo, state) {
  responsesContainer.replaceChildren();

  const responses = orderedResponses(photo, state);
  if (responses.length === 0) {
    const empty = document.createElement('p');
    empty.textContent = 'No responses added yet.';
    responsesContainer.append(empty);
    return;
  }

  let humanNumber = 0;
  responses.forEach((response, index) => {
    if (response.source === 'Human') humanNumber += 1;
    const responseHumanNumber = humanNumber;
    const card = document.createElement('div');
    card.className = 'response-card';
    const cardHeader = document.createElement('div');
    cardHeader.className = 'response-header';
    const heading = document.createElement('h2');
    heading.tabIndex = -1;
    heading.textContent = state.revealedSources.has(response.key)
      ? sourceLabel(response, responseHumanNumber)
      : `Response ${index + 1}`;
    cardHeader.append(heading);
    if (!state.revealedSources.has(response.key)) {
      const revealButton = document.createElement('button');
      revealButton.type = 'button';
      revealButton.className = 'reveal-source';
      revealButton.textContent = 'Reveal source';
      revealButton.setAttribute('aria-label', `Reveal source for Response ${index + 1}`);
      revealButton.addEventListener('click', () => {
        state.revealedSources.add(response.key);
        heading.textContent = sourceLabel(response, responseHumanNumber);
        revealButton.remove();
        heading.focus();
      });
      cardHeader.append(revealButton);
    }
    const paragraph = document.createElement('p');
    paragraph.textContent = response.text;
    card.append(cardHeader, paragraph);
    responsesContainer.append(card);
  });
}

function renderPhoto() {
  const photo = window.photos[photoIndex];
  const state = states[photoIndex];

  photoImage.src = photo.src;
  photoImage.alt = photo.alt;
  syncPhotoHeight();
  photoCount.textContent = `${photoIndex + 1} / ${window.photos.length}`;
  input.value = state.text;
  saveCheckbox.checked = state.share;
  ownText.textContent = state.text;
  ownResponse.hidden = !state.text;
  form.hidden = state.revealed;
  comparison.hidden = !state.revealed;
  renderSubmissionControls(photo);
  if (state.revealed) {
    renderResponses(photo, state);
  }
}

function changePhoto(direction) {
  if (!states[photoIndex].revealed) {
    states[photoIndex].text = input.value;
    states[photoIndex].share = saveCheckbox.checked;
  }
  photoIndex = (photoIndex + direction + window.photos.length) % window.photos.length;
  renderPhoto();
  window.scrollTo(0, 0);
  refreshApprovedResponses(photoIndex);
}

function reveal(includeWriting) {
  const state = states[photoIndex];
  state.text = includeWriting ? input.value.trim() : '';
  state.share = includeWriting && saveCheckbox.checked;
  state.revealed = true;
  renderPhoto();
  window.scrollTo(0, 0);
  comparison.focus({ preventScroll: true });
  if (state.share && state.text) submitResponse(window.photos[photoIndex], state.text);
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  reveal(true);
});

document.querySelector('#skip').addEventListener('click', () => reveal(false));
saveCheckbox.addEventListener('change', () => {
  states[photoIndex].share = saveCheckbox.checked;
});
withdrawButton.addEventListener('click', async () => {
  const photo = window.photos[photoIndex];
  const saved = savedSubmissions()[photo.src];
  if (!saved) return;
  withdrawButton.disabled = true;
  try {
    const response = await fetch(`/api/submissions/${saved.id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: saved.token })
    });
    if (!response.ok && response.status !== 404) throw new Error('Withdrawal failed');
    updateSavedSubmission(photo.src, null);
    if (window.photos[photoIndex] === photo) {
      showSubmissionStatus('Your saved response was removed.', false);
      saveCheckbox.disabled = false;
      refreshApprovedResponses(photoIndex);
    }
  } catch {
    if (window.photos[photoIndex] === photo) showSubmissionStatus('Could not withdraw your response right now.', true);
  } finally {
    withdrawButton.disabled = false;
  }
});
previousButton.addEventListener('click', () => changePhoto(-1));
nextButton.addEventListener('click', () => changePhoto(1));
document.querySelector('#expand-image').addEventListener('click', () => {
  expandedPhoto.src = photoImage.src;
  expandedPhoto.alt = photoImage.alt;
  imageDialog.showModal();
  imageDialog.focus({ preventScroll: true });
});
document.querySelector('#image-close').addEventListener('click', () => imageDialog.close());
imageDialog.addEventListener('click', (event) => {
  if (event.target === imageDialog) imageDialog.close();
});
function openAbout() {
  aboutDialog.showModal();
  aboutDialog.focus({ preventScroll: true });
}

document.querySelector('#about-open').addEventListener('click', openAbout);
document.querySelector('#about-close').addEventListener('click', () => aboutDialog.close());
aboutDialog.addEventListener('click', (event) => {
  if (event.target === aboutDialog) aboutDialog.close();
});

renderPhoto();
refreshApprovedResponses(photoIndex);
openAbout();
