import Cocoa
import UniformTypeIdentifiers
import WebKit

final class FlipbookSchemeHandler: NSObject, WKURLSchemeHandler {
    private let webRoot: URL
    private var localFiles: [String: Data] = [:]
    private let lock = NSLock()

    init(webRoot: URL) {
        self.webRoot = webRoot
        super.init()
    }

    func registerLocalPdf(data: Data, fileName: String) -> String {
        let token = UUID().uuidString
        lock.lock()
        localFiles[token] = data
        lock.unlock()
        let encodedName = fileName.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? "document.pdf"
        return "flipbook://app/__local__/\(token)/\(encodedName)"
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }

        let path = url.path
        if path.hasPrefix("/__local__/") {
            let parts = path.split(separator: "/", omittingEmptySubsequences: true)
            if parts.count >= 2 {
                let token = String(parts[1])
                lock.lock()
                let data = localFiles[token]
                lock.unlock()
                if let data {
                    respond(task: urlSchemeTask, url: url, data: data, mimeType: "application/pdf")
                    return
                }
            }
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }

        let cleanRel = path == "/" || path.isEmpty ? "index.html" : String(path.dropFirst())
        let targetFile = webRoot.appendingPathComponent(cleanRel).standardizedFileURL
        guard targetFile.path.hasPrefix(webRoot.standardizedFileURL.path),
              let data = try? Data(contentsOf: targetFile) else {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }

