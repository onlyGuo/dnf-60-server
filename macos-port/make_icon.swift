import AppKit
import Foundation

let outDir = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "macos-port/build/AppIcon.iconset"
let fm = FileManager.default
try? fm.removeItem(atPath: outDir)
try fm.createDirectory(atPath: outDir, withIntermediateDirectories: true)

func renderIcon(size: Int) -> NSImage {
    let s = CGFloat(size)
    let img = NSImage(size: NSSize(width: s, height: s))
    img.lockFocus()
    guard let ctx = NSGraphicsContext.current?.cgContext else {
        img.unlockFocus()
        return img
    }

    // Standard macOS rounded square inset (leaves soft breathing room)
    let inset = s * 0.08
    let rect = CGRect(x: inset, y: inset, width: s - inset * 2, height: s - inset * 2)
    let corner = rect.width * 0.225
    let bgPath = CGPath(roundedRect: rect, cornerWidth: corner, cornerHeight: corner, transform: nil)

    // Drop shadow
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -s * 0.025), blur: s * 0.045, color: CGColor(red: 0, green: 0, blue: 0, alpha: 0.45))
    ctx.addPath(bgPath)
    ctx.setFillColor(CGColor(red: 0.08, green: 0.06, blue: 0.05, alpha: 1.0))
    ctx.fillPath()
    ctx.restoreGState()

    // Background radial gradient (obsidian -> warm ember)
    ctx.saveGState()
    ctx.addPath(bgPath)
    ctx.clip()
    let cs = CGColorSpaceCreateDeviceRGB()
    let bgColors = [
        CGColor(red: 0.20, green: 0.11, blue: 0.06, alpha: 1.0),
        CGColor(red: 0.07, green: 0.05, blue: 0.04, alpha: 1.0)
    ] as CFArray
    if let bgGrad = CGGradient(colorsSpace: cs, colors: bgColors, locations: [0.0, 1.0]) {
        ctx.drawRadialGradient(
            bgGrad,
            startCenter: CGPoint(x: s * 0.5, y: s * 0.56),
            startRadius: 0,
            endCenter: CGPoint(x: s * 0.5, y: s * 0.5),
            endRadius: rect.width * 0.65,
            options: [.drawsAfterEndLocation]
        )
    }

    // Star emblem matching webui/public/favicon.svg
    let cx = s * 0.5
    let cy = s * 0.51
    let outerR = rect.width * 0.41
    let innerR = rect.width * 0.21
    let starPath = CGMutablePath()
    for i in 0..<10 {
        let angle = CGFloat.pi / 2.0 + CGFloat(i) * (CGFloat.pi / 5.0)
        let r = (i % 2 == 0) ? outerR : innerR
        let px = cx + cos(angle) * r
        let py = cy + sin(angle) * r
        if i == 0 {
            starPath.move(to: CGPoint(x: px, y: py))
        } else {
            starPath.addLine(to: CGPoint(x: px, y: py))
        }
    }
    starPath.closeSubpath()

    // Soft glow behind star
    ctx.saveGState()
    ctx.setShadow(offset: .zero, blur: s * 0.06, color: CGColor(red: 0.96, green: 0.62, blue: 0.12, alpha: 0.55))
    ctx.addPath(starPath)
    ctx.setFillColor(CGColor(red: 0.95, green: 0.60, blue: 0.15, alpha: 1.0))
    ctx.fillPath()
    ctx.restoreGState()

    // Gold-to-amber gradient fill on star
    ctx.saveGState()
    ctx.addPath(starPath)
    ctx.clip()
    let starColors = [
        CGColor(red: 1.0, green: 0.87, blue: 0.46, alpha: 1.0),
        CGColor(red: 0.92, green: 0.50, blue: 0.12, alpha: 1.0),
        CGColor(red: 0.72, green: 0.24, blue: 0.05, alpha: 1.0)
    ] as CFArray
    if let starGrad = CGGradient(colorsSpace: cs, colors: starColors, locations: [0.0, 0.55, 1.0]) {
        ctx.drawLinearGradient(
            starGrad,
            start: CGPoint(x: cx - outerR * 0.6, y: cy + outerR),
            end: CGPoint(x: cx + outerR * 0.6, y: cy - outerR),
            options: []
        )
    }
    ctx.restoreGState()

    // Subtle crisp star outline
    ctx.addPath(starPath)
    ctx.setStrokeColor(CGColor(red: 1.0, green: 0.95, blue: 0.72, alpha: 0.55))
    ctx.setLineWidth(max(1.0, s * 0.008))
    ctx.strokePath()

    // "60" centered inside star
    let fontSize = rect.width * 0.255
    let font = NSFont.systemFont(ofSize: fontSize, weight: .black)
    let text = "60" as NSString
    let attrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: NSColor(calibratedRed: 0.09, green: 0.06, blue: 0.04, alpha: 1.0)
    ]
    let tsize = text.size(withAttributes: attrs)
    let tx = cx - tsize.width / 2.0
    let ty = cy - tsize.height / 2.0 - s * 0.025
    text.draw(at: CGPoint(x: tx, y: ty), withAttributes: attrs)

    ctx.restoreGState()

    // Subtle metallic border on rounded square
    ctx.addPath(bgPath)
    ctx.setStrokeColor(CGColor(red: 1.0, green: 0.80, blue: 0.42, alpha: 0.35))
    ctx.setLineWidth(max(1.0, s * 0.01))
    ctx.strokePath()

    img.unlockFocus()
    return img
}

let specs: [(String, Int)] = [
    ("icon_16x16.png", 16),
    ("icon_16x16@2x.png", 32),
    ("icon_32x32.png", 32),
    ("icon_32x32@2x.png", 64),
    ("icon_128x128.png", 128),
    ("icon_128x128@2x.png", 256),
    ("icon_256x256.png", 256),
    ("icon_256x256@2x.png", 512),
    ("icon_512x512.png", 512),
    ("icon_512x512@2x.png", 1024),
]

for (name, px) in specs {
    let img = renderIcon(size: px)
    guard let tiff = img.tiffRepresentation,
          let rep = NSBitmapImageRep(data: tiff),
          let png = rep.representation(using: .png, properties: [:]) else {
        fatalError("Failed to render \(name)")
    }
    try png.write(to: URL(fileURLWithPath: "\(outDir)/\(name)"))
}
print("Generated iconset at \(outDir)")
