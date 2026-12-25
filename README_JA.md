<div align="center">

<h1><img src="assets/logo.png" width="48" align="absmiddle" alt="FaLeMe"> FaLeMe · 发了么</h1>

**ワンクリックで複数のプラットフォームに投稿**

[![Windows Preview](assets/badges/windows.svg)](docs/start.md) [![Demo Offline](assets/badges/demo.svg)](demo/README.md) [![MIT License](assets/badges/license.svg)](LICENSE)

<a href="docs/platforms.md"><img src="assets/platforms/douyin.svg" width="38" height="38" alt="抖音" title="抖音"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/xhs.svg" width="38" height="38" alt="小紅書" title="小紅書"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/wx-sph.svg" width="38" height="38" alt="WeChat 動画号" title="WeChat 動画号"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/tiktok.svg" width="38" height="38" alt="TikTok" title="TikTok"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/youtube.svg" width="38" height="38" alt="YouTube" title="YouTube"></a>&nbsp;&nbsp;<a href="docs/platforms.md"><img src="assets/platforms/bilibili.svg" width="38" height="38" alt="Bilibili" title="Bilibili"></a>

[対象の 6 サービスと対応状況](docs/platforms.md)

[**Windows 版ソース**](desktop/README.md) · [**ZIP を入手**](https://github.com/Fangx-AI/FaLeMe/archive/refs/heads/main.zip) · [**16 秒の動画**](demo/video/walkthrough.mp4) · [**使い方**](demo/README.md) · [**ご意見**](https://github.com/Fangx-AI/FaLeMe/issues/new/choose)

[简体中文](README.md)　/　[English](README_EN.md)　/　日本語

</div>

[![オフラインデモの動画プレビューと投稿先の選択画面](assets/demo.png)](demo/README.md)

**オフラインデモ**　ZIP を展開して `demo/index.html` を開くと、手元の動画で投稿リストを作れます。インストールやログインは不要で、動画は送信されません。

## 主な機能

| 機能 | できること | 詳細 |
| --- | --- | --- |
| 動画の投稿リスト | 動画を確認し、投稿先を選んでリストを書き出す | [デモ](demo/README.md) |
| アカウント管理 | 練習用アカウントを選び、編集画面で確認する | [管理画面](demo/guide/02-channels.png) |
| 下書き | 本文と画像をまとめて取り込み、後から編集を再開する | [編集画面](assets/editor.png) |
| ファイルチェック | 空のファイルや画像と動画の混在を検出する | [CLI](docs/check.md) |

**[Windows 版 1.1.0 のソースコード](desktop/README.md)** には、アカウント管理、画像付き記事の一括投稿、下書き、投稿履歴が含まれます。動画は以前のプレビュー版です。6 サービスとも実際のログイン、アップロード、投稿結果は未検証です。[対応状況 →](docs/platforms.md)

## 使い方

### ① 手元の動画で試す

[ZIP をダウンロード](https://github.com/Fangx-AI/FaLeMe/archive/refs/heads/main.zip)してすべて展開し、`demo/index.html` を開きます。右上で日本語を選び、動画と投稿先を指定してリストを書き出します。`FaLeMe.txt` に投稿先が1行ずつ並びます。

### ② Windows 版の操作を見る

[16 秒の操作動画](demo/video/walkthrough.mp4) · [画像付きガイド](docs/start.md) · [サンプル原稿](demo/guide)

画像付き原稿の取り込みから練習用アカウントの選択までを収録しました。ZIP には[デスクトップ版のソースコード](desktop/app)、デモ、確認ツールが入っています。インストーラーは含まれていません。

<details>
<summary><b>③ 開発者向け · 動画フォルダーのチェック</b></summary>

Node.js が入った環境で、リポジトリのルートから次のコマンドを実行します。追加パッケージは不要です。

```sh
node scripts/check.mjs demo/video
```

種類 `video` とファイル名 `walkthrough.mp4` が表示されます。[ソースとテスト](docs/develop.md) · [ファイル形式](docs/check.md)

</details>

## 更新情報

- **デスクトップ版 1.1.0**　小紅書で指定のトピックが見つからず、未送信と確認できた場合は一度だけ再確認します。送信結果が不明なときは一括投稿を一時停止します。[ソースとオフライン検証](desktop/README.md)
- **オフラインデモ**　日本語、中国語、英語の切り替え、動画のプレビュー、リストの書き出しに対応。[変更履歴](CHANGELOG.md)
- **Windows 1.1.0-preview.3**　画像の取り込み、練習用アカウントの選択、下書きの再編集を確認。[操作手順](docs/start.md)

## コミュニティ

[不具合の報告](https://github.com/Fangx-AI/FaLeMe/issues/new?template=bug.md) · [投稿先のリクエスト](https://github.com/Fangx-AI/FaLeMe/issues/new?template=platform.md) · [機能の提案](https://github.com/Fangx-AI/FaLeMe/issues/new?template=idea.md) · [開発に参加](CONTRIBUTING.md)

報告にはサンプルを使い、アカウント情報、QR コード、未公開の原稿は含めないでください。

[MIT ライセンス](LICENSE) · [クレジット](NOTICE.md)
