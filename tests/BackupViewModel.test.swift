import XCTest
import Combine
@testable import OnigashimaApp

class BackupViewModelTests: XCTestCase {
    var viewModel: BackupViewModel!
    var cancellables: Set<AnyCancellable>!
    var mockAPIService: MockBackupAPIService!
    
    override func setUp() {
        super.setUp()
        mockAPIService = MockBackupAPIService()
        viewModel = BackupViewModel(apiService: mockAPIService)
        cancellables = Set<AnyCancellable>()
    }
    
    override func tearDown() {
        viewModel = nil
        cancellables = nil
        mockAPIService = nil
        super.tearDown()
    }
    
    // MARK: - State Management Tests
    
    func testInitialStateIsCorrect() {
        XCTAssertTrue(viewModel.backups.isEmpty)
        XCTAssertFalse(viewModel.isLoading)
        XCTAssertNil(viewModel.errorMessage)
        XCTAssertEqual(viewModel.selectedBackupType, .all)
        XCTAssertNil(viewModel.lastBackupTime)
        XCTAssertNil(viewModel.nextBackupTime)
        XCTAssertEqual(viewModel.totalBackupSize, 0)
    }
    
    func testFetchBackupsUpdatesPublishedVar() {
        let expectation = XCTestExpectation(description: "Backups fetched")
        let mockBackups = [
            Backup(id: "1", deviceId: "device-123", type: .full, size: 1024, createdAt: Date()),
            Backup(id: "2", deviceId: "device-123", type: .incremental, size: 512, createdAt: Date())
        ]
        
        mockAPIService.backupsToReturn = mockBackups
        
        viewModel.$backups
            .dropFirst()
            .sink { backups in
                XCTAssertEqual(backups.count, 2)
                XCTAssertEqual(backups[0].id, "1")
                expectation.fulfill()
            }
            .store(in: &cancellables)
        
        Task {
            await viewModel.fetchBackups()
        }
        
        wait(for: [expectation], timeout: 2.0)
    }
    
    func testLoadingStateToggledCorrectly() {
        let loadingExpectation = XCTestExpectation(description: "Loading state changes")
        var loadingStates: [Bool] = []
        
        viewModel.$isLoading
            .sink { isLoading in
                loadingStates.append(isLoading)
                if loadingStates.count == 3 { // Initial false, true, false
                    loadingExpectation.fulfill()
                }
            }
            .store(in: &cancellables)
        
        Task {
            await viewModel.fetchBackups()
        }
        
        wait(for: [loadingExpectation], timeout: 2.0)
        
        XCTAssertEqual(loadingStates, [false, true, false])
    }
    
    func testErrorStateSetOnFailure() {
        let errorExpectation = XCTestExpectation(description: "Error state set")
        mockAPIService.shouldThrowError = true
        
        viewModel.$errorMessage
            .dropFirst()
            .sink { errorMessage in
                XCTAssertEqual(errorMessage, "Network error occurred")
                errorExpectation.fulfill()
            }
            .store(in: &cancellables)
        
        Task {
            await viewModel.fetchBackups()
        }
        
        wait(for: [errorExpectation], timeout: 2.0)
    }
    
    // MARK: - Async/Await Tests
    
    func testFetchBackupsCompletesAsync() async {
        mockAPIService.backupsToReturn = [
            Backup(id: "1", deviceId: "device-123", type: .full, size: 2048, createdAt: Date())
        ]
        
        await viewModel.fetchBackups()
        
        XCTAssertEqual(viewModel.backups.count, 1)
        XCTAssertFalse(viewModel.isLoading)
    }
    
    func testRestoreBackupHandlesAsyncResponse() async {
        let restoreResult = RestoreResult(
            success: true,
            counts: RestoreCounts(messages: 100, config: 1, state: 1)
        )
        mockAPIService.restoreResultToReturn = restoreResult
        
        let result = await viewModel.restoreBackup(backupId: "backup-123")
        
        XCTAssertTrue(result.success)
        XCTAssertEqual(result.counts.messages, 100)
    }
    
