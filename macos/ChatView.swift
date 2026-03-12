import SwiftUI

struct ChatView: View {
  @ObservedObject var viewModel: ChatViewModel
  @State private var messageText = ""
  @State private var scrollProxy: ScrollViewReader?
  @State private var isSearching = false
  @State private var searchText = ""
  
  var filteredMessages: [Message] {
    if searchText.isEmpty {
      return viewModel.messages
    }
    return viewModel.messages.filter { $0.content.localizedCaseInsensitiveContains(searchText) }
  }
  
  var body: some View {
    VStack(spacing: 0) {
      // Header
      HStack {
        VStack(alignment: .leading, spacing: 4) {
          Text("Messages")
            .font(.title2)
            .fontWeight(.bold)
          
          HStack(spacing: 6) {
            Circle()
              .fill(connectionStatusColor)
              .frame(width: 8, height: 8)
            Text(connectionStatusText)
              .font(.caption)
              .foregroundColor(.secondary)
          }
        }
        
        Spacer()
        
        HStack(spacing: 12) {
          if isSearching {
            TextField("Search messages", text: $searchText)
              .textFieldStyle(.roundedBorder)
              .frame(width: 150)
          }
          
          Button(action: { isSearching.toggle() }) {
            Image(systemName: "magnifyingglass")
          }
          
          Button(action: { viewModel.reconnect() }) {
            Image(systemName: "arrow.clockwise")
          }
          .disabled(viewModel.connectionStatus == .connected)
        }
        .padding(.horizontal)
      }
      .padding()
      .background(Color(.controlBackgroundColor))
      .border(Color.gray.opacity(0.3), width: 1)
      
      // Messages
      ScrollViewReader { reader in
        ScrollView {
          VStack(alignment: .leading, spacing: 12) {
            ForEach(filteredMessages) { message in
              MessageBubble(message: message)
                .id(message.id)
            }
            
            if viewModel.typingUsers.count > 0 {
              TypingIndicator(users: viewModel.typingUsers)
                .padding(.leading)
            }
          }
          .padding()
          .onChange(of: viewModel.messages.last?.id) { _ in
            withAnimation {
              reader.scrollTo(viewModel.messages.last?.id, anchor: .bottom)
            }
          }
        }
      }
      
      // Input area
      VStack(spacing: 8) {
        Divider()
        
        HStack(spacing: 12) {
          TextField("Type a message...", text: $messageText)
            .textFieldStyle(.roundedBorder)
          
          Button(action: sendMessage) {
            Image(systemName: "paperplane.fill")
          }
          .disabled(messageText.trimmingCharacters(in: .whitespaces).isEmpty || 
                   viewModel.connectionStatus != .connected)
        }
        .padding()
      }
      .background(Color(.controlBackgroundColor))
      
      // Error banner
      if let error = viewModel.errorMessage {
        HStack {
          Image(systemName: "exclamationmark.circle")
          Text(error)
          Spacer()
          Button(action: { viewModel.errorMessage = nil }) {
            Image(systemName: "xmark")
          }
        }
        .padding()
        .background(Color.red.opacity(0.1))
        .foregroundColor(.red)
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
    case .error:
      return "Connection Error"
    }
  }
  
  private func sendMessage() {
    let trimmed = messageText.trimmingCharacters(in: .whitespaces)
    guard !trimmed.isEmpty else { return }
    
    viewModel.send(content: trimmed)
    messageText = ""
  }
}

struct MessageBubble: View {
  let message: Message
  
  var body: some View {
    HStack {
      if message.isFromCurrentUser {
        Spacer()
      }
      
      VStack(alignment: message.isFromCurrentUser ? .trailing : .leading, spacing: 4) {
        Text(message.content)
          .padding(12)
          .background(message.isFromCurrentUser ? Color.blue : Color.gray.opacity(0.2))
          .foregroundColor(message.isFromCurrentUser ? .white : .primary)
          .cornerRadius(12)
        
        HStack(spacing: 6) {
          Text(formatTime(message.timestamp))
            .font(.caption2)
            .foregroundColor(.secondary)
          
          if message.isFromCurrentUser {
            Image(systemName: statusIcon(message.status))
              .font(.caption2)
              .foregroundColor(.secondary)
          }
        }
        .padding(.horizontal, 12)
      }
      
      if !message.isFromCurrentUser {
        Spacer()
      }
    }
  }
  
  private func formatTime(_ date: Date) -> String {
    let formatter = DateFormatter()
    formatter.timeStyle = .short
    return formatter.string(from: date)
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

struct TypingIndicator: View {
  let users: [String]
  @State private var animation: CGFloat = 0
  
  var body: some View {
    HStack(spacing: 4) {
      ForEach(0..<3, id: \.self) { index in
        Circle()
          .fill(Color.gray)
          .frame(width: 8, height: 8)
          .offset(y: sin(animation + CGFloat(index) * 0.2) * 4)
      }
      
      Text("\(users.joined(separator: ", ")) is typing...")
        .font(.caption)
        .foregroundColor(.secondary)
    }
    .padding(12)
    .background(Color.gray.opacity(0.1))
    .cornerRadius(8)
    .onAppear {
      withAnimation(.easeInOut(duration: 0.6).repeatForever(autoreverses: true)) {
        animation = .pi * 2
      }
    }
  }
}

#Preview {
  ChatView(viewModel: ChatViewModel())
}
