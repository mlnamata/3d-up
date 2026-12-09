import UIKit
import Capacitor

/// Hlavní obrazovka aplikace – Capacitor bridge s registrací vlastních nativních pluginů Techta.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(TechtaPrintPlugin())
        bridge?.registerPluginInstance(TechtaMeasurePlugin())
    }

    override var preferredStatusBarStyle: UIStatusBarStyle {
        .lightContent // černá horní lišta Techta
    }
}
