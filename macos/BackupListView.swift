import SwiftUI
import Combine

struct BackupListView: View {
    @StateObject private var viewModel = BackupViewModel()
    @State private var deviceId: String
    @State private var selectedSortOption = SortOption.dateNewest
    @State private var filterType: BackupType?
    @State private var dateFilter = DateFilter.all
    @State private var showingDatePicker = false
    @State private var customStartDate = Date()
    @State private var customEndDate = Date()
    @State private var showingDeleteAlert = false
    @State private var backupToDelete: Backup?
    @State private var showingRestoreAlert = false
    @State private var backupToRestore: Backup?
    @State private var hasMoreData = true
    @State private var currentOffset = 0
    private let pageSize = 20
    
    enum SortOption: String, CaseIterable {
        case dateNewest = "Newest First"
        case dateOldest = "Oldest First"
        case sizeSmallest = "Smallest First"
        case sizeLargest = "Largest First"
        
        var systemImage: String {
            switch self {
            case .dateNewest, .dateOldest:
                return "calendar"
            case .sizeSmallest, .sizeLargest:
                return "externaldrive"
            }
        }
    }
    
    enum DateFilter: String, CaseIterable {
        case all = "All Time"
        case today = "Today"
        case week = "This Week"
        case month = "This Month"
        case custom = "Custom Range"
    }
    
    init(deviceId: String) {
        self._deviceId = State(initialValue: deviceId)
    }
    
