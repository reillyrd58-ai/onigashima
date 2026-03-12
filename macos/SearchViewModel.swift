import Foundation
import Combine
import os.log

@MainActor
class SearchViewModel: ObservableObject {
    // MARK: - Published Properties
    
    @Published var searchQuery: String = ""
    @Published var results: [Message] = []
    @Published var suggestions: [String] = []
    @Published var isLoading = false
    @Published var error: SearchError?
    @Published var filters: SearchFilters = SearchFilters()
    @Published var savedSearches: [SavedSearch] = []
    @Published var selectedResult: Message?
    @Published var hasMoreResults = false
    
    // MARK: - Private Properties
    
    private var searchCancellable: AnyCancellable?
    private var suggestionsCancellable: AnyCancellable?
    private var cancellables = Set<AnyCancellable>()
    private var currentOffset = 0
    private let pageSize = 20
    private var cachedResults: [String: [Message]] = [:] // Cache last 50 results
    private let cacheLimit = 50
    private var activeSearchTask: Task<Void, Never>?
    private var activeSuggestionsTask: Task<Void, Never>?
    private let logger = Logger(subsystem: "com.onigashima.search", category: "SearchViewModel")
    
    private let baseURL = "http://localhost:3000/api/search" // TODO: Configure from environment
    
    // MARK: - Initialization
    
    init() {
        setupDebouncing()
        loadSavedSearches()
    }
    
    // MARK: - Setup
    
    private func setupDebouncing() {
        // Debounce search query (300ms)
        $searchQuery
            .removeDuplicates()
            .debounce(for: .milliseconds(300), scheduler: RunLoop.main)
            .sink { [weak self] query in
                guard let self = self else { return }
                if !query.isEmpty {
                    Task {
                        await self.performSearch(query: query, filters: self.filters)
                        await self.getSuggestions(query: query)
                    }
                } else {
                    self.clearResults()
                    self.suggestions = []
                }
            }
            .store(in: &cancellables)
        
        // Re-search when filters change
        $filters
            .dropFirst()
            .removeDuplicates()
            .sink { [weak self] filters in
                guard let self = self else { return }
                if !self.searchQuery.isEmpty {
                    Task {
                        await self.performSearch(query: self.searchQuery, filters: filters)
                    }
                }
            }
            .store(in: &cancellables)
    }
    
    // MARK: - Search Functions
    
    func performSearch(query: String, filters: SearchFilters, append: Bool = false) async {
        // Cancel any existing search
        activeSearchTask?.cancel()
        
        activeSearchTask = Task {
            guard !Task.isCancelled else { return }
            
            if !append {
                currentOffset = 0
                isLoading = true
                error = nil
            }
            
            do {
                let searchQuery = SearchQuery(
                    text: query,
                    filters: filters,
                    limit: pageSize,
                    offset: append ? currentOffset : 0
                )
                
                // Check cache first (only for initial searches)
                let cacheKey = "\(query)-\(String(describing: filters))"
                if !append, let cached = cachedResults[cacheKey] {
                    logger.debug("Using cached results for query: \(query)")
                    self.results = cached
                    self.hasMoreResults = cached.count >= pageSize
                    self.isLoading = false
                    return
                }
                
                let results = try await searchAPI(query: searchQuery)
                
                guard !Task.isCancelled else { return }
                
                let messages = results.map { Message(from: $0) }
                
                if append {
                    self.results.append(contentsOf: messages)
                } else {
                    self.results = messages
                    // Update cache
                    updateCache(key: cacheKey, results: messages)
                }
                
                self.currentOffset += messages.count
                self.hasMoreResults = messages.count >= pageSize
                self.isLoading = false
                
            } catch let error as SearchError {
                guard !Task.isCancelled else { return }
                self.error = error
                self.isLoading = false
                logger.error("Search error: \(error.localizedDescription)")
            } catch {
                guard !Task.isCancelled else { return }
                self.error = .unknown
                self.isLoading = false
                logger.error("Unknown search error: \(error)")
            }
        }
    }
    
    func getSuggestions(query: String) async {
        // Cancel any existing suggestions task
        activeSuggestionsTask?.cancel()
        
        activeSuggestionsTask = Task {
            guard !Task.isCancelled else { return }
            
            do {
                // Simple local suggestions for now - could be enhanced with API
                let localSuggestions = generateLocalSuggestions(for: query)
                
                guard !Task.isCancelled else { return }
                
                self.suggestions = Array(localSuggestions.prefix(10))
                
            } catch {
                logger.error("Suggestions error: \(error)")
                self.suggestions = []
            }
        }
    }
    
