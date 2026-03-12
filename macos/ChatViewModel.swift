import Foundation
import Combine

enum ConnectionStatus {
  case connecting
  case connected
  case disconnected
  case error(String)
  
  var description: String {
    switch self {
    case .connecting: return "Connecting..."
    case .connected: return "Connected"
    case .disconnected: return "Disconnected"
    case .error(let msg): return "Error: \(msg)"
    }
  }
}

enum MessageStatus: String, Codable {
  case pending
  case sent
  case delivered
  case read
}

struct Message: Identifiable, Codable {
  let id: UUID
  let content: String
  let sender: String
  let receiver: String
  let timestamp: Date
  let status: MessageStatus
  
  var isFromCurrentUser: Bool {
    sender == UserDefaults.standard.string(forKey: "currentDeviceId") ?? ""
  }
  
  enum CodingKeys: String, CodingKey {
    case id
    case content
    case sender = "sender_id"
    case receiver = "receiver_id"
    case timestamp = "created_at"
    case status
  }
}

class ChatViewModel: NSObject, ObservableObject {
  @Published var messages: [Message] = []
  @Published var connectionStatus: ConnectionStatus = .disconnected
  @Published var typingUsers: [String] = []
  @Published var unreadCount: Int = 0
  @Published var errorMessage: String?
  
  private var webSocketManager: WebSocketManager?
  private var currentDeviceId: String = ""
  private var reconnectAttempt: Int = 0
  private var maxReconnectAttempts: Int = 10
  private var reconnectDelay: TimeInterval = 1
  
  override init() {
    super.init()
    self.currentDeviceId = UserDefaults.standard.string(forKey: "currentDeviceId") ?? UUID().uuidString
    UserDefaults.standard.set(currentDeviceId, forKey: "currentDeviceId")
  }
  
  func connect() {
    guard connectionStatus != .connected && connectionStatus != .connecting else { return }
    
    DispatchQueue.main.async {
      self.connectionStatus = .connecting
    }
    
    let url = URL(string: "ws://localhost:8080/ws")!
    webSocketManager = WebSocketManager(url: url, deviceId: currentDeviceId)
    
    webSocketManager?.onConnected = { [weak self] in
      DispatchQueue.main.async {
        self?.connectionStatus = .connected
        self?.reconnectAttempt = 0
        self?.reconnectDelay = 1
        self?.errorMessage = nil
      }
    }
    
    webSocketManager?.onDisconnected = { [weak self] in
      DispatchQueue.main.async {
        self?.connectionStatus = .disconnected
        self?.attemptReconnect()
      }
    }
    
    webSocketManager?.onMessageReceived = { [weak self] message in
      DispatchQueue.main.async {
        self?.handleIncomingMessage(message)
      }
    }
    
    webSocketManager?.onError = { [weak self] error in
      DispatchQueue.main.async {
        self?.connectionStatus = .error(error)
        self?.errorMessage = "Connection error: \(error)"
      }
    }
    
    webSocketManager?.connect()
  }
  
  func disconnect() {
    webSocketManager?.disconnect()
    DispatchQueue.main.async {
      self.connectionStatus = .disconnected
    }
  }
  
  func reconnect() {
    disconnect()
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
      self.connect()
    }
  }
  
  func send(content: String) {
    guard !content.trimmingCharacters(in: .whitespaces).isEmpty else { return }
    guard connectionStatus == .connected else {
      errorMessage = "Not connected. Please reconnect."
      return
    }
    
    let message = Message(
      id: UUID(),
      content: content,
      sender: currentDeviceId,
      receiver: "", // Set by UI
      timestamp: Date(),
      status: .pending
    )
    
    DispatchQueue.main.async {
      self.messages.append(message)
    }
    
    webSocketManager?.send(message: message)
  }
  
  private func handleIncomingMessage(_ data: Data) {
    do {
      if let dict = try JSONSerialization.jsonObject(with: data) as? [String: Any] {
        let type = dict["type"] as? String
        
        switch type {
        case "message:received":
          if let message = try? JSONDecoder().decode(Message.self, from: data) {
            DispatchQueue.main.async {
              self.messages.append(message)
            }
          }
          
        case "message:status":
          if let messageId = dict["messageId"] as? String,
             let status = dict["status"] as? String,
             let msgStatus = MessageStatus(rawValue: status) {
            DispatchQueue.main.async {
              if let index = self.messages.firstIndex(where: { $0.id.uuidString == messageId }) {
                self.messages[index] = Message(
                  id: self.messages[index].id,
                  content: self.messages[index].content,
                  sender: self.messages[index].sender,
                  receiver: self.messages[index].receiver,
                  timestamp: self.messages[index].timestamp,
                  status: msgStatus
                )
              }
            }
          }
          
        case "typing":
          if let user = dict["user"] as? String {
            DispatchQueue.main.async {
              if !self.typingUsers.contains(user) {
                self.typingUsers.append(user)
              }
              DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
                self.typingUsers.removeAll { $0 == user }
              }
            }
          }
          
        default:
          break
        }
      }
    } catch {
      print("Error decoding message:", error)
    }
  }
  
  private func attemptReconnect() {
    guard reconnectAttempt < maxReconnectAttempts else {
      errorMessage = "Max reconnection attempts reached"
      return
    }
    
    reconnectAttempt += 1
    let delay = min(reconnectDelay * pow(2, Double(reconnectAttempt - 1)), 60)
    
    DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
      self.connect()
    }
  }
}
