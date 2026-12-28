// Страница с включённой проверкой адресов Apple: для сравнения в tor.sh.
import WebKit

let app = NSApplication.shared
let window = NSWindow(
    contentRect: NSRect(x: 0, y: 0, width: 400, height: 300), styleMask: [.titled],
    backing: .buffered, defer: false)
let view = WKWebView(frame: window.contentLayoutRect)
view.configuration.preferences.isFraudulentWebsiteWarningEnabled = true
window.contentView = view
view.load(URLRequest(url: URL(string: "https://example.com/")!))
DispatchQueue.main.asyncAfter(deadline: .now() + 8) { exit(0) }
app.run()
