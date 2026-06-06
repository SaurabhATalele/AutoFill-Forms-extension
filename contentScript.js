// contentScript.js
// This file is injected declaratively at document_idle.
// The actual smart autofill logic is injected programmatically
// via chrome.scripting.executeScript from popup.js (injectAutofill).
// This file handles the message-based flow as an alternative entry point.

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'fillForm' && request.profile) {
    const count = runAutofill(request.profile);
    sendResponse({ filled: count });
  }
  return true;
});

function runAutofill(profile) {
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
    bio:        ['bio','about','summary','description','profile','introduction','message','notes','comments','cover.?letter'],
    skills:     ['skills','skill.?set','expertise','competencies','technologies','tech.?stack']
  };

  // Resolve skills array → comma-joined string for textarea/input fill
  if (Array.isArray(profile.skills)) {
    profile.skills = profile.skills.join(', ');
  }

  const fullName = [profile.firstName, profile.lastName].filter(Boolean).join(' ');
  const FULL_NAME_PATTERNS = ['full.?name','fullname','name','your.?name','complete.?name','applicant.?name'];

  function matches(el, patterns) {
    const attrs = [
      el.name, el.id, el.placeholder,
      el.getAttribute('aria-label'),
      el.getAttribute('data-name'),
      el.getAttribute('autocomplete')
    ].filter(Boolean).map(s => s.toLowerCase());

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
    if (el.value && el.value.trim()) return;
    if (matches(el, FULL_NAME_PATTERNS) && fullName) {
      if (fill(el, fullName)) { filled++; return; }
    }
    for (const [key, patterns] of Object.entries(FIELD_MAP)) {
      if (matches(el, patterns)) {
        if (fill(el, profile[key])) { filled++; break; }
      }
    }
  });

  document.querySelectorAll('select').forEach(sel => {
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
