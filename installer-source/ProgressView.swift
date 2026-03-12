import SwiftUI

struct ProgressView: View {
 @State private var progress: Double = 0.0
 @State private var status = "Creating application folder..."
 @State private var isInstalling = true
 
 var onComplete: () -> Void
 
 var body: some View {
 VStack(spacing: 24) {
 Text("⚙️ Installing...")
 .font(.headline)
 
 ProgressView(value: progress)
 .tint(.blue)
 
 Text(status)
 .font(.caption)
 .foregroundColor(.gray)
 .lineLimit(2)
 
 Text("This usually takes 1-2 minutes")
 .font(.caption2)
 .foregroundColor(.gray)
 
 Spacer()
 }
 .padding(40)
 .frame(minWidth: 500, minHeight: 400)
 .onAppear {
 startInstallation()
 }
 }
 
 func startInstallation() {
 let steps: [(Double, String)] = [
 (0.2, "Creating application folder..."),
 (0.4, "Copying files..."),
 (0.6, "Configuring system..."),
 (0.8, "Setting up auto-start..."),
 (1.0, "Finalizing...")
 ]
 
 for (prog, stat) in steps {
 DispatchQueue.main.asyncAfter(deadline: .now() + Double(prog) * 2) {
 withAnimation {
 progress = prog
 status = stat
 }
 
 if prog >= 1.0 {
 DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
 onComplete()
 }
 }
 }
 }
 }
}

#Preview {
 ProgressView(onComplete: {})
}