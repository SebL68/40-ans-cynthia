document.documentElement.classList.add('js');

const form = document.querySelector('#rsvp-form');
const nameInput = document.querySelector('#name');
const adultsInput = document.querySelector('#adults');
const childrenInput = document.querySelector('#children');
const attendanceInput = document.querySelector('#attendance');
const yesButton = document.querySelector('#yes-button');
const noButton = document.querySelector('#no-button');
const noZone = document.querySelector('#no-zone');
const submitButton = document.querySelector('#submit-button');
const formStatus = document.querySelector('#form-status');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const RSVP_ENDPOINT = 'https://script.google.com/macros/s/AKfycbwiV2AwlhmhCkp6MrJ2cNr-Hs9kNaBnjMZCjVMcK5G_MAAoRKAIf4J7F-SHDKMmBsNa/exec';
let isSubmitting = false;

function celebrateWithConfetti() {
  if (reducedMotion.matches) return;

  const previousConfetti = document.querySelector('.rsvp-confetti');
  if (previousConfetti) previousConfetti.remove();

  const container = document.createElement('div');
  container.className = 'rsvp-confetti';
  container.setAttribute('aria-hidden', 'true');
  const colors = ['#d6a84f', '#b87333', '#c97b6b', '#7c8ba1', '#f7f0e4'];
  const count = window.innerWidth < 520 ? 36 : 64;

  for (let index = 0; index < count; index += 1) {
    const piece = document.createElement('span');
    piece.style.setProperty('--confetti-x', `${Math.random() * 100}%`);
    piece.style.setProperty('--confetti-drift', `${(Math.random() - 0.5) * 180}px`);
    piece.style.setProperty('--confetti-rotation', `${(Math.random() - 0.5) * 900}deg`);
    piece.style.setProperty('--confetti-delay', `${Math.random() * 0.35}s`);
    piece.style.setProperty('--confetti-duration', `${1.8 + Math.random() * 1.4}s`);
    piece.style.setProperty('--confetti-color', colors[index % colors.length]);
    if (index % 3 === 0) piece.classList.add('is-round');
    container.appendChild(piece);
  }

  document.body.appendChild(container);
  window.setTimeout(() => container.remove(), 3600);
}

// Reveal sections as they enter the viewport.
const revealItems = document.querySelectorAll('.reveal');
if ('IntersectionObserver' in window && !reducedMotion.matches) {
  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });
  revealItems.forEach((item) => revealObserver.observe(item));
} else {
  revealItems.forEach((item) => item.classList.add('is-visible'));
}

// Generate the .ics file locally for the secondary download links.
// The primary calendar links open Google Agenda directly.
function downloadCalendar(event) {
  if (event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();

  const calendar = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Cynthia 40 ans//Invitation//FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    'UID:cynthia-40-ans-20270306@cynthia.local',
    'DTSTAMP:20261230T000000Z',
    'DTSTART;VALUE=DATE:20270306',
    'DTEND;VALUE=DATE:20270307',
    'SUMMARY:40 ans de Cynthia - samedi soir',
    'DESCRIPTION:Anniversaire de Cynthia - 40 ans. Rendez-vous le samedi soir.',
    'LOCATION:Salle de foot de Hochstatt',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const blob = new Blob([calendar], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'cynthia-40-ans.ics';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

document.querySelectorAll('.ics-download').forEach((link) => {
  link.addEventListener('click', downloadCalendar);
});

// The "Non" button shows three messages in itself, then becomes selectable.
let hasRoamed = false;
let noDodgeCount = 0;
let noIsValid = false;
const noMessages = [
  'Vraiment ?',
  '🥺 👉👈',
  'Bon, ok, mais avec excuse vraiment valable',
];

function placeNoButton(initial = false) {
  if (!hasRoamed) {
    // Default position inside the form's relative container.
    const maxX = Math.max(0, noZone.clientWidth - noButton.offsetWidth);
    const maxY = Math.max(0, noZone.clientHeight - noButton.offsetHeight);
    const x = initial ? maxX : Math.random() * maxX;
    const y = initial ? maxY / 2 : Math.random() * maxY;
    noButton.style.left = `${x}px`;
    noButton.style.top = `${y}px`;
    return;
  }

  // After the first interaction, stay within the form instead of roaming
  // across the entire document.
  const margin = 14;
  const width = noButton.offsetWidth || 104;
  const height = noButton.offsetHeight || 44;
  const formRect = form.getBoundingClientRect();
  const minX = formRect.left + window.scrollX + margin;
  const minY = formRect.top + window.scrollY + margin;
  const maxX = formRect.right + window.scrollX - width - margin;
  const maxY = formRect.bottom + window.scrollY - height - margin;
  const x = minX + Math.random() * Math.max(0, maxX - minX);
  const y = minY + Math.random() * Math.max(0, maxY - minY);

  noButton.style.left = `${x}px`;
  noButton.style.top = `${y}px`;
}

function makeNoValid() {
  noIsValid = true;

  // Return to the button's original container after the final message.
  noZone.appendChild(noButton);
  noButton.classList.remove('roaming-absolute');
  noZone.classList.remove('has-roamed');
  noButton.style.left = '0px';
  noButton.style.top = '0px';
  noButton.setAttribute('aria-disabled', 'false');
  noButton.setAttribute('aria-pressed', 'false');
  noButton.tabIndex = 0;
  noButton.classList.add('is-valid');
}

function selectNo() {
  attendanceInput.value = 'no';
  noButton.classList.add('is-selected');
  noButton.setAttribute('aria-pressed', 'true');
  yesButton.classList.remove('is-selected');
  yesButton.setAttribute('aria-pressed', 'false');
  submitButton.disabled = false;
  submitButton.querySelector('span').textContent = 'Confirmer ma réponse';
  formStatus.className = 'form-status';
  formStatus.textContent = '';
}

function dodgeNo(event) {
  if (noIsValid) return;
  event.preventDefault();

  if (!hasRoamed) {
    // Preserve the current visual position while moving to document coordinates.
    const rect = noButton.getBoundingClientRect();
    const documentX = rect.left + window.scrollX;
    const documentY = rect.top + window.scrollY;
    document.body.appendChild(noButton);
    noButton.classList.add('roaming-absolute');
    noButton.style.left = `${documentX}px`;
    noButton.style.top = `${documentY}px`;
    hasRoamed = true;
    noZone.classList.add('has-roamed');
  }

  noDodgeCount += 1;
  const message = noMessages[noDodgeCount - 1];
  noButton.textContent = message;
  noButton.classList.add('has-message');
  noButton.setAttribute('aria-label', `Non — ${message}`);

  if (noDodgeCount >= noMessages.length) {
    makeNoValid();
    return;
  }
  placeNoButton();
}

function handleNoClick(event) {
  event.preventDefault();
  event.stopPropagation();
  if (noIsValid) {
    selectNo();
    return;
  }
  dodgeNo(event);
}

noButton.setAttribute('aria-pressed', 'false');
noButton.addEventListener('click', handleNoClick);
noButton.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    handleNoClick(event);
  }
});

