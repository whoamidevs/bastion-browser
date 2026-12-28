//! Чьи это адреса: домен рекламы или счётчика → компания, которая за ним стоит.
//!
//! По этой таблице щит показывает, кого остановил, а настройки — кто следил чаще всех
//! (`tally.rs`). В ней те, кого Bastion встречал на популярных сайтах мира чаще других
//! (`.github/telemetry`). Остальных щит показывает доменом.

/// Домены компаний. Сравнение — по домену сайта (eTLD+1) или по полному имени с точкой
/// перед ним: `ads.linkedin.com` — это `linkedin.com`.
const OWNERS: &[(&str, &[&str])] = &[
    (
        "Google",
        &[
            "google.com",
            "google-analytics.com",
            "googletagmanager.com",
            "googletagservices.com",
            "googlesyndication.com",
            "googleadservices.com",
            "googleapis.com",
            "gstatic.com",
            "doubleclick.net",
            "2mdn.net",
            "adtrafficquality.google",
            "app-measurement.com",
            "crashlytics.com",
            "youtube.com",
            "withgoogle.com",
            "invitemedia.com",
            "admob.com",
        ],
    ),
    (
        "Meta (Facebook, Instagram)",
        &[
            "facebook.com",
            "facebook.net",
            "fbcdn.net",
            "instagram.com",
            "whatsapp.net",
        ],
    ),
    (
        "Microsoft",
        &[
            "clarity.ms",
            "bing.com",
            "bing.net",
            "adnxs.com",
            "adnxs-simple.com",
            "xandr.com",
            "microsoft.com",
            "msn.com",
            "office.com",
            "azure.com",
            "live.com",
            "nuance.com",
            "visualstudio.com",
            "applicationinsights.io",
        ],
    ),
    (
        "LinkedIn",
        &["linkedin.com", "licdn.com", "bizographics.com"],
    ),
    (
        "Amazon",
        &[
            "amazon-adsystem.com",
            "amazon.com",
            "media-amazon.com",
            "ssl-images-amazon.com",
            "amazon.dev",
            "a2z.com",
            "amazontrust.com",
        ],
    ),
    (
        "Яндекс",
        &[
            "yandex.ru",
            "yandex.com",
            "yandex.net",
            "yandex.kz",
            "yandex.by",
            "yandex.uz",
            "yandex.com.tr",
            "ya.ru",
            "yastatic.net",
            "webvisor.org",
            "webvisor.com",
            "adfox.ru",
            "adfox.me",
            "admetrica.ru",
        ],
    ),
    (
        "VK (Mail.ru, MyTarget)",
        &[
            "vk.com",
            "vk.ru",
            "vk-portal.net",
            "vkuser.net",
            "userapi.com",
            "mail.ru",
            "imgsmail.ru",
            "mradx.net",
            "ok.ru",
        ],
    ),
    (
        "TikTok (ByteDance)",
        &[
            "tiktok.com",
            "tiktokw.us",
            "tiktokv.com",
            "tiktokcdn.com",
            "tiktokcdn-us.com",
            "byteoversea.com",
            "ibytedtos.com",
            "ibyteimg.com",
            "bytedance.com",
            "pangle.io",
            "snssdk.com",
            "zijieapi.com",
        ],
    ),
    (
        "X (Twitter)",
        &[
            "twitter.com",
            "ads-twitter.com",
            "t.co",
            "x.com",
            "twimg.com",
        ],
    ),
    ("Reddit", &["reddit.com", "redditstatic.com"]),
    ("Pinterest", &["pinterest.com", "pinimg.com"]),
    (
        "Snapchat",
        &["snapchat.com", "sc-static.net", "snap-dev.net"],
    ),
    (
        "Spotify",
        &[
            "spotify.com",
            "podsights.com",
            "megaphone.fm",
            "chartable.com",
        ],
    ),
    ("Netflix", &["netflix.com", "netflix.net"]),
    (
        "Adobe",
        &[
            "demdex.net",
            "omtrdc.net",
            "2o7.net",
            "everesttech.net",
            "adobedtm.com",
            "adobedc.net",
            "adobe.com",
            "adobe.io",
            "tubemogul.com",
            "marketo.net",
            "marketo.com",
            "mktoresp.com",
        ],
    ),
    (
        "Oracle",
        &[
            "bluekai.com",
            "addthis.com",
            "moatads.com",
            "grapeshot.co.uk",
            "bkrtx.com",
            "maxymiser.net",
        ],
    ),
    (
        "Salesforce",
        &[
            "krxd.net",
            "exacttarget.com",
            "exct.net",
            "igodigital.com",
            "pardot.com",
            "salesforceliveagent.com",
            "evgnet.com",
        ],
    ),
    (
        "Yahoo",
        &[
            "yahoo.com",
            "yimg.com",
            "advertising.com",
            "adtechus.com",
            "flurry.com",
            "yahooapis.com",
        ],
    ),
    (
        "Criteo",
        &[
            "criteo.com",
            "criteo.net",
            "hlserve.com",
            "bidswitch.net",
            "bidswitch.com",
        ],
    ),
    ("The Trade Desk", &["adsrvr.org", "adsrvr.cn"]),
    (
        "Taboola",
        &["taboola.com", "taboolasyndication.com", "connexity.net"],
    ),
    (
        "Teads (Outbrain)",
        &["outbrain.com", "outbrainimg.com", "zemanta.com", "teads.tv"],
    ),
    ("PubMatic", &["pubmatic.com"]),
    (
        "Magnite (Rubicon)",
        &[
            "rubiconproject.com",
            "chango.com",
            "spotxchange.com",
            "spotx.tv",
            "springserve.com",
            "tremorhub.com",
        ],
    ),
    ("Index Exchange", &["casalemedia.com", "indexww.com"]),
    ("OpenX", &["openx.net", "openxcdn.net", "servedbyopenx.com"]),
    (
        "Equativ (Smart, Sharethrough)",
        &["smartadserver.com", "sascdn.com", "sharethrough.com"],
    ),
    ("Xaxis (WPP)", &["mookie1.com", "247realmedia.com"]),
    (
        "LiveRamp",
        &[
            "rlcdn.com",
            "pippio.com",
            "arbor.io",
            "liveramp.com",
            "faktor.io",
            "privacymanager.io",
        ],
    ),
    ("RTB House", &["creativecdn.com"]),
    (
        "Comcast (FreeWheel)",
        &["fwmrm.net", "stickyadstv.com", "beeswax.com", "bidr.io"],
    ),
    ("TransUnion (Neustar)", &["agkn.com", "adadvisor.net"]),
    (
        "Experian",
        &["tapad.com", "audigent.com", "hadronid.net", "ad.gt"],
    ),
    ("ID5", &["id5-sync.com", "eu-1-id5-sync.com", "id5-tech.io"]),
    ("Lotame", &["crwdcntrl.net"]),
    (
        "Quantcast",
        &["quantserve.com", "quantcount.com", "quantcast.com"],
    ),
    (
        "Comscore",
        &["scorecardresearch.com", "comscore.com", "zqtk.net"],
    ),
    (
        "Nielsen",
        &[
            "imrworldwide.com",
            "exelator.com",
            "myvisualiq.net",
            "nielsen.com",
        ],
    ),
    ("Adform", &["adform.net", "adformdsp.net"]),
    ("TripleLift", &["3lift.com"]),
    ("LiveIntent", &["liadm.com"]),
    (
        "Zeta Global (Sizmek)",
        &[
            "rfihub.com",
            "rfihub.net",
            "rezync.com",
            "boomtrain.com",
            "disqus.com",
            "disquscdn.com",
        ],
    ),
    (
        "Epsilon (Publicis)",
        &[
            "dotomi.com",
            "conversantmedia.com",
            "fastclick.net",
            "mediaplex.com",
            "emjcd.com",
            "dtmpub.com",
        ],
    ),
    ("Sovrn", &["lijit.com", "sovrn.com"]),
    ("StackAdapt", &["stackadapt.com"]),
    ("Media.net", &["media.net"]),
    ("Improve Digital (Azerion)", &["360yield.com"]),
    ("Opera Ads", &["opera.com"]),
    ("Viant", &["ipredictive.com"]),
    (
        "Nexxen",
        &[
            "1rx.io",
            "unrulymedia.com",
            "videohub.tv",
            "amobee.com",
            "turn.com",
        ],
    ),
    ("Seedtag", &["seedtag.com"]),
    ("Temu", &["temu.com"]),
    ("Simpli.fi", &["simpli.fi"]),
    ("Loopme", &["loopme.me", "loopme.com"]),
    ("Pulsepoint", &["contextweb.com"]),
    ("Deepintent", &["deepintent.com"]),
    ("InMobi", &["inmobi.com"]),
    ("Yieldmo", &["yieldmo.com"]),
    ("MediaMath", &["mathtag.com"]),
    ("Centro (Basis)", &["sitescout.com"]),
    (
        "Integral Ad Science",
        &["adsafeprotected.com", "iasds01.com"],
    ),
    ("DoubleVerify", &["doubleverify.com", "dv.tech"]),
    ("33Across", &["33across.com", "tynt.com"]),
    ("Intent IQ", &["intentiq.com"]),
    ("Eyeota (Dun & Bradstreet)", &["eyeota.net"]),
    ("AdRoll (NextRoll)", &["adroll.com"]),
    ("6sense", &["6sc.co", "6sense.com"]),
    ("Demandbase", &["company-target.com", "demandbase.com"]),
    (
        "HubSpot",
        &[
            "hs-analytics.net",
            "hs-scripts.com",
            "hsadspixel.net",
            "hubspot.com",
            "hs-banner.com",
            "hscollectedforms.net",
        ],
    ),
    ("Cloudflare", &["cloudflareinsights.com"]),
    ("Akamai", &["go-mpulse.net", "akstat.io"]),
    ("Sentry", &["sentry.io", "sentry-cdn.com"]),
    (
        "Datadog",
        &[
            "datadoghq.com",
            "datadoghq.eu",
            "datadoghq-browser-agent.com",
            "browser-intake-datadoghq.com",
            "browser-intake-datadoghq.eu",
            "browser-intake-us5-datadoghq.com",
        ],
    ),
    ("New Relic", &["nr-data.net", "newrelic.com"]),
    (
        "Dynatrace",
        &["dynatrace.com", "dynatracelabs.com", "ruxit.com"],
    ),
    ("Elastic", &["elastic-cloud.com", "elastic.co"]),
    ("Bugsnag (SmartBear)", &["bugsnag.com"]),
    ("Rollbar", &["rollbar.com"]),
    ("Segment (Twilio)", &["segment.com", "segment.io"]),
    ("Amplitude", &["amplitude.com"]),
    ("Mixpanel", &["mixpanel.com", "mxpnl.com"]),
    (
        "Contentsquare (Hotjar, Heap)",
        &[
            "heapanalytics.com",
            "heap-api.com",
            "contentsquare.net",
            "contentsquare.com",
            "hotjar.com",
            "hotjar.io",
        ],
    ),
    ("FullStory", &["fullstory.com"]),
    ("Quantum Metric", &["quantummetric.com"]),
    ("Mouseflow", &["mouseflow.com"]),
    (
        "LogRocket",
        &[
            "logrocket.io",
            "logrocket.com",
            "lr-ingest.io",
            "lr-in.com",
            "lr-in-prod.com",
            "lgrckt-in.com",
        ],
    ),
    ("Smartlook", &["smartlook.com", "smartlook.cloud"]),
    ("Crazy Egg", &["crazyegg.com"]),
    ("Lucky Orange", &["luckyorange.com", "luckyorange.net"]),
    (
        "Medallia (Decibel)",
        &["decibelinsight.net", "medallia.com", "kampyle.com"],
    ),
    (
        "Glassbox",
        &["glassboxdigital.io", "glassboxcloud.com", "glassboxcdn.com"],
    ),
    ("PostHog", &["posthog.com"]),
    ("Chartbeat", &["chartbeat.com", "chartbeat.net"]),
    ("Parse.ly", &["parsely.com", "parse.ly"]),
    (
        "Permutive",
        &["permutive.com", "permutive.app", "prmutv.co"],
    ),
    ("Optimizely", &["optimizely.com"]),
    ("VWO", &["visualwebsiteoptimizer.com"]),
    ("Dynamic Yield", &["dynamicyield.com"]),
    ("Kameleoon", &["kameleoon.eu", "kameleoon.com"]),
    ("AB Tasty", &["abtasty.com", "flagship.io"]),
    ("Braze", &["braze.com", "braze.eu", "appboycdn.com"]),
    ("Klaviyo", &["klaviyo.com"]),
    (
        "OneTrust",
        &["onetrust.com", "cookielaw.org", "onetrust.io"],
    ),
    ("TrustArc", &["trustarc.com", "truste.com"]),
    ("Tealium", &["tealiumiq.com", "tiqcdn.com"]),
    ("Branch", &["branch.io", "app.link"]),
    ("AppsFlyer", &["appsflyer.com", "onelink.me"]),
    (
        "Adjust (AppLovin)",
        &["adjust.com", "applovin.com", "adjust.io"],
    ),
    ("OpenAI", &["openai.com", "chatgpt.com"]),
    ("Baidu", &["baidu.com", "bdstatic.com", "bdimg.com"]),
    (
        "Tencent",
        &[
            "qq.com",
            "gtimg.com",
            "gtimg.cn",
            "myqcloud.com",
            "tencent.com",
        ],
    ),
    (
        "Alibaba",
        &[
            "mmstat.com",
            "alicdn.com",
            "taobao.com",
            "tanx.com",
            "umeng.com",
            "cnzz.com",
            "alibaba.com",
            "aliexpress.com",
            "aliyuncs.com",
        ],
    ),
    ("Naver", &["naver.com", "naver.net", "pstatic.net"]),
    (
        "Kakao",
        &["kakao.com", "kakaocdn.net", "daumcdn.net", "daum.net"],
    ),
    (
        "LY (Yahoo Japan, LINE)",
        &["yahoo.co.jp", "yimg.jp", "line.me", "line-scdn.net"],
    ),
    (
        "Rakuten",
        &[
            "rakuten.com",
            "rakuten.co.jp",
            "linksynergy.com",
            "rakuten-static.com",
        ],
    ),
    ("Intimate Merger", &["im-apps.net"]),
    ("Rambler", &["rambler.ru", "rambler-co.ru", "top100.ru"]),
    ("LiveInternet", &["yadro.ru", "liveinternet.ru"]),
    ("Mediascope", &["tns-counter.ru"]),
    ("AdRiver", &["adriver.ru"]),
    ("Roistat", &["roistat.com"]),
    ("Calltouch", &["calltouch.ru"]),
    ("Between Digital", &["betweendigital.com"]),
    ("Hybrid", &["hybrid.ai", "targetix.net"]),
    ("Gemius", &["gemius.pl", "gemius.com"]),
    ("Wirtualna Polska", &["wp.pl"]),
    (
        "Piano",
        &[
            "piano.io",
            "cxense.com",
            "tinypass.com",
            "npttech.com",
            "at-internet.com",
            "xiti.com",
            "aticdn.net",
        ],
    ),
    ("Snowplow", &["snowplowanalytics.com", "snplow.net"]),
    ("Matomo", &["matomo.cloud", "innocraft.cloud"]),
    ("Statcounter", &["statcounter.com"]),
    ("Automattic", &["wp.com", "wordpress.com", "gravatar.com"]),
    ("Shopify", &["shopify.com", "shopifysvc.com", "shop.app"]),
    (
        "Salesloft (Drift)",
        &["drift.com", "driftt.com", "salesloft.com"],
    ),
    ("Intercom", &["intercom.io", "intercomcdn.com"]),
    ("Zendesk", &["zdassets.com", "zendesk.com"]),
    ("Qualtrics", &["qualtrics.com"]),
    ("ZoomInfo", &["zoominfo.com", "zi-scripts.com"]),
    (
        "PayPal",
        &["paypal.com", "paypalobjects.com", "braintreegateway.com"],
    ),
    ("Stripe", &["stripe.com", "stripe.network"]),
    (
        "Impact",
        &[
            "impactradius-event.com",
            "impact.com",
            "impactcdn.com",
            "sjv.io",
        ],
    ),
    ("Awin", &["awin1.com", "dwin1.com", "zenaps.com"]),
    ("Admixer", &["admixer.net"]),
    ("Smaato (Verve)", &["smaato.net", "pubnative.net"]),
    ("GumGum", &["gumgum.com"]),
    ("Kargo", &["kargo.com", "krg.media"]),
    ("Sonobi", &["sonobi.com"]),
    ("Onetag", &["onetag-sys.com", "onetag.com"]),
    ("Connatix", &["connatix.com"]),
    ("Exponential (VDX)", &["tribalfusion.com"]),
    ("Appier", &["appier.net"]),
    ("Datadome", &["datadome.co"]),
    (
        "Flashtalking (Mediaocean)",
        &["flashtalking.com", "innovid.com"],
    ),
    ("Weborama", &["weborama.fr", "weborama.com"]),
    (
        "Adition (Virtual Minds)",
        &["adition.com", "yieldlab.net", "theadex.com"],
    ),
    ("Zeotap", &["zeotap.com"]),
    ("Treasure Data", &["treasuredata.com"]),
    ("Semasio", &["semasio.net"]),
    ("Blis", &["blismedia.com"]),
    (
        "MediaGo (Baidu Global)",
        &["mediago.io", "mediagotechnology.com", "popin.cc"],
    ),
    ("Ogury", &["presage.io", "ogury.io", "ogury.co"]),
    ("Primis", &["primis.tech", "sekindo.com"]),
    ("Eskimi", &["eskimi.com"]),
    ("Nativo", &["postrelease.com", "ntv.io"]),
    ("Dstillery", &["media6degrees.com"]),
];

