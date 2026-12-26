// Чужой скрипт для spy.html: слушает мышь с клавиатурой и записывает страницу, как rrweb.
for (const type of ['mousemove', 'keydown', 'click']) document.addEventListener(type, () => {});
new MutationObserver(() => {}).observe(document, { attributes: true, attributeOldValue: true, characterData: true, characterDataOldValue: true, childList: true, subtree: true });
