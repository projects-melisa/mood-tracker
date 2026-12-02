// ARCHITECTURE.md §4.3. The same matrix is checked against the SQL function in tests/integration.
export const ALLOWED = [
  "https://fcm.googleapis.com/fcm/send/abc",
  "https://fcm.googleapis.com/wp/abc",
  "https://updates.push.services.mozilla.com/wpush/v2/abc",
  "https://web.push.apple.com/QAbc-_123",
  "https://push.apple.com/x",
  "https://wns2-par02p.notify.windows.com/w/?token=abc",
];

export const REJECTED = [
  "http://fcm.googleapis.com/fcm/send/abc",
  "https://169.254.169.254/latest/meta-data",
  "https://127.0.0.1/",
  "https://localhost/",
  "https://fcm.googleapis.com.evil.com/fcm/send/abc",
  "https://evil.com/fcm.googleapis.com",
  "https://evil.com/?u=https://fcm.googleapis.com/",
  "https://user@fcm.googleapis.com/fcm/send/abc",
  "https://user:pw@fcm.googleapis.com/fcm/send/abc",
  "https://fcm.googleapis.com:8443/fcm/send/abc",
  "https://xn--fcm-googleapis-1ib.com/x",
  "https://evilpush.apple.com/x",
  "https://push.apple.com.evil.com/x",
  "https://notify.windows.com.evil.com/x",
  "https://a_b.push.apple.com/x",
  "https://fcm.googleapis.com",
  "https://fcm.googleapis.com/with space",
  "ftp://fcm.googleapis.com/x",
  "javascript:alert(1)",
  "",
  "not a url",
];
