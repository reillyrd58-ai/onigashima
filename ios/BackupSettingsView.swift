import SwiftUI

struct BackupSettingsView: View {
    @ObservedObject var viewModel: BackupViewModel
    @AppStorage("autoBackupEnabled") private var autoBackupEnabled = true
    @AppStorage("retentionDays") private var retentionDays = 30
    
    @State private var isCreatingBackup = false
    @State private var showingAlert = false
    @State private var alertTitle = ""
    @State private var alertMessage = ""
    @State private var showingStorageWarning = false
    
    private let retentionOptions = [7, 14, 30, 90]
    
    var body: some View {
        NavigationView {
            ScrollView {
                VStack(spacing: 20) {
                    autoBackupSection
                    retentionPolicySection
                    storageInformationSection
                    aboutBackupsSection
                }
                .padding()
            }
            .navigationTitle("Backup Settings")
            .navigationBarTitleDisplayMode(.large)
            .background(Color(UIColor.systemGroupedBackground))
            .alert(alertTitle, isPresented: $showingAlert) {
                Button("OK") {}
            } message: {
                Text(alertMessage)
            }
            .alert("Storage Warning", isPresented: $showingStorageWarning) {
                Button("OK") {}
                Button("Manage Backups") {
                    // Navigate to backup list
                }
            } message: {
                Text("Your backup storage is over 80% full. Consider reducing retention period or deleting old backups.")
            }
            .task {
                await viewModel.refreshStatus()
                checkStorageWarning()
            }
            .overlay(
                Group {
                    if isCreatingBackup {
                        Color.black.opacity(0.3)
                            .ignoresSafeArea()
                            .overlay(
                                VStack(spacing: 16) {
                                    ProgressView()
                                        .scaleEffect(1.5)
                                    Text("Creating backup...")
                                        .font(.headline)
                                }
                                .padding(32)
                                .background(Color(UIColor.systemBackground))
                                .cornerRadius(16)
                            )
                    }
                }
            )
        }
    }
    