    var body: some View {
        VStack(spacing: 0) {
            // Header with filters
            headerView
            
            Divider()
            
            // Backup list
            if viewModel.isLoading && viewModel.backups.isEmpty {
                // Initial loading state
                Spacer()
                ProgressView("Loading backups...")
                    .progressViewStyle(CircularProgressViewStyle())
                    .scaleEffect(1.2)
                Spacer()
            } else if viewModel.backups.isEmpty && !viewModel.isLoading {
                // Empty state
                emptyStateView
            } else {
                // Backup list
                ScrollView {
                    LazyVStack(spacing: 8) {
                        ForEach(sortedAndFilteredBackups) { backup in
                            BackupRowView(
                                backup: backup,
                                isSelected: viewModel.selectedBackup?.id == backup.id,
                                compressionRatio: viewModel.calculateCompressionRatio(backup: backup),
                                onSelect: {
                                    viewModel.selectedBackup = backup
                                },
                                onRestore: {
                                    backupToRestore = backup
                                    showingRestoreAlert = true
                                },
                                onDelete: {
                                    backupToDelete = backup
                                    showingDeleteAlert = true
                                }
                            )
                            .padding(.horizontal, 16)
                        }
                        
                        // Infinite scroll loader
                        if hasMoreData && !viewModel.isLoading {
                            HStack {
                                Spacer()
                                ProgressView()
                                    .onAppear {
                                        loadMoreBackups()
                                    }
                                Spacer()
                            }
                            .padding()
                        }
                    }
                    .padding(.vertical, 8)
                }
            }
            
            // Error banner
            if let error = viewModel.error {
                errorBanner(error: error)
            }
        }
        .frame(minWidth: 600, minHeight: 400)
        .navigationTitle("Backups")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button("Refresh") {
                    Task {
                        currentOffset = 0
                        hasMoreData = true
                        await viewModel.fetchBackups(deviceId: deviceId)
                    }
                }
                .keyboardShortcut("r", modifiers: .command)
            }
        }
        .onAppear {
            Task {
                await viewModel.fetchBackups(deviceId: deviceId)
                startRealTimeUpdates()
            }
        }
        .onDisappear {
            viewModel.cancelAllRequests()
        }
        .alert("Delete Backup", isPresented: $showingDeleteAlert) {
            Button("Cancel", role: .cancel) { }
            Button("Delete", role: .destructive) {
                if let backup = backupToDelete {
                    Task {
                        await viewModel.deleteBackup(backupId: backup.id)
                    }
                }
            }
        } message: {
            Text("Are you sure you want to delete this backup? This action cannot be undone.")
        }
        .alert("Restore Backup", isPresented: $showingRestoreAlert) {
            Button("Cancel", role: .cancel) { }
            Button("Restore") {
                if let backup = backupToRestore {
                    Task {
                        _ = await viewModel.restoreBackup(backupId: backup.id, overwrite: true)
                    }
                }
            }
            Button("Restore (Keep Newer Data)") {
                if let backup = backupToRestore {
                    Task {
                        _ = await viewModel.restoreBackup(backupId: backup.id, overwrite: false)
                    }
                }
            }
        } message: {
            Text("This will restore your data from the selected backup. Any newer data may be overwritten.")
        }
    }
    
    // MARK: - Subviews
    private var headerView: some View {
        HStack(spacing: 16) {
            // Sort dropdown
            Menu {
                ForEach(SortOption.allCases, id: \.self) { option in
                    Button {
                        selectedSortOption = option
                    } label: {
                        Label(option.rawValue, systemImage: option.systemImage)
                    }
                }
            } label: {
                Label(selectedSortOption.rawValue, systemImage: "arrow.up.arrow.down")
                    .frame(minWidth: 140)
            }
            .menuStyle(BorderlessButtonMenuStyle())
            
            Divider()
                .frame(height: 20)
            
            // Type filter
            Menu {
                Button("All Types") {
                    filterType = nil
                }
                Divider()
                Button("Full Backups") {
                    filterType = .full
                }
                Button("Incremental Backups") {
                    filterType = .incremental
                }
            } label: {
                Label(filterType?.rawValue.capitalized ?? "All Types", systemImage: "doc.badge.gearshape")
                    .frame(minWidth: 120)
            }
            .menuStyle(BorderlessButtonMenuStyle())
            
            Divider()
                .frame(height: 20)
            
            // Date filter
            Menu {
                ForEach(DateFilter.allCases, id: \.self) { filter in
                    Button {
                        dateFilter = filter
                        if filter == .custom {
                            showingDatePicker = true
                        }
                    } label: {
                        Label(filter.rawValue, systemImage: "calendar")
                    }
                }
            } label: {
                Label(dateFilter.rawValue, systemImage: "calendar")
                    .frame(minWidth: 120)
            }
            .menuStyle(BorderlessButtonMenuStyle())
            
            Spacer()
            
            // Backup count
            Text("\(sortedAndFilteredBackups.count) backups")
                .foregroundColor(.secondary)
                .font(.caption)
        }
        .padding()
    }
    
    private var emptyStateView: some View {
        VStack(spacing: 16) {
            Spacer()
            Image(systemName: "externaldrive.badge.exclamationmark")
                .font(.system(size: 64))
                .foregroundColor(.secondary)
            Text("No backups yet")
                .font(.title2)
            Text("Create your first backup to protect your data")
                .foregroundColor(.secondary)
            Button("Create Backup Now") {
                Task {
                    _ = await viewModel.createManualBackup(deviceId: deviceId)
                }
            }
            .buttonStyle(.borderedProminent)
            .keyboardShortcut("n", modifiers: .command)
            Spacer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
    
    private func errorBanner(error: BackupError) -> some View {
        HStack {
            Image(systemName: "exclamationmark.triangle.fill")
                .foregroundColor(.white)
            Text(error.localizedDescription)
                .foregroundColor(.white)
            Spacer()
            Button {
                viewModel.error = nil
            } label: {
                Image(systemName: "xmark.circle.fill")
                    .foregroundColor(.white)
            }
            .buttonStyle(.plain)
        }
        .padding()
        .background(Color.red)
        .transition(.move(edge: .bottom).combined(with: .opacity))
    }
    
    // MARK: - Computed Properties
    private var sortedAndFilteredBackups: [Backup] {
        var filtered = viewModel.backups
        
        // Type filter
        if let type = filterType {
            filtered = filtered.filter { $0.type == type }
        }
        
        // Date filter
        let now = Date()
        switch dateFilter {
        case .today:
            filtered = filtered.filter { Calendar.current.isDateInToday($0.timestamp) }
        case .week:
            if let weekAgo = Calendar.current.date(byAdding: .day, value: -7, to: now) {
                filtered = filtered.filter { $0.timestamp >= weekAgo }
            }
        case .month:
            if let monthAgo = Calendar.current.date(byAdding: .month, value: -1, to: now) {
                filtered = filtered.filter { $0.timestamp >= monthAgo }
            }
        case .custom:
            filtered = filtered.filter { $0.timestamp >= customStartDate && $0.timestamp <= customEndDate }
        case .all:
            break
        }
        
        // Sorting
        switch selectedSortOption {
        case .dateNewest:
            return filtered.sorted { $0.timestamp > $1.timestamp }
        case .dateOldest:
            return filtered.sorted { $0.timestamp < $1.timestamp }
        case .sizeSmallest:
            return filtered.sorted { $0.compressedSize < $1.compressedSize }
        case .sizeLargest:
            return filtered.sorted { $0.compressedSize > $1.compressedSize }
        }
    }
    
    // MARK: - Helper Methods
    private func loadMoreBackups() {
        Task {
            currentOffset += pageSize
            await viewModel.fetchBackups(deviceId: deviceId, limit: pageSize, offset: currentOffset)
            
            // Check if we've loaded all data
            if viewModel.backups.count < currentOffset + pageSize {
                hasMoreData = false
            }
        }
    }
    
    private func startRealTimeUpdates() {
        // Poll for updates every 30 seconds
        Timer.publish(every: 30, on: .main, in: .common)
            .autoconnect()
            .sink { _ in
                Task {
                    await viewModel.refreshStatus(deviceId: deviceId)
                    await viewModel.fetchBackups(deviceId: deviceId, limit: pageSize, offset: 0)
                }
            }
            .store(in: &viewModel.cancellables)
    }
}

// MARK: - Backup Row View
struct BackupRowView: View {
    let backup: Backup
    let isSelected: Bool
    let compressionRatio: Double
    let onSelect: () -> Void
    let onRestore: () -> Void
    let onDelete: () -> Void
    
    @State private var isHovering = false
    
    var body: some View {
        HStack(spacing: 12) {
            // Type icon
            Image(systemName: backup.type == .full ? "externaldrive.fill" : "externaldrive")
                .font(.title2)
                .foregroundColor(backup.type == .full ? .blue : .secondary)
                .frame(width: 32)
            
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Text(formatDate(backup.timestamp))
                        .font(.headline)
                    
                    // Status badge
                    statusBadge
                }
                
                HStack(spacing: 16) {
                    Label("\(formatBytes(backup.compressedSize))", systemImage: "doc.zipper")
                        .font(.caption)
                        .foregroundColor(.secondary)
                    
                    Text("\(Int(compressionRatio))% compressed")
                        .font(.caption)
                        .foregroundColor(.secondary)
                    
                    Text("\(backup.messageCount) messages")
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
            }
            
            Spacer()
            
            // Action buttons (visible on hover)
            if isHovering {
                HStack(spacing: 8) {
                    Button {
                        onRestore()
                    } label: {
                        Image(systemName: "arrow.counterclockwise.circle")
                    }
                    .buttonStyle(.plain)
                    .help("Restore from this backup")
                    
                    Button {
                        onDelete()
                    } label: {
                        Image(systemName: "trash")
                            .foregroundColor(.red)
                    }
                    .buttonStyle(.plain)
                    .help("Delete backup")
                }
                .transition(.opacity)
            }
        }
        .padding(12)
        .background(isSelected ? Color.accentColor.opacity(0.1) : Color.clear)
        .background(isHovering ? Color.gray.opacity(0.05) : Color.clear)
        .cornerRadius(8)
        .onHover { hovering in
            withAnimation(.easeInOut(duration: 0.15)) {
                isHovering = hovering
            }
        }
        .onTapGesture {
            onSelect()
        }
        .onTapGesture(count: 2) {
            onRestore()
        }
        .contextMenu {
            Button("Restore") {
                onRestore()
            }
            Button("View Details") {
                onSelect()
            }
            Divider()
            Button("Delete", role: .destructive) {
                onDelete()
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Backup from \(formatDate(backup.timestamp)), \(backup.type.rawValue), \(formatBytes(backup.compressedSize))")
        .accessibilityHint("Double tap to restore, swipe for more actions")
    }
    
    private var statusBadge: some View {
        Group {
            switch backup.status {
            case .valid:
                Label("Valid", systemImage: "checkmark.circle.fill")
                    .foregroundColor(.green)
                    .font(.caption2)
                    .labelStyle(.titleAndIcon)
            case .expired:
                Label("Expired", systemImage: "clock.badge.exclamationmark")
                    .foregroundColor(.orange)
                    .font(.caption2)
                    .labelStyle(.titleAndIcon)
            case .corrupted:
                Label("Corrupted", systemImage: "exclamationmark.triangle.fill")
                    .foregroundColor(.red)
                    .font(.caption2)
                    .labelStyle(.titleAndIcon)
            }
        }
    }
    
    private func formatDate(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.dateStyle = .medium
        formatter.timeStyle = .short
        return formatter.string(from: date)
    }
    
    private func formatBytes(_ bytes: Int) -> String {
        let formatter = ByteCountFormatter()
        formatter.countStyle = .file
        return formatter.string(fromByteCount: Int64(bytes))
    }
}