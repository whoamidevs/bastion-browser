//! Запись файла профиля в фоне. Каждая запись ждёт, пока диск подтвердит данные
//! (`sync_all`): на обычном жёстком диске это десятки миллисекунд, и окно в это время
//! не отвечало бы. Файлы, которые пишутся по таймеру, пока человек ходит по сайтам
//! (история и сессия), сохраняются отсюда.

use std::{
    path::PathBuf,
    sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError},
    thread,
};

use super::write_bytes;

#[derive(Debug, Default)]
struct State {
    /// Самое свежее содержимое, которое ещё не начали писать.
    next: Option<(PathBuf, Vec<u8>)>,
    /// Поток записи работает.
    busy: bool,
    /// Последняя запись не вышла.
    failed: bool,
}

/// Пишет один файл. Поток живёт, только пока есть что писать.
#[derive(Debug, Default)]
pub struct Saver {
    shared: Arc<(Mutex<State>, Condvar)>,
}

impl Saver {
    /// Отдаёт содержимое на запись и сразу возвращается. Прежнее, если его ещё не
    /// начали писать, заменяется: на диске нужно только последнее.
    pub fn save(&self, path: PathBuf, bytes: Vec<u8>) {
        {
            let mut state = lock(&self.shared.0);
            state.next = Some((path, bytes));
            if state.busy {
                return;
            }
            state.busy = true;
        }
        let shared = self.shared.clone();
        let spawned = thread::Builder::new()
            .name("bastion-save".into())
            .spawn(move || run(&shared));
        if spawned.is_err() {
            run(&self.shared);
        }
    }

    /// Прошлая запись не вышла: сохранить надо ещё раз. Ответ — один раз.
    pub fn take_failed(&self) -> bool {
        std::mem::take(&mut lock(&self.shared.0).failed)
    }

    /// Ждёт, пока всё отданное окажется на диске. Обязательно перед записью того же
    /// файла напрямую: иначе старое содержимое легло бы поверх нового.
    pub fn wait(&self) {
        let mut state = lock(&self.shared.0);
        while state.busy {
            state = self
                .shared
                .1
                .wait(state)
                .unwrap_or_else(PoisonError::into_inner);
        }
    }
}

fn lock(state: &Mutex<State>) -> MutexGuard<'_, State> {
    state.lock().unwrap_or_else(PoisonError::into_inner)
}

fn run((state, idle): &(Mutex<State>, Condvar)) {
    loop {
        let job = {
            let mut state = lock(state);
            let job = state.next.take();
            if job.is_none() {
                state.busy = false;
                idle.notify_all();
            }
            job
        };
        let Some((path, bytes)) = job else {
            return;
        };
        let result = write_bytes(&path, &bytes);
        if let Err(err) = &result {
            eprintln!("не сохранено: {err:#}");
        }
        lock(state).failed = result.is_err();
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn last_content_wins() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("x.json");
        let saver = Saver::default();
        for n in 0..200 {
            saver.save(path.clone(), format!("{n}").into_bytes());
        }
        saver.wait();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "199");
        assert!(!saver.take_failed());
        // Поток закончился, следующая запись заводит новый.
        saver.save(path.clone(), b"end".to_vec());
        saver.wait();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "end");
    }

    #[test]
    fn failure_is_reported_once() {
        let dir = tempfile::tempdir().unwrap();
        let saver = Saver::default();
        saver.save(dir.path().join("нет такой папки/x.json"), b"1".to_vec());
        saver.wait();
        assert!(saver.take_failed());
        assert!(!saver.take_failed());
        saver.save(dir.path().join("x.json"), b"1".to_vec());
        saver.wait();
        assert!(!saver.take_failed());
    }
}
