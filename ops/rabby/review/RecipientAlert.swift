import Foundation

// Read-only matcher for the single-recipient detail drawer in a Rabby test.
// The caller must separately verify the extension, network and raw calldata.
// The shortened receiver is a UI cross-check only.
func recipientAlertControl(labels: Set<String>, buttons: [String], receiver: String) -> String? {
    let required: Set<String> = [
        "Risk Detail", "The recipient address is unknown", "Unknown address",
        "Receiver", "Bridge Token", "Robinhood", "Danger", receiver
    ]
    guard required.isSubset(of: labels) else { return nil }
    let candidates = buttons.filter { name in
        let label = name.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ").lowercased()
        return label == "ignore the alert" || label == "ignore alert"
    }
    guard candidates.count == 1 else { return nil }
    return candidates.first
}
