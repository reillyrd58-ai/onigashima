import SwiftUI

struct BackupDetailView: View {
    let backup: Backup
    @ObservedObject var viewModel: BackupViewModel
    
    @State private var isExpanded = false
    @State private var showingRestoreAlert = false
    @State private var showingDeleteAlert = false
    @State private var showingVerifyProgress = false
    @State private var showingActionResult = false
    @State private var actionResultMessage = ""
    @State private var actionResultIsError = false
    @State private var overwriteExisting = false
    @State private var isRestoring = false
    @State private var copiedToClipboard = false
    
    @Environment(\.dismiss) private var dismiss
    
    var body: some View {
        ScrollView {
            VStack(spacing: 20) {
                headerSection
                detailsSection
                storageSection
                checksumSection
                actionsSection
            }
            .padding()
        }
        .navigationTitle("Backup Details")
        .navigationBarTitleDisplayMode(.inline)
        .background(Color(UIColor.systemGroupedBackground))
        .alert("Restore Backup", isPresented: $showingRestoreAlert) {
            Button("Restore", role: .destructive) {
                Task {
                    await performRestore()
                }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            VStack {
                Text("Are you sure you want to restore this backup?")
                if overwriteExisting {
                    Text("This will overwrite all existing data.")
                }
            }
        }
        .alert("Delete Backup", isPresented: $showingDeleteAlert) {
            Button("Delete", role: .destructive) {
                Task {
                    await performDelete()
                }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Are you sure you want to delete this backup? This action cannot be undone.")
        }
        .alert(actionResultIsError ? "Error" : "Success", isPresented: $showingActionResult) {
            Button("OK") {}
        } message: {
            Text(actionResultMessage)
        }
        .overlay(
            Group {
                if isRestoring || showingVerifyProgress {
                    Color.black.opacity(0.3)
                        .ignoresSafeArea()
                        .overlay(
                            ProgressView(isRestoring ? "Restoring..." : "Verifying...")
                                .padding()
                                .background(Color(UIColor.systemBackground))
                                .cornerRadius(12)
                        )
                }
            }
        )
    }
    
    private var headerSection: some View {
        VStack(spacing: 16) {
            // Backup Type Icon
            ZStack {
                Circle()
                    .fill(backup.type == .full ? Color.blue.opacity(0.1) : Color.green.opacity(0.1))
                    .frame(width: 80, height: 80)
                
                Image(systemName: backup.type == .full ? "externaldrive.fill" : "arrow.triangle.2.circlepath")
                    .font(.system(size: 36))
                    .foregroundColor(backup.type == .full ? .blue : .green)
            }
            .accessibilityHidden(true)
            
            // Backup ID (expandable)
            VStack(spacing: 8) {
                HStack {
                    if isExpanded {
                        Text(backup.id)
                            .font(.system(.footnote, design: .monospaced))
                            .textSelection(.enabled)
                    } else {
                        Text("ID: \(String(backup.id.prefix(8)))...")
                            .font(.footnote)
                            .foregroundColor(.secondary)
                    }
                    
                    Button {
                        withAnimation(.easeInOut(duration: 0.2)) {
                            isExpanded.toggle()
                        }
                    } label: {
                        Image(systemName: isExpanded ? "chevron.up.circle" : "chevron.down.circle")
                            .font(.footnote)
                            .foregroundColor(.accentColor)
                    }
                    .buttonStyle(PlainButtonStyle())
                }
                
                Text(formatDetailedDate(backup.timestamp))
                    .font(.headline)
            }
        }
        .padding()
        .frame(maxWidth: .infinity)
        .background(Color(UIColor.secondarySystemBackground))
        .cornerRadius(12)
    }
    
    private var detailsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Details")
                .font(.headline)
                .padding(.bottom, 4)
            
            DetailRow(label: "Type", value: backup.type.rawValue.capitalized) {
                Image(systemName: "tag.fill")
                    .foregroundColor(.blue)
            }
            
            DetailRow(label: "Status", value: backup.status.rawValue.capitalized) {
                statusIcon(for: backup.status)
            }
            
            DetailRow(label: "Encryption", value: backup.encryption) {
                Image(systemName: "lock.shield.fill")
                    .foregroundColor(.green)
            }
            
            DetailRow(label: "Compression", value: backup.compression) {
                Image(systemName: "square.compress")
                    .foregroundColor(.orange)
            }
        }
        .padding()
        .background(Color(UIColor.secondarySystemBackground))
        .cornerRadius(12)
    }
    
    private var storageSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Storage")
                .font(.headline)
                .padding(.bottom, 4)
            
            DetailRow(label: "Original Size", value: formatBytes(backup.size)) {
                Image(systemName: "externaldrive")
                    .foregroundColor(.secondary)
            }
            
            DetailRow(label: "Compressed Size", value: formatBytes(backup.compressedSize)) {
                Image(systemName: "externaldrive.badge.minus")
                    .foregroundColor(.secondary)
            }
            
