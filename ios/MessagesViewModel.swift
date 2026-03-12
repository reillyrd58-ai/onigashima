import Foundation
import Combine
import CoreData

class MessagesViewModel: NSObject, ObservableObject {
  @Published var messages: [Message] = []
  @Published var connectionStatus: ConnectionStatus = .disconnected
  @Published var isLoading: Bool = false
  @Published var errorMessage: String?
  @Published var unreadCount: Int = 0
  @Published var isConnected: Bool = false
  
  private var webSocketClient: WebSocketClient?
  private var currentDeviceId: String = ""
  private var syncTimer: Timer?
  private var coreDataStack: CoreDataStack?
  
  private let syncInterval: TimeInterval = 30
  
  override init() {
    super.init()
    self.currentDeviceId = UserDefaults.standard.string(forKey: "currentDeviceId") ?? UUID().uuidString
    UserDefaults.standard.set(currentDeviceId, forKey: "currentDeviceId")
    self.coreDataStack = CoreDataStack()
    loadLocalMessages()
  }
  
  func connect() {
    guard connectionStatus != .connected && connectionStatus != .connecting else { return }
    
    DispatchQueue.main.async {
      self.connectionStatus = .connecting
    }
    
    let url = URL(string: "ws://localhost:8080/ws")!
    webSocketClient = WebSocketClient(url: url, deviceId: currentDeviceId)
    
    webSocketClient?.onConnected = { [weak self] in
      DispatchQueue.main.async {
        self?.connectionStatus = .connected
        self?.isConnected = true
        self?.errorMessage = nil
        self?.startSync()
      }
    }
    
    webSocketClient?.onDisconnected = { [weak self] in
      DispatchQueue.main.async {
        self?.connectionStatus = .disconnected
        self?.isConnected = false
        self?.stopSync()
      }
    }
    
    webSocketClient?.onMessageReceived = { [weak self] data in
      DispatchQueue.main.async {
        self?.handleIncomingMessage(data)
      }
    }
    
    webSocketClient?.onError = { [weak self] error in
      DispatchQueue.main.async {
        self?.connectionStatus = .error(error)
        self?.isConnected = false
        self?.errorMessage = error
      }
    }
    
    webSocketClient?.connect()
  }
  
