import Foundation
import CoreData

// Core Data model extension for Message entity
extension NSManagedObject {
  // Message entity attributes
  @NSManaged var id: String
  @NSManaged var content: String
  @NSManaged var sender: String
  @NSManaged var receiver: String
  @NSManaged var timestamp: Date
  @NSManaged var status: String // pending, sent, delivered, read
  @NSManaged var isRead: Bool
  @NSManaged var isSynced: Bool // true = synced to server, false = pending
  @NSManaged var deletedAt: Date?
}

class MessageEntity: NSManagedObject {
  @NSManaged var id: String
  @NSManaged var content: String
  @NSManaged var sender: String
  @NSManaged var receiver: String
  @NSManaged var timestamp: Date
  @NSManaged var status: String
  @NSManaged var isRead: Bool
  @NSManaged var isSynced: Bool
  @NSManaged var deletedAt: Date?
  
  static func fetchRequest() -> NSFetchRequest<MessageEntity> {
    return NSFetchRequest<MessageEntity>(entityName: "MessageEntity")
  }
}

// Core Data helper functions
extension CoreDataStack {
  
  // MARK: - Fetch Requests
  
  func fetchAllMessages() -> [MessageEntity] {
    let request = MessageEntity.fetchRequest()
    request.predicate = NSPredicate(format: "deletedAt == nil")
    request.sortDescriptors = [NSSortDescriptor(keyPath: \MessageEntity.timestamp, ascending: false)]
    
    do {
      return try context.fetch(request)
    } catch {
      print("Error fetching messages:", error)
      return []
    }
  }
  
  func fetchUnsentMessages() -> [MessageEntity] {
    let request = MessageEntity.fetchRequest()
    request.predicate = NSPredicate(format: "isSynced == false AND deletedAt == nil")
    request.sortDescriptors = [NSSortDescriptor(keyPath: \MessageEntity.timestamp, ascending: true)]
    
    do {
      return try context.fetch(request)
    } catch {
      print("Error fetching unsent messages:", error)
      return []
    }
  }
  
  func fetchUnreadMessages() -> [MessageEntity] {
    let request = MessageEntity.fetchRequest()
    request.predicate = NSPredicate(format: "isRead == false AND deletedAt == nil")
    request.sortDescriptors = [NSSortDescriptor(keyPath: \MessageEntity.timestamp, ascending: false)]
    
    do {
      return try context.fetch(request)
    } catch {
      print("Error fetching unread messages:", error)
      return []
    }
  }
  
  func fetchMessages(for deviceId: String) -> [MessageEntity] {
    let request = MessageEntity.fetchRequest()
    request.predicate = NSPredicate(format: "receiver == %@ AND deletedAt == nil", deviceId)
    request.sortDescriptors = [NSSortDescriptor(keyPath: \MessageEntity.timestamp, ascending: false)]
    
    do {
      return try context.fetch(request)
    } catch {
      print("Error fetching messages for device:", error)
      return []
    }
  }
  
  func fetchConversation(between deviceId1: String, and deviceId2: String) -> [MessageEntity] {
    let request = MessageEntity.fetchRequest()
    request.predicate = NSPredicate(
      format: "((sender == %@ AND receiver == %@) OR (sender == %@ AND receiver == %@)) AND deletedAt == nil",
      deviceId1, deviceId2, deviceId2, deviceId1
    )
    request.sortDescriptors = [NSSortDescriptor(keyPath: \MessageEntity.timestamp, ascending: false)]
    
    do {
      return try context.fetch(request)
    } catch {
      print("Error fetching conversation:", error)
      return []
    }
  }
  
  // MARK: - Update Operations
  
  func markMessageAsRead(_ messageId: String) {
    let request = MessageEntity.fetchRequest()
    request.predicate = NSPredicate(format: "id == %@", messageId)
    
    do {
      let messages = try context.fetch(request)
      for message in messages {
        message.isRead = true
      }
      save()
    } catch {
      print("Error marking message as read:", error)
    }
  }
  
  func markAllMessagesAsRead(for deviceId: String) {
    let request = MessageEntity.fetchRequest()
    request.predicate = NSPredicate(format: "receiver == %@ AND isRead == false", deviceId)
    
    do {
      let messages = try context.fetch(request)
      for message in messages {
        message.isRead = true
      }
      save()
    } catch {
      print("Error marking all messages as read:", error)
    }
  }
  
