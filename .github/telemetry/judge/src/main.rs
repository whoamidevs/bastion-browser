//! judge <список,список…> [<список,список…>…]
//!
//! На каждую строку JSON `{"u": адрес, "s": страница, "t": вид запроса}` отвечает строкой
//! JSON: для каждого набора списков — правило, которое остановило запрос, или "".

use std::io::{BufRead, Write};

use adblock::{
    Engine,
    lists::{FilterSet, ParseOptions},
    request::Request,
};

fn main() {
    let engines: Vec<Engine> = std::env::args()
        .skip(1)
        .map(|files| {
            let mut set = FilterSet::new(true);
            for file in files.split(',') {
                let text = std::fs::read_to_string(file).expect("список читается");
                set.add_filter_list(text, ParseOptions::default());
            }
            // Без склейки правил: в ответе видно, какое именно сработало.
            Engine::new_with_filter_set_no_optimize(set)
        })
        .collect();
    let mut out = std::io::stdout().lock();
    for line in std::io::stdin().lock().lines() {
        let line = line.expect("строка читается");
        let ask: serde_json::Value = serde_json::from_str(&line).expect("это JSON");
        let field = |name: &str| ask[name].as_str().unwrap_or_default();
        let request = Request::new(field("u"), field("s"), field("t"), "get").ok();
        let answers: Vec<String> = engines
            .iter()
            .map(|engine| {
                let Some(request) = &request else {
                    return String::new();
                };
                let result = engine.check_network_request(request);
                if !result.should_block() {
                    return String::new();
                }
                result
                    .filter
                    .map_or_else(|| "?".into(), |rule| rule.to_string())
            })
            .collect();
        writeln!(out, "{}", serde_json::Value::from(answers)).expect("ответ записан");
    }
}
