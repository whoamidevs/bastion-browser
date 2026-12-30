//! Защита от слежки: замеченное на странице — в окошко щита, исключения и кнопка
//! в нём (см. `crate::tabs::shield`).

use std::collections::BTreeMap;

use super::App;
use crate::{
    events::UserEvent,
    ipc::ToUi,
    tabs::{TabId, hidden, script, shield, sleep},
};

/// Вопросы «Что сайт видит обо мне».
const FACE: &str = include_str!("../tabs/face.js");

impl App {
    /// Защита действует на странице `url`.
    pub(super) fn shielded(&self, url: &str) -> bool {
        self.settings.shield && !sleep::site_kept(&self.settings.shield_sites, url)
    }

    pub(super) fn push_watched(&self, id: TabId) {
        self.send(&ToUi::Watched {
            id,
            items: shield::seen(id),
        });
    }

    /// «Что сайт видит обо мне»: одни и те же вопросы — странице активной вкладки и
    /// интерфейсу, где защиты нет. Ответы приходят по одному.
    pub(super) fn shield_face(&self) {
        let Some(tab) = self.active_tab() else {
            return;
        };
        let Some(webview) = &tab.webview else {
            return;
        };
        let js = hidden::script(FACE);
        for (page, view) in [(true, webview), (false, &self.win().ui)] {
            let (id, events) = (tab.id, self.events.clone());
            script::ask(view, &js, move |raw| {
                let _ = events.send_event(UserEvent::Face { id, page, raw });
            });
        }
    }

    pub(super) fn on_face(&self, id: TabId, page: bool, raw: &str) {
        // Ответ страницы: только короткие строки под известными именами.
        let mut seen: BTreeMap<String, String> = serde_json::from_str(raw).unwrap_or_default();
        seen.retain(|key, value| {
            *value = value.chars().take(200).collect();
            key.len() < 16
        });
        let via = self
            .tabs
            .iter()
            .find(|tab| tab.id == id)
            .map(|tab| self.trouble_via(&tab.url))
            .unwrap_or_default();
        self.send(&ToUi::Face {
            id,
            page,
            via,
            seen,
        });
    }

    pub(super) fn push_shield(&self) {
        self.send(&ToUi::Shield {
            sites: &self.settings.shield_sites,
            tor: crate::net::tor_on(),
            recorders: shield::recorder_names(),
            remember: &self.settings.shield_remember,
        });
    }

    /// Кто следил за всё время — в настройки; `clear` — сначала стереть.
    pub(super) fn shield_watchers(&mut self, clear: bool) {
        if clear {
            crate::adblock::forget_watchers();
            self.adblock.save_if_dirty();
        }
        self.send(&ToUi::Watchers(crate::adblock::watchers()));
    }

    /// Список исключений поменялся: скрипт на вкладках — с новым.
    fn shield_sites_changed(&mut self) {
        self.persist_settings();
        self.sync_identity();
        self.sync_even(self.settings.shield_window);
        self.push_shield();
        self.push_state();
    }

    /// Кнопка в окошке щита: защищать на сайте активной вкладки или нет. Скрипт встаёт
    /// в документ при создании, поэтому страница перезагружается.
    pub(super) fn shield_site(&mut self, on: bool) {
        let Some(tab) = self.active_tab() else {
            return;
        };
        let (id, url) = (tab.id, tab.url.clone());
        let listed = sleep::site_kept(&self.settings.shield_sites, &url);
        if on == listed {
            match sleep::toggle_site(&mut self.settings.shield_sites, &url) {
                Some(sleep::SiteToggle::Full) => {
                    self.send(&ToUi::Toast {
                        text: "Список сайтов без защиты полон",
                    });
                    return;
                }
                Some(_) => {}
                None => return,
            }
        }
        self.shield_sites_changed();
        self.reload_tab_with(id, false);
    }

    /// Сайт из настроек — в исключения или из них.
    pub(super) fn shield_list(&mut self, site: &str, add: bool) {
        let mut sites = self.settings.shield_sites.clone();
        if add {
            let Some(site) = sleep::site(site) else {
                self.send(&ToUi::Toast {
                    text: "Это не похоже на адрес сайта",
                });
                return;
            };
            sites.push(site);
            sites = sleep::clean_sites(&sites);
        } else {
            sites.retain(|s| s != site);
        }
        if sites != self.settings.shield_sites {
            self.settings.shield_sites = sites;
            self.shield_sites_changed();
        }
    }
}
