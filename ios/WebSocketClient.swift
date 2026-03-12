import Foundation
import Network

class WebSocketClient: NSObject, URLSessionWebSocketDelegate {
  private let url: URL
  private let deviceId: String
  private var webSocket: URLSessionWebSocket?
  private let queue = DispatchQueue(label: "com.onigashima.ios.websocket", qos: .userInitiated)
  
  private var reconnectAttempt: Int = 0
  private let maxReconnectAttempts: Int = 10
  private var reconnectDelay: TimeInterval = 1
  private var isConnecting: Bool = false
  private var networkMonitor: NWPathMonitor?
  private var batteryLevel: Float = 1.0
  
  var onConnected: (() -> Void)?
  var onDisconnected: (() -> Void)?
  var onMessageReceived: ((Data) -> Void)?
  var onError: ((String) -> Void)?
  
  init(url: URL, deviceId: String) {
    self.url = url
    self.deviceId = deviceId
    super.init()
    setupNetworkMonitoring()
    setupBatteryMonitoring()
  }
  
  func connect() {
    guard !isConnecting else { return }
    
    // Check network status
    if !isNetworkAvailable() {
      onError?("No network connection")
      return
    }
    
    // Battery optimization
    if batteryLevel < 0.2 {
      onError?("Battery critical - reduce background sync")
      return
    }
    
    isConnecting = true
    
    queue.async { [weak self] in
      guard let self = self else { return }
      
      let config = URLSessionConfiguration.default
      config.timeoutIntervalForRequest = 30
      config.timeoutIntervalForResource = 300
      config.waitsForConnectivity = true
      
      let session = URLSession(configuration: config, delegate: self, delegateQueue: OperationQueue())
      var request = URLRequest(url: self.url)
      request.setValue(self.deviceId, forHTTPHeaderField: "x-device-id")
      request.timeoutInterval = 30
      
      self.webSocket = session.webSocketTask(with: request)
      self.webSocket?.resume()
      
      DispatchQueue.main.async {
        self.onConnected?()
      }
      
      self.isConnecting = false
      self.startHeartbeat()
      self.receiveMessage()
    }
  }
  
  func disconnect() {
    queue.async { [weak self] in
      self?.webSocket?.cancel(with: .goingAway, reason: nil)
      self?.webSocket = nil
      
      DispatchQueue.main.async {
        self?.onDisconnected?()
      }
    }
  }
  
  func send(message: Message) {
    queue.async { [weak self] in
      guard let self = self, let webSocket = self.webSocket else {
        DispatchQueue.main.async {
          self?.onError?("WebSocket not connected")
        }
        return
      }
      
      do {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        let data = try encoder.encode(message)
        
        let wsMessage = URLSessionWebSocketTask.Message.data(data)
        webSocket.send(wsMessage) { [weak self] error in
          if let error = error {
            DispatchQueue.main.async {
              self?.onError?("Send failed: \(error.localizedDescription)")
            }
          }
        }
      } catch {
        DispatchQueue.main.async {
          self.onError?("Encode error: \(error.localizedDescription)")
        }
      }
    }
  }
  
  private func receiveMessage() {
    queue.async { [weak self] in
      guard let self = self, let webSocket = self.webSocket else { return }
      
      webSocket.receive { [weak self] result in
        guard let self = self else { return }
        
        switch result {
        case .success(let message):
          switch message {
          case .data(let data):
            DispatchQueue.main.async {
              self.onMessageReceived?(data)
            }
            self.receiveMessage()
            
          case .string(let string):
            if let data = string.data(using: .utf8) {
              DispatchQueue.main.async {
                self.onMessageReceived?(data)
              }
            }
            self.receiveMessage()
            
          @unknown default:
            self.receiveMessage()
          }
          
        case .failure(let error):
          DispatchQueue.main.async {
            self.onError?(error.localizedDescription)
          }
          self.handleDisconnection()
        }
      }
    }
  }
  
  private func startHeartbeat() {
    queue.asyncAfter(deadline: .now() + 30) { [weak self] in
      guard let self = self, self.webSocket != nil else { return }
      
      self.sendPing()
      self.startHeartbeat()
    }
  }
  
  private func sendPing() {
    guard let webSocket = webSocket else { return }
    
    let deadline = Date().addingTimeInterval(10)
    
    webSocket.sendPing { [weak self] error in
      if let error = error {
        DispatchQueue.main.async {
          self?.onError?("Ping failed: \(error.localizedDescription)")
        }
      }
    }
  }
  
  private func handleDisconnection() {
    queue.async { [weak self] in
      guard let self = self else { return }
      
      self.webSocket = nil
      
      if self.reconnectAttempt < self.maxReconnectAttempts {
        self.reconnectAttempt += 1
        let delay = min(self.reconnectDelay * pow(2, Double(self.reconnectAttempt - 1)), 60)
        
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
          self?.connect()
        }
      }
    }
  }
  
  // MARK: - Network Monitoring
  
  private func setupNetworkMonitoring() {
    networkMonitor = NWPathMonitor()
    networkMonitor?.pathUpdateHandler = { [weak self] path in
      DispatchQueue.main.async {
        if path.status == .satisfied {
          if self?.webSocket == nil {
            self?.connect()
          }
        } else {
          self?.disconnect()
        }
      }
    }
    
    let queue = DispatchQueue(label: "com.onigashima.network")
    networkMonitor?.start(queue: queue)
  }
  
  private func isNetworkAvailable() -> Bool {
    networkMonitor?.currentPath.status == .satisfied
  }
  
  // MARK: - Battery Monitoring
  
  private func setupBatteryMonitoring() {
    UIDevice.current.isBatteryMonitoringEnabled = true
    
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(batteryLevelDidChange),
      name: UIDevice.batteryLevelDidChangeNotification,
      object: nil
    )
    
    batteryLevel = UIDevice.current.batteryLevel
  }
  
  @objc private func batteryLevelDidChange() {
    batteryLevel = UIDevice.current.batteryLevel
  }
  
  // MARK: - URLSessionWebSocketDelegate
  
  func urlSession(
    _ session: URLSession,
    webSocketTask: URLSessionWebSocketTask,
    didOpenWithProtocol protocol: String?
  ) {
    reconnectAttempt = 0
  }
  
  func urlSession(
    _ session: URLSession,
    webSocketTask: URLSessionWebSocketTask,
    didCloseWith closeCode: URLSessionWebSocketTask.CloseCode,
    reason: Data?
  ) {
    queue.async { [weak self] in
      self?.handleDisconnection()
    }
  }
}
