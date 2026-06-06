// popup.js – Profile Manager + Autofill Trigger

const FIELDS = [
  'firstName','lastName','email','phone','dob',
  'address','city','state','zip','country',
  'company','jobTitle','website','linkedin','github','bio'
];

// ── Tab switching ──────────────────────────────────────────────
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`panel${capitalize(target)}`).classList.add('active');
  });
});

function capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

// ── Load profile from storage ──────────────────────────────────
function loadProfile() {
  chrome.storage.sync.get({ profile: {} }, ({ profile }) => {
    // Populate form fields
    FIELDS.forEach(key => {
      const el = document.getElementById(key);
      if (el && profile[key]) el.value = profile[key];
    });
    // Update summary in Autofill tab
    const name = [profile.firstName, profile.lastName].filter(Boolean).join(' ');
    document.getElementById('sumName').textContent  = name  || '—';
    document.getElementById('sumEmail').textContent = profile.email || '—';
    document.getElementById('sumPhone').textContent = profile.phone || '—';

    if (name || profile.email) {
      document.getElementById('heroSub').textContent =
        'Profile loaded. Click Fill Form to autofill the page.';
    }
  });
}

// ── Save profile ───────────────────────────────────────────────
document.getElementById('saveBtn').addEventListener('click', () => {
  const profile = {};
  FIELDS.forEach(key => {
    const el = document.getElementById(key);
    if (el) profile[key] = el.value.trim();
  });

  chrome.storage.sync.set({ profile }, () => {
    showToast('toastProfile', '✓ Profile saved successfully!', 'success');
    loadProfile(); // refresh summary
  });
});

// ── Fill Form button ───────────────────────────────────────────
document.getElementById('fillBtn').addEventListener('click', () => {
  const btn = document.getElementById('fillBtn');
  btn.classList.add('loading');
  btn.innerHTML = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
      <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
    </svg>
    Filling...
  `;

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (!tabs || tabs.length === 0) {
      resetFillBtn();
      showToast('toast', '✗ No active tab found.', 'error');
      return;
    }

    const tab = tabs[0];

    // Check for restricted URLs
    if (tab.url && (tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://'))) {
      resetFillBtn();
      showToast('toast', '✗ Cannot autofill Chrome system pages.', 'error');
      return;
    }

    chrome.storage.sync.get({ profile: {} }, ({ profile }) => {
      chrome.scripting.executeScript(
        {
          target: { tabId: tab.id },
          func: injectAutofill,
          args: [profile]
        },
        (results) => {
          resetFillBtn();
          if (chrome.runtime.lastError) {
            showToast('toast', `✗ ${chrome.runtime.lastError.message}`, 'error');
            return;
          }
          const count = results?.[0]?.result ?? 0;
          if (count > 0) {
            showToast('toast', `✓ Filled ${count} field${count !== 1 ? 's' : ''} successfully!`, 'success');
          } else {
            showToast('toast', '⚠ No matching fields found on this page.', 'error');
          }
        }
      );
    });
  });
});

function resetFillBtn() {
  const btn = document.getElementById('fillBtn');
  btn.classList.remove('loading');
  btn.innerHTML = `
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
      <polyline points="9 11 12 14 22 4"/>
      <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>
    </svg>
    Fill Form
  `;
}

// ── Injected function (runs in page context) ───────────────────
function injectAutofill(profile) {
  // Field keyword map: profile key → array of patterns to match against
  // name/id/placeholder/label of input elements
  const FIELD_MAP = {
    firstName:  ['first.?name','firstname','fname','given.?name','givenname','forename'],
    lastName:   ['last.?name','lastname','lname','surname','family.?name'],
    email:      ['e.?mail','email.?address'],
    phone:      ['phone','telephone','tel','mobile','cell','contact.?number'],
    dob:        ['dob','birth','birthday','date.?of.?birth','birth.?date'],
    address:    ['address','street','addr','address.?line.?1','street.?address','mailing'],
    city:       ['city','town','locality','suburb'],
    state:      ['state','province','region','district'],
    zip:        ['zip','postal','postcode','post.?code','zip.?code'],
    country:    ['country','nation'],
    company:    ['company','organization','organisation','employer','business','firm'],
    jobTitle:   ['job.?title','title','position','role','designation','occupation'],
    website:    ['website','web.?url','homepage','portfolio','url','site'],
    linkedin:   ['linkedin'],
    github:     ['github'],
    bio:        ['bio','about','summary','description','profile','introduction','message','notes','comments','cover.?letter']
  };

  // Derive full name variants
  const fullName = [profile.firstName, profile.lastName].filter(Boolean).join(' ');
  const FULL_NAME_MAP = ['full.?name','fullname','name','your.?name','complete.?name','applicant.?name','contact.?name'];

  function matches(el, patterns) {
    const attrs = [
      el.name, el.id, el.placeholder,
      el.getAttribute('aria-label'),
      el.getAttribute('data-name'),
      el.getAttribute('autocomplete')
    ].filter(Boolean).map(s => s.toLowerCase());

    // Also try to find associated label text
    let labelText = '';
    if (el.id) {
      const lbl = document.querySelector(`label[for="${el.id}"]`);
      if (lbl) labelText = lbl.textContent.toLowerCase();
    }
    const closestLabel = el.closest('label');
    if (closestLabel) labelText += ' ' + closestLabel.textContent.toLowerCase();

    const haystack = [...attrs, labelText].join(' ');
    return patterns.some(p => new RegExp(p, 'i').test(haystack));
  }

  function fill(el, value) {
    if (!value) return false;
    const nativeInputSetter = Object.getOwnPropertyDescriptor(
      el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype,
      'value'
    );
    if (nativeInputSetter && nativeInputSetter.set) {
      nativeInputSetter.set.call(el, value);
    } else {
      el.value = value;
    }
    ['input','change','blur'].forEach(evt =>
      el.dispatchEvent(new Event(evt, { bubbles: true }))
    );
    return true;
  }

  let filled = 0;
  const inputs = Array.from(
    document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]), textarea')
  );

  inputs.forEach(el => {
    // Skip already-filled fields
    if (el.value && el.value.trim()) return;

    // Try full name first
    if (matches(el, FULL_NAME_MAP) && fullName) {
      if (fill(el, fullName)) { filled++; return; }
    }

    // Try individual profile fields
    for (const [key, patterns] of Object.entries(FIELD_MAP)) {
      if (matches(el, patterns)) {
        if (fill(el, profile[key])) { filled++; break; }
      }
    }
  });

  // Also handle select dropdowns for country/state
  const selects = document.querySelectorAll('select');
  selects.forEach(sel => {
    let targetValue = null;
    if (matches(sel, FIELD_MAP.country)) targetValue = profile.country;
    else if (matches(sel, FIELD_MAP.state)) targetValue = profile.state;

    if (targetValue) {
      const option = Array.from(sel.options).find(o =>
        o.text.toLowerCase().includes(targetValue.toLowerCase()) ||
        o.value.toLowerCase().includes(targetValue.toLowerCase())
      );
      if (option) {
        sel.value = option.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        filled++;
      }
    }
  });

  return filled;
}

// ── Toast helper ───────────────────────────────────────────────
function showToast(id, msg, type) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = msg;
  el.className = `toast ${type} show`;
  clearTimeout(el._timer);
  el._timer = setTimeout(() => {
    el.classList.remove('show');
  }, 3500);
}

// ── Init ───────────────────────────────────────────────────────
loadProfile();