    // MARK: - Filter Management
    
    func applyFilters(_ filters: SearchFilters) {
        self.filters = filters
    }
    
    func clearFilters() {
        filters.reset()
    }
    
    // MARK: - Saved Searches
    
    func saveSearch(name: String) async {
        let newSearch = SavedSearch(
            name: name,
            query: searchQuery,
            filters: filters
        )
        
        savedSearches.append(newSearch)
        await persistSavedSearches()
    }
    
    func loadSavedSearch(_ searchId: String) async {
        guard let savedSearch = savedSearches.first(where: { $0.id == searchId }) else { return }
        
        // Update the saved search usage
        if let index = savedSearches.firstIndex(where: { $0.id == searchId }) {
            savedSearches[index].markAsUsed()
            await persistSavedSearches()
        }
        
        // Apply the saved search
        searchQuery = savedSearch.query
        filters = savedSearch.filters
    }
    
    func deleteSavedSearch(_ searchId: String) async {
        savedSearches.removeAll { $0.id == searchId }
        await persistSavedSearches()
    }
    
    // MARK: - Utility Functions
    
    func clearResults() {
        results = []
        currentOffset = 0
        hasMoreResults = false
        error = nil
    }
    
    func loadMoreResults() async {
        guard hasMoreResults && !isLoading else { return }
        await performSearch(query: searchQuery, filters: filters, append: true)
    }
    
    // MARK: - Private Helper Functions
    
    private func searchAPI(query: SearchQuery) async throws -> [SearchResult] {
        guard let url = URL(string: baseURL) else {
            throw SearchError.networkError("Invalid URL")
        }
        
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        request.httpBody = try encoder.encode(query)
        
        let (data, response) = try await URLSession.shared.data(for: request)
        
        guard let httpResponse = response as? HTTPURLResponse else {
            throw SearchError.networkError("Invalid response")
        }
        
        switch httpResponse.statusCode {
        case 200:
            let decoder = JSONDecoder()
            decoder.dateDecodingStrategy = .iso8601
            return try decoder.decode([SearchResult].self, from: data)
        case 400:
            throw SearchError.invalidQuery("Bad request")
        case 500:
            throw SearchError.serverError("Internal server error")
        default:
            throw SearchError.networkError("HTTP \(httpResponse.statusCode)")
        }
    }
    
    private func generateLocalSuggestions(for query: String) -> [String] {
        // Simple prefix-based suggestions from recent searches and results
        var suggestions: Set<String> = []
        
        // Add suggestions from saved searches
        for saved in savedSearches {
            if saved.query.lowercased().hasPrefix(query.lowercased()) {
                suggestions.insert(saved.query)
            }
        }
        
        // Add suggestions from current results
        for result in results {
            let words = result.content.split(separator: " ").map(String.init)
            for word in words {
                if word.lowercased().hasPrefix(query.lowercased()) && word.count > query.count {
                    suggestions.insert(word)
                }
            }
        }
        
        return Array(suggestions).sorted()
    }
    
    private func updateCache(key: String, results: [Message]) {
        cachedResults[key] = results
        
        // Maintain cache limit
        if cachedResults.count > cacheLimit {
            // Remove oldest entries
            let keysToRemove = cachedResults.keys.sorted().prefix(cachedResults.count - cacheLimit)
            keysToRemove.forEach { cachedResults.removeValue(forKey: $0) }
        }
    }
    
    private func loadSavedSearches() {
        // Load from UserDefaults for persistence
        if let data = UserDefaults.standard.data(forKey: "SavedSearches"),
           let decoded = try? JSONDecoder().decode([SavedSearch].self, from: data) {
            savedSearches = decoded
        }
    }
    
    private func persistSavedSearches() async {
        if let encoded = try? JSONEncoder().encode(savedSearches) {
            UserDefaults.standard.set(encoded, forKey: "SavedSearches")
        }
    }
    
    // MARK: - Retry Logic
    
    func retryLastSearch() async {
        guard !searchQuery.isEmpty else { return }
        await performSearch(query: searchQuery, filters: filters)
    }
}