// Set the default position once; subsequent moves only come from direct interaction.
placeNoButton(true);

yesButton.addEventListener('click', () => {
  attendanceInput.value = 'yes';
  yesButton.classList.add('is-selected');
  yesButton.setAttribute('aria-pressed', 'true');
  noButton.classList.remove('is-selected');
  noButton.setAttribute('aria-pressed', 'false');
  submitButton.disabled = false;
  submitButton.querySelector('span').textContent = 'Confirmer ma présence';
  formStatus.className = 'form-status';
  formStatus.textContent = '';
});

nameInput.addEventListener('input', () => nameInput.setCustomValidity(''));

async function handleRsvp() {
  if (isSubmitting) return;

  const attendance = attendanceInput.value;
  if (attendance !== 'yes' && attendance !== 'no') {
    formStatus.textContent = 'Choisissez « Oui » ou « Non » pour confirmer votre réponse.';
    formStatus.className = 'form-status is-visible is-playful';
    return;
  }

  if (!nameInput.value.trim()) {
    nameInput.setCustomValidity('Indiquez votre nom pour continuer.');
    form.reportValidity();
    return;
  }

  if (!form.checkValidity()) {
    form.reportValidity();
    return;
  }

  const name = nameInput.value.trim();
  const adults = Number(adultsInput.value);
  const children = Number(childrenInput.value);
  const guests = `${adults} adulte${adults > 1 ? 's' : ''} et ${children} enfant${children > 1 ? 's' : ''}`;
  const submitLabel = submitButton.querySelector('span');

  isSubmitting = true;
  submitButton.disabled = true;
  submitLabel.textContent = 'Envoi en cours…';
  formStatus.textContent = 'Envoi de votre réponse…';
  formStatus.className = 'form-status is-visible';

  try {
    // Apps Script does not expose CORS response headers. A form-encoded
    // no-cors POST lets doPost receive the fields through e.parameter.
    await fetch(RSVP_ENDPOINT, {
      method: 'POST',
      mode: 'no-cors',
      body: new URLSearchParams({
        name,
        adults: String(adults),
        children: String(children),
        attendance,
      }),
    });

    if (attendance === 'yes') {
      formStatus.textContent = `Merci ${name} ! Votre réponse pour ${guests} a été envoyée.`;
      celebrateWithConfetti();
    } else {
      formStatus.textContent = `Merci ${name} ! Votre réponse « Non » a été envoyée.`;
    }
    formStatus.className = 'form-status is-visible is-success';
  } catch (error) {
    formStatus.textContent = 'L’envoi a échoué. Vérifiez votre connexion puis réessayez.';
    formStatus.className = 'form-status is-visible is-error';
  } finally {
    isSubmitting = false;
    submitButton.disabled = attendanceInput.value !== 'yes' && attendanceInput.value !== 'no';
    submitLabel.textContent = attendanceInput.value === 'no' ? 'Confirmer ma réponse' : 'Confirmer ma présence';
  }
}

submitButton.addEventListener('click', handleRsvp);
form.addEventListener('submit', (event) => {
  event.preventDefault();
  handleRsvp();
});
form.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && event.target.matches('input')) {
    event.preventDefault();
    handleRsvp();
  }
});

// Open the playful cat worship GIF only when the word itself is clicked.
const worshipTrigger = document.querySelector('#worship-trigger');
const worshipModal = document.querySelector('#worship-modal');
const worshipModalClose = document.querySelector('#worship-modal-close');
const worshipGif = document.querySelector('#worship-gif');

worshipTrigger.addEventListener('click', () => {
  worshipGif.src = worshipGif.dataset.src;
  worshipModal.showModal();
  document.body.classList.add('modal-open');
});
worshipModalClose.addEventListener('click', () => worshipModal.close());
worshipModal.addEventListener('click', (event) => {
  if (event.target === worshipModal) worshipModal.close();
});
worshipModal.addEventListener('close', () => {
  document.body.classList.remove('modal-open');
  worshipGif.removeAttribute('src');
  worshipTrigger.focus();
});