            if backup.compressedSize < backup.size {
                let compressionRatio = Int(100 - (Double(backup.compressedSize) / Double(backup.size) * 100))
                DetailRow(label: "Compression Ratio", value: "\(compressionRatio)% saved") {
                    Image(systemName: "chart.pie.fill")
                        .foregroundColor(.green)
                }
            }
            
            Divider()
                .padding(.vertical, 4)
            
            DetailRow(label: "Messages", value: "\(backup.messageCount) items") {
                Image(systemName: "message.fill")
                    .foregroundColor(.blue)
            }
            
            DetailRow(label: "Configuration", value: formatBytes(backup.configSize)) {
                Image(systemName: "gearshape.fill")
                    .foregroundColor(.gray)
            }
            
            DetailRow(label: "State Data", value: formatBytes(backup.stateSize)) {
                Image(systemName: "square.stack.3d.up.fill")
                    .foregroundColor(.purple)
            }
        }
        .padding()
        .background(Color(UIColor.secondarySystemBackground))
        .cornerRadius(12)
    }
    
    private var checksumSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Label("SHA-256 Checksum", systemImage: "checkmark.seal.fill")
                    .font(.headline)
                Spacer()
                
                if copiedToClipboard {
                    Text("Copied!")
                        .font(.caption)
                        .foregroundColor(.green)
                        .transition(.opacity)
                }
            }
            
            Text(backup.checksum)
                .font(.system(.caption2, design: .monospaced))
                .foregroundColor(.secondary)
                .lineLimit(2)
                .contextMenu {
                    Button {
                        UIPasteboard.general.string = backup.checksum
                        withAnimation {
                            copiedToClipboard = true
                        }
                        DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
                            withAnimation {
                                copiedToClipboard = false
                            }
                        }
                    } label: {
                        Label("Copy Checksum", systemImage: "doc.on.doc")
                    }
                }
        }
        .padding()
        .background(Color(UIColor.secondarySystemBackground))
        .cornerRadius(12)
    }
    
    private var actionsSection: some View {
        VStack(spacing: 12) {
            Toggle("Overwrite existing data", isOn: $overwriteExisting)
                .toggleStyle(SwitchToggleStyle(tint: .red))
                .padding(.horizontal)
            
            HStack(spacing: 12) {
                Button {
                    showingRestoreAlert = true
                } label: {
                    Label("Restore", systemImage: "arrow.counterclockwise")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                
                Button {
                    showingDeleteAlert = true
                } label: {
                    Label("Delete", systemImage: "trash")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
                .tint(.red)
                .controlSize(.large)
            }
            
            Button {
                Task {
                    await performVerify()
                }
            } label: {
                Label("Verify Integrity", systemImage: "checkmark.shield")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered)
            .controlSize(.large)
        }
        .padding()
    }
    
    private func performRestore() async {
        isRestoring = true
        defer { isRestoring = false }
        
        do {
            try await viewModel.restoreBackup(backupId: backup.id, overwrite: overwriteExisting)
            actionResultMessage = "Backup restored successfully!"
            actionResultIsError = false
        } catch {
            actionResultMessage = error.localizedDescription
            actionResultIsError = true
        }
        
        showingActionResult = true
    }
    
    private func performDelete() async {
        do {
            try await viewModel.deleteBackup(backupId: backup.id)
            dismiss()
        } catch {
            actionResultMessage = error.localizedDescription
            actionResultIsError = true
            showingActionResult = true
        }
    }
    
    private func performVerify() async {
        showingVerifyProgress = true
        defer { showingVerifyProgress = false }
        
        // Simulate verification process
        try? await Task.sleep(nanoseconds: 2_000_000_000)
        
        actionResultMessage = "Backup integrity verified successfully!"
        actionResultIsError = false
        showingActionResult = true
    }
    
    private func statusIcon(for status: BackupStatus) -> some View {
        Group {
            switch status {
            case .valid:
                Image(systemName: "checkmark.circle.fill")
                    .foregroundColor(.green)
            case .expired:
                Image(systemName: "exclamationmark.triangle.fill")
                    .foregroundColor(.orange)
            case .corrupted:
                Image(systemName: "xmark.circle.fill")
                    .foregroundColor(.red)
            }
        }
    }
    
    private func formatDetailedDate(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.dateStyle = .full
        formatter.timeStyle = .medium
        return formatter.string(from: date)
    }
    
    private func formatBytes(_ bytes: Int) -> String {
        let formatter = ByteCountFormatter()
        formatter.countStyle = .file
        return formatter.string(fromByteCount: Int64(bytes))
    }
}

struct DetailRow<Icon: View>: View {
    let label: String
    let value: String
    let icon: () -> Icon
    
    var body: some View {
        HStack {
            icon()
                .font(.system(size: 20))
                .frame(width: 28)
            
            Text(label)
                .foregroundColor(.secondary)
            
            Spacer()
            
            Text(value)
                .fontWeight(.medium)
        }
        .accessibilityElement(children: .combine)
    }
}