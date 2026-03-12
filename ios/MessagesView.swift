import SwiftUI

struct MessagesView: View {
  @ObservedObject var viewModel: MessagesViewModel
  @State private var messageText = ""
  @State private var isSearching = false
  @State private var searchText = ""
  @FocusState private var isInputFocused: Bool
  
  var filteredMessages: [Message] {
    if searchText.isEmpty {
      return viewModel.messages
    }
    return viewModel.messages.filter { $0.content.localizedCaseInsensitiveContains(searchText) }
  }
  
  var body: some View {
    ZStack {
      VStack(spacing: 0) {
        // Header with connection status
        HStack {
          VStack(alignment: .leading, spacing: 4) {
            Text("Messages")
              .font(.headline)
            
            HStack(spacing: 4) {
              Circle()
                .fill(connectionStatusColor)
                .frame(width: 6, height: 6)
              Text(connectionStatusText)
                .font(.caption2)
                .foregroundColor(.secondary)
            }
          }
          
          Spacer()
          
          HStack(spacing: 8) {
            if isSearching {
              TextField("Search", text: $searchText)
                .textFieldStyle(.roundedBorder)
                .frame(maxWidth: 120)
            }
            
            Button(action: { isSearching.toggle() }) {
              Image(systemName: "magnifyingglass")
                .foregroundColor(.blue)
            }
            
            if viewModel.unreadCount > 0 {
              Badge(count: viewModel.unreadCount)
            }
          }
        }
        .padding()
        .background(Color(.systemBackground))
        .border(Color.gray.opacity(0.2), width: 0.5)
        
        // Connection error banner
        if case .error = viewModel.connectionStatus {
          HStack {
            Image(systemName: "exclamationmark.circle.fill")
            Text("Connection error - tap to reconnect")
            Spacer()
          }
          .padding()
          .background(Color.red.opacity(0.1))
          .foregroundColor(.red)
          .onTapGesture {
            viewModel.reconnect()
          }
        }
        
        // Messages list with pull-to-refresh
        ZStack {
          if filteredMessages.isEmpty {
            VStack(spacing: 12) {
              Image(systemName: "bubble.right")
                .font(.system(size: 40))
                .foregroundColor(.gray)
              Text("No messages yet")
                .foregroundColor(.secondary)
            }
            .frame(maxHeight: .infinity)
          } else {
            ScrollView {
              LazyVStack(alignment: .leading, spacing: 8) {
                ForEach(filteredMessages) { message in
                  MessageRow(message: message)
                    .contextMenu {
                      Button(role: .destructive) {
                        viewModel.delete(message.id)
                      } label: {
                        Label("Delete", systemImage: "trash")
                      }
                      
                      Button {
                        UIPasteboard.general.string = message.content
                      } label: {
                        Label("Copy", systemImage: "doc.on.doc")
                      }
                    }
                }
              }
              .padding()
            }
            .refreshable {
              await viewModel.fetchHistory()
            }
          }
        }
        
        Divider()
        
        // Input area
        HStack(spacing: 8) {
          TextField("Type a message", text: $messageText, axis: .vertical)
            .lineLimit(3)
            .textFieldStyle(.roundedBorder)
            .focused($isInputFocused)
          
          Button(action: sendMessage) {
            Image(systemName: "paperplane.fill")
              .foregroundColor(.blue)
          }
          .disabled(messageText.trimmingCharacters(in: .whitespaces).isEmpty || 
                   !viewModel.isConnected)
        }
        .padding()
        .background(Color(.systemBackground))
      }
      
      // Loading overlay
      if viewModel.isLoading {
        ProgressView()
          .scaleEffect(1.5)
          .background(Color.black.opacity(0.1))
      }
    }
    .onAppear {
      viewModel.connect()
    }
  }
  
  private var connectionStatusColor: Color {
    switch viewModel.connectionStatus {
    case .connected:
      return .green
    case .connecting:
      return .yellow
    case .disconnected, .error:
      return .red
    }
  }
  
  private var connectionStatusText: String {
    switch viewModel.connectionStatus {
    case .connected:
      return "Connected"
    case .connecting:
      return "Connecting..."
    case .disconnected:
      return "Disconnected"
    case .error(let msg):
      return "Error: \(msg)"
    }
  }
  
  private func sendMessage() {
    let trimmed = messageText.trimmingCharacters(in: .whitespaces)
    guard !trimmed.isEmpty else { return }
    
    viewModel.send(content: trimmed)
    messageText = ""
    isInputFocused = false
  }
}

struct MessageRow: View {
  let message: Message
  
  var body: some View {
    VStack(alignment: message.isFromCurrentUser ? .trailing : .leading, spacing: 2) {
      HStack {
        if message.isFromCurrentUser {
          Spacer()
        }
        
        VStack(alignment: message.isFromCurrentUser ? .trailing : .leading, spacing: 4) {
          Text(message.content)
            .padding(10)
            .background(message.isFromCurrentUser ? Color.blue : Color.gray.opacity(0.15))
            .foregroundColor(message.isFromCurrentUser ? .white : .primary)
            .cornerRadius(10)
          
          HStack(spacing: 4) {
            Text(formatTime(message.timestamp))
              .font(.caption2)
              .foregroundColor(.secondary)
            
            if message.isFromCurrentUser {
              Image(systemName: statusIcon(message.status))
                .font(.caption2)
                .foregroundColor(.secondary)
            }
          }
          .padding(.horizontal, 8)
        }
        
        if !message.isFromCurrentUser {
          Spacer()
        }
      }
    }
  }
  
  private func formatTime(_ date: Date) -> String {
    let formatter = DateFormatter()
    let calendar = Calendar.current
    
    if calendar.isDateInToday(date) {
      formatter.timeStyle = .short
      return formatter.string(from: date)
    } else if calendar.isDateInYesterday(date) {
      return "Yesterday"
    } else {
      formatter.dateStyle = .short
      return formatter.string(from: date)
    }
  }
  
  private func statusIcon(_ status: MessageStatus) -> String {
    switch status {
    case .pending:
      return "clock"
    case .sent:
      return "checkmark"
    case .delivered:
      return "checkmark.2"
    case .read:
      return "checkmark.2.circle.fill"
    }
  }
}

struct Badge: View {
  let count: Int
  
  var body: some View {
    ZStack(alignment: .topTrailing) {
      Image(systemName: "bell.fill")
        .foregroundColor(.blue)
      
      Text("\(min(count, 99))")
        .font(.caption2)
        .fontWeight(.bold)
        .foregroundColor(.white)
        .frame(width: 18, height: 18)
        .background(Color.red)
        .cornerRadius(9)
        .offset(x: 6, y: -6)
    }
  }
}

#Preview {
  MessagesView(viewModel: MessagesViewModel())
}
