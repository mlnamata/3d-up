import UIKit
import ARKit
import SceneKit
import Capacitor

/// Měření vzdálenosti kamerou iPadu (ARKit) – „laser a metr v iPadu“, když přístroj Techta TM 3 není po ruce.
/// Na iPadu Pro s LiDARem je výsledek přesnější (hloubková mapa), jinak se měří proti rozpoznaným plochám.
/// JS: TechtaMeasure.isAvailable() → { available, lidar }; TechtaMeasure.measureDistance({ title }) → { distanceMm, lidar }.
@objc(TechtaMeasurePlugin)
public class TechtaMeasurePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TechtaMeasurePlugin"
    public let jsName = "TechtaMeasure"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "measureDistance", returnType: CAPPluginReturnPromise)
    ]

    @objc func isAvailable(_ call: CAPPluginCall) {
        call.resolve([
            "available": ARWorldTrackingConfiguration.isSupported,
            "lidar": ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh)
        ])
    }

    @objc func measureDistance(_ call: CAPPluginCall) {
        guard ARWorldTrackingConfiguration.isSupported else {
            call.reject("Tento iPad neumí měřit kamerou (ARKit).")
            return
        }
        let title = call.getString("title") ?? "Měření kamerou"
        DispatchQueue.main.async {
            let lidar = ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh)
            let vc = ARMeasureViewController()
            vc.headline = title
            vc.modalPresentationStyle = .fullScreen
            vc.onFinish = { meters in
                if let m = meters {
                    call.resolve(["distanceMm": m * 1000.0, "lidar": lidar])
                } else {
                    call.reject("Měření zrušeno", "CANCELLED")
                }
            }
            guard let presenter = self.bridge?.viewController else {
                call.reject("Nelze otevřít kameru")
                return
            }
            presenter.present(vc, animated: true)
        }
    }
}

/// Obrazovka měření: zaměřovací kříž uprostřed, „Bod“ položí začátek, druhý „Bod“ konec, „Použít“ vrátí délku.
final class ARMeasureViewController: UIViewController, ARSCNViewDelegate {
    var onFinish: ((Double?) -> Void)?
    var headline = "Měření kamerou"

    private let sceneView = ARSCNView()
    private let crosshair = UIView()
    private let readout = UILabel()
    private let hint = UILabel()
    private let pointButton = UIButton(type: .system)
    private let useButton = UIButton(type: .system)
    private let cancelButton = UIButton(type: .system)

    private var startPoint: SIMD3<Float>?
    private var endPoint: SIMD3<Float>?
    private var markers: [SCNNode] = []
    private var finished = false
    private var lastLiveUpdate: TimeInterval = 0

    private let techtaRed = UIColor(red: 204 / 255, green: 26 / 255, blue: 29 / 255, alpha: 1)
    private let formatter: NumberFormatter = {
        let f = NumberFormatter()
        f.locale = Locale(identifier: "cs_CZ")
        f.numberStyle = .decimal
        f.maximumFractionDigits = 0
        return f
    }()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        sceneView.translatesAutoresizingMaskIntoConstraints = false
        sceneView.delegate = self
        sceneView.automaticallyUpdatesLighting = true
        view.addSubview(sceneView)

        crosshair.translatesAutoresizingMaskIntoConstraints = false
        crosshair.isUserInteractionEnabled = false
        crosshair.layer.borderColor = UIColor.white.cgColor
        crosshair.layer.borderWidth = 2
        crosshair.layer.cornerRadius = 16
        let dot = UIView()
        dot.translatesAutoresizingMaskIntoConstraints = false
        dot.backgroundColor = techtaRed
        dot.layer.cornerRadius = 3
        crosshair.addSubview(dot)
        view.addSubview(crosshair)

