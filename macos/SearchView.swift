import SwiftUI

struct SearchView: View {
    @StateObject private var viewModel = SearchViewModel()
    @State private var showFilters = false
    @State private var sortByDate = false
    @State private var showErrorAlert = false
    @FocusState private var isSearchFieldFocused: Bool
    
    var body: some View {
        VStack(spacing: 0) {
            // MARK: - Search Bar
            searchBar
            
            // MARK: - Suggestions Dropdown
            if !viewModel.suggestions.isEmpty && isSearchFieldFocused {
                suggestionsDropdown
            }
            
            // MARK: - Results Area
            if viewModel.isLoading && viewModel.results.isEmpty {
                loadingView
            } else if !viewModel.searchQuery.isEmpty && viewModel.results.isEmpty && !viewModel.isLoading {
                emptyStateView
            } else if !viewModel.results.isEmpty {
                resultsListView
            } else {
                idleStateView
            }
        }
        .frame(minWidth: 600, minHeight: 400)
        .sheet(isPresented: $showFilters) {
            SearchFilterView(viewModel: viewModel)
        }
        .alert("Search Error", isPresented: $showErrorAlert) {
            Button("Retry") {
                Task {
                    await viewModel.retryLastSearch()
                }
            }
            Button("OK", role: .cancel) {}
        } message: {
            if let error = viewModel.error {
                Text(error.localizedDescription)
                if let recovery = error.recoverySuggestion {
                    Text(recovery)
                        .font(.caption)
                }
            }
        }
        .onChange(of: viewModel.error) { error in
            showErrorAlert = error != nil
        }
        .onAppear {
            setupKeyboardShortcuts()
        }
        .background(Color(NSColor.windowBackgroundColor))
        .accessibilityLabel("Search Messages")
    }
    
    // MARK: - Search Bar
    
