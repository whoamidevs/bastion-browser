// Мышь и клавиатура для проверки Bastion на Mac: drive <pid> <команда> [аргументы].
// win — рамки окон; click x y [cmd|right] — от левого верхнего угла главного окна;
// key код [cmd,shift,alt,ctrl]; type текст; move x y; menu — пункты строки меню.
import AppKit

let args = CommandLine.arguments
let pid = pid_t(args[1])!
func windows() -> [(Int, CGRect, String)] {
  let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as! [[String: Any]]
  return list.filter { ($0["kCGWindowOwnerPID"] as? pid_t) == pid }.map {
    (($0["kCGWindowLayer"] as? Int) ?? 0, CGRect(dictionaryRepresentation: $0["kCGWindowBounds"] as! CFDictionary)!, ($0["kCGWindowName"] as? String) ?? "")
  }
}
func post(_ e: CGEvent?) { e?.post(tap: .cghidEventTap); usleep(40_000) }
let src = CGEventSource(stateID: .hidSystemState)
switch args[2] {
case "win": for w in windows() { print(w) }
case "click", "move":
  guard let w = windows().filter({ $0.0 == 0 }).max(by: { $0.1.width * $0.1.height < $1.1.width * $1.1.height }) else { print("окна нет"); exit(1) }
  func at(_ s: String, _ size: CGFloat) -> CGFloat { let v = CGFloat(Double(s)!); return v < 0 ? size + v : v }
  let p = CGPoint(x: w.1.minX + at(args[3], w.1.width), y: w.1.minY + at(args[4], w.1.height))
  let how = args.count > 5 ? args[5] : ""
  post(CGEvent(mouseEventSource: src, mouseType: .mouseMoved, mouseCursorPosition: p, mouseButton: .left))
  if args[2] == "move" { break }
  let right = how == "right"
  for t in right ? [CGEventType.rightMouseDown, .rightMouseUp] : [.leftMouseDown, .leftMouseUp] {
    let e = CGEvent(mouseEventSource: src, mouseType: t, mouseCursorPosition: p, mouseButton: right ? .right : .left)
    if how == "cmd" { e?.flags = .maskCommand }
    e?.setIntegerValueField(.mouseEventClickState, value: 1)
    post(e)
  }
case "key":
  var f = CGEventFlags()
  for m in (args.count > 4 ? args[4] : "").split(separator: ",") {
    f.insert(["cmd": .maskCommand, "shift": .maskShift, "alt": .maskAlternate, "ctrl": .maskControl][String(m)]!)
  }
  for down in [true, false] {
    let e = CGEvent(keyboardEventSource: src, virtualKey: CGKeyCode(args[3])!, keyDown: down)
    e?.flags = f
    post(e)
  }
case "type":
  for c in args[3] {
    var u = Array(String(c).utf16)
    for down in [true, false] {
      let e = CGEvent(keyboardEventSource: src, virtualKey: 0, keyDown: down)
      e?.flags = []
      e?.keyboardSetUnicodeString(stringLength: u.count, unicodeString: &u)
      e?.post(tap: .cghidEventTap); usleep(12_000)
    }
  }
default: exit(2)
}