/// Компания, которой принадлежит адрес; `None` — в таблице такой нет.
pub fn of(host: &str) -> Option<&'static str> {
    let mut rest = host.trim_end_matches('.');
    loop {
        if let Some((name, _)) = OWNERS.iter().find(|(_, domains)| domains.contains(&rest)) {
            return Some(name);
        }
        match rest.split_once('.') {
            Some((_, up)) if up.contains('.') => rest = up,
            _ => return None,
        }
    }
}

/// Имя сайта из адреса запроса: `https://a.b.ru:8080/x` → `a.b.ru`.
pub fn host(url: &str) -> Option<&str> {
    let rest = url.split_once("://")?.1;
    let authority = rest.split(['/', '?', '#']).next()?;
    let host = authority.rsplit('@').next()?;
    // `[::1]:80` и `a.ru:80`.
    let host = match host.strip_prefix('[') {
        Some(v6) => v6.split(']').next()?,
        None => host.split(':').next()?,
    };
    (!host.is_empty()).then_some(host)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn companies_and_strangers() {
        assert_eq!(of("www.google-analytics.com"), Some("Google"));
        assert_eq!(of("securepubads.g.doubleclick.net"), Some("Google"));
        assert_eq!(of("mc.yandex.ru"), Some("Яндекс"));
        assert_eq!(of("px.ads.linkedin.com."), Some("LinkedIn"));
        // Чужой домен, который только похож.
        assert_eq!(of("notgoogle.com"), None);
        assert_eq!(of("stats.some-shop.co.uk"), None);
        assert_eq!(of("localhost"), None);
    }

    #[test]
    fn hosts_of_urls() {
        assert_eq!(host("https://a.b.ru:8080/x?y#z"), Some("a.b.ru"));
        assert_eq!(host("http://user@c.d/"), Some("c.d"));
        assert_eq!(host("http://[::1]:80/"), Some("::1"));
        assert_eq!(host("data:text/plain,1"), None);
        assert_eq!(host("https:///"), None);
    }

    #[test]
    fn every_domain_has_one_owner() {
        let mut seen = std::collections::HashMap::new();
        for (name, domains) in OWNERS {
            for domain in *domains {
                assert_eq!(*domain, domain.to_lowercase(), "{domain}");
                assert_eq!(seen.insert(*domain, *name), None, "{domain}: {name}");
            }
        }
    }
}
