import SwiftUI

struct BackupDetailView: View {
    let backup: Backup
    @ObservedObject var viewModel: BackupViewModel
    @Environment(\.dismiss) private var dismiss
    
    @State private var showingRestoreConfirmation = false
    @State private var showingDeleteConfirmation = false
    @State private var showingOverwriteWarning = false
    @State private var isVerifying = false
    @State private var verificationResult: VerificationResult?
    @State private var isExporting = false
    @State private var exportProgress = 0.0
    @State private var showingExportSuccess = false
    @State private var restoreProgress = 0.0
    @State private var showingRestoreProgress = false
    
    enum VerificationResult {
        case success
        case failure(String)
    }
    
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                // Header section
                headerSection
                
                Divider()
                
                // Details grid
                detailsGrid
                
                Divider()
                
                // Storage information
                storageSection
                
                Divider()
                
                // Technical details
                technicalSection
                
                Divider()
                
                // Action buttons
                actionSection
                
                // Verification result
                if let result = verificationResult {
                    verificationResultView(result: result)
                }
            }
            .padding(24)
        }
        .frame(minWidth: 600, minHeight: 500)
        .navigationTitle("Backup Details")
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("Close") {
                    dismiss()
                }
            }
        }
        .sheet(isPresented: $showingRestoreProgress) {
            restoreProgressView
        }
        .alert("Restore Backup", isPresented: $showingRestoreConfirmation) {
            Button("Cancel", role: .cancel) { }
            Button("Restore and Overwrite") {
                performRestore(overwrite: true)
            }
            Button("Restore and Keep Newer") {
                performRestore(overwrite: false)
            }
        } message: {
            Text("This will restore all data from this backup. Choose how to handle any newer data on your device.")
        }
        .alert("Delete Backup", isPresented: $showingDeleteConfirmation) {
            Button("Cancel", role: .cancel) { }
            Button("Delete", role: .destructive) {
                Task {
                    if await viewModel.deleteBackup(backupId: backup.id) {
                        dismiss()
                    }
                }
            }
        } message: {
            Text("Are you sure you want to delete this backup? This action cannot be undone.")
        }
        .alert("Export Successful", isPresented: $showingExportSuccess) {
            Button("OK", role: .cancel) { }
        } message: {
            Text("Backup has been exported to your Downloads folder.")
        }
    }
    
    // MARK: - Sections
    private var headerSection: some View {
        HStack(alignment: .top) {
            // Icon
            Image(systemName: backup.type == .full ? "externaldrive.fill.badge.checkmark" : "externaldrive.badge.plus")
                .font(.system(size: 48))
                .foregroundColor(backup.type == .full ? .blue : .secondary)
            
            VStack(alignment: .leading, spacing: 8) {
                Text("Backup ID")
                    .font(.caption)
                    .foregroundColor(.secondary)
                
                Text(backup.id)
                    .font(.system(.body, design: .monospaced))
                    .textSelection(.enabled)
                
                HStack(spacing: 12) {
                    statusBadge
                    
                    Label(backup.type == .full ? "Full Backup" : "Incremental Backup", 
                          systemImage: backup.type == .full ? "circle.fill" : "circle.lefthalf.filled")
                        .font(.caption)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(backup.type == .full ? Color.blue.opacity(0.1) : Color.gray.opacity(0.1))
                        .cornerRadius(4)
                }
            }
            
            Spacer()
        }
    }
    
    private var detailsGrid: some View {
        LazyVGrid(columns: [
            GridItem(.flexible(), spacing: 16),
            GridItem(.flexible(), spacing: 16)
        ], spacing: 16) {
            DetailItem(
                title: "Created",
                value: formatDate(backup.timestamp),
                systemImage: "calendar"
            )
            
            DetailItem(
                title: "Size (Compressed)",
                value: formatBytes(backup.compressedSize),
                systemImage: "doc.zipper"
            )
            
            DetailItem(
                title: "Original Size",
                value: formatBytes(backup.size),
                systemImage: "doc"
            )
            
            DetailItem(
                title: "Compression Ratio",
                value: "\(Int(viewModel.calculateCompressionRatio(backup: backup)))%",
                systemImage: "percent"
            )
        }
    }
    
    private var storageSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Storage Breakdown")
                .font(.headline)
            
            VStack(spacing: 8) {
                StorageItem(
                    label: "Messages",
                    count: backup.messageCount,
                    size: backup.compressedSize * 6 / 10, // Approximate
                    totalSize: backup.compressedSize
                )
                
                StorageItem(
                    label: "Configuration",
                    count: nil,
                    size: backup.configSize,
                    totalSize: backup.compressedSize
                )
                
                StorageItem(
                    label: "State Data",
                    count: nil,
                    size: backup.stateSize,
                    totalSize: backup.compressedSize
                )
            }
        }
    }
    
    private var technicalSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Technical Details")
                .font(.headline)
            
            LazyVGrid(columns: [GridItem(.flexible(), alignment: .leading)], spacing: 8) {
                TechnicalDetailRow(label: "Encryption", value: backup.encryption)
                TechnicalDetailRow(label: "Compression", value: backup.compression)
                TechnicalDetailRow(label: "Checksum (SHA-256)", value: backup.checksum, monospaced: true)
                TechnicalDetailRow(label: "Device ID", value: backup.deviceId, monospaced: true)
            }
        }
    }
    
    private var actionSection: some View {
        VStack(spacing: 12) {
            HStack(spacing: 12) {
                Button {
                    showingRestoreConfirmation = true
                } label: {
                    Label("Restore from this Backup", systemImage: "arrow.counterclockwise.circle.fill")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .keyboardShortcut("r", modifiers: .command)
                .disabled(backup.status == .corrupted)
                
                Button {
                    Task {
                        await exportBackup()
                    }
                } label: {
                    Label("Export Backup", systemImage: "square.and.arrow.down")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
                .controlSize(.large)
                .keyboardShortcut("e", modifiers: .command)
                .disabled(isExporting)
            }
            
            HStack(spacing: 12) {
                Button {
                    Task {
                        await verifyBackupIntegrity()
                    }
                } label: {
                    Label("Verify Integrity", systemImage: "checkmark.shield")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
                .controlSize(.large)
                .disabled(isVerifying)
                
                Button {
                    showingDeleteConfirmation = true
                } label: {
                    Label("Delete Backup", systemImage: "trash")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
                .controlSize(.large)
                .keyboardShortcut(.delete, modifiers: .command)
                .foregroundColor(.red)
            }
        }
    }
    
    // MARK: - Helper Views
    private var statusBadge: some View {
        Group {
            switch backup.status {
            case .valid:
                Label("Valid", systemImage: "checkmark.seal.fill")
                    .foregroundColor(.green)
                    .font(.caption)
            case .expired:
                Label("Expired", systemImage: "clock.badge.exclamationmark.fill")
                    .foregroundColor(.orange)
                    .font(.caption)
            case .corrupted:
                Label("Corrupted", systemImage: "exclamationmark.octagon.fill")
                    .foregroundColor(.red)
                    .font(.caption)
            }
        }
    }
    
    private func verificationResultView(result: VerificationResult) -> some View {
        HStack {
            switch result {
            case .success:
                Image(systemName: "checkmark.circle.fill")
                    .foregroundColor(.green)
                Text("Backup integrity verified successfully")
                    .foregroundColor(.green)
            case .failure(let message):
                Image(systemName: "xmark.circle.fill")
                    .foregroundColor(.red)
                Text("Verification failed: \(message)")
                    .foregroundColor(.red)
            }
            Spacer()
        }
        .padding()
        .background(result.isSuccess ? Color.green.opacity(0.1) : Color.red.opacity(0.1))
        .cornerRadius(8)
        .transition(.scale.combined(with: .opacity))
    }
    
    private var restoreProgressView: some View {
        VStack(spacing: 24) {
            Text("Restoring Backup")
                .font(.title2)
                .fontWeight(.semibold)
            
            ProgressView(value: restoreProgress)
                .progressViewStyle(.linear)
                .frame(width: 300)
            
            Text("\(Int(restoreProgress * 100))%")
                .font(.system(.body, design: .monospaced))
            
            if restoreProgress >= 1.0 {
                Button("Done") {
                    showingRestoreProgress = false
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .padding(48)
        .frame(width: 400, height: 250)
    }
    
    // MARK: - Actions
    private func performRestore(overwrite: Bool) {
        showingRestoreProgress = true
        restoreProgress = 0.0
        
        Task {
            // Simulate progress
            for i in 1...10 {
                try? await Task.sleep(nanoseconds: 200_000_000)
                await MainActor.run {
                    restoreProgress = Double(i) / 10.0
                }
            }
            
            let success = await viewModel.restoreBackup(backupId: backup.id, overwrite: overwrite)
            
            await MainActor.run {
                if !success {
                    // Handle error
                    showingRestoreProgress = false
                }
            }
        }
    }
    
    private func verifyBackupIntegrity() async {
        isVerifying = true
        verificationResult = nil
        
        // Simulate verification
        try? await Task.sleep(nanoseconds: 1_500_000_000)
        
        // In real implementation, would call API to verify checksum
        let isValid = backup.status == .valid
        
        await MainActor.run {
            isVerifying = false
            withAnimation {
                verificationResult = isValid ? .success : .failure("Checksum mismatch")
            }
        }
    }
    
    private func exportBackup() async {
        isExporting = true
        exportProgress = 0.0
        
        // Simulate export progress
        for i in 1...10 {
            try? await Task.sleep(nanoseconds: 100_000_000)
            await MainActor.run {
                exportProgress = Double(i) / 10.0
            }
        }
        
        await MainActor.run {
            isExporting = false
            showingExportSuccess = true
        }
    }
    
    // MARK: - Helper Functions
    private func formatDate(_ date: Date) -> String {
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

// MARK: - Supporting Views
struct DetailItem: View {
    let title: String
    let value: String
    let systemImage: String
    
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Label(title, systemImage: systemImage)
                .font(.caption)
                .foregroundColor(.secondary)
            Text(value)
                .font(.body)
                .fontWeight(.medium)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct StorageItem: View {
    let label: String
    let count: Int?
    let size: Int
    let totalSize: Int
    
    private var percentage: Double {
        guard totalSize > 0 else { return 0 }
        return Double(size) / Double(totalSize)
    }
    
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(label)
                    .font(.subheadline)
                if let count = count {
                    Text("(\(count) items)")
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
                Spacer()
                Text(formatBytes(size))
                    .font(.subheadline)
                    .fontWeight(.medium)
            }
            
            GeometryReader { geometry in
                ZStack(alignment: .leading) {
                    Rectangle()
                        .fill(Color.gray.opacity(0.2))
                        .frame(height: 8)
                        .cornerRadius(4)
                    
                    Rectangle()
                        .fill(Color.accentColor)
                        .frame(width: geometry.size.width * percentage, height: 8)
                        .cornerRadius(4)
                }
            }
            .frame(height: 8)
        }
        .padding(.vertical, 4)
    }
    
    private func formatBytes(_ bytes: Int) -> String {
        let formatter = ByteCountFormatter()
        formatter.countStyle = .file
        return formatter.string(fromByteCount: Int64(bytes))
    }
}

struct TechnicalDetailRow: View {
    let label: String
    let value: String
    var monospaced: Bool = false
    
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .font(.caption)
                .foregroundColor(.secondary)
            Text(value)
                .font(monospaced ? .system(.caption, design: .monospaced) : .caption)
                .textSelection(.enabled)
                .lineLimit(1)
                .truncationMode(.middle)
        }
    }
}

// MARK: - Extensions
extension BackupDetailView.VerificationResult {
    var isSuccess: Bool {
        if case .success = self {
            return true
        }
        return false
    }
}