// Run with swiftc RecipientAlert.swift main.swift -o /tmp/arq-review-test && /tmp/arq-review-test
let receiver = "0x415251...abcdef"
let sample: Set<String> = [
    "Risk Detail", "The recipient address is unknown", "Unknown address", "Receiver",
    "Bridge Token", "Robinhood", "Danger", receiver
]
func check(_ labels: Set<String>, _ buttons: [String]) -> String? {
    recipientAlertControl(labels: labels, buttons: buttons, receiver: receiver)
}
for label in [" Ignore the alert", "Ignore alert", " Ignore   the alert\n"] {
    precondition(check(sample, ["Ignore all", label]) == label)
}
for missing in sample {
    precondition(check(sample.subtracting([missing]), [" Ignore the alert"]) == nil)
}
for buttons in [["Ignore all"], ["Ignore the alerts"], ["Ignore the alert", "Ignore alert"], ["Ignore alert", "Ignore alert"], []] {
    precondition(check(sample, buttons) == nil)
}
print("Recipient alert matching checks passed")
