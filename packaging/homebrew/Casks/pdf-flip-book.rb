cask "pdf-flip-book" do
  version "1.0.5"
  sha256 "07ab4f97230929f23e9415d7d9867e0453bee95f9dd76fcbbbb0b13f21d1c6d3"

  url "https://github.com/Ahmedz182/PDF-Flip-Book/releases/download/v#{version}/PDF-Flip-Book-macOS.dmg"
  name "PDF Flip Book"
  desc "Realistic 3D page-curl PDF viewer with Dark Mode, Search, Annotations & Zoom"
  homepage "https://github.com/Ahmedz182/PDF-Flip-Book"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "PDF Flip Book.app"

  postflight do
    system_command "/usr/bin/xattr",
                   args: ["-cr", "#{appdir}/PDF Flip Book.app"],
                   must_succeed: false
  end

  zap trash: [
    "~/Library/Preferences/com.ahmedfayyaz.pdfflipbook.plist",
    "~/Library/Saved Application State/com.ahmedfayyaz.pdfflipbook.savedState",
  ]
end
