import SwiftUI

struct ConfigView: View {
 @State private var deviceName = "Bob's Mac"
 @State private var apiServer = "https://api.onigashima.app"
 @State private var installPath = "/Applications/Onigashima"
 
 var onBack: () -> Void
 var onInstall: () -> Void
 
 var body: some View {
 VStack(alignment: .leading, spacing: 20) {
 HStack {
 Button(action: onBack) {
 HStack {
 Image(systemName: "chevron.left")
 Text("Back")
 }
 }
 .buttonStyle(.bordered)
 Spacer()
 }
 
 Text("📝 Configuration")
 .font(.headline)
 
 VStack(alignment: .leading, spacing: 12) {
 Text("Device Name")
 .font(.caption)
 .foregroundColor(.gray)
 TextField("e.g., Bob's Mac", text: $deviceName)
 .textFieldStyle(.roundedBorder)
 }
 
 VStack(alignment: .leading, spacing: 12) {
 Text("API Server")
 .font(.caption)
 .foregroundColor(.gray)
 TextField("API endpoint", text: $apiServer)
 .textFieldStyle(.roundedBorder)
 }
 
 VStack(alignment: .leading, spacing: 12) {
 Text("Install Location")
 .font(.caption)
 .foregroundColor(.gray)
 HStack {
 TextField("Path", text: $installPath)
 .textFieldStyle(.roundedBorder)
 Button(action: browsePath) {
 Image(systemName: "folder")
 }
 .buttonStyle(.bordered)
 }
 }
 
 Spacer()
 
 HStack(spacing: 12) {
 Button("Back") { onBack() }
 .buttonStyle(.bordered)
 Spacer()
 Button(action: onInstall) {
 HStack {
 Text("Install")
 Image(systemName: "arrow.right")
 }
 }
 .buttonStyle(.borderedProminent)
 }
 }
 .padding(40)
 .frame(minWidth: 500, minHeight: 400)
 }
 
 func browsePath() {
 let panel = NSOpenPanel()
 panel.canChooseDirectories = true
 panel.canChooseFiles = false
 panel.begin { response in
 if response == .OK, let url = panel.url {
 installPath = url.path
 }
 }
 }
}

#Preview {
 ConfigView(onBack: {}, onInstall: {})
}