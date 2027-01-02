// Повтор подозрительных сайтов из media.mjs: быстрее, чем вся группа.
import media from './media.mjs';
export default media.filter((site) => ['dailymotion', 'kinopoisk', 'vkvideo', 'archive', 'imdb', 'applemusic'].includes(site.name));
