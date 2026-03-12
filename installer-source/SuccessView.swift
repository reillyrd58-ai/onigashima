import SwiftUI

struct SuccessView: View {
 @State private var qrCodeImage: NSImage? = nil
 let pairingCode = "ABC123" // Mock pairing code
 
 var body: some View {
 VStack(spacing: 24) {
 Text("✅ Installation Complete!")
 .font(.headline)
 
 VStack(spacing: 16) {
 Text("Onigashima is ready to use.")
 .foregroundColor(.gray)
 
 if let qrImage = qrCodeImage {
 Image(nsImage: qrImage)
 .interpolation(.none)
 .resizable()
 .aspectRatio(contentMode: .fit)
 .frame(width: 180, height: 180)
 .border(Color.gray, width: 2)
 } else {
 VStack(spacing: 8) {
 Text("Pairing Code:")
 .font(.caption)
 .foregroundColor(.gray)
 Text(pairingCode)
 .font(.system(.title, design: .monospaced))
 .fontWeight(.bold)
 }
 .frame(width: 180, height: 180)
 .background(Color(.controlBackgroundColor))
 .cornerRadius(8)
 }
 
 VStack(alignment: .leading, spacing: 8) {
 HStack(spacing: 8) {
 Text("1.").fontWeight(.bold)
 Text("Open Onigashima app on your iPhone")
 }
 HStack(spacing: 8) {
 Text("2.").fontWeight(.bold)
 Text("Tap \"Pair with Mac\"")
 }
 HStack(spacing: 8) {
 Text("3.").fontWeight(.bold)
 Text("Scan this QR code")
 }
 }
 .font(.caption)
 
 Link("Need help? Visit onigashima.app/support",
 destination: URL(string: "https://onigashima.app/support")!)
 .font(.caption2)
 .foregroundColor(.blue)
 }
 
 Spacer()
 
 Button(action: launchApp) {
 HStack {
 Image(systemName: "play.fill")
 Text("Launch Onigashima")
 }
 .frame(maxWidth: .infinity)
 }
 .buttonStyle(.borderedProminent)
 }
 .padding(40)
 .frame(minWidth: 500, minHeight: 400)
 .onAppear {
 generateQRCode()
 }
 }
 
 func generateQRCode() {
 guard let data = pairingCode.data(using: .utf8) else { return }
 
 let filter = CIFilter(name: "CIQRCodeGenerator")
 filter?.setValue(data, forKey: "inputMessage")
 
 if let output = filter?.outputImage {
 let scale: CGFloat = 10
 let scaled = output.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
 let rep = NSCIImageRep(ciImage: scaled)
 let image = NSImage(size: rep.size)
 image.addRepresentation(rep)
 qrCodeImage = image
 }
 }
 
 func launchApp() {
 NSWorkspace.shared.open(URL(fileURLWithPath: "/Applications/Onigashima/Onigashima.app"))
 }
}

#Preview {
 SuccessView()
}