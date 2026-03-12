import XCTest
@testable import Onigashima

class MessageServiceTests: XCTestCase {
  var messageService: MessageService?
  var mockDatabase: MockDatabase?
  
  override func setUp() {
    super.setUp()
    mockDatabase = MockDatabase()
    messageService = MessageService(db: mockDatabase!)
  }
  
  override func tearDown() {
    messageService = nil
    mockDatabase = nil
    super.tearDown()
  }
  
  // MARK: - Create Message Tests
  
  func testCreateMessage() async throws {
    let senderId = "device-1"
    let receiverId = "device-2"
    let content = "Hello, world!"
    
    let message = try await messageService?.create(senderId, receiverId, content)
    
    XCTAssertNotNil(message)
    XCTAssertEqual(message?.senderId, senderId)
    XCTAssertEqual(message?.receiverId, receiverId)
    XCTAssertEqual(message?.content, content)
    XCTAssertEqual(message?.status, .pending)
  }
  
  func testCreateMessageSetsTimestamp() async throws {
    let before = Date()
    
    let message = try await messageService?.create("device-1", "device-2", "Test")
    
    let after = Date()
    
    XCTAssertNotNil(message?.timestamp)
    XCTAssertGreaterThanOrEqual(message!.timestamp, before)
    XCTAssertLessThanOrEqual(message!.timestamp, after)
  }
  
  func testCreateMessageFailsWithEmptyContent() async {
    do {
      _ = try await messageService?.create("device-1", "device-2", "")
      XCTFail("Should have thrown error")
    } catch {
      // Expected
    }
  }
  
  // MARK: - List Messages Tests
  
  func testListMessages() async throws {
    mockDatabase?.insertMessage(senderId: "device-1", receiverId: "device-2", content: "Msg 1")
    mockDatabase?.insertMessage(senderId: "device-2", receiverId: "device-1", content: "Msg 2")
    
    let messages = try await messageService?.list("device-1")
    
    XCTAssertEqual(messages?.count, 2)
  }
  
  func testListMessagesWithPagination() async throws {
    for i in 1...10 {
      mockDatabase?.insertMessage(senderId: "device-1", receiverId: "device-2", content: "Msg \(i)")
    }
    
    let page1 = try await messageService?.list("device-1", limit: 5, offset: 0)
    let page2 = try await messageService?.list("device-1", limit: 5, offset: 5)
    
    XCTAssertEqual(page1?.count, 5)
    XCTAssertEqual(page2?.count, 5)
  }
  
  func testListMessagesSortedByTimestamp() async throws {
    let now = Date()
    mockDatabase?.insertMessage(senderId: "device-1", receiverId: "device-2", content: "Old", timestamp: now.addingTimeInterval(-100))
    mockDatabase?.insertMessage(senderId: "device-1", receiverId: "device-2", content: "New", timestamp: now)
    
    let messages = try await messageService?.list("device-1")
    
    XCTAssertEqual(messages?.first?.content, "New")
    XCTAssertEqual(messages?.last?.content, "Old")
  }
  
  // MARK: - Update Status Tests
  
  func testUpdateMessageStatus() async throws {
    let messageId = mockDatabase?.insertMessage(senderId: "device-1", receiverId: "device-2", content: "Test") ?? ""
    
    let updated = try await messageService?.updateStatus(messageId, .delivered)
    
    XCTAssertEqual(updated?.status, .delivered)
  }
  
  func testUpdateStatusTransitions() async throws {
    let messageId = mockDatabase?.insertMessage(senderId: "device-1", receiverId: "device-2", content: "Test") ?? ""
    
    _ = try await messageService?.updateStatus(messageId, .sent)
    _ = try await messageService?.updateStatus(messageId, .delivered)
    let final = try await messageService?.updateStatus(messageId, .read)
    
    XCTAssertEqual(final?.status, .read)
  }
  