    func testDeleteBackupCancelsOnViewDismiss() {
        let task = Task {
            await viewModel.deleteBackup(backupId: "backup-123")
        }
        
        // Simulate view dismissal
        task.cancel()
        
        XCTAssertTrue(task.isCancelled)
    }
    
    // MARK: - Error Handling Tests
    
    func testNetworkErrorShowsMessage() async {
        mockAPIService.shouldThrowError = true
        mockAPIService.errorToThrow = NetworkError.noConnection
        
        await viewModel.fetchBackups()
        
        XCTAssertEqual(viewModel.errorMessage, "No internet connection")
        XCTAssertTrue(viewModel.backups.isEmpty)
    }
    
    func testDecodingErrorHandled() async {
        mockAPIService.shouldThrowError = true
        mockAPIService.errorToThrow = DecodingError.dataCorrupted(
            DecodingError.Context(codingPath: [], debugDescription: "Invalid data")
        )
        
        await viewModel.fetchBackups()
        
        XCTAssertNotNil(viewModel.errorMessage)
        XCTAssertTrue(viewModel.errorMessage?.contains("Data format error") ?? false)
    }
    
    func testServerErrorShowsDetails() async {
        mockAPIService.shouldThrowError = true
        mockAPIService.errorToThrow = APIError.serverError(500, "Internal server error")
        
        await viewModel.fetchBackups()
        
        XCTAssertEqual(viewModel.errorMessage, "Server error: 500 - Internal server error")
    }
    
    func testRetryLogicWorks() async {
        mockAPIService.shouldThrowError = true
        mockAPIService.failuresBeforeSuccess = 2
        
        await viewModel.fetchBackupsWithRetry(maxAttempts: 3)
        
        XCTAssertEqual(mockAPIService.fetchCallCount, 3)
        XCTAssertFalse(viewModel.backups.isEmpty)
    }
    
    // MARK: - Function Tests
    
    func testFetchBackupsWithLimitOffset() async {
        await viewModel.fetchBackups(limit: 10, offset: 20)
        
        XCTAssertEqual(mockAPIService.lastLimit, 10)
        XCTAssertEqual(mockAPIService.lastOffset, 20)
    }
    
    func testRestoreBackupPostsToAPI() async {
        mockAPIService.restoreResultToReturn = RestoreResult(
            success: true,
            counts: RestoreCounts(messages: 50, config: 1, state: 1)
        )
        
        let result = await viewModel.restoreBackup(backupId: "backup-456")
        
        XCTAssertEqual(mockAPIService.lastRestoreBackupId, "backup-456")
        XCTAssertTrue(result.success)
    }
    
    func testDeleteBackupSuccessfully() async {
        viewModel.backups = [
            Backup(id: "1", deviceId: "device-123", type: .full, size: 1024, createdAt: Date()),
            Backup(id: "2", deviceId: "device-123", type: .full, size: 512, createdAt: Date())
        ]
        
        await viewModel.deleteBackup(backupId: "1")
        
        XCTAssertEqual(viewModel.backups.count, 1)
        XCTAssertEqual(viewModel.backups[0].id, "2")
    }
    
    func testCreateManualBackupImmediately() async {
        let newBackup = Backup(
            id: "new-123",
            deviceId: "device-123",
            type: .full,
            size: 2048,
            createdAt: Date()
        )
        mockAPIService.backupToReturn = newBackup
        
        await viewModel.createManualBackup()
        
        XCTAssertTrue(mockAPIService.createBackupCalled)
        XCTAssertEqual(viewModel.backups.first?.id, "new-123")
    }
    
    func testRefreshStatusUpdatesStats() async {
        let status = BackupStatus(
            lastBackup: Date(timeIntervalSinceNow: -3600),
            nextBackup: Date(timeIntervalSinceNow: 3600),
            totalSize: 5242880,
            backupCount: 5
        )
        mockAPIService.statusToReturn = status
        
        await viewModel.refreshStatus()
        
        XCTAssertNotNil(viewModel.lastBackupTime)
        XCTAssertNotNil(viewModel.nextBackupTime)
        XCTAssertEqual(viewModel.totalBackupSize, 5242880)
    }
    
