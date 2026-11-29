// 登録先のGoogleアカウント(メールアドレス)。公開リポジトリにアドレスを書かないよう、
// 利用者が画面で入力し、この端末のブラウザ(localStorage)にだけ保存する。
// 航空券ツールとJR特急券ツールは同じオリジン(gp-0ga.github.io)で配信されるため、
// 同じキーを使えば一度の入力で両方に反映される。
const STORAGE_KEY = "travel-request-tools:google-account"

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function isValidGoogleAccount(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim())
}

export function loadGoogleAccount(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? ""
  } catch {
    return ""
  }
}

export function saveGoogleAccount(value: string): void {
  try {
    const trimmed = value.trim()
    if (trimmed) window.localStorage.setItem(STORAGE_KEY, trimmed)
    else window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // 保存できない環境(プライベートブラウズ等)では、そのセッション内の入力だけで動かす
  }
}

// GoogleカレンダーのURLに登録先アカウントを指定する(authuser)。未入力・形式不正なら何も付けない。
export function withGoogleAccount(url: string, account: string): string {
  if (!isValidGoogleAccount(account)) return url
  const parsed = new URL(url)
  parsed.searchParams.set("authuser", account.trim())
  return parsed.toString()
}
