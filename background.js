// background.js – Service Worker
// Keeps the extension alive and handles initial setup.

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') {
    // Seed an empty profile on first install
    chrome.storage.sync.get({ profile: null }, ({ profile }) => {
      if (!profile) {
        chrome.storage.sync.set({
          profile: {
            firstName: '', lastName: '', email: '', phone: '', dob: '',
            address: '', city: '', state: '', zip: '', country: '',
            company: '', jobTitle: '', website: '', linkedin: '', github: '', bio: ''
          }
        });
      }
    });
  }
});

// Listen for fill requests from the content script or popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'getProfile') {
    chrome.storage.sync.get({ profile: {} }, ({ profile }) => {
      sendResponse({ profile });
    });
    return true; // async
  }
});