  func disconnect() {
    stopSync()
    webSocketClient?.disconnect()
    DispatchQueue.main.async {
      self.connectionStatus = .disconnected
      self.isConnected = false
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
    
    let message = Message(
      id: UUID(),
      content: content,
      sender: currentDeviceId,
      receiver: "", // Set by UI
      timestamp: Date(),
      status: .pending
    )
    
    DispatchQueue.main.async {
      self.messages.insert(message, at: 0)
    }
    
    saveToCore Data(message)
    
    if isConnected {
      webSocketClient?.send(message: message)
    }
  }
  
  func delete(_ messageId: UUID) {
    DispatchQueue.main.async {
      self.messages.removeAll { $0.id == messageId }
    }
    deleteFromCoreData(messageId)
  }
  
  func fetchHistory() async {
    DispatchQueue.main.async {
      self.isLoading = true
    }
    
    defer {
      DispatchQueue.main.async {
        self.isLoading = false
      }
    }
    
    // Simulate network fetch
    try? await Task.sleep(nanoseconds: 500_000_000)
    
    // In production, fetch from API
    loadLocalMessages()
  }
  
  private func startSync() {
    stopSync()
    
    syncTimer = Timer.scheduledTimer(withTimeInterval: syncInterval, repeats: true) { [weak self] _ in
      self?.syncWithServer()
    }
  }
  
  private func stopSync() {
    syncTimer?.invalidate()
    syncTimer = nil
  }
  
  private func syncWithServer() {
    // Sync pending messages
    let pendingMessages = messages.filter { $0.status == .pending }
    pendingMessages.forEach { message in
      webSocketClient?.send(message: message)
    }
    
    updateUnreadCount()
  }
  
  private func handleIncomingMessage(_ data: Data) {
    do {
      if let dict = try JSONSerialization.jsonObject(with: data) as? [String: Any] {
        let type = dict["type"] as? String
        
        switch type {
        case "message:received":
          let decoder = JSONDecoder()
          decoder.dateDecodingStrategy = .iso8601
          if let message = try? decoder.decode(Message.self, from: data) {
            DispatchQueue.main.async {
              self.messages.insert(message, at: 0)
            }
            saveToCore Data(message)
            
            // Local notification
            sendLocalNotification(message)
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
          
        default:
          break
        }
      }
    } catch {
      print("Error decoding message:", error)
    }
  }
  
  private func loadLocalMessages() {
    guard let coreDataStack = coreDataStack else { return }
    let messages = coreDataStack.fetchMessages()
    DispatchQueue.main.async {
      self.messages = messages.sorted { $0.timestamp > $1.timestamp }
    }
    updateUnreadCount()
  }
  
  private func saveToCore Data(_ message: Message) {
    coreDataStack?.saveMessage(message)
  }
  
  private func deleteFromCoreData(_ messageId: UUID) {
    coreDataStack?.deleteMessage(messageId)
  }
  
  private func updateUnreadCount() {
    let unread = messages.filter { !$0.isFromCurrentUser && $0.status != .read }.count
    DispatchQueue.main.async {
      self.unreadCount = unread
    }
  }
  
  private func sendLocalNotification(_ message: Message) {
    let content = UNMutableNotificationContent()
    content.title = "New Message"
    content.body = message.content
    content.sound = .default
    content.badge = NSNumber(value: unreadCount + 1)
    
    let request = UNNotificationRequest(identifier: message.id.uuidString, content: content, trigger: UNTimeIntervalNotificationTrigger(timeInterval: 1, repeats: false))
    
    UNUserNotificationCenter.current().add(request) { error in
      if let error = error {
        print("Error scheduling notification:", error)
      }
    }
  }
}

// MARK: - Core Data Stack

class CoreDataStack {
  static let shared = CoreDataStack()
  
  lazy var persistentContainer: NSPersistentContainer = {
    let container = NSPersistentContainer(name: "Onigashima")
    container.loadPersistentStores { _, error in
      if let error = error as NSError? {
        fatalError("Core Data error: \(error), \(error.userInfo)")
      }
    }
    return container
  }()
  
  var context: NSManagedObjectContext {
    persistentContainer.viewContext
  }
  
  func saveMessage(_ message: Message) {
    let entity = NSEntityDescription.entity(forEntityName: "MessageEntity", in: context)!
    let messageEntity = NSManagedObject(entity: entity, insertedInto: context)
    
    messageEntity.setValue(message.id.uuidString, forKey: "id")
    messageEntity.setValue(message.content, forKey: "content")
    messageEntity.setValue(message.sender, forKey: "sender")
    messageEntity.setValue(message.receiver, forKey: "receiver")
    messageEntity.setValue(message.timestamp, forKey: "timestamp")
    messageEntity.setValue(message.status.rawValue, forKey: "status")
    messageEntity.setValue(false, forKey: "isSynced")
    
    save()
  }
  
  func fetchMessages() -> [Message] {
    let request = NSFetchRequest<NSFetchRequestResult>(entityName: "MessageEntity")
    request.returnsAsObjects = true
    
    do {
      let results = try context.fetch(request) as? [[String: Any]] ?? []
      return results.compactMap { dict in
        guard let idStr = dict["id"] as? String,
              let id = UUID(uuidString: idStr),
              let content = dict["content"] as? String,
              let sender = dict["sender"] as? String,
              let receiver = dict["receiver"] as? String,
              let timestamp = dict["timestamp"] as? Date,
              let statusStr = dict["status"] as? String,
              let status = MessageStatus(rawValue: statusStr) else {
          return nil
        }
        
        return Message(id: id, content: content, sender: sender, receiver: receiver, timestamp: timestamp, status: status)
      }
    } catch {
      print("Error fetching messages:", error)
      return []
    }
  }
  
  func deleteMessage(_ messageId: UUID) {
    let request = NSFetchRequest<NSFetchRequestResult>(entityName: "MessageEntity")
    request.predicate = NSPredicate(format: "id == %@", messageId.uuidString)
    
    do {
      let results = try context.fetch(request)
      for result in results {
        context.delete(result as! NSManagedObject)
      }
      save()
    } catch {
      print("Error deleting message:", error)
    }
  }
  
  private func save() {
    do {
      try context.save()
    } catch {
      print("Core Data save error:", error)
    }
  }
}
