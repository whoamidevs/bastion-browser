import WebKit
let on = CommandLine.arguments[1] == "on"
let app = NSApplication.shared
app.setActivationPolicy(.regular)
let win = NSWindow(contentRect: NSRect(x: 100, y: 100, width: 600, height: 400), styleMask: [.titled], backing: .buffered, defer: false)
let view = WKWebView(frame: win.contentLayoutRect)
view.configuration.preferences.isFraudulentWebsiteWarningEnabled = on
win.contentView = view; win.makeKeyAndOrderFront(nil)
view.load(URLRequest(url: URL(string: CommandLine.arguments[2])!))
DispatchQueue.main.asyncAfter(deadline: .now() + 25) { print("title", view.title ?? ""); exit(0) }
app.run()
