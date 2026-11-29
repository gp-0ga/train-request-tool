# train-request-tool

JR北海道の特急「おおぞら」「とかち」の乗車券・特急券手配依頼メッセージを作る個人用SPAです。

## 必須ルール

- `master`へのpushはGitHub Pagesへ公開されるため、`npm run lint`と`npm run build`を通す。
- ダイヤの正本は`data/timetable-source.csv`。`src/data/timetable.json`を直接編集しない。
- ダイヤ更新は`docs/TIMETABLE_UPDATE.md`の全チェックを実施する。
- 「江別」は特急の停車駅ではなく、江別〜札幌/新札幌は普通列車（普通運賃）で行き来する乗降駅として扱う。特急に乗る駅（`via`: 札幌/新札幌）はトリップ共通の1つの設定で、江別を選んだときだけ表示する。時刻を引く関数は特急の停車駅だけを受け取る型（`TrainStationId`）にして、江別のまま渡す誤りを型検査で防ぐ。依頼文には乗車券（江別〜）と特急券（札幌/新札幌〜）を分けて書く。
- 往路と復路の駅は独立状態として保持し、車移動を挟む旅程を壊さない。
- 列車は往路・復路ごとに1本選択し、依頼文とカレンダーへ同じ列車を反映する。
- 時間帯の初期値は往路「午前」、復路「午後」。すべて／午前／午後で絞り込み可能にする。
- 座席の初期値は「指定席・窓側」。往路・復路で個別変更可能にする。
- 公式検索結果を自動取得・転載しない。改正監視はニュースリリースの検知までとする。
- iOSのICSはBlob URLへ遷移し、`download`属性を付けない。
- GitHub Pages用の`base: '/train-request-tool/'`を維持する。
- `?embed=1`では交通手段の切替ナビを隠す。航空券ツールの比較ページ（`/flight-request-tool/compare/`）がiframeで埋め込むため、このURL形式とパス`/train-request-tool/`を変えない。
- カレンダー登録はGoogleカレンダーのURL（`authuser`で登録先アカウントを指定）を基本とする。メールアドレスはソースに書かず、`src/lib/googleAccount.ts`でlocalStorageに保存する（航空券ツールと同じキーを共有）。
