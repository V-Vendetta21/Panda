// Push-to-talk on iPhone and iPad: Apple's Speech framework behind the same JavaScript API
// the Android build gets from @capacitor-community/speech-recognition ("SpeechRecognition":
// available, checkPermissions, requestPermissions, start, stop, partialResults events).
// That package ships no Swift package, so Capacitor 8's iOS project can't include it; this
// small plugin is registered by PandaViewController instead. Audio is only captured between
// start (a deliberate press of Talk) and stop, and the app stops it when it goes to the
// background.
import AVFoundation
import Capacitor
import Speech

@objc(PandaSpeechPlugin)
public class PandaSpeechPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PandaSpeechPlugin"
    public let jsName = "SpeechRecognition"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermissions", returnType: CAPPluginReturnPromise)
    ]

    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var tapInstalled = false

    @objc func available(_ call: CAPPluginCall) {
        let ok = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))?.isAvailable ?? false
        call.resolve(["available": ok])
    }

    private func permissionState() -> String {
        let speech = SFSpeechRecognizer.authorizationStatus()
        let mic = AVAudioSession.sharedInstance().recordPermission
        if speech == .denied || speech == .restricted || mic == .denied { return "denied" }
        if speech == .authorized && mic == .granted { return "granted" }
        return "prompt"
    }

    @objc override public func checkPermissions(_ call: CAPPluginCall) {
        call.resolve(["speechRecognition": permissionState()])
    }

    @objc override public func requestPermissions(_ call: CAPPluginCall) {
        SFSpeechRecognizer.requestAuthorization { _ in
            AVAudioSession.sharedInstance().requestRecordPermission { _ in
                DispatchQueue.main.async { call.resolve(["speechRecognition": self.permissionState()]) }
            }
        }
    }

    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.finish()
            let language = call.getString("language") ?? "en-US"
            guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: language)), recognizer.isAvailable else {
                call.reject("Speech recognition isn't available right now.")
                return
            }
            let input = self.engine.inputNode
            let format = input.outputFormat(forBus: 0)
            guard format.channelCount > 0, format.sampleRate > 0 else {
                call.reject("No microphone input is available.")
                return
            }
            do {
                let session = AVAudioSession.sharedInstance()
                try session.setCategory(.record, mode: .measurement, options: .duckOthers)
                try session.setActive(true, options: .notifyOthersOnDeactivation)
                let request = SFSpeechAudioBufferRecognitionRequest()
                request.shouldReportPartialResults = call.getBool("partialResults") ?? true
                self.request = request
                input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in request.append(buffer) }
                self.tapInstalled = true
                self.engine.prepare()
                try self.engine.start()
                self.task = recognizer.recognitionTask(with: request) { [weak self] result, error in
                    if let result = result {
                        self?.notifyListeners("partialResults", data: ["matches": [result.bestTranscription.formattedString]])
                    }
                    if error != nil || (result?.isFinal ?? false) {
                        DispatchQueue.main.async { self?.stopAudio() }
                    }
                }
                call.resolve()
            } catch {
                self.finish()
                call.reject("Couldn't start listening: \(error.localizedDescription)")
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.finish()
            call.resolve()
        }
    }

    private func stopAudio() {
        if engine.isRunning { engine.stop() }
        if tapInstalled {
            engine.inputNode.removeTap(onBus: 0)
            tapInstalled = false
        }
        request?.endAudio()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func finish() {
        stopAudio()
        task?.finish()
        task = nil
        request = nil
    }
}

/// Panda's web view controller: Capacitor's, plus Panda's own native plugins.
class PandaViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(PandaSpeechPlugin())
    }
}
