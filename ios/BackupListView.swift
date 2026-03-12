import SwiftUI

struct BackupListView: View {
    @StateObject private var viewModel = BackupViewModel()
    @State private var showingErrorAlert = false
    @State private var selectedBackup: Backup?
    @State private var isRefreshing = false
    @State private var showingDeleteConfirmation = false
    @State private var backupToDelete: Backup?
    
    var body: some View {
        NavigationView {
            ZStack {
                if viewModel.backups.isEmpty && !viewModel.isLoading {
                    emptyStateView
                } else {
                    backupsList
                }
                
                if viewModel.isLoading && viewModel.backups.isEmpty {
                    loadingView
                }
            }
            .navigationTitle("Backups")
            .navigationBarTitleDisplayMode(.large)
            .alert("Error", isPresented: $showingErrorAlert) {
                Button("Retry") {
                    Task {
                        await viewModel.fetchBackups(limit: 20, offset: 0)
                    }
                }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text(viewModel.error?.localizedDescription ?? "An unexpected error occurred")
            }
            .alert("Delete Backup", isPresented: $showingDeleteConfirmation) {
                Button("Delete", role: .destructive) {
                    if let backup = backupToDelete {
                        Task {
                            await viewModel.deleteBackup(backupId: backup.id)
                        }
                    }
                }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Are you sure you want to delete this backup? This action cannot be undone.")
            }
            .task {
                await viewModel.fetchBackups(limit: 20, offset: 0)
            }
        }
        .onChange(of: viewModel.error) { error in
            showingErrorAlert = error != nil
        }
    }
    
    private var emptyStateView: some View {
        VStack(spacing: 20) {
            Image(systemName: "externaldrive.badge.plus")
                .font(.system(size: 60))
                .foregroundColor(.secondary)
                .accessibilityHidden(true)
            
            Text("No backups yet")
                .font(.title2)
                .fontWeight(.semibold)
            
            Text("Your backups will appear here once created")
                .font(.body)
                .foregroundColor(.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 40)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(UIColor.systemBackground))
    }
    
    private var loadingView: some View {
        VStack(spacing: 20) {
            ProgressView()
                .scaleEffect(1.5)
                .padding()
            
            ForEach(0..<5) { _ in
                skeletonCard
            }
        }
        .padding()
    }
    
    private var skeletonCard: some View {
        HStack(alignment: .top, spacing: 16) {
            RoundedRectangle(cornerRadius: 8)
                .fill(Color(UIColor.systemGray5))
                .frame(width: 60, height: 60)
            
            VStack(alignment: .leading, spacing: 8) {
                RoundedRectangle(cornerRadius: 4)
                    .fill(Color(UIColor.systemGray5))
                    .frame(width: 200, height: 20)
                
                RoundedRectangle(cornerRadius: 4)
                    .fill(Color(UIColor.systemGray6))
                    .frame(width: 150, height: 16)
                
                RoundedRectangle(cornerRadius: 4)
                    .fill(Color(UIColor.systemGray6))
                    .frame(width: 100, height: 16)
            }
            
            Spacer()
        }
        .padding()
        .background(Color(UIColor.secondarySystemBackground))
        .cornerRadius(12)
    }
    
    private var backupsList: some View {
        ScrollView {
            LazyVStack(spacing: 12) {
                ForEach(viewModel.backups) { backup in
                    NavigationLink(destination: BackupDetailView(backup: backup, viewModel: viewModel)) {
                        backupCard(for: backup)
                    }
                    .buttonStyle(PlainButtonStyle())
                    .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                        Button(role: .destructive) {
                            backupToDelete = backup
                            showingDeleteConfirmation = true
                        } label: {
                            Label("Delete", systemImage: "trash")
                        }
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityLabel("\(backup.type.rawValue) backup from \(formatDate(backup.timestamp)). Size: \(formatBytes(backup.size)). Status: \(backup.status.rawValue)")
                    .accessibilityHint("Tap to view details. Swipe to delete.")
                }
                
                if viewModel.isLoading && !viewModel.backups.isEmpty {
                    ProgressView()
                        .padding()
                        .onAppear {
                            Task {
                                await viewModel.fetchBackups(
                                    limit: 20,
                                    offset: viewModel.backups.count
                                )
                            }
                        }
                }
            }
            .padding()
        }
        .refreshable {
            await viewModel.fetchBackups(limit: 20, offset: 0)
        }
        .background(Color(UIColor.systemGroupedBackground))
    }
    
    private func backupCard(for backup: Backup) -> some View {
        HStack(alignment: .top, spacing: 16) {
            // Icon
            ZStack {
                Circle()
                    .fill(backup.type == .full ? Color.blue.opacity(0.1) : Color.green.opacity(0.1))
                    .frame(width: 60, height: 60)
                
                Image(systemName: backup.type == .full ? "externaldrive.fill" : "arrow.triangle.2.circlepath")
                    .font(.title2)
                    .foregroundColor(backup.type == .full ? .blue : .green)
            }
            
            // Content
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(formatDate(backup.timestamp))
                        .font(.headline)
                    
                    Spacer()
                    
                    statusBadge(for: backup.status)
                }
                
                HStack {
                    Label(backup.type.rawValue.capitalized, systemImage: "tag")
                        .font(.caption)
                        .foregroundColor(.secondary)
                    
                    Text("•")
                        .foregroundColor(.secondary)
                    
                    Text(formatBytes(backup.size))
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
                
                if backup.compressedSize < backup.size {
                    let compressionRatio = Int(100 - (Double(backup.compressedSize) / Double(backup.size) * 100))
                    Text("\(compressionRatio)% compressed")
                        .font(.caption2)
                        .foregroundColor(.green)
                }
            }
            
            Spacer()
            
            Image(systemName: "chevron.right")
                .font(.caption)
                .foregroundColor(.tertiaryLabel)
        }
        .padding()
        .background(Color(UIColor.secondarySystemBackground))
        .cornerRadius(12)
        .overlay(
            RoundedRectangle(cornerRadius: 12)
                .stroke(Color(UIColor.separator), lineWidth: 0.5)
        )
    }
    
    private func statusBadge(for status: BackupStatus) -> some View {
        Group {
            switch status {
            case .valid:
                Label("Valid", systemImage: "checkmark.circle.fill")
                    .labelStyle(.iconOnly)
                    .foregroundColor(.green)
            case .expired:
                Label("Expired", systemImage: "exclamationmark.triangle.fill")
                    .labelStyle(.iconOnly)
                    .foregroundColor(.orange)
            case .corrupted:
                Label("Corrupted", systemImage: "xmark.circle.fill")
                    .labelStyle(.iconOnly)
                    .foregroundColor(.red)
            }
        }
        .font(.caption)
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

struct BackupListView_Previews: PreviewProvider {
    static var previews: some View {
        BackupListView()
    }
}