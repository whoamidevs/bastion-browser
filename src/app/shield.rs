//! Защита от слежки: замеченное на странице — в окошко щита, исключения и кнопка
//! в нём (см. `crate::tabs::shield`).

use super::App;
use crate::{
    ipc::ToUi,
    tabs::{TabId, shield, sleep},
};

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

    pub(super) fn push_shield(&self) {
        self.send(&ToUi::Shield {
            sites: &self.settings.shield_sites,
            tor: crate::net::tor_on(),
            recorders: shield::recorder_names(),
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