    private var searchBar: some View {
        HStack(spacing: 12) {
            HStack {
                Image(systemName: "magnifyingglass")
                    .foregroundColor(.secondary)
                    .accessibilityHidden(true)
                
                TextField("Search messages...", text: $viewModel.searchQuery)
                    .textFieldStyle(.plain)
                    .focused($isSearchFieldFocused)
                    .onSubmit {
                        // Close suggestions and perform search
                        isSearchFieldFocused = false
                    }
                    .accessibilityLabel("Search input field")
                    .accessibilityHint("Type to search messages")
                
                if !viewModel.searchQuery.isEmpty {
                    Button(action: {
                        viewModel.searchQuery = ""
                        viewModel.clearResults()
                    }) {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundColor(.secondary)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Clear search")
                }
            }
            .padding(10)
            .background(Color(NSColor.controlBackgroundColor))
            .cornerRadius(8)
            
            // Filter Button
            Button(action: { showFilters = true }) {
                HStack(spacing: 4) {
                    Image(systemName: "line.3.horizontal.decrease.circle")
                    if viewModel.filters.hasActiveFilters {
                        Circle()
                            .fill(Color.accentColor)
                            .frame(width: 6, height: 6)
                    }
                }
            }
            .buttonStyle(.accessoryBar)
            .help("Search Filters")
            .accessibilityLabel(viewModel.filters.hasActiveFilters ? "Filters (active)" : "Filters")
            
            // Sort Toggle
            Toggle(isOn: $sortByDate) {
                Image(systemName: sortByDate ? "calendar" : "sparkles")
            }
            .toggleStyle(.button)
            .help(sortByDate ? "Sorted by date" : "Sorted by relevance")
            .accessibilityLabel("Sort order")
            
            // Saved Searches Menu
            if !viewModel.savedSearches.isEmpty {
                Menu {
                    ForEach(viewModel.savedSearches) { search in
                        Button(search.name) {
                            Task {
                                await viewModel.loadSavedSearch(search.id)
                            }
                        }
                    }
                } label: {
                    Image(systemName: "bookmark")
                }
                .menuStyle(.borderlessButton)
                .help("Saved Searches")
                .accessibilityLabel("Saved searches menu")
            }
        }
        .padding()
    }
    
    // MARK: - Suggestions Dropdown
    
    private var suggestionsDropdown: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(viewModel.suggestions.prefix(10), id: \.self) { suggestion in
                Button(action: {
                    viewModel.searchQuery = suggestion
                    isSearchFieldFocused = false
                }) {
                    HStack {
                        Image(systemName: "magnifyingglass")
                            .foregroundColor(.secondary)
                            .font(.caption)
                        
                        Text(suggestion)
                            .foregroundColor(.primary)
                        
                        Spacer()
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .onHover { hovering in
                    if hovering {
                        NSCursor.pointingHand.push()
                    } else {
                        NSCursor.pop()
                    }
                }
                
                if suggestion != viewModel.suggestions.last {
                    Divider()
                        .padding(.horizontal, 12)
                }
            }
        }
        .background(Color(NSColor.controlBackgroundColor))
        .cornerRadius(8)
        .shadow(color: .black.opacity(0.1), radius: 4, x: 0, y: 2)
        .padding(.horizontal)
        .transition(.opacity.combined(with: .scale(scale: 0.95, anchor: .top)))
        .accessibilityLabel("Search suggestions")
    }
    
    // MARK: - Results List
    
    private var resultsListView: some View {
        ScrollViewReader { proxy in
            List(selection: $viewModel.selectedResult) {
                ForEach(sortedResults) { message in
                    SearchResultRow(
                        message: message,
                        searchQuery: viewModel.searchQuery,
                        isSelected: viewModel.selectedResult?.id == message.id
                    )
                    .tag(message)
                    .id(message.id)
                    .accessibilityElement(children: .combine)
                    .accessibilityLabel(searchResultAccessibilityLabel(for: message))
                }
                
                // Load more indicator
                if viewModel.hasMoreResults {
                    HStack {
                        Spacer()
                        if viewModel.isLoading {
                            ProgressView()
                                .progressViewStyle(.circular)
                                .scaleEffect(0.8)
                        } else {
                            Button("Load More") {
                                Task {
                                    await viewModel.loadMoreResults()
                                }
                            }
                            .buttonStyle(.link)
                        }
                        Spacer()
                    }
                    .padding()
                    .id("load-more")
                }
            }
            .listStyle(.inset(alternatesRowBackgrounds: true))
            .onChange(of: viewModel.selectedResult) { result in
                if let result = result {
                    withAnimation {
                        proxy.scrollTo(result.id, anchor: .center)
                    }
                }
            }
        }
    }
    
    // MARK: - Empty State
    
    private var emptyStateView: some View {
        VStack(spacing: 16) {
            Image(systemName: "magnifyingglass")
                .font(.system(size: 48))
                .foregroundColor(.secondary)
            
            Text("No results for '\(viewModel.searchQuery)'")
                .font(.headline)
            
            Text("Try adjusting your search or filters")
                .font(.subheadline)
                .foregroundColor(.secondary)
            
            if viewModel.filters.hasActiveFilters {
                Button("Clear Filters") {
                    viewModel.clearFilters()
                }
                .buttonStyle(.link)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("No search results found")
    }
    
    // MARK: - Loading View
    
    private var loadingView: some View {
        VStack(spacing: 16) {
            ProgressView()
                .progressViewStyle(.circular)
                .scaleEffect(1.5)
            
            Text("Searching...")
                .font(.headline)
                .foregroundColor(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityLabel("Searching for messages")
    }
    
    // MARK: - Idle State
    
    private var idleStateView: some View {
        VStack(spacing: 20) {
            Image(systemName: "magnifyingglass")
                .font(.system(size: 64))
                .foregroundColor(.quaternary)
            
            Text("Search your messages")
                .font(.title2)
                .foregroundColor(.secondary)
            
            Text("Press ⌘F to start searching")
                .font(.subheadline)
                .foregroundColor(.tertiary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Search idle state. Press Command F to start searching")
    }
    
    // MARK: - Helper Functions
    
    private var sortedResults: [Message] {
        if sortByDate {
            return viewModel.results.sorted { $0.timestamp > $1.timestamp }
        } else {
            return viewModel.results // Already sorted by relevance from API
        }
    }
    
    private func searchResultAccessibilityLabel(for message: Message) -> String {
        let formatter = RelativeDateTimeFormatter()
        formatter.unitsStyle = .full
        let timeAgo = formatter.localizedString(for: message.timestamp, relativeTo: Date())
        
        return "Message from \(message.sender), \(timeAgo). \(message.content.prefix(100))"
    }
    
    private func setupKeyboardShortcuts() {
        // Add keyboard shortcuts
        NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
            // ⌘F - Focus search
            if event.modifierFlags.contains(.command) && event.charactersIgnoringModifiers == "f" {
                isSearchFieldFocused = true
                return nil
            }
            
            // ⌘↓ - Next result
            if event.modifierFlags.contains(.command) && event.keyCode == 125 { // Down arrow
                selectNextResult()
                return nil
            }
            
            // ⌘↑ - Previous result
            if event.modifierFlags.contains(.command) && event.keyCode == 126 { // Up arrow
                selectPreviousResult()
                return nil
            }
            
            return event
        }
    }
    
    private func selectNextResult() {
        guard !viewModel.results.isEmpty else { return }
        
        if let current = viewModel.selectedResult,
           let index = viewModel.results.firstIndex(where: { $0.id == current.id }),
           index < viewModel.results.count - 1 {
            viewModel.selectedResult = viewModel.results[index + 1]
        } else {
            viewModel.selectedResult = viewModel.results.first
        }
    }
    
    private func selectPreviousResult() {
        guard !viewModel.results.isEmpty else { return }
        
        if let current = viewModel.selectedResult,
           let index = viewModel.results.firstIndex(where: { $0.id == current.id }),
           index > 0 {
            viewModel.selectedResult = viewModel.results[index - 1]
        } else {
            viewModel.selectedResult = viewModel.results.last
        }
    }
}

// MARK: - Search Result Row

struct SearchResultRow: View {
    let message: Message
    let searchQuery: String
    let isSelected: Bool
    
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Text(message.sender)
                        .font(.headline)
                        .foregroundColor(.primary)
                    
                    Spacer()
                    
                    Text(formatTimestamp(message.timestamp))
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
                
                Text(highlightedContent)
                    .font(.subheadline)
                    .lineLimit(2)
                    .foregroundColor(.secondary)
                
                Text(message.conversationId)
                    .font(.caption2)
                    .foregroundColor(.tertiary)
            }
            
            if message.isUnread {
                Circle()
                    .fill(Color.accentColor)
                    .frame(width: 8, height: 8)
            }
        }
        .padding(.vertical, 8)
        .padding(.horizontal, 12)
        .background(isSelected ? Color.accentColor.opacity(0.1) : Color.clear)
        .cornerRadius(6)
    }
    
    private var highlightedContent: String {
        // Simple preview, could be enhanced with actual highlighting
        let preview = String(message.content.prefix(100))
        return preview + (message.content.count > 100 ? "..." : "")
    }
    
    private func formatTimestamp(_ date: Date) -> String {
        let formatter = DateFormatter()
        let calendar = Calendar.current
        
        if calendar.isDateInToday(date) {
            formatter.dateFormat = "h:mm a"
        } else if calendar.isDateInYesterday(date) {
            formatter.dateFormat = "'Yesterday' h:mm a"
        } else {
            formatter.dateFormat = "MMM d, h:mm a"
        }
        
        return formatter.string(from: date)
    }
}

// MARK: - Preview

struct SearchView_Previews: PreviewProvider {
    static var previews: some View {
        SearchView()
            .frame(width: 800, height: 600)
    }
}