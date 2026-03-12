import SwiftUI

struct SearchFilterView: View {
    @ObservedObject var viewModel: SearchViewModel
    @State private var localFilters: SearchFilters
    @State private var showDatePicker = false
    @State private var showSavedSearches = false
    @State private var newSearchName = ""
    @State private var showSaveDialog = false
    @State private var deleteConfirmation: SavedSearch?
    @Environment(\.dismiss) private var dismiss
    
    init(viewModel: SearchViewModel) {
        self.viewModel = viewModel
        self._localFilters = State(initialValue: viewModel.filters)
    }
    
    var body: some View {
        NavigationStack {
            Form {
                // MARK: - Basic Filters Section
                Section("Basic Filters") {
                    // Date Range
                    VStack(alignment: .leading, spacing: 8) {
                        Label("Date Range", systemImage: "calendar")
                            .font(.headline)
                        
                        HStack {
                            DatePicker(
                                "From",
                                selection: Binding(
                                    get: { localFilters.dateFrom ?? Date().addingTimeInterval(-7*24*60*60) },
                                    set: { localFilters.dateFrom = $0 }
                                ),
                                displayedComponents: [.date]
                            )
                            .datePickerStyle(.compact)
                            
                            Spacer()
                            
                            DatePicker(
                                "To",
                                selection: Binding(
                                    get: { localFilters.dateTo ?? Date() },
                                    set: { localFilters.dateTo = $0 }
                                ),
                                displayedComponents: [.date]
                            )
                            .datePickerStyle(.compact)
                        }
                        
                        if localFilters.dateFrom != nil || localFilters.dateTo != nil {
                            Button("Clear Date Range") {
                                localFilters.dateFrom = nil
                                localFilters.dateTo = nil
                            }
                            .font(.caption)
                            .foregroundColor(.secondary)
                        }
                    }
                    .padding(.vertical, 4)
                    
                    // Sender Filter
                    HStack {
                        Label("Sender", systemImage: "person")
                        Spacer()
                        TextField("All Senders", text: Binding(
                            get: { localFilters.sender ?? "" },
                            set: { localFilters.sender = $0.isEmpty ? nil : $0 }
                        ))
                        .textFieldStyle(.roundedBorder)
                        .frame(maxWidth: 200)
                    }
                    
                    // Conversation Filter
                    HStack {
                        Label("Conversation", systemImage: "bubble.left.and.bubble.right")
                        Spacer()
                        TextField("All Conversations", text: Binding(
                            get: { localFilters.conversationId ?? "" },
                            set: { localFilters.conversationId = $0.isEmpty ? nil : $0 }
                        ))
                        .textFieldStyle(.roundedBorder)
                        .frame(maxWidth: 200)
                    }
                    
                    // Unread Only Toggle
                    Toggle(isOn: $localFilters.unreadOnly) {
                        Label("Unread Only", systemImage: "envelope.badge")
                    }
                }
                
                // MARK: - Advanced Options Section
                Section("Advanced Options") {
                    Toggle(isOn: $localFilters.matchWholeWords) {
                        Label("Match Whole Words", systemImage: "textformat")
                    }
                    
                    Toggle(isOn: $localFilters.caseSensitive) {
                        Label("Case Sensitive", systemImage: "textformat.size")
                    }
                    
                    Toggle(isOn: $localFilters.useRegex) {
                        Label("Use Regular Expressions", systemImage: "curlybraces")
                    }
                    .onChange(of: localFilters.useRegex) { newValue in
                        if newValue {
                            // Disable incompatible options when regex is enabled
                            localFilters.matchWholeWords = false
                        }
                    }
                }
                
                // MARK: - Active Filters Display
                if localFilters.hasActiveFilters {
                    Section("Active Filters") {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack {
                                ForEach(activeFilterChips, id: \.self) { chip in
                                    FilterChip(text: chip) {
                                        removeFilter(chip)
                                    }
                                }
                            }
                            .padding(.vertical, 4)
                        }
                    }
                }
                
                // MARK: - Saved Searches Section
                Section("Saved Searches") {
                    if viewModel.savedSearches.isEmpty {
                        Text("No saved searches")
                            .foregroundColor(.secondary)
                            .frame(maxWidth: .infinity, alignment: .center)
                            .padding()
                    } else {
                        ForEach(viewModel.savedSearches) { search in
                            SavedSearchRow(search: search) {
                                Task {
                                    await viewModel.loadSavedSearch(search.id)
                                    dismiss()
                                }
                            } onDelete: {
                                deleteConfirmation = search
                            }
                        }
                    }
                    
                    Button(action: { showSaveDialog = true }) {
                        Label("Save Current Search", systemImage: "plus.circle")
                    }
                    .disabled(viewModel.searchQuery.isEmpty)
                }
            }
            .navigationTitle("Search Filters")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button("Cancel") {
                        dismiss()
                    }
                }
                
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("Apply") {
                        viewModel.applyFilters(localFilters)
                        dismiss()
                    }
                    .fontWeight(.semibold)
                }
                
                ToolbarItem(placement: .bottomBar) {
                    HStack {
                        Button("Reset All") {
                            localFilters.reset()
                        }
                        .disabled(!localFilters.hasActiveFilters)
                        
                        Spacer()
                    }
                }
            }
            .alert("Save Search", isPresented: $showSaveDialog) {
                TextField("Search name", text: $newSearchName)
                Button("Cancel", role: .cancel) {
                    newSearchName = ""
                }
                Button("Save") {
                    Task {
                        await viewModel.saveSearch(name: newSearchName)
                        newSearchName = ""
                        showSaveDialog = false
                    }
                }
            } message: {
                Text("Enter a name for this search")
            }
            .alert("Delete Saved Search", isPresented: .constant(deleteConfirmation != nil)) {
                Button("Cancel", role: .cancel) {
                    deleteConfirmation = nil
                }
                Button("Delete", role: .destructive) {
                    if let search = deleteConfirmation {
                        Task {
                            await viewModel.deleteSavedSearch(search.id)
                            deleteConfirmation = nil
                        }
                    }
                }
            } message: {
                Text("Are you sure you want to delete '\(deleteConfirmation?.name ?? "")'?")
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
    
    // MARK: - Helper Functions
    
    private var activeFilterChips: [String] {
        var chips: [String] = []
        
        if let sender = localFilters.sender {
            chips.append("From: \(sender)")
        }
        
        if localFilters.dateFrom != nil || localFilters.dateTo != nil {
            let formatter = DateFormatter()
            formatter.dateStyle = .short
            var dateString = "Date: "
            if let from = localFilters.dateFrom {
                dateString += formatter.string(from: from)
            }
            if localFilters.dateFrom != nil && localFilters.dateTo != nil {
                dateString += " - "
            }
            if let to = localFilters.dateTo {
                dateString += formatter.string(from: to)
            }
            chips.append(dateString)
        }
        
        if let conversation = localFilters.conversationId {
            chips.append("Conversation: \(conversation)")
        }
        
        if localFilters.unreadOnly {
            chips.append("Unread only")
        }
        
        if localFilters.matchWholeWords {
            chips.append("Whole words")
        }
        
        if localFilters.caseSensitive {
            chips.append("Case sensitive")
        }
        
        if localFilters.useRegex {
            chips.append("Regex")
        }
        
        return chips
    }
    
    private func removeFilter(_ chip: String) {
        if chip.starts(with: "From:") {
            localFilters.sender = nil
        } else if chip.starts(with: "Date:") {
            localFilters.dateFrom = nil
            localFilters.dateTo = nil
        } else if chip.starts(with: "Conversation:") {
            localFilters.conversationId = nil
        } else if chip == "Unread only" {
            localFilters.unreadOnly = false
        } else if chip == "Whole words" {
            localFilters.matchWholeWords = false
        } else if chip == "Case sensitive" {
            localFilters.caseSensitive = false
        } else if chip == "Regex" {
            localFilters.useRegex = false
        }
    }
}

// MARK: - Supporting Views

struct FilterChip: View {
    let text: String
    let onRemove: () -> Void
    
    var body: some View {
        HStack(spacing: 4) {
            Text(text)
                .font(.caption)
            
            Button(action: onRemove) {
                Image(systemName: "xmark.circle.fill")
                    .font(.caption)
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(Color.accentColor.opacity(0.1))
        .cornerRadius(12)
    }
}

struct SavedSearchRow: View {
    let search: SavedSearch
    let onSelect: () -> Void
    let onDelete: () -> Void
    
    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 4) {
                Text(search.name)
                    .font(.headline)
                
                Text(search.query)
                    .font(.caption)
                    .foregroundColor(.secondary)
                    .lineLimit(1)
                
                if let lastUsed = search.lastUsedAt {
                    Text("Last used: \(lastUsed.formatted(.relative(presentation: .named)))")
                        .font(.caption2)
                        .foregroundColor(.secondary)
                }
            }
            
            Spacer()
            
            Button(action: onDelete) {
                Image(systemName: "trash")
                    .foregroundColor(.red)
            }
            .buttonStyle(.plain)
        }
        .contentShape(Rectangle())
        .onTapGesture(perform: onSelect)
    }
}