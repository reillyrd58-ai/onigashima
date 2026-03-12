import Foundation
import Combine

// MARK: - Models
struct Backup: Codable, Identifiable {
    let id: String
    let deviceId: String
    let timestamp: Date
    let size: Int
    let compressedSize: Int
    let type: BackupType
    let encryption: String
    let compression: String
    let messageCount: Int
    let configSize: Int
    let stateSize: Int
    let checksum: String
    let status: BackupStatus
}

enum BackupType: String, Codable {
    case full
    case incremental
}

enum BackupStatus: String, Codable {
    case valid
    case expired
    case corrupted
}

enum BackupError: LocalizedError {
    case networkError(String)
    case decodingError(String)
    case serverError(String)
    case unknown
    
    var errorDescription: String? {
        switch self {
        case .networkError(let message):
            return "Network error: \(message)"
        case .decodingError(let message):
            return "Decoding error: \(message)"
        case .serverError(let message):
            return "Server error: \(message)"
        case .unknown:
            return "An unknown error occurred"
        }
    }
}

// MARK: - API Response Models
struct BackupsResponse: Codable {
    let backups: [Backup]
    let total: Int
    let page: Int
    let limit: Int
}

struct BackupStatus: Codable {
    let totalSize: Int
    let backupCount: Int
    let averageSize: Int
    let compressionRatio: Double
    let lastBackupTime: Date?
}

// MARK: - View Model
@MainActor
class BackupViewModel: ObservableObject {
    // MARK: - Published Properties
    @Published var backups: [Backup] = []
    @Published var selectedBackup: Backup?
    @Published var isLoading = false
    @Published var error: BackupError?
    @Published var autoBackupEnabled = true
    @Published var retentionDays = 30
    @Published var backupStatus: BackupStatus?
    @Published var isRestoring = false
    @Published var isCreatingBackup = false
    
    // MARK: - Private Properties
    private let baseURL = "http://localhost:3000/api"
    private var cancellables = Set<AnyCancellable>()
    private var retryCount = 0
    private let maxRetries = 3
    private var loadingTask: Task<Void, Never>?
    
    // Cache
    private var backupCache: [String: Backup] = [:]
    private let cacheSize = 20
    
    // MARK: - Initialization
    init() {
        loadSettings()
    }
    
    deinit {
        loadingTask?.cancel()
    }
    
    // MARK: - Public Methods
    func fetchBackups(deviceId: String, limit: Int = 20, offset: Int = 0) async {
        isLoading = true
        error = nil
        
        do {
            let url = URL(string: "\(baseURL)/backups/\(deviceId)?limit=\(limit)&offset=\(offset)")!
            let (data, response) = try await URLSession.shared.data(from: url)
            
            guard let httpResponse = response as? HTTPURLResponse else {
                throw BackupError.networkError("Invalid response")
            }
            
            if httpResponse.statusCode != 200 {
                throw BackupError.serverError("Status code: \(httpResponse.statusCode)")
            }
            
            let decoder = JSONDecoder()
            decoder.dateDecodingStrategy = .iso8601
            let backupsResponse = try decoder.decode(BackupsResponse.self, from: data)
            
            if offset == 0 {
                self.backups = backupsResponse.backups
            } else {
                self.backups.append(contentsOf: backupsResponse.backups)
            }
            
            // Update cache
            for backup in backupsResponse.backups {
                backupCache[backup.id] = backup
                if backupCache.count > cacheSize {
                    let oldestId = backupCache.keys.sorted().first!
                    backupCache.removeValue(forKey: oldestId)
                }
            }
            
            isLoading = false
            retryCount = 0
            
        } catch let decodingError as DecodingError {
            await handleError(.decodingError(decodingError.localizedDescription))
        } catch {
            await handleError(.networkError(error.localizedDescription))
        }
    }
    
