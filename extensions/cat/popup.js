'use strict';
let coat = 'ginger';
const stage = $('#stage').getContext('2d');
let step = 0;
const play = () => {
  const act = Math.floor(step / 24) % 3;
  drawCat(stage, ['sit', 'happy', 'walk'][act], step, coat, 8, false);
  step++;
};
settings({ on: true, coat: 'ginger', name: '', size: 3, mood: 'calm' }, (state) => {
  coat = state.coat;
  $('#title').textContent = state.name || 'Кот';
  for (const button of $('#coats').children) button.setAttribute('aria-pressed', String(button.dataset.coat === coat));
  play();
});
for (const [id, { t }] of Object.entries(CAT_COATS)) {
  const canvas = el('canvas', { width: 84, height: 66 });
  drawCat(canvas.getContext('2d'), 'sit', 0, id, 3, false);
  const button = el('button', { onclick: () => chrome.storage.local.set({ coat: id }) }, canvas, t);
  button.dataset.coat = id;
  $('#coats').append(button);
}
setInterval(play, 170);