    func testCalculateCompressionRatioCorrect() {
        let originalSize = 1000000 // 1MB
        let compressedSize = 350000 // 350KB
        
        let ratio = viewModel.calculateCompressionRatio(
            originalSize: originalSize,
            compressedSize: compressedSize
        )
        
        XCTAssertEqual(ratio, 0.35, accuracy: 0.01)
    }
    
    // MARK: - Caching Tests
    
    func testKeepsLast20Backups() {
        var backups = [Backup]()
        for i in 0..<25 {
            backups.append(
                Backup(id: "\(i)", deviceId: "device-123", type: .full, size: 1024, createdAt: Date())
            )
        }
        
        viewModel.backups = backups
        viewModel.trimBackupCache()
        
        XCTAssertEqual(viewModel.backups.count, 20)
        XCTAssertEqual(viewModel.backups.first?.id, "0")
        XCTAssertEqual(viewModel.backups.last?.id, "19")
    }
    
    func testAvoidRefetchIfDataExists() async {
        // First fetch
        mockAPIService.backupsToReturn = [
            Backup(id: "1", deviceId: "device-123", type: .full, size: 1024, createdAt: Date())
        ]
        await viewModel.fetchBackups()
        
        // Second fetch within cache period
        mockAPIService.fetchCallCount = 0
        await viewModel.fetchBackupsIfNeeded()
        
        XCTAssertEqual(mockAPIService.fetchCallCount, 0) // Should not fetch again
    }
    
    func testClearCacheOnManualRefresh() async {
        // Setup initial cache
        viewModel.backups = [
            Backup(id: "old", deviceId: "device-123", type: .full, size: 1024, createdAt: Date())
        ]
        viewModel.lastFetchTime = Date()
        
        // Manual refresh with new data
        mockAPIService.backupsToReturn = [
            Backup(id: "new", deviceId: "device-123", type: .full, size: 2048, createdAt: Date())
        ]
        
        await viewModel.refreshBackups()
        
        XCTAssertEqual(viewModel.backups.count, 1)
        XCTAssertEqual(viewModel.backups[0].id, "new")
    }
}

// MARK: - Mock Classes

class MockBackupAPIService: BackupAPIServiceProtocol {
    var backupsToReturn: [Backup] = []
    var backupToReturn: Backup?
    var restoreResultToReturn: RestoreResult?
    var statusToReturn: BackupStatus?
    var shouldThrowError = false
    var errorToThrow: Error = NetworkError.unknown
    var failuresBeforeSuccess = 0
    var fetchCallCount = 0
    var createBackupCalled = false
    var lastLimit: Int?
    var lastOffset: Int?
    var lastRestoreBackupId: String?
    
    func fetchBackups(deviceId: String, limit: Int?, offset: Int?) async throws -> [Backup] {
        fetchCallCount += 1
        lastLimit = limit
        lastOffset = offset
        
        if shouldThrowError {
            if failuresBeforeSuccess > 0 {
                failuresBeforeSuccess -= 1
                throw errorToThrow
            } else if fetchCallCount == 1 {
                throw errorToThrow
            }
        }
        
        return backupsToReturn
    }
    
    func createBackup(deviceId: String, type: BackupType, data: BackupData) async throws -> Backup {
        createBackupCalled = true
        guard let backup = backupToReturn else {
            throw APIError.serverError(500, "No backup configured")
        }
        return backup
    }
    
    func restoreBackup(deviceId: String, backupId: String) async throws -> RestoreResult {
        lastRestoreBackupId = backupId
        guard let result = restoreResultToReturn else {
            throw APIError.serverError(500, "No restore result configured")
        }
        return result
    }
    
    func deleteBackup(backupId: String) async throws {
        // Success
    }
    
    func getBackupStatus(deviceId: String) async throws -> BackupStatus {
        guard let status = statusToReturn else {
            throw APIError.serverError(500, "No status configured")
        }
        return status
    }
}