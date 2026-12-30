//! Запись мелких файлов профиля в фоне, одним потоком на все файлы: настройки, закладки,
//! загрузки, разрешения, счётчики блокировщика. У каждого файла ждёт только самое свежее
//! содержимое. История и сессия пишутся отдельно ([`super::saver`]): они большие, и мелкие
//! за ними не стоят.

use std::{
    path::{Path, PathBuf},
    sync::{Condvar, Mutex, MutexGuard, PoisonError},
    thread,
};

use super::write_bytes;

#[derive(Debug)]
struct Job {
    path: PathBuf,
    bytes: Vec<u8>,
}

#[derive(Debug)]
struct Queue {
    /// Ждут записи, не больше одного на файл.
    jobs: Vec<Job>,
    /// Не записались: повторим вместе со следующей записью.
    failed: Vec<Job>,
    /// Что пишется сейчас.
    writing: Option<PathBuf>,
    /// Поток записи работает.
    busy: bool,
}

static QUEUE: Mutex<Queue> = Mutex::new(Queue {
    jobs: Vec::new(),
    failed: Vec::new(),
    writing: None,
    busy: false,
});
static DONE: Condvar = Condvar::new();

fn lock() -> MutexGuard<'static, Queue> {
    QUEUE.lock().unwrap_or_else(PoisonError::into_inner)
}

pub(super) fn put(path: PathBuf, bytes: Vec<u8>) {
    let mut queue = lock();
    let failed = std::mem::take(&mut queue.failed);
    for job in failed {
        if job.path != path && !queue.jobs.iter().any(|j| j.path == job.path) {
            queue.jobs.push(job);
        }
    }
    match queue.jobs.iter_mut().find(|j| j.path == path) {
        Some(job) => job.bytes = bytes,
        None => queue.jobs.push(Job { path, bytes }),
    }
    start(queue);
}

fn start(mut queue: MutexGuard<'static, Queue>) {
    if queue.busy || queue.jobs.is_empty() {
        return;
    }
    queue.busy = true;
    drop(queue);
    let spawned = thread::Builder::new()
        .name("bastion-write".into())
        .spawn(run);
    if spawned.is_err() {
        run();
    }
}

fn run() {
    let mut queue = lock();
    while !queue.jobs.is_empty() {
        let job = queue.jobs.remove(0);
        queue.writing = Some(job.path.clone());
        drop(queue);
        let result = write_bytes(&job.path, &job.bytes);
        queue = lock();
        queue.writing = None;
        if let Err(err) = result {
            eprintln!("не сохранено: {err:#}");
            // Пока писали, могло прийти новое содержимое: тогда старое не нужно.
            if !queue.jobs.iter().any(|j| j.path == job.path) {
                queue.failed.push(job);
            }
        }
        DONE.notify_all();
    }
    queue.busy = false;
    DONE.notify_all();
}

/// Ждёт, пока на диске окажется последнее содержимое этого файла.
pub(super) fn wait_for(path: &Path) {
    let mut queue = lock();
    while queue.writing.as_deref() == Some(path) || queue.jobs.iter().any(|j| j.path == path) {
        queue = DONE.wait(queue).unwrap_or_else(PoisonError::into_inner);
    }
}

/// Записывает всё, что ждёт, а неудачное пробует ещё раз.
pub(super) fn flush() {
    let mut queue = lock();
    while queue.busy {
        queue = DONE.wait(queue).unwrap_or_else(PoisonError::into_inner);
    }
    let failed = std::mem::take(&mut queue.failed);
    drop(queue);
    for job in failed {
        if let Err(err) = write_bytes(&job.path, &job.bytes) {
            eprintln!("не сохранено: {err:#}");
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::super::{read_json, write_json_later};

    #[test]
    fn reader_sees_the_last_content() {
        let dir = tempfile::tempdir().unwrap();
        let (a, b) = (dir.path().join("a.json"), dir.path().join("b.json"));
        for n in 0..100 {
            write_json_later(&a, &n).unwrap();
            write_json_later(&b, &(n * 2)).unwrap();
        }
        assert_eq!(read_json::<i32>(&a), Some(99));
        assert_eq!(read_json::<i32>(&b), Some(198));
    }

    #[test]
    fn failed_write_is_repeated() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("нет папки").join("x.json");
        write_json_later(&path, &1).unwrap();
        super::wait_for(&path);
        std::fs::create_dir(path.parent().unwrap()).unwrap();
        write_json_later(&dir.path().join("y.json"), &2).unwrap();
        super::flush();
        assert_eq!(read_json::<i32>(&path), Some(1));
    }
}
