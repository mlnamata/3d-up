import UIKit
import Capacitor

/// Hlavní obrazovka aplikace – Capacitor bridge s registrací vlastních nativních pluginů Techta.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(TechtaPrintPlugin())
    }

    override var preferredStatusBarStyle: UIStatusBarStyle {
        .lightContent // černá horní lišta Techta
    }
}
