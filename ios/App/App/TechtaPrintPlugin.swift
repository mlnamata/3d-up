import UIKit
import WebKit
import Capacitor

/// Tisk / uložení do PDF z aplikace.
/// WKWebView na iOS nepodporuje window.print(), proto náhled exportu volá tento plugin:
/// otevře systémový tiskový dialog nad obsahem WebView (respektuje CSS @media print).
/// Z dialogu jde tisknout na AirPrint, nebo přes Sdílet uložit PDF do Souborů / poslat mailem.
@objc(TechtaPrintPlugin)
public class TechtaPrintPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TechtaPrintPlugin"
    public let jsName = "TechtaPrint"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "printPage", returnType: CAPPluginReturnPromise)
    ]

    @objc func printPage(_ call: CAPPluginCall) {
        let jobName = call.getString("jobName") ?? "Techta Plan"
        DispatchQueue.main.async {
            guard let webView = self.bridge?.webView else {
                call.reject("Obsah k tisku není k dispozici")
                return
            }
            let info = UIPrintInfo(dictionary: nil)
            info.outputType = .general
            info.jobName = jobName

            let controller = UIPrintInteractionController.shared
            controller.printInfo = info
            controller.printFormatter = webView.viewPrintFormatter()

            let completion: UIPrintInteractionController.CompletionHandler = { _, completed, error in
                if let error = error {
                    call.reject(error.localizedDescription)
                } else {
                    call.resolve(["completed": completed])
                }
            }
            if UIDevice.current.userInterfaceIdiom == .pad, let view = self.bridge?.viewController?.view {
                let anchor = CGRect(x: view.bounds.maxX - 120, y: view.safeAreaInsets.top + 24, width: 1, height: 1)
                controller.present(from: anchor, in: view, animated: true, completionHandler: completion)
            } else {
                controller.present(animated: true, completionHandler: completion)
            }
        }
    }
}
