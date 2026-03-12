import SwiftUI
import Combine

struct BackupSettingsView: View {
    @ObservedObject var viewModel: BackupViewModel
    @State private var deviceId: String
    @State private var showingClearAllAlert = false
    @State private var showingExportAlert = false
    @State private var exportPath = ""
    @State private var isCreatingBackup = false
    @State private var showingEncryptionWarning = false
    @State private var showingLowStorageWarning = false
    @State private var nextBackupTime: Date?
    @State private var storageWarningThreshold: Double = 0.9 // 90% full
    
    private let retentionOptions = [7, 14, 30, 90]
    
    init(viewModel: BackupViewModel, deviceId: String) {
        self.viewModel = viewModel
        self._deviceId = State(initialValue: deviceId)
    }
    
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                // Auto-backup section
                autoBackupSection
                
                Divider()
                
                // Retention policy section
                retentionPolicySection
                
                Divider()
                
                // Storage information section
                storageInfoSection
                
                Divider()
                
                // Manual backup section
                manualBackupSection
                
                Divider()
                
                // Advanced settings section
                advancedSettingsSection
                
                // Warnings
                if showingEncryptionWarning {
                    encryptionWarningBanner
                }
                
                if showingLowStorageWarning {
                    lowStorageWarningBanner
                }
            }
            .padding(24)
        }
        .frame(minWidth: 600, minHeight: 500)
        .navigationTitle("Backup Settings")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button("Save") {
                    viewModel.saveSettings()
                }
                .keyboardShortcut("s", modifiers: .command)
                .disabled(!hasChanges)
            }
        }
        .onAppear {
            Task {
                await viewModel.refreshStatus(deviceId: deviceId)
                calculateNextBackupTime()
                checkStorageSpace()
            }
        }
        .alert("Clear All Backups", isPresented: $showingClearAllAlert) {
            Button("Cancel", role: .cancel) { }
            Button("Clear All", role: .destructive) {
                Task {
                    await clearAllBackups()
                }
            }
        } message: {
            Text("This will permanently delete all backups for this device. This action cannot be undone.")
        }
        .alert("Export Settings", isPresented: $showingExportAlert) {
            Button("OK") { }
        } message: {
            Text("Settings exported to: \(exportPath)")
        }
    }
    
    // MARK: - Sections
    private var autoBackupSection: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Label("Automatic Backups", systemImage: "clock.arrow.2.circlepath")
                    .font(.headline)
                Spacer()
                Toggle("", isOn: $viewModel.autoBackupEnabled)
                    .toggleStyle(.switch)
                    .onChange(of: viewModel.autoBackupEnabled) { _ in
                        calculateNextBackupTime()
                    }
            }
            
            if viewModel.autoBackupEnabled {
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Image(systemName: "calendar.badge.clock")
                            .foregroundColor(.secondary)
                        Text("Next backup scheduled:")
                            .foregroundColor(.secondary)
                        if let nextTime = nextBackupTime {
                            Text(formatNextBackupTime(nextTime))
                                .fontWeight(.medium)
                        } else {
                            Text("Calculating...")
                                .foregroundColor(.secondary)
                        }
                    }
                    .font(.caption)
                    
                    Text("Backups run automatically every 24 hours when your device is idle")
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
                .padding(.leading, 24)
            }
        }
    }
    
    private var retentionPolicySection: some View {
        VStack(alignment: .leading, spacing: 16) {
            Label("Retention Policy", systemImage: "calendar.badge.minus")
                .font(.headline)
            
            HStack {
                Text("Keep backups for")
                Picker("", selection: $viewModel.retentionDays) {
                    ForEach(retentionOptions, id: \.self) { days in
                        Text("\(days) days").tag(days)
                    }
                }
                .pickerStyle(.menu)
                .frame(width: 120)
                
                Spacer()
                
                Text("Older backups will be automatically deleted")
                    .font(.caption)
                    .foregroundColor(.secondary)
            }
            
            // Visual retention timeline
            RetentionTimelineView(days: viewModel.retentionDays)
                .frame(height: 40)
        }
    }
    
    private var storageInfoSection: some View {
        VStack(alignment: .leading, spacing: 16) {
            Label("Storage Information", systemImage: "externaldrive")
                .font(.headline)
            
            if let status = viewModel.backupStatus {
                VStack(alignment: .leading, spacing: 12) {
                    StorageInfoRow(
                        label: "Total backup size",
                        value: formatBytes(status.totalSize),
                        detail: "\(status.backupCount) backups"
                    )
                    
                    StorageInfoRow(
                        label: "Average backup size",
                        value: formatBytes(status.averageSize),
                        detail: nil
                    )
                    
                    StorageInfoRow(
                        label: "Compression efficiency",
                        value: "\(Int(status.compressionRatio * 100))%",
                        detail: "Typical: 60-70%"
                    )
                    
                    if let lastBackup = status.lastBackupTime {
                        StorageInfoRow(
                            label: "Last successful backup",
                            value: formatRelativeTime(lastBackup),
                            detail: formatDate(lastBackup)
                        )
                    }
                    
                    // Storage usage bar
                    StorageUsageBar(
                        usedSpace: status.totalSize,
                        totalSpace: getAvailableSpace(),
                        warningThreshold: storageWarningThreshold
                    )
                }
            } else {
                ProgressView()
                    .progressViewStyle(CircularProgressViewStyle())
                    .frame(maxWidth: .infinity)
            }
        }
    }
    
    private var manualBackupSection: some View {
        VStack(alignment: .leading, spacing: 16) {
            Label("Manual Backup", systemImage: "plus.circle")
                .font(.headline)
            
            HStack {
                Text("Create a backup right now")
                    .foregroundColor(.secondary)
                
                Spacer()
                
                Button {
                    Task {
                        await createManualBackup()
                    }
                } label: {
                    Label("Create Backup Now", systemImage: "arrow.clockwise.circle.fill")
                }
                .buttonStyle(.borderedProminent)
                .disabled(isCreatingBackup || viewModel.isCreatingBackup)
                .keyboardShortcut("b", modifiers: [.command, .shift])
            }
            
            if isCreatingBackup || viewModel.isCreatingBackup {
                HStack {
                    ProgressView()
                        .progressViewStyle(CircularProgressViewStyle())
                        .scaleEffect(0.8)
                    Text("Creating backup...")
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
                .padding(.top, 4)
            }
        }
    }
    
    private var advancedSettingsSection: some View {
        VStack(alignment: .leading, spacing: 16) {
            Label("Advanced Settings", systemImage: "gearshape.2")
                .font(.headline)
            
            VStack(spacing: 12) {
                // Export settings
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Export backup settings")
                        Text("Save current settings to a file")
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                    
                    Spacer()
                    
                    Button {
                        exportSettings()
                    } label: {
                        Label("Export", systemImage: "square.and.arrow.up")
                    }
                    .buttonStyle(.bordered)
                }
                
                Divider()
                
                // Clear all backups
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Clear all backups")
                            .foregroundColor(.red)
                        Text("Permanently delete all backup data")
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                    
                    Spacer()
                    
                    Button {
                        showingClearAllAlert = true
                    } label: {
                        Label("Clear All", systemImage: "trash")
                            .foregroundColor(.red)
                    }
                    .buttonStyle(.bordered)
                }
            }
        }
    }
    
    // MARK: - Warning Banners
    private var encryptionWarningBanner: some View {
        HStack {
            Image(systemName: "lock.trianglebadge.exclamationmark")
                .foregroundColor(.orange)
            VStack(alignment: .leading, spacing: 2) {
                Text("Encryption Key Not Set")
                    .fontWeight(.medium)
                Text("Your backups may not be properly encrypted. Check your configuration.")
                    .font(.caption)
            }
            Spacer()
            Button("Dismiss") {
                showingEncryptionWarning = false
            }
            .buttonStyle(.plain)
        }
        .padding()
        .background(Color.orange.opacity(0.1))
        .cornerRadius(8)
        .transition(.move(edge: .top).combined(with: .opacity))
    }
    
    private var lowStorageWarningBanner: some View {
        HStack {
            Image(systemName: "externaldrive.badge.exclamationmark")
                .foregroundColor(.red)
            VStack(alignment: .leading, spacing: 2) {
                Text("Low Storage Space")
                    .fontWeight(.medium)
                Text("You're running low on storage. Consider deleting old backups.")
                    .font(.caption)
            }
            Spacer()
            Button("Manage") {
                // Navigate to backup list
            }
            .buttonStyle(.bordered)
        }
        .padding()
        .background(Color.red.opacity(0.1))
        .cornerRadius(8)
        .transition(.move(edge: .top).combined(with: .opacity))
    }
    
    // MARK: - Helper Methods
    private var hasChanges: Bool {
        // Check if settings have been modified
        let savedAutoBackup = UserDefaults.standard.object(forKey: "autoBackupEnabled") as? Bool ?? true
        let savedRetention = UserDefaults.standard.object(forKey: "retentionDays") as? Int ?? 30
        
        return viewModel.autoBackupEnabled != savedAutoBackup ||
               viewModel.retentionDays != savedRetention
    }
    
    private func calculateNextBackupTime() {
        guard viewModel.autoBackupEnabled else {
            nextBackupTime = nil
            return
        }
        
        // Calculate next backup time (24 hours from last or now)
        if let lastBackup = viewModel.backupStatus?.lastBackupTime {
            nextBackupTime = Calendar.current.date(byAdding: .hour, value: 24, to: lastBackup)
        } else {
            nextBackupTime = Calendar.current.date(byAdding: .hour, value: 24, to: Date())
        }
    }
    
    private func checkStorageSpace() {
        if let status = viewModel.backupStatus {
            let usageRatio = Double(status.totalSize) / Double(getAvailableSpace())
            showingLowStorageWarning = usageRatio > storageWarningThreshold
        }
        
        // Check encryption key
        showingEncryptionWarning = !isEncryptionKeySet()
    }
    
    private func createManualBackup() async {
        isCreatingBackup = true
        let success = await viewModel.createManualBackup(deviceId: deviceId)
        isCreatingBackup = false
        
        if success {
            // Refresh status
            await viewModel.refreshStatus(deviceId: deviceId)
        }
    }
    
    private func clearAllBackups() async {
        // Implementation would call API to delete all backups
        let backupIds = viewModel.backups.map { $0.id }
        for id in backupIds {
            _ = await viewModel.deleteBackup(backupId: id)
        }
        
        // Refresh
        await viewModel.fetchBackups(deviceId: deviceId)
        await viewModel.refreshStatus(deviceId: deviceId)
    }
    
    private func exportSettings() {
        let settings = [
            "autoBackupEnabled": viewModel.autoBackupEnabled,
            "retentionDays": viewModel.retentionDays,
            "deviceId": deviceId,
            "exportDate": Date().timeIntervalSince1970
        ] as [String : Any]
        
        if let data = try? JSONSerialization.data(withJSONObject: settings, options: .prettyPrinted) {
            // Save to file
            let documentsPath = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first!
            let filePath = documentsPath.appendingPathComponent("backup-settings-\(Date().timeIntervalSince1970).json")
            
            do {
                try data.write(to: filePath)
                exportPath = filePath.path
                showingExportAlert = true
            } catch {
                print("Failed to export settings: \(error)")
            }
        }
    }
    
    private func getAvailableSpace() -> Int {
        // Mock implementation - would check actual disk space
        return 100_000_000_000 // 100 GB
    }
    
    private func isEncryptionKeySet() -> Bool {
        // Mock implementation - would check if encryption key is configured
        return true
    }
    
    // MARK: - Formatting
    private func formatBytes(_ bytes: Int) -> String {
        let formatter = ByteCountFormatter()
        formatter.countStyle = .file
        return formatter.string(fromByteCount: Int64(bytes))
    }
    
    private func formatDate(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.dateStyle = .medium
        formatter.timeStyle = .short
        return formatter.string(from: date)
    }
    
    private func formatRelativeTime(_ date: Date) -> String {
        let formatter = RelativeDateTimeFormatter()
        formatter.unitsStyle = .full
        return formatter.localizedString(for: date, relativeTo: Date())
    }
    
    private func formatNextBackupTime(_ date: Date) -> String {
        let formatter = RelativeDateTimeFormatter()
        formatter.unitsStyle = .full
        return formatter.localizedString(for: date, relativeTo: Date())
    }
}

