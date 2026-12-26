// Test-only shell: shows dist/ in the iOS WebKit of the simulator, full screen like a Home Screen app.
// Files come straight from the bundle through a custom scheme, so no web server or network is involved.
import UIKit
import WebKit

final class Files: NSObject, WKURLSchemeHandler {
  let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "png": "image/png", "woff2": "font/woff2", "webmanifest": "application/manifest+json"]
  func webView(_ w: WKWebView, start t: WKURLSchemeTask) {
    let u = t.request.url!, p = u.path == "/" ? "/index.html" : u.path
    guard let d = try? Data(contentsOf: Bundle.main.bundleURL.appendingPathComponent("web" + p)) else { t.didFailWithError(URLError(.fileDoesNotExist)); return }
    let type = types[(p as NSString).pathExtension] ?? "application/octet-stream"
    t.didReceive(HTTPURLResponse(url: u, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": type, "Content-Length": String(d.count)])!)
    t.didReceive(d); t.didFinish()
  }
  func webView(_ w: WKWebView, stop t: WKURLSchemeTask) {}
}
final class Log: NSObject, WKScriptMessageHandler {
  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { print("LOG \(m.body)"); fflush(stdout) }
}
/// Reports the color iOS picks for the status bar of an installed web app.
final class Edge: NSObject, WKScriptMessageHandlerWithReply {
  func hex(_ c: UIColor?) -> String {
    guard let c else { return "none" }
    var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0; c.getRed(&r, green: &g, blue: &b, alpha: &a)
    return String(format: "#%02x%02x%02x", Int((r * 255).rounded()), Int((g * 255).rounded()), Int((b * 255).rounded()))
  }
  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
    let w = m.webView!, k = "_sampledTopFixedPositionContentColor"
    replyHandler(["fixed": w.responds(to: NSSelectorFromString(k)) ? hex(w.value(forKey: k) as? UIColor) : "none", "theme": hex(w.themeColor), "page": hex(w.underPageBackgroundColor)], nil)
  }
}
final class Page: UIViewController {
  var web: WKWebView!
  override func viewDidLoad() {
    let c = WKWebViewConfiguration()
    c.setURLSchemeHandler(Files(), forURLScheme: "flow")
    c.userContentController.add(Log(), name: "log")
    c.userContentController.addScriptMessageHandler(Edge(), contentWorld: .page, name: "edge")
    let boot = """
    const log=(...a)=>webkit.messageHandlers.log.postMessage(a.map(x=>typeof x==='string'?x:JSON.stringify(x)).join(' '));window.log=log;
    addEventListener('error',e=>log('ERROR',e.message,e.filename+':'+e.lineno));addEventListener('unhandledrejection',e=>log('REJECT',String(e.reason)));
    for(const k of ['error','warn']){const o=console[k];console[k]=(...a)=>{log(k,...a.map(String));o(...a)}}
    """
    c.userContentController.addUserScript(WKUserScript(source: boot, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    if let f = Bundle.main.url(forResource: "test", withExtension: "js"), let s = try? String(contentsOf: f, encoding: .utf8), CommandLine.arguments.contains("test") {
      c.userContentController.addUserScript(WKUserScript(source: s, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    }
    web = WKWebView(frame: view.bounds, configuration: c)
    web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    web.scrollView.contentInsetAdjustmentBehavior = .never
    web.allowsBackForwardNavigationGestures = true
    web.isInspectable = true
    view.addSubview(web)
    // An installed web app starts below the status bar, which is when WebKit samples a color for it.
    if #available(iOS 26.0, *) { web.obscuredContentInsets = UIEdgeInsets(top: 62, left: 0, bottom: 0, right: 0) }
    web.load(URLRequest(url: URL(string: "flow://flowreader.test/")!))
  }
}
final class App: UIResponder, UIApplicationDelegate {
  var window: UIWindow?
  func application(_ a: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    window = UIWindow(frame: UIScreen.main.bounds); window!.rootViewController = Page(); window!.makeKeyAndVisible(); return true
  }
}
UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(App.self))