  func testUpdateStatusWithInvalidStatus() async {
    let messageId = "msg-1"
    
    do {
      _ = try await messageService?.updateStatus(messageId, MessageStatus(rawValue: "invalid"))
      XCTFail("Should have thrown error")
    } catch {
      // Expected
    }
  }
  
  // MARK: - Delete Message Tests
  
  func testDeleteMessage() async throws {
    let messageId = mockDatabase?.insertMessage(senderId: "device-1", receiverId: "device-2", content: "To delete") ?? ""
    
    let result = try await messageService?.delete(messageId)
    
    XCTAssertNotNil(result)
  }
  
  func testDeletedMessagesExcludedFromList() async throws {
    let msg1 = mockDatabase?.insertMessage(senderId: "device-1", receiverId: "device-2", content: "Keep") ?? ""
    let msg2 = mockDatabase?.insertMessage(senderId: "device-1", receiverId: "device-2", content: "Delete") ?? ""
    
    _ = try await messageService?.delete(msg2)
    
    let messages = try await messageService?.list("device-1")
    
    XCTAssertEqual(messages?.count, 1)
    XCTAssertEqual(messages?.first?.id, msg1)
  }
  
  // MARK: - Archive Tests
  
  func testArchiveOldMessages() async throws {
    let cutoffDate = Date().addingTimeInterval(-31 * 86400) // 31 days ago
    
    mockDatabase?.insertMessage(senderId: "device-1", receiverId: "device-2", content: "Old", timestamp: cutoffDate)
    mockDatabase?.insertMessage(senderId: "device-1", receiverId: "device-2", content: "New")
    
    let result = try await messageService?.archive()
    
    XCTAssertGreaterThan(result?.archivedCount ?? 0, 0)
  }
  
  // MARK: - Unread Count Tests
  
  func testGetUnreadCount() async throws {
    mockDatabase?.insertMessage(senderId: "device-2", receiverId: "device-1", content: "Unread 1")
    mockDatabase?.insertMessage(senderId: "device-2", receiverId: "device-1", content: "Unread 2")
    
    let count = try await messageService?.getUnread("device-1")
    
    XCTAssertEqual(count, 2)
  }
  
  // MARK: - Conversation Tests
  
  func testListByConversation() async throws {
    mockDatabase?.insertMessage(senderId: "device-1", receiverId: "device-2", content: "From 1")
    mockDatabase?.insertMessage(senderId: "device-2", receiverId: "device-1", content: "From 2")
    mockDatabase?.insertMessage(senderId: "device-1", receiverId: "device-3", content: "Different")
    
    let messages = try await messageService?.listByConversation("device-1", "device-2")
    
    XCTAssertEqual(messages?.count, 2)
  }
  
  func testGetConversationList() async throws {
    mockDatabase?.insertMessage(senderId: "device-1", receiverId: "device-2", content: "Chat with 2")
    mockDatabase?.insertMessage(senderId: "device-1", receiverId: "device-3", content: "Chat with 3")
    
    let conversations = try await messageService?.getConversationList("device-1")
    
    XCTAssertEqual(conversations?.count, 2)
  }
}

// MARK: - Mock Database

class MockDatabase {
  private var messages: [String: [String: Any]] = [:]
  private var messageCounter = 0
  
  func insertMessage(senderId: String, receiverId: String, content: String, timestamp: Date = Date()) -> String {
    let messageId = "msg-\(messageCounter)"
    messageCounter += 1
    
    messages[messageId] = [
      "id": messageId,
      "sender_id": senderId,
      "receiver_id": receiverId,
      "content": content,
      "status": "pending",
      "created_at": timestamp,
      "deleted_at": nil as Any?
    ]
    
    return messageId
  }
  
  func query(_ sql: String, _ params: [Any]?) async throws -> QueryResult {
    // Mock implementation
    return QueryResult(rows: [])
  }
}

struct QueryResult {
  let rows: [[String: Any]]
  var rowCount: Int { rows.count }
}
