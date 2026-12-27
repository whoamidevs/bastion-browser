//! Пробуждение вкладки: когда уснувшую страницу пора показать.
//!
//! До первой отрисовки WebView2 показывает только фон, а некоторые сайты сначала
//! отдают пустую страницу-проверку («Please wait…» у TikTok) и лишь потом себя.
//! Поэтому, пока страница грузится, на её месте заглушка интерфейса, а саму
//! страницу показываем, когда в ней появилось что-то кроме пары слов.

use std::{
    sync::Arc,
    time::{Duration, Instant},
};

/// Как часто спрашивать страницу, нарисовалась ли она: сначала часто, чтобы готовая
/// страница не ждала под заглушкой, а долгую загрузку вопросами не нагружаем.
/// `waited` — сколько страница уже просыпается.
pub fn step(waited: Duration) -> Duration {
    const FAST: Duration = Duration::from_secs(2);
    Duration::from_millis(if waited < FAST { 50 } else { 250 })
}

/// Дольше заглушку не держим: недогруженная страница показывается как есть.
pub const LIMIT: Duration = Duration::from_secs(8);

/// Ответа нет дольше — спрашиваем снова: вопрос, заданный до смены документа,
/// WebKitGTK оставляет без ответа.
const LOST: Duration = Duration::from_millis(150);

/// Вкладка просыпается.
#[derive(Debug)]
pub struct Waking {
    since: Instant,
    /// Когда ушёл вопрос, на который страница ещё не ответила.
    asked: Option<Instant>,
    /// Пока жив, поток в `App::begin_waking` напоминает спросить страницу.
    pub alive: Arc<()>,
}

impl Waking {
    pub fn begin() -> Self {
        Self {
            since: Instant::now(),
            asked: None,
            alive: Arc::new(()),
        }
    }

    pub fn too_long(&self) -> bool {
        self.since.elapsed() >= LIMIT
    }

    /// Пора ли спрашивать: занятой странице вопросы не копим. `true` — вопрос уходит.
    pub fn ask(&mut self) -> bool {
        if self.asked.is_some_and(|at| at.elapsed() < LOST) {
            return false;
        }
        self.asked = Some(Instant::now());
        true
    }

    /// Страница ответила или сменилась (прежний вопрос пропал): можно спрашивать снова.
    pub fn may_ask(&mut self) {
        self.asked = None;
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Event {
    /// Пора спросить страницу.
    Check,
    /// Ответ страницы на [`PROBE`].
    Probed(bool),
}

/// Вопрос странице: есть ли в ней что показать. Нужны первая отрисовка
/// (спрятанная страница не рисуется, там хватит готового DOM) и содержимое:
/// картинка, видео, поле ввода или больше пары слов текста.
pub const PROBE: &str = "(() => {
  const b = document.body;
  if (!b) return false;
  // «Не говорить, что я ушёл» (shield.js) прячет настоящую видимость, журнал движка — нет.
  const real = performance.getEntriesByType('visibility-state').pop();
  const painted = (real ? real.name : document.visibilityState) === 'hidden'
    || performance.getEntriesByType('paint').some((e) => e.name === 'first-contentful-paint');
  if (!painted) return false;
  const media = 'img,picture,video,canvas,svg,iframe,embed,object,textarea,input:not([type=hidden])';
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  if ([...b.querySelectorAll(media)].some(seen)) return true;
  return (b.innerText || '').trim().length > 40;
})()";

/// Ответ скрипта приходит в JSON; невнятный ответ — страница ещё не готова.
pub fn parse(raw: &str) -> bool {
    raw.trim() == "true"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_often_at_first_then_rarely() {
        let (mut waited, mut asked) = (Duration::ZERO, 0);
        while waited < LIMIT {
            let step = step(waited);
            assert!(!step.is_zero());
            waited += step;
            asked += 1;
        }
        assert_eq!(asked, 40 + 24);
    }

    #[test]
    fn one_question_at_a_time() {
        let mut w = Waking::begin();
        assert!(w.ask());
        assert!(!w.ask());
        w.may_ask();
        assert!(w.ask());
        // Ответ пропал: спрашиваем снова.
        w.asked = Instant::now().checked_sub(LOST);
        assert!(w.ask());
        assert!(!w.too_long());
    }

    #[test]
    fn probe_answer() {
        assert!(parse("true"));
        assert!(parse(" true\n"));
        assert!(!parse("false"));
        assert!(!parse("null"));
        assert!(!parse(""));
    }
}
