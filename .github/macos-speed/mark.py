import re,sys
def sub(p,a,b,n=1,opt=False):
    s=open(p).read()
    if a not in s:
        assert opt,(p,a); return
    open(p,'w').write(s.replace(a,b,n))
sub('src/main.rs','mod adblock;','''/// Временный замер.
pub fn mark(what: &str) {
    static T: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
    let t = T.get_or_init(std::time::Instant::now);
    eprintln!("ЗАМЕР {what} {:.0}", t.elapsed().as_secs_f64() * 1e3);
}

mod adblock;''')
sub('src/main.rs','    // `args_os`: `args()`','    mark("main");\n    // `args_os`: `args()`')
sub('src/main.rs','    let event_loop = Ev','    mark("before-app");\n    let event_loop = Ev')
sub('src/main.rs','    events::spawn_ticker','    mark("app-new");\n    events::spawn_ticker')
A='src/app.rs'
sub(A,'        let window = build_window(event_loop, first','        crate::mark("loaded");\n        let window = build_window(event_loop, first')
sub(A,'        // Интерфейс с доступом к командам браузера — в своём','        crate::mark("window");\n        // Интерфейс с доступом к командам браузера — в своём')
sub(A,'        // Прежние версии держали интерфейс','        crate::mark("ui");\n        // Прежние версии держали интерфейс')
sub(A,'''        #[cfg(target_os = "linux")]
        if settings.ui_cpu {''','''        crate::mark("host");
        #[cfg(target_os = "linux")]
        if settings.ui_cpu {''')
s=open(A).read()
i=s.index('            UiCmd::Ready => {'); j=s.index('self.show_window();\n',i)+len('self.show_window();\n')
b=s[i:j]
b=b.replace('            UiCmd::Ready => {','            UiCmd::Ready => {\n                crate::mark("ready");',1)
b=b.replace('                    status: system::status(),\n                });','                    status: system::status(),\n                });\n                crate::mark("r-status");')
b=b.replace('                self.push_state();','                self.push_state();\n                crate::mark("r-state");').replace('                self.push_downloads();','                crate::mark("r-ext");\n                self.push_downloads();')
b=b.replace('self.show_window();','crate::mark("r-pushed");\n                self.show_window();\n                crate::mark("shown");')
s=s[:i]+b+s[j:]; open(A,'w').write(s)
W='src/app/waking.rs'
s=open(W).read()
s=re.sub(r'(        tab\.waking = Some\([^;]*;)',r'\1\n        crate::mark("wake-begin");',s,count=1)
s=s.replace('        if tab.waking.take().is_none() {\n            return;\n        }','        if tab.waking.take().is_none() {\n            return;\n        }\n        crate::mark("wake-end");',1)
open(W,'w').write(s)
