import Foundation
import SwiftUI

@MainActor
class BackupViewModel: ObservableObject {
    @Published var backups: [Backup] = []
    @Published var selectedBackup: Backup?
    @Published var isLoading = false
    @Published var error: BackupError?
    @Published var autoBackupEnabled = true
    @Published var retentionDays = 30
    @Published var lastBackupTime: Date?
    @Published var totalStorageSize: Int = 0
    
    private var currentTask: Task<Void, Never>?
    private let baseURL = "https://api.example.com"
    private let deviceId = UIDevice.current.identifierForVendor?.uuidString ?? "unknown"
    
    private var urlSession: URLSession = {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 30
        config.timeoutIntervalForResource = 60
        return URLSession(configuration: config)
    }()
    
    deinit {
        currentTask?.cancel()
    }
    
    func fetchBackups(limit: Int, offset: Int) async {
        guard !isLoading else { return }
        
        isLoading = true
        error = nil
        currentTask?.cancel()
        
        currentTask = Task {
            do {
                let url = URL(string: "\(baseURL)/backups/\(deviceId)?limit=\(limit)&offset=\(offset)")!
                let (data, response) = try await urlSession.data(from: url)
                
                guard let httpResponse = response as? HTTPURLResponse else {
                    throw BackupError.networkError("Invalid response")
                }
                
                if httpResponse.statusCode >= 400 {
                    throw BackupError.serverError("Server error: \(httpResponse.statusCode)")
                }
                
                let decoder = JSONDecoder()
                decoder.dateDecodingStrategy = .iso8601
                
                let fetchedBackups = try decoder.decode([Backup].self, from: data)
                
                if offset == 0 {
                    self.backups = fetchedBackups
                } else {
                    self.backups.append(contentsOf: fetchedBackups)
                }
                
                // Update storage size
                self.totalStorageSize = backups.reduce(0) { $0 + $1.compressedSize }
                
                // Update last backup time
                if let mostRecent = backups.first {
                    self.lastBackupTime = mostRecent.timestamp
                }
                
            } catch let decodingError as DecodingError {
                self.error = BackupError.decodingError("Failed to parse response: \(decodingError.localizedDescription)")
            } catch let backupError as BackupError {
                self.error = backupError
            } catch {
                self.error = BackupError.networkError(error.localizedDescription)
            }
            
            isLoading = false
        }
    }
    
    func restoreBackup(backupId: String, overwrite: Bool) async throws {
        let url = URL(string: "\(baseURL)/backups/\(deviceId)/\(backupId)/restore")!
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        
        let body = ["overwrite": overwrite]
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        
        let (_, response) = try await urlSession.data(for: request)
        
        guard let httpResponse = response as? HTTPURLResponse else {
            throw BackupError.networkError("Invalid response")
        }
        
        if httpResponse.statusCode >= 400 {
            throw BackupError.serverError("Failed to restore backup")
        }
    }
    
    func deleteBackup(backupId: String) async throws {
        let url = URL(string: "\(baseURL)/backups/\(deviceId)/\(backupId)")!
        var request = URLRequest(url: url)
        request.httpMethod = "DELETE"
        
        let (_, response) = try await urlSession.data(for: request)
        
        guard let httpResponse = response as? HTTPURLResponse else {
            throw BackupError.networkError("Invalid response")
        }
        
        if httpResponse.statusCode >= 400 {
            throw BackupError.serverError("Failed to delete backup")
        }
        
        // Remove from local array
        backups.removeAll { $0.id == backupId }
        
        // Update total storage size
        totalStorageSize = backups.reduce(0) { $0 + $1.compressedSize }
    }
    
    func createManualBackup() async throws {
        let url = URL(string: "\(baseURL)/backups")!
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        
        let body = ["deviceId": deviceId, "type": "full"]
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        
        let (data, response) = try await urlSession.data(for: request)
        
        guard let httpResponse = response as? HTTPURLResponse else {
            throw BackupError.networkError("Invalid response")
        }
        
        if httpResponse.statusCode >= 400 {
            throw BackupError.serverError("Failed to create backup")
        }
        
        // Decode the new backup and add to list
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        let newBackup = try decoder.decode(Backup.self, from: data)
        
        backups.insert(newBackup, at: 0)
        lastBackupTime = newBackup.timestamp
        totalStorageSize = backups.reduce(0) { $0 + $1.compressedSize }
    }
    
    func refreshStatus() async {
        do {
            let url = URL(string: "\(baseURL)/backups/\(deviceId)/status")!
            let (data, _) = try await urlSession.data(from: url)
            
            if let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] {
                if let autoBackup = json["autoBackupEnabled"] as? Bool {
                    self.autoBackupEnabled = autoBackup
                }
                if let retention = json["retentionDays"] as? Int {
                    self.retentionDays = retention
                }
                if let totalSize = json["totalStorageSize"] as? Int {
                    self.totalStorageSize = totalSize
                }
            }
        } catch {
            // Silently fail status refresh
            print("Failed to refresh status: \(error)")
        }
    }
    
    func updateAutoBackupSetting(enabled: Bool) async {
        // In a real app, this would make an API call to update the server
        // For now, just update local state
        autoBackupEnabled = enabled
    }
    
    func updateRetentionPolicy(days: Int) async {
        // In a real app, this would make an API call to update the server
        // For now, just update local state
        retentionDays = days
    }
    
    func calculateCompressionRatio() -> Double {
        guard !backups.isEmpty else { return 0 }
        
        let totalOriginal = backups.reduce(0) { $0 + $1.size }
        let totalCompressed = backups.reduce(0) { $0 + $1.compressedSize }
        
        guard totalOriginal > 0 else { return 0 }
        
        return 100 - (Double(totalCompressed) / Double(totalOriginal) * 100)
    }
}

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
            return "Data error: \(message)"
        case .serverError(let message):
            return "Server error: \(message)"
        case .unknown:
            return "An unexpected error occurred"
        }
    }
}

// MARK: - Retry Logic Extension

extension BackupViewModel {
    func fetchBackupsWithRetry(limit: Int, offset: Int, maxRetries: Int = 3) async {
        var retryCount = 0
        var delay: UInt64 = 1_000_000_000 // 1 second in nanoseconds
        
        while retryCount < maxRetries {
            await fetchBackups(limit: limit, offset: offset)
            
            if error == nil {
                break
            }
            
            retryCount += 1
            
            if retryCount < maxRetries {
                try? await Task.sleep(nanoseconds: delay)
                delay *= 2 // Exponential backoff
            }
        }
    }
}