    private var autoBackupSection: some View {
        VStack(alignment: .leading, spacing: 16) {
            Label("Auto-backup", systemImage: "arrow.clockwise.circle.fill")
                .font(.headline)
                .foregroundColor(.primary)
            
            VStack(spacing: 12) {
                Toggle(isOn: $autoBackupEnabled) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Enable Auto-backup")
                            .font(.body)
                        if autoBackupEnabled {
                            Text(nextBackupTimeText)
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                    }
                }
                .onChange(of: autoBackupEnabled) { value in
                    viewModel.autoBackupEnabled = value
                    Task {
                        await viewModel.updateAutoBackupSetting(enabled: value)
                    }
                }
                
                Divider()
                
                Button {
                    Task {
                        await createManualBackup()
                    }
                } label: {
                    HStack {
                        Image(systemName: "plus.circle.fill")
                        Text("Create Backup Now")
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(isCreatingBackup)
            }
            .padding()
            .background(Color(UIColor.secondarySystemBackground))
            .cornerRadius(12)
        }
    }
    
    private var retentionPolicySection: some View {
        VStack(alignment: .leading, spacing: 16) {
            Label("Retention Policy", systemImage: "calendar.badge.clock")
                .font(.headline)
                .foregroundColor(.primary)
            
            VStack(spacing: 12) {
                HStack {
                    Text("Keep backups for")
                    
                    Spacer()
                    
                    Picker("Days", selection: $retentionDays) {
                        ForEach(retentionOptions, id: \.self) { days in
                            Text("\(days) days").tag(days)
                        }
                    }
                    .pickerStyle(MenuPickerStyle())
                    .onChange(of: retentionDays) { value in
                        viewModel.retentionDays = value
                        Task {
                            await viewModel.updateRetentionPolicy(days: value)
                        }
                    }
                }
                
                HStack {
                    Image(systemName: "info.circle")
                        .foregroundColor(.blue)
                        .font(.caption)
                    
                    Text(retentionInfoText)
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
                .padding(.top, 4)
            }
            .padding()
            .background(Color(UIColor.secondarySystemBackground))
            .cornerRadius(12)
        }
    }
    
    private var storageInformationSection: some View {
        VStack(alignment: .leading, spacing: 16) {
            Label("Storage Information", systemImage: "externaldrive.fill")
                .font(.headline)
                .foregroundColor(.primary)
            
            VStack(spacing: 16) {
                // Storage gauge
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text("Storage Used")
                            .font(.subheadline)
                        Spacer()
                        Text("\(formatBytes(viewModel.totalStorageSize)) / 5 GB")
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                    
                    GeometryReader { geometry in
                        ZStack(alignment: .leading) {
                            RoundedRectangle(cornerRadius: 8)
                                .fill(Color(UIColor.systemGray5))
                                .frame(height: 20)
                            
                            RoundedRectangle(cornerRadius: 8)
                                .fill(storageUsageColor)
                                .frame(width: min(geometry.size.width * storageUsagePercentage, geometry.size.width), height: 20)
                        }
                    }
                    .frame(height: 20)
                    
                    Text("\(Int(storageUsagePercentage * 100))% used")
                        .font(.caption2)
                        .foregroundColor(.secondary)
                }
                
                Divider()
                
                // Statistics
                VStack(spacing: 12) {
                    StatRow(
                        label: "Total Backups",
                        value: "\(viewModel.backups.count)",
                        icon: "square.stack.3d.up",
                        iconColor: .blue
                    )
                    
                    StatRow(
                        label: "Average Size",
                        value: formatBytes(averageBackupSize),
                        icon: "chart.bar.fill",
                        iconColor: .green
                    )
                    
                    StatRow(
                        label: "Compression Ratio",
                        value: "\(Int(viewModel.calculateCompressionRatio()))%",
                        icon: "square.compress",
                        iconColor: .orange
                    )
                    
                    if let lastBackup = viewModel.lastBackupTime {
                        StatRow(
                            label: "Last Backup",
                            value: relativeDateString(for: lastBackup),
                            icon: "clock.fill",
                            iconColor: .purple
                        )
                    }
                }
            }
            .padding()
            .background(Color(UIColor.secondarySystemBackground))
            .cornerRadius(12)
        }
    }
    
    private var aboutBackupsSection: some View {
        VStack(alignment: .leading, spacing: 16) {
            Label("About Backups", systemImage: "info.circle.fill")
                .font(.headline)
                .foregroundColor(.primary)
            
            VStack(alignment: .leading, spacing: 12) {
                InfoRow(icon: "lock.shield.fill", title: "Encryption", detail: "AES-256-GCM encryption protects your data")
                InfoRow(icon: "square.compress", title: "Compression", detail: "gzip compression saves 60-70% storage")
                InfoRow(icon: "clock.badge.checkmark", title: "Schedule", detail: "Auto-backup runs every 24 hours")
                InfoRow(icon: "trash.circle", title: "Auto-delete", detail: "Old backups removed after retention period")
            }
            .padding()
            .background(Color(UIColor.secondarySystemBackground))
            .cornerRadius(12)
        }
    }
    
    // MARK: - Helper Views and Functions
    
    private var nextBackupTimeText: String {
        if let lastBackup = viewModel.lastBackupTime {
            let nextBackup = lastBackup.addingTimeInterval(24 * 60 * 60)
            let formatter = DateFormatter()
            formatter.timeStyle = .short
            
            if Calendar.current.isDateInTomorrow(nextBackup) {
                return "Next backup: \(formatter.string(from: nextBackup)) tomorrow"
            } else if Calendar.current.isDateInToday(nextBackup) {
                return "Next backup: \(formatter.string(from: nextBackup)) today"
            } else {
                formatter.dateStyle = .short
                return "Next backup: \(formatter.string(from: nextBackup))"
            }
        } else {
            return "Next backup: In 24 hours"
        }
    }
    
    private var retentionInfoText: String {
        let estimatedCount = max(1, Int(Double(retentionDays) * 0.8))
        let estimatedSize = averageBackupSize * estimatedCount
        return "Approximately \(estimatedCount) backups, using ~\(formatBytes(estimatedSize))"
    }
    
    private var storageUsagePercentage: Double {
        let maxStorage = 5 * 1024 * 1024 * 1024 // 5GB
        return Double(viewModel.totalStorageSize) / Double(maxStorage)
    }
    
    private var storageUsageColor: Color {
        if storageUsagePercentage > 0.9 {
            return .red
        } else if storageUsagePercentage > 0.8 {
            return .orange
        } else {
            return .blue
        }
    }
    
    private var averageBackupSize: Int {
        guard !viewModel.backups.isEmpty else { return 0 }
        let totalSize = viewModel.backups.reduce(0) { $0 + $1.compressedSize }
        return totalSize / viewModel.backups.count
    }
    
    private func createManualBackup() async {
        isCreatingBackup = true
        
        do {
            try await viewModel.createManualBackup()
            alertTitle = "Success"
            alertMessage = "Backup created successfully!"
        } catch {
            alertTitle = "Error"
            alertMessage = error.localizedDescription
        }
        
        isCreatingBackup = false
        showingAlert = true
    }
    
    private func checkStorageWarning() {
        if storageUsagePercentage > 0.8 {
            showingStorageWarning = true
        }
    }
    
    private func formatBytes(_ bytes: Int) -> String {
        let formatter = ByteCountFormatter()
        formatter.countStyle = .file
        return formatter.string(fromByteCount: Int64(bytes))
    }
    
    private func relativeDateString(for date: Date) -> String {
        let formatter = RelativeDateTimeFormatter()
        formatter.unitsStyle = .abbreviated
        return formatter.localizedString(for: date, relativeTo: Date())
    }
}

struct StatRow: View {
    let label: String
    let value: String
    let icon: String
    let iconColor: Color
    
    var body: some View {
        HStack {
            Image(systemName: icon)
                .foregroundColor(iconColor)
                .frame(width: 24)
            
            Text(label)
                .foregroundColor(.secondary)
            
            Spacer()
            
            Text(value)
                .fontWeight(.medium)
        }
        .font(.subheadline)
    }
}

struct InfoRow: View {
    let icon: String
    let title: String
    let detail: String
    
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon)
                .foregroundColor(.accentColor)
                .frame(width: 24)
            
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.subheadline)
                    .fontWeight(.medium)
                
                Text(detail)
                    .font(.caption)
                    .foregroundColor(.secondary)
            }
        }
    }
}