    func restoreBackup(backupId: String, overwrite: Bool) async -> Bool {
        isRestoring = true
        error = nil
        
        do {
            let url = URL(string: "\(baseURL)/backups/restore/\(backupId)")!
            var request = URLRequest(url: url)
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            
            let body = ["overwrite": overwrite]
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            
            let (_, response) = try await URLSession.shared.data(for: request)
            
            guard let httpResponse = response as? HTTPURLResponse else {
                throw BackupError.networkError("Invalid response")
            }
            
            isRestoring = false
            
            if httpResponse.statusCode == 200 {
                return true
            } else {
                throw BackupError.serverError("Restore failed: \(httpResponse.statusCode)")
            }
            
        } catch {
            isRestoring = false
            await handleError(.networkError(error.localizedDescription))
            return false
        }
    }
    
    func deleteBackup(backupId: String) async -> Bool {
        error = nil
        
        do {
            let url = URL(string: "\(baseURL)/backups/\(backupId)")!
            var request = URLRequest(url: url)
            request.httpMethod = "DELETE"
            
            let (_, response) = try await URLSession.shared.data(for: request)
            
            guard let httpResponse = response as? HTTPURLResponse else {
                throw BackupError.networkError("Invalid response")
            }
            
            if httpResponse.statusCode == 200 || httpResponse.statusCode == 204 {
                backups.removeAll { $0.id == backupId }
                backupCache.removeValue(forKey: backupId)
                return true
            } else {
                throw BackupError.serverError("Delete failed: \(httpResponse.statusCode)")
            }
            
        } catch {
            await handleError(.networkError(error.localizedDescription))
            return false
        }
    }
    
    func createManualBackup(deviceId: String) async -> Bool {
        isCreatingBackup = true
        error = nil
        
        do {
            let url = URL(string: "\(baseURL)/backups")!
            var request = URLRequest(url: url)
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            
            let body = ["deviceId": deviceId, "type": "manual"]
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            
            let (_, response) = try await URLSession.shared.data(for: request)
            
            guard let httpResponse = response as? HTTPURLResponse else {
                throw BackupError.networkError("Invalid response")
            }
            
            isCreatingBackup = false
            
            if httpResponse.statusCode == 200 || httpResponse.statusCode == 201 {
                // Refresh backups list
                await fetchBackups(deviceId: deviceId)
                return true
            } else {
                throw BackupError.serverError("Backup creation failed: \(httpResponse.statusCode)")
            }
            
        } catch {
            isCreatingBackup = false
            await handleError(.networkError(error.localizedDescription))
            return false
        }
    }
    
    func refreshStatus(deviceId: String) async {
        do {
            let url = URL(string: "\(baseURL)/backups/\(deviceId)/status")!
            let (data, response) = try await URLSession.shared.data(from: url)
            
            guard let httpResponse = response as? HTTPURLResponse,
                  httpResponse.statusCode == 200 else {
                throw BackupError.networkError("Invalid response")
            }
            
            let decoder = JSONDecoder()
            decoder.dateDecodingStrategy = .iso8601
            self.backupStatus = try decoder.decode(BackupStatus.self, from: data)
            
        } catch {
            // Status refresh failure is non-critical
            print("Failed to refresh status: \(error)")
        }
    }
    
    func calculateCompressionRatio(backup: Backup) -> Double {
        guard backup.size > 0 else { return 0 }
        return Double(backup.size - backup.compressedSize) / Double(backup.size) * 100
    }
    
    // MARK: - Private Methods
    private func handleError(_ error: BackupError) async {
        self.error = error
        isLoading = false
        
        // Retry logic with exponential backoff
        if retryCount < maxRetries {
            retryCount += 1
            let delay = pow(2.0, Double(retryCount))
            
            try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
            
            // Retry last operation - implementation would depend on tracking last operation
        }
    }
    
    private func loadSettings() {
        if let enabled = UserDefaults.standard.object(forKey: "autoBackupEnabled") as? Bool {
            autoBackupEnabled = enabled
        }
        if let days = UserDefaults.standard.object(forKey: "retentionDays") as? Int {
            retentionDays = days
        }
    }
    
    func saveSettings() {
        UserDefaults.standard.set(autoBackupEnabled, forKey: "autoBackupEnabled")
        UserDefaults.standard.set(retentionDays, forKey: "retentionDays")
    }
    
    func cancelAllRequests() {
        loadingTask?.cancel()
        cancellables.forEach { $0.cancel() }
        cancellables.removeAll()
    }
}