        respond(task: urlSchemeTask, url: url, data: data, mimeType: mimeType(for: targetFile.pathExtension))
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}

    private func respond(task: WKURLSchemeTask, url: URL, data: Data, mimeType: String) {
        let headers: [String: String] = [
            "Content-Type": mimeType,
            "Content-Length": "\(data.count)",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-cache"
        ]
        guard let response = HTTPURLResponse(
            url: url,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        ) else {
            task.didFailWithError(URLError(.unknown))
            return
        }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    private func mimeType(for ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "pdf": return "application/pdf"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "svg": return "image/svg+xml"
        case "json": return "application/json; charset=utf-8"
        case "wasm": return "application/wasm"
        default: return "application/octet-stream"
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var schemeHandler: FlipbookSchemeHandler!
    private var pageReady = false
    private var pendingPdfURL: URL?

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard let webRoot = Bundle.main.resourceURL?.appendingPathComponent("web") else {
            fatalError("Embedded web bundle not found in Resources/web")
        }

        schemeHandler = FlipbookSchemeHandler(webRoot: webRoot)

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(schemeHandler, forURLScheme: "flipbook")
        config.userContentController.add(self, name: "macApp")
        config.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1380, height: 900),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.minSize = NSSize(width: 860, height: 600)
        window.center()
        window.title = "PDF Flip Book"
        window.tabbingMode = .disallowed

        webView = WKWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        window.contentView = webView

        buildMainMenu()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        if let startURL = URL(string: "flipbook://app/index.html") {
            webView.load(URLRequest(url: startURL))
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }

    func application(_ sender: NSApplication, open urls: [URL]) {
        guard let pdfURL = urls.first else { return }
        openLocalPdf(url: pdfURL)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        pageReady = true
        if let pending = pendingPdfURL {
            pendingPdfURL = nil
            openLocalPdf(url: pending)
        }
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        if let url = navigationAction.request.url, url.scheme != "flipbook" {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    func webView(
        _ webView: WKWebView,
        runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping ([URL]?) -> Void
    ) {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.pdf]
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.beginSheetModal(for: window) { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }
        if action == "openFile" {
            openFileDialog(nil)
        }
    }

    private func openLocalPdf(url: URL) {
        if !pageReady {
            pendingPdfURL = url
            return
        }
        let accessed = url.startAccessingSecurityScopedResource()
        defer {
            if accessed { url.stopAccessingSecurityScopedResource() }
        }
        guard let data = try? Data(contentsOf: url) else { return }
        let fileName = url.lastPathComponent
        let virtualUrl = schemeHandler.registerLocalPdf(data: data, fileName: fileName)
        window.title = "\(fileName) — PDF Flip Book"

        let escaped = virtualUrl
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "'", with: "\\'")
        webView.evaluateJavaScript("window.__openMacPdf && window.__openMacPdf('\(escaped)');", completionHandler: nil)
    }

    @objc private func openFileDialog(_ sender: Any?) {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.pdf]
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.beginSheetModal(for: window) { [weak self] response in
            if response == .OK, let url = panel.url {
                self?.openLocalPdf(url: url)
            }
        }
    }

    @objc private func openSampleBook(_ sender: Any?) {
        window.title = "PDF Flip Book"
        webView.evaluateJavaScript("window.__openMacPdf && window.__openMacPdf('./sample.pdf');", completionHandler: nil)
    }

    @objc private func toggleSidebar(_ sender: Any?) {
        webView.evaluateJavaScript("document.getElementById('toggle-config-btn')?.click();", completionHandler: nil)
    }

    @objc private func toggleDarkMode(_ sender: Any?) {
        webView.evaluateJavaScript("""
        (() => {
          const sel = document.getElementById('cfg-theme');
          if (!sel) return;
          sel.value = sel.value === 'dark' ? 'light' : 'dark';
          sel.dispatchEvent(new Event('change'));
        })();
        """, completionHandler: nil)
    }

    @objc private func toggleEditMode(_ sender: Any?) {
        webView.evaluateJavaScript("""
        (() => {
          const chk = document.getElementById('cfg-edit-mode');
          if (!chk) return;
          chk.checked = !chk.checked;
          chk.dispatchEvent(new Event('change'));
        })();
        """, completionHandler: nil)
    }

    @objc private func openSearch(_ sender: Any?) {
        webView.evaluateJavaScript("window.__macFlipbook?.toggleSearch(true);", completionHandler: nil)
    }

    @objc private func goFrontCover(_ sender: Any?) {
        webView.evaluateJavaScript("window.__macFlipbook?.goToCover('front');", completionHandler: nil)
    }

    @objc private func goBackCover(_ sender: Any?) {
        webView.evaluateJavaScript("window.__macFlipbook?.goToCover('back');", completionHandler: nil)
    }

    @objc private func nextPage(_ sender: Any?) {
        webView.evaluateJavaScript("window.__macFlipbook?.nextPage();", completionHandler: nil)
    }

    @objc private func prevPage(_ sender: Any?) {
        webView.evaluateJavaScript("window.__macFlipbook?.prevPage();", completionHandler: nil)
    }

    @objc private func zoomIn(_ sender: Any?) {
        webView.evaluateJavaScript("window.__macFlipbook?.zoomIn();", completionHandler: nil)
    }

    @objc private func zoomOut(_ sender: Any?) {
        webView.evaluateJavaScript("window.__macFlipbook?.zoomOut();", completionHandler: nil)
    }

    @objc private func resetZoom(_ sender: Any?) {
        webView.evaluateJavaScript("window.__macFlipbook?.setZoom(1);", completionHandler: nil)
    }

    @objc private func zoom150(_ sender: Any?) {
        webView.evaluateJavaScript("window.__macFlipbook?.setZoom(1.5);", completionHandler: nil)
    }

    @objc private func zoom250(_ sender: Any?) {
        webView.evaluateJavaScript("window.__macFlipbook?.setZoom(2.5);", completionHandler: nil)
    }

    @objc private func openWebsite(_ sender: Any?) {
        if let url = URL(string: "https://ahmedfayyaz.vercel.app") {
            NSWorkspace.shared.open(url)
        }
    }

    @objc private func openGitHub(_ sender: Any?) {
        if let url = URL(string: "https://github.com/Ahmedz182/PDF-Flip-Book") {
            NSWorkspace.shared.open(url)
        }
    }

    private func buildMainMenu() {
        let mainMenu = NSMenu()
        NSApp.mainMenu = mainMenu

        // App Menu
        let appItem = NSMenuItem()
        mainMenu.addItem(appItem)
        let appMenu = NSMenu()
        appItem.submenu = appMenu
        appMenu.addItem(withTitle: "About PDF Flip Book", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Hide PDF Flip Book", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: "Quit PDF Flip Book", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

        // File Menu
        let fileItem = NSMenuItem()
        mainMenu.addItem(fileItem)
        let fileMenu = NSMenu(title: "File")
        fileItem.submenu = fileMenu
        fileMenu.addItem(withTitle: "Open PDF…", action: #selector(openFileDialog(_:)), keyEquivalent: "o")
        fileMenu.addItem(withTitle: "Open Sample Book", action: #selector(openSampleBook(_:)), keyEquivalent: "")
        fileMenu.addItem(withTitle: "Find in PDF…", action: #selector(openSearch(_:)), keyEquivalent: "f")
        fileMenu.addItem(.separator())
        fileMenu.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")

        // View Menu
        let viewItem = NSMenuItem()
        mainMenu.addItem(viewItem)
        let viewMenu = NSMenu(title: "View")
        viewItem.submenu = viewMenu
        viewMenu.addItem(withTitle: "Toggle Dark Mode", action: #selector(toggleDarkMode(_:)), keyEquivalent: "d")
        viewMenu.addItem(withTitle: "Toggle Edit & Annotate", action: #selector(toggleEditMode(_:)), keyEquivalent: "e")
        viewMenu.addItem(withTitle: "Toggle Settings Sidebar", action: #selector(toggleSidebar(_:)), keyEquivalent: ",")
        viewMenu.addItem(.separator())
        viewMenu.addItem(withTitle: "Zoom In", action: #selector(zoomIn(_:)), keyEquivalent: "=")
        viewMenu.addItem(withTitle: "Zoom Out", action: #selector(zoomOut(_:)), keyEquivalent: "-")
        viewMenu.addItem(withTitle: "Actual Size (100%)", action: #selector(resetZoom(_:)), keyEquivalent: "0")
        viewMenu.addItem(withTitle: "Comfortable Zoom (150%)", action: #selector(zoom150(_:)), keyEquivalent: "1")
        viewMenu.addItem(withTitle: "High Zoom (250%)", action: #selector(zoom250(_:)), keyEquivalent: "2")

        // Go Menu
        let goItem = NSMenuItem()
        mainMenu.addItem(goItem)
        let goMenu = NSMenu(title: "Go")
        goItem.submenu = goMenu
        goMenu.addItem(withTitle: "Next Page", action: #selector(nextPage(_:)), keyEquivalent: "]")
        goMenu.addItem(withTitle: "Previous Page", action: #selector(prevPage(_:)), keyEquivalent: "[")
        goMenu.addItem(.separator())
        goMenu.addItem(withTitle: "Front Cover", action: #selector(goFrontCover(_:)), keyEquivalent: "")
        goMenu.addItem(withTitle: "End Cover", action: #selector(goBackCover(_:)), keyEquivalent: "")

        // Help Menu
        let helpItem = NSMenuItem()
        mainMenu.addItem(helpItem)
        let helpMenu = NSMenu(title: "Help")
        helpItem.submenu = helpMenu
        helpMenu.addItem(withTitle: "Author Website (ahmedfayyaz.vercel.app)", action: #selector(openWebsite(_:)), keyEquivalent: "")
        helpMenu.addItem(withTitle: "GitHub Repository", action: #selector(openGitHub(_:)), keyEquivalent: "")
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