// MARK: - Supporting Views
struct StorageInfoRow: View {
    let label: String
    let value: String
    let detail: String?
    
    var body: some View {
        HStack {
            Text(label)
                .foregroundColor(.secondary)
            Spacer()
            VStack(alignment: .trailing, spacing: 2) {
                Text(value)
                    .fontWeight(.medium)
                if let detail = detail {
                    Text(detail)
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
            }
        }
    }
}

struct RetentionTimelineView: View {
    let days: Int
    
    var body: some View {
        GeometryReader { geometry in
            ZStack(alignment: .leading) {
                // Background
                RoundedRectangle(cornerRadius: 4)
                    .fill(Color.gray.opacity(0.2))
                
                // Active retention period
                RoundedRectangle(cornerRadius: 4)
                    .fill(Color.green.opacity(0.6))
                    .frame(width: geometry.size.width * (Double(days) / 90.0))
                
                // Markers
                HStack(spacing: 0) {
                    ForEach([7, 14, 30, 90], id: \.self) { day in
                        Spacer()
                            .frame(width: geometry.size.width * (Double(day) / 90.0) - 2)
                        
                        VStack {
                            Rectangle()
                                .fill(Color.primary)
                                .frame(width: 2, height: 8)
                            Text("\(day)d")
                                .font(.caption2)
                                .foregroundColor(.secondary)
                        }
                        
                        if day < 90 {
                            Spacer()
                        }
                    }
                }
            }
        }
    }
}

struct StorageUsageBar: View {
    let usedSpace: Int
    let totalSpace: Int
    let warningThreshold: Double
    
    private var usageRatio: Double {
        guard totalSpace > 0 else { return 0 }
        return Double(usedSpace) / Double(totalSpace)
    }
    
    private var barColor: Color {
        if usageRatio > warningThreshold {
            return .red
        } else if usageRatio > 0.7 {
            return .orange
        } else {
            return .green
        }
    }
    
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text("Storage usage")
                    .font(.caption)
                    .foregroundColor(.secondary)
                Spacer()
                Text("\(Int(usageRatio * 100))%")
                    .font(.caption)
                    .fontWeight(.medium)
                    .foregroundColor(barColor)
            }
            
            GeometryReader { geometry in
                ZStack(alignment: .leading) {
                    RoundedRectangle(cornerRadius: 4)
                        .fill(Color.gray.opacity(0.2))
                    
                    RoundedRectangle(cornerRadius: 4)
                        .fill(barColor)
                        .frame(width: geometry.size.width * usageRatio)
                }
            }
            .frame(height: 8)
        }
    }
}