        readout.translatesAutoresizingMaskIntoConstraints = false
        readout.font = UIFont.systemFont(ofSize: 44, weight: .black)
        readout.textColor = .white
        readout.textAlignment = .center
        readout.backgroundColor = UIColor(white: 0.04, alpha: 0.75)
        readout.layer.cornerRadius = 4
        readout.clipsToBounds = true
        readout.text = "—"

        hint.translatesAutoresizingMaskIntoConstraints = false
        hint.font = UIFont.systemFont(ofSize: 17, weight: .semibold)
        hint.textColor = .white
        hint.textAlignment = .center
        hint.numberOfLines = 2
        hint.text = "Pomalu pohni iPadem, ať najde povrch."

        view.addSubview(readout)
        view.addSubview(hint)

        style(pointButton, title: "Bod", filled: true)
        style(useButton, title: "Použít", filled: false)
        style(cancelButton, title: "Zrušit", filled: false)
        useButton.isEnabled = false
        useButton.alpha = 0.4
        pointButton.addTarget(self, action: #selector(addPoint), for: .touchUpInside)
        useButton.addTarget(self, action: #selector(useResult), for: .touchUpInside)
        cancelButton.addTarget(self, action: #selector(cancel), for: .touchUpInside)

        let bar = UIStackView(arrangedSubviews: [cancelButton, pointButton, useButton])
        bar.translatesAutoresizingMaskIntoConstraints = false
        bar.axis = .horizontal
        bar.spacing = 16
        bar.distribution = .fillEqually
        view.addSubview(bar)

        let guide = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            sceneView.topAnchor.constraint(equalTo: view.topAnchor),
            sceneView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            sceneView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            sceneView.trailingAnchor.constraint(equalTo: view.trailingAnchor),

            crosshair.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            crosshair.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            crosshair.widthAnchor.constraint(equalToConstant: 32),
            crosshair.heightAnchor.constraint(equalToConstant: 32),
            dot.centerXAnchor.constraint(equalTo: crosshair.centerXAnchor),
            dot.centerYAnchor.constraint(equalTo: crosshair.centerYAnchor),
            dot.widthAnchor.constraint(equalToConstant: 6),
            dot.heightAnchor.constraint(equalToConstant: 6),

            readout.topAnchor.constraint(equalTo: guide.topAnchor, constant: 16),
            readout.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            readout.widthAnchor.constraint(greaterThanOrEqualToConstant: 260),
            readout.heightAnchor.constraint(equalToConstant: 72),
            hint.topAnchor.constraint(equalTo: readout.bottomAnchor, constant: 8),
            hint.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 24),
            hint.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -24),

            bar.bottomAnchor.constraint(equalTo: guide.bottomAnchor, constant: -24),
            bar.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            bar.widthAnchor.constraint(equalToConstant: 480),
            bar.heightAnchor.constraint(equalToConstant: 56)
        ])
    }

    private func style(_ b: UIButton, title: String, filled: Bool) {
        b.setTitle(title, for: .normal)
        b.titleLabel?.font = UIFont.systemFont(ofSize: 20, weight: .heavy)
        b.setTitleColor(.white, for: .normal)
        b.backgroundColor = filled ? techtaRed : UIColor(white: 0.04, alpha: 0.8)
        b.layer.cornerRadius = 2
        b.layer.borderWidth = filled ? 0 : 1
        b.layer.borderColor = UIColor(white: 0.27, alpha: 1).cgColor
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        let config = ARWorldTrackingConfiguration()
        config.planeDetection = [.horizontal, .vertical]
        if ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh) {
            config.sceneReconstruction = .mesh
        }
        sceneView.session.run(config)
        UIApplication.shared.isIdleTimerDisabled = true
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        sceneView.session.pause()
        UIApplication.shared.isIdleTimerDisabled = false
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    // MARK: - měření

    private func centerHit() -> SIMD3<Float>? {
        let center = CGPoint(x: sceneView.bounds.midX, y: sceneView.bounds.midY)
        guard let query = sceneView.raycastQuery(from: center, allowing: .estimatedPlane, alignment: .any),
              let result = sceneView.session.raycast(query).first else { return nil }
        let t = result.worldTransform.columns.3
        return SIMD3<Float>(t.x, t.y, t.z)
    }

    private func text(_ meters: Float) -> String {
        let mm = NSNumber(value: Double(meters) * 1000.0)
        return "\(formatter.string(from: mm) ?? "\(Int(meters * 1000))") mm"
    }

    // Volá se z vykreslovacího vlákna – práce s UI se přesune na hlavní vlákno.
    nonisolated func renderer(_ renderer: SCNSceneRenderer, updateAtTime time: TimeInterval) {
        DispatchQueue.main.async { [weak self] in self?.tick(time) }
    }

    private func tick(_ time: TimeInterval) {
        guard time - lastLiveUpdate > 0.1 else { return }
        lastLiveUpdate = time
        updateLive()
    }

    private func updateLive() {
        guard endPoint == nil else { return }
        let hit = centerHit()
        if let a = startPoint {
            if let p = hit {
                readout.text = text(simd_distance(a, p))
                hint.text = "Zamiř na konec a klepni na Bod."
            } else {
                hint.text = "Konec nevidím – zamiř na stěnu nebo podlahu."
            }
        } else {
            readout.text = "—"
            hint.text = hit == nil ? "Pomalu pohni iPadem, ať najde povrch." : "Zamiř kříž na začátek a klepni na Bod."
        }
    }

    private func marker(at p: SIMD3<Float>) -> SCNNode {
        let sphere = SCNSphere(radius: 0.006)
        sphere.firstMaterial?.diffuse.contents = techtaRed
        sphere.firstMaterial?.lightingModel = .constant
        let node = SCNNode(geometry: sphere)
        node.position = SCNVector3(p.x, p.y, p.z)
        return node
    }

    private func segment(_ a: SIMD3<Float>, _ b: SIMD3<Float>) -> SCNNode {
        let source = SCNGeometrySource(vertices: [SCNVector3(a.x, a.y, a.z), SCNVector3(b.x, b.y, b.z)])
        let element = SCNGeometryElement(indices: [Int32(0), Int32(1)], primitiveType: .line)
        let geometry = SCNGeometry(sources: [source], elements: [element])
        geometry.firstMaterial?.diffuse.contents = UIColor.white
        geometry.firstMaterial?.lightingModel = .constant
        return SCNNode(geometry: geometry)
    }

    private func clearMarkers() {
        markers.forEach { $0.removeFromParentNode() }
        markers.removeAll()
    }

    @objc private func addPoint() {
        guard let p = centerHit() else {
            hint.text = "Povrch nenalezen – pohni pomalu iPadem a zkus znovu."
            return
        }
        if startPoint == nil || endPoint != nil {
            clearMarkers()
            startPoint = p
            endPoint = nil
            useButton.isEnabled = false
            useButton.alpha = 0.4
            let m = marker(at: p)
            sceneView.scene.rootNode.addChildNode(m)
            markers.append(m)
            hint.text = "Zamiř na konec a klepni na Bod."
        } else if let a = startPoint {
            endPoint = p
            let m = marker(at: p)
            let line = segment(a, p)
            sceneView.scene.rootNode.addChildNode(m)
            sceneView.scene.rootNode.addChildNode(line)
            markers.append(contentsOf: [m, line])
            readout.text = text(simd_distance(a, p))
            hint.text = "Použít zapíše délku do výkresu. Bod začne nové měření."
            useButton.isEnabled = true
            useButton.alpha = 1
        }
    }

    @objc private func useResult() {
        guard let a = startPoint, let b = endPoint else { return }
        finish(Double(simd_distance(a, b)))
    }

    @objc private func cancel() {
        finish(nil)
    }

    private func finish(_ meters: Double?) {
        guard !finished else { return }
        finished = true
        let callback = onFinish
        dismiss(animated: true) { callback?(meters) }
    }
}
