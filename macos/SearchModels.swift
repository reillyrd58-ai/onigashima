import Foundation

// MARK: - Search Query

struct SearchQuery: Codable {
    let text: String
    let filters: SearchFilters
    let limit: Int
    let offset: Int
    
    init(text: String, filters: SearchFilters = SearchFilters(), limit: Int = 20, offset: Int = 0) {
        self.text = text
        self.filters = filters
        self.limit = limit
        self.offset = offset
    }
}

// MARK: - Search Filters

struct SearchFilters: Codable, Equatable {
    var sender: String?
    var dateFrom: Date?
    var dateTo: Date?
    var conversationId: String?
    var unreadOnly: Bool = false
    var matchWholeWords: Bool = false
    var caseSensitive: Bool = false
    var useRegex: Bool = false
    
    static func == (lhs: SearchFilters, rhs: SearchFilters) -> Bool {
        return lhs.sender == rhs.sender &&
               lhs.dateFrom == rhs.dateFrom &&
               lhs.dateTo == rhs.dateTo &&
               lhs.conversationId == rhs.conversationId &&
               lhs.unreadOnly == rhs.unreadOnly &&
               lhs.matchWholeWords == rhs.matchWholeWords &&
               lhs.caseSensitive == rhs.caseSensitive &&
               lhs.useRegex == rhs.useRegex
    }
    
    var hasActiveFilters: Bool {
        return sender != nil ||
               dateFrom != nil ||
               dateTo != nil ||
               conversationId != nil ||
               unreadOnly ||
               matchWholeWords ||
               caseSensitive ||
               useRegex
    }
    
    mutating func reset() {
        sender = nil
        dateFrom = nil
        dateTo = nil
        conversationId = nil
        unreadOnly = false
        matchWholeWords = false
        caseSensitive = false
        useRegex = false
    }
}

// MARK: - Search Result

struct SearchResult: Codable, Identifiable {
    let id: String
    let messageId: String
    let content: String
    let sender: String
    let timestamp: Date
    let conversationId: String
    let relevanceScore: Double
    
    var previewText: String {
        let cleanContent = content.trimmingCharacters(in: .whitespacesAndNewlines)
        if cleanContent.count <= 50 {
            return cleanContent
        }
        let index = cleanContent.index(cleanContent.startIndex, offsetBy: 50)
        return String(cleanContent[..<index]) + "..."
    }
    
    var formattedTimestamp: String {
        let formatter = DateFormatter()
        let calendar = Calendar.current
        
        if calendar.isDateInToday(timestamp) {
            formatter.dateFormat = "h:mm a"
        } else if calendar.isDateInYesterday(timestamp) {
            formatter.dateFormat = "'Yesterday' h:mm a"
        } else if calendar.isDate(timestamp, equalTo: Date(), toGranularity: .weekOfYear) {
            formatter.dateFormat = "EEEE h:mm a"
        } else {
            formatter.dateFormat = "MMM d, h:mm a"
        }
        
        return formatter.string(from: timestamp)
    }
}

// MARK: - Saved Search

struct SavedSearch: Codable, Identifiable {
    let id: String
    let name: String
    let query: String
    let filters: SearchFilters
    let createdAt: Date
    var lastUsedAt: Date?
    var useCount: Int
    
    init(id: String = UUID().uuidString,
         name: String,
         query: String,
         filters: SearchFilters,
         createdAt: Date = Date(),
         lastUsedAt: Date? = nil,
         useCount: Int = 0) {
        self.id = id
        self.name = name
        self.query = query
        self.filters = filters
        self.createdAt = createdAt
        self.lastUsedAt = lastUsedAt
        self.useCount = useCount
    }
    
    mutating func markAsUsed() {
        lastUsedAt = Date()
        useCount += 1
    }
}

// MARK: - Search Error

enum SearchError: LocalizedError {
    case networkError(String)
    case invalidQuery(String)
    case filterError(String)
    case serverError(String)
    case unknown
    
    var errorDescription: String? {
        switch self {
        case .networkError(let message):
            return "Network error: \(message)"
        case .invalidQuery(let message):
            return "Invalid query: \(message)"
        case .filterError(let message):
            return "Filter error: \(message)"
        case .serverError(let message):
            return "Server error: \(message)"
        case .unknown:
            return "An unknown error occurred"
        }
    }
    
    var recoverySuggestion: String? {
        switch self {
        case .networkError:
            return "Please check your internet connection and try again."
        case .invalidQuery:
            return "Please check your search query and try again."
        case .filterError:
            return "Please adjust your filters and try again."
        case .serverError:
            return "The server is experiencing issues. Please try again later."
        case .unknown:
            return "Please try again. If the problem persists, contact support."
        }
    }
}

// MARK: - Message Model (for compatibility with search results)

struct Message: Identifiable {
    let id: String
    let content: String
    let sender: String
    let timestamp: Date
    let conversationId: String
    let isUnread: Bool
    
    init(from searchResult: SearchResult, isUnread: Bool = false) {
        self.id = searchResult.messageId
        self.content = searchResult.content
        self.sender = searchResult.sender
        self.timestamp = searchResult.timestamp
        self.conversationId = searchResult.conversationId
        self.isUnread = isUnread
    }
}