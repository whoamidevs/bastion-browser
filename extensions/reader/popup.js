'use strict';
$('#go').addEventListener('click', async () => {
  const ask = Date.now();
  $('#none').hidden = true;
  chrome.storage.onChanged.addListener((changes) => { if (changes.answer?.newValue === ask) window.close(); });
  await chrome.storage.local.set({ ask });
  setTimeout(() => { $('#none').hidden = false; }, 900);
});
settings({ font: 'serif', paper: 'auto', size: 20 });
