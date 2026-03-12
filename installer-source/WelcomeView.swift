import SwiftUI

struct WelcomeView: View {
 var nextScreen: () -> Void
 
 var body: some View {
 VStack(spacing: 24) {
 VStack(spacing: 12) {
 Text("🍑")
 .font(.system(size: 64))
 Text("ONIGASHIMA")
 .font(.title)
 .fontWeight(.bold)
 Text("Your Personal AI That Actually Knows You")
 .font(.subheadline)
 .foregroundColor(.gray)
 }
 .padding(.top, 40)
 
 VStack(alignment: .leading, spacing: 16) {
 HStack(spacing: 12) {
 Image(systemName: "checkmark.circle.fill")
 .foregroundColor(.green)
 Text("Scan QR code with your iPhone")
 }
 HStack(spacing: 12) {
 Image(systemName: "checkmark.circle.fill")
 .foregroundColor(.green)
 Text("Pair with your Mac")
 }
 HStack(spacing: 12) {
 Image(systemName: "checkmark.circle.fill")
 .foregroundColor(.green)
 Text("Start using Onigashima!")
 }
 }
 .padding(20)
 .background(Color(.controlBackgroundColor))
 .cornerRadius(8)
 
 Spacer()
 
 Button(action: nextScreen) {
 HStack {
 Text("Continue")
 Image(systemName: "arrow.right")
 }
 .frame(maxWidth: .infinity)
 }
 .buttonStyle(.borderedProminent)
 }
 .padding(40)
 .frame(minWidth: 500, minHeight: 400)
 }
}

#Preview {
 WelcomeView(nextScreen: {})
}