  func updateMessageStatus(_ messageId: String, status: String) {
    let request = MessageEntity.fetchRequest()
    request.predicate = NSPredicate(format: "id == %@", messageId)
    
    do {
      let messages = try context.fetch(request)
      for message in messages {
        message.status = status
        if status == "read" {
          message.isRead = true
        }
      }
      save()
    } catch {
      print("Error updating message status:", error)
    }
  }
  
  func markAsSynced(_ messageId: String) {
    let request = MessageEntity.fetchRequest()
    request.predicate = NSPredicate(format: "id == %@", messageId)
    
    do {
      let messages = try context.fetch(request)
      for message in messages {
        message.isSynced = true
      }
      save()
    } catch {
      print("Error marking as synced:", error)
    }
  }
  
  // MARK: - Cleanup
  
  func deleteOldMessages(olderThan days: Int = 30) {
    let calendar = Calendar.current
    let cutoffDate = calendar.date(byAdding: .day, value: -days, to: Date()) ?? Date()
    
    let request = MessageEntity.fetchRequest()
    request.predicate = NSPredicate(format: "timestamp < %@", cutoffDate as NSDate)
    
    do {
      let messages = try context.fetch(request)
      for message in messages {
        context.delete(message)
      }
      save()
      print("Deleted \(messages.count) messages older than \(days) days")
    } catch {
      print("Error deleting old messages:", error)
    }
  }
  
  func softDeleteMessage(_ messageId: String) {
    let request = MessageEntity.fetchRequest()
    request.predicate = NSPredicate(format: "id == %@", messageId)
    
    do {
      let messages = try context.fetch(request)
      for message in messages {
        message.deletedAt = Date()
      }
      save()
    } catch {
      print("Error soft deleting message:", error)
    }
  }
  
  // MARK: - Statistics
  
  func getUnreadCount() -> Int {
    let request = NSFetchRequest<NSNumber>(entityName: "MessageEntity")
    request.predicate = NSPredicate(format: "isRead == false AND deletedAt == nil")
    request.returnsDistinctResults = true
    request.resultType = .countResultType
    
    do {
      return (try context.fetch(request).first?.intValue) ?? 0
    } catch {
      print("Error getting unread count:", error)
      return 0
    }
  }
  
  func getMessageCount() -> Int {
    let request = NSFetchRequest<NSNumber>(entityName: "MessageEntity")
    request.predicate = NSPredicate(format: "deletedAt == nil")
    request.returnsDistinctResults = true
    request.resultType = .countResultType
    
    do {
      return (try context.fetch(request).first?.intValue) ?? 0
    } catch {
      print("Error getting message count:", error)
      return 0
    }
  }
  
  // MARK: - Conflict Resolution
  
  func syncWithServer(_ serverMessages: [Message]) {
    for serverMessage in serverMessages {
      let request = MessageEntity.fetchRequest()
      request.predicate = NSPredicate(format: "id == %@", serverMessage.id.uuidString)
      
      do {
        let localMessages = try context.fetch(request)
        
        if let localMessage = localMessages.first {
          // Server version takes precedence
          localMessage.content = serverMessage.content
          localMessage.status = serverMessage.status.rawValue
          localMessage.timestamp = serverMessage.timestamp
          localMessage.isSynced = true
        } else {
          // New message from server
          let entity = NSEntityDescription.entity(forEntityName: "MessageEntity", in: context)!
          let newMessage = NSManagedObject(entity: entity, insertedInto: context)
          
          newMessage.setValue(serverMessage.id.uuidString, forKey: "id")
          newMessage.setValue(serverMessage.content, forKey: "content")
          newMessage.setValue(serverMessage.sender, forKey: "sender")
          newMessage.setValue(serverMessage.receiver, forKey: "receiver")
          newMessage.setValue(serverMessage.timestamp, forKey: "timestamp")
          newMessage.setValue(serverMessage.status.rawValue, forKey: "status")
          newMessage.setValue(true, forKey: "isSynced")
          newMessage.setValue(false, forKey: "isRead")
        }
      } catch {
        print("Error syncing message:", error)
      }
    }
    
    save()
  }
}
