// 生成应用图标（1024×1024、不透明）。仓库里不放图片，所以图标在构建前由 Scripts/prepare.sh 运行这个脚本画出来。
// 只用 CoreGraphics 和 ImageIO，不依赖 AppKit 的图形环境（在没有界面的服务器上也能跑）。
// 画的是安卓版那个图标（android/app/src/main/res/drawable/ic_disc.xml）：红底上一张白色的圆盘，中间挖出一个三角，露出底下的红色，看着像个播放键。
// 用法：swift make-icon.swift <输出的 png>
import CoreGraphics
import Foundation
import ImageIO

let side = 1024

guard CommandLine.arguments.count == 2 else {
    print("usage: swift make-icon.swift <output.png>")
    exit(1)
}
guard let context = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0,
                              space: CGColorSpaceCreateDeviceRGB(),
                              bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else {
    print("couldn't create the bitmap")
    exit(2)
}

let red = CGColor(red: 0.761, green: 0.055, blue: 0.039, alpha: 1)       // 和页面顶栏同一种红（#c20e0a）
let white = CGColor(red: 1, green: 1, blue: 1, alpha: 1)

context.setFillColor(red)
context.fill(CGRect(x: 0, y: 0, width: CGFloat(side), height: CGFloat(side)))

// 坐标原点在左下角。圆盘直径占 600，系统把图标裁成圆角方块时四角会被切掉一点，圆盘还在里面。
// 三角的顶点按安卓那个图标的比例放大（圆的半径 30 对应三角的横向 8 / 14、纵向 14）
let center = CGPoint(x: CGFloat(side) / 2, y: CGFloat(side) / 2)
let radius: CGFloat = 300
context.setFillColor(white)
context.addEllipse(in: CGRect(x: center.x - radius, y: center.y - radius, width: 2 * radius, height: 2 * radius))
context.move(to: CGPoint(x: center.x - radius / 30 * 8, y: center.y - radius / 30 * 14))
context.addLine(to: CGPoint(x: center.x + radius / 30 * 14, y: center.y))
context.addLine(to: CGPoint(x: center.x - radius / 30 * 8, y: center.y + radius / 30 * 14))
context.closePath()
context.fillPath(using: .evenOdd)      // 圆盘减去三角：三角那块露出底下的红色

guard let image = context.makeImage() else {
    print("couldn't make the image")
    exit(3)
}
let url = URL(fileURLWithPath: CommandLine.arguments[1]) as CFURL
guard let destination = CGImageDestinationCreateWithURL(url, "public.png" as CFString, 1, nil) else {
    print("couldn't create the PNG file")
    exit(4)
}
CGImageDestinationAddImage(destination, image, nil)
guard CGImageDestinationFinalize(destination) else {
    print("couldn't write the PNG file")
    exit(5)
}
