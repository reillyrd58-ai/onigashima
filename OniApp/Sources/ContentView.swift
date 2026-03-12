import SwiftUI

struct ContentView: View {
 @State private var currentScreen: Screen = .welcome
 
 enum Screen {
 case welcome
 case config
 case progress
 case success
 }
 
 var body: some View {
 Group {
 switch currentScreen {
 case .welcome:
 WelcomeView(nextScreen: { currentScreen = .config })
 case .config:
 ConfigView(
 onBack: { currentScreen = .welcome },
 onInstall: { currentScreen = .progress }
 )
 case .progress:
 ProgressView(onComplete: { currentScreen = .success })
 case .success:
 SuccessView()
 }
 }
 }
}

#Preview {
 ContentView()
}