'use strict';
settings({ panel: true, keys: true, remember: true, speeds: {} }, (state) => {
  const sites = Object.entries(state.speeds).sort(([a], [b]) => a.localeCompare(b));
  $('#saved').hidden = !sites.length;
  $('#sites').replaceChildren(...sites.map(([site, speed]) => el('div', { className: 'row' },
    el('span', {}, site, el('small', {}, `${String(speed).replace('.', ',')}×`)),
    el('button', {
      className: 'btn', textContent: 'Забыть',
      onclick() {
        const { [site]: _, ...speeds } = state.speeds;
        chrome.storage.local.set({ speeds });
      },
    }))));
});
