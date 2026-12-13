// macOS gas helper. Restrict all UI actions to the current Rabby return.
// Run once per return. No key access, transaction submission or signature.
import Foundation
import AppKit
import ApplicationServices

func stop(_ message:String) -> Never { print(message); exit(1) }
func attr(_ el:AXUIElement,_ key:String)->CFTypeRef? {
    var value:CFTypeRef?
    guard AXUIElementCopyAttributeValue(el,key as CFString,&value) == .success else{return nil}
    return value
}
func text(_ el:AXUIElement,_ key:String)->String {attr(el,key) as? String ?? ""}
func sleepMs(_ ms:Int){Thread.sleep(forTimeInterval:Double(ms)/1000)}
guard AXIsProcessTrusted(),CommandLine.arguments.count==2 else {stop("Requires macOS Accessibility and the path to check-return.mjs.")}
let checker=URL(fileURLWithPath:CommandLine.arguments[1]).standardizedFileURL
let browsers=["Opera GX","Google Chrome","Brave Browser"]
func notifications()->[AXUIElement]{
    NSWorkspace.shared.runningApplications.filter{browsers.contains($0.localizedName ?? "")}.flatMap{
        let app=AXUIElementCreateApplication($0.processIdentifier)
        return (attr(app,"AXWindows") as? [AXUIElement] ?? []).filter{text($0,"AXTitle")=="Rabby Wallet Notification"}
    }
}
func waitWindow()->AXUIElement{
    for _ in 0..<240{
        let windows=notifications()
        if windows.count>1{stop("Multiple Rabby windows.")}
        if let window=windows.first{return window}
        sleepMs(250)
    }
    stop("No Rabby return in the last minute.")
}
let window=waitWindow()
var labels=Set<String>(),controls=[String:AXUIElement](),inputs=[String:AXUIElement]()
var visited=0
func scan(_ el:AXUIElement,_ depth:Int,_ web:Bool){
    visited+=1
    if depth>40 || visited>1500{stop("Unrecognized window.")}
    let role=text(el,"AXRole")
    if role=="AXWebArea"{
        guard let url=attr(el,"AXURL") as? URL,url.scheme=="chrome-extension",
              url.host=="acmacodkjbdgmoleebolmdjonilkdbch",url.path=="/notification.html" else{return}
    }
    if web{
        let label=["AXTitle","AXDescription","AXValue"].map{text(el,$0)}.filter{!$0.isEmpty}.joined(separator:" ")
        if !label.isEmpty{
            labels.insert(label)
            // Opera may expose one accessibility element through two parent paths.
            if role=="AXButton",let prior=controls[label],!CFEqual(prior,el) {stop("Ambiguous controls.")}
            if role=="AXTextField"{
                let value=text(el,"AXValue")
                if let prior=inputs[value],!CFEqual(prior,el){stop("Ambiguous inputs.")}
                inputs[value]=el
            }
            if role=="AXButton" || (controls[label]==nil && (label=="View Raw" || label=="Advanced Settings")){controls[label]=el}
        }
    }
    for c in attr(el,"AXChildren") as? [AXUIElement] ?? [] {scan(c,depth+1,web || role=="AXWebArea")}
}
func refresh(){
    labels=[];controls=[:];inputs=[:];visited=0
    guard notifications().count==1,text(window,"AXTitle")=="Rabby Wallet Notification" else{stop("Rabby closed.")}
    scan(window,0,false)
}
func visible(_ label:String){
    for _ in 0..<35{refresh();if labels.contains(label){return};sleepMs(90)}
    stop("Rabby did not display "+label)
}
func page(){
    visible("View Raw")
    guard labels.contains("ARQ EVM"), labels.contains("https://wallet.arq.fyi") || labels.contains("https://bridge.arq.fyi"),
          labels.contains("0x415251...0000fc"),labels.contains("wGH0ST"),controls["Sign"] != nil else {stop("Unexpected origin, route or chain.")}
}
func press(_ label:String){
    guard ["View Raw","Close Close","Advanced Settings","Confirm"].contains(label),
          let button=controls[label] else{stop("Unexpected control.")}
    // Confirm only the gas settings dialog, never a transaction approval.
    if label=="Confirm" {
        guard labels.contains("Advanced Settings"),labels.contains("Gas limit"),labels.contains("Nonce"),
              inputs["136968"] != nil,controls["Sign"]==nil,controls["Cancel"]==nil,
              controls["View Raw"]==nil,inputs.count==2 else{stop("Not the gas dialog.")}
    }
    guard AXUIElementPerformAction(button,"AXPress" as CFString) == .success else {stop("Control unavailable.")}
    sleepMs(350)
}
func readRequest()->[String:Any]{
    page()
    tryPressRaw()
    visible("Close Close")
    let values=labels.filter{$0.hasPrefix("{") && $0.contains("0x41525131") && $0.utf8.count<16000}
    guard values.count==1,let s=values.first,let request=try? JSONSerialization.jsonObject(with:Data(s.utf8)) as? [String:Any] else{stop("No unique gateway payload.")}
    let proc=Process(),pipe=Pipe()
    proc.executableURL=URL(fileURLWithPath:"/usr/bin/env")
    proc.arguments=["node",checker.path,"--check"];proc.standardInput=pipe
    do{try proc.run();try pipe.fileHandleForWriting.write(contentsOf:Data(s.utf8));try pipe.fileHandleForWriting.close()}catch{stop("Cannot run local verifier.")}
    proc.waitUntilExit()
    guard proc.terminationStatus==0 else{stop("Return check failed.")}
    press("Close Close")
    return request
}
func tryPressRaw(){guard controls["Close Close"]==nil else{stop("Close the existing panel.")};press("View Raw")}
var first=readRequest()
guard let gas=first["gas"] as? String,let nonceHex=first["nonce"] as? String,
      let nonce=UInt64(nonceHex.dropFirst(2),radix:16) else {stop("Missing gas or nonce.")}
if gas=="0x21708"{print("Gas already exact.");exit(0)}
guard gas=="0x3228c" else{stop("Unexpected gas limit.")}
page();press("Advanced Settings");visible("Gas limit")
guard let input=inputs["205452"],inputs[String(nonce)] != nil,inputs.count==2,
      labels.contains("Nonce"),controls["View Raw"]==nil else{stop("Gas or nonce changed.")}
guard AXUIElementSetAttributeValue(input,"AXValue" as CFString,"136968" as CFString) == .success else{stop("Cannot set gas limit.")}
sleepMs(220);refresh()
guard inputs["136968"] != nil,inputs[String(nonce)] != nil else{stop("Nonce changed.")}
press("Confirm")
first["gas"]="0x21708"
let final=readRequest()
guard NSDictionary(dictionary:first).isEqual(to:final) else{stop("Request changed. Do not sign.")}
print("Return verified. Gas set to 136968. Review in Rabby.")
