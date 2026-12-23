<div align="center">

<h1><img src="assets/logo.png" width="46" align="absmiddle" alt="FaLeMe"> FaLeMe · 发了么</h1>

**ワンクリックで複数のプラットフォームに投稿**

[**画面で見る手順**](docs/start.md)　·　[**サンプル原稿**](demo/guide)　·　[**フィードバック**](https://github.com/Fangx-AI/FaLeMe/issues/new/choose)

[简体中文](README.md)　/　[English](README_EN.md)　/　日本語

</div>

[![チャンネル管理画面。左下に練習用のメニューがあります](demo/guide/02-channels.png)](demo/guide/02-channels.png)

*各アイコンはサービスの選択肢です。今回は左下の「本地演练」を使いました。*

> **Windows テスト版 · 1.1.0-preview.3**　このリポジトリにはサンプル、オフラインの確認用スクリプト、操作ガイドが含まれます。アプリ本体は非公開テスト中で、ダウンロードはできません。各サービスへの実際のログイン、投稿、投稿結果の確認は未検証です。

## アプリなしでサンプルを試す

Node.js が入った環境で、リポジトリのルートから次のコマンドを実行します。追加パッケージやアカウントは不要です。

```sh
node scripts/check.mjs
```

タイトル「发了么｜第一次导入图文稿」、種類 `image`、作業画面とチャンネル管理画面の画像ファイル名が表示されます。自分の原稿を確認するときは、コマンドの末尾にフォルダーのパスを指定してください。UTF-8 の TXT または Markdown を1つと、画像または動画を同じ階層に置きます。画像と動画は別々のフォルダーに分けてください。スクリプトは外部への送信や下書きの保存を行いません。

## Windows テスト版で確認する

1. [作業画面](demo/guide/01-workspace.png)で「导入成稿文件夹」を押し、`demo/guide` を選択します。3ファイルを確認すると、下書きがパソコンに保存されます。
2. [チャンネル管理](demo/guide/02-channels.png)で「本地演练」を選び、編集画面で練習用アカウントを指定します。一覧のアイコンだけでは、各サービスへの投稿可否は判断できません。
3. [編集画面](assets/editor.png)で画像2枚とタイトル、本文を確認します。投稿せずに作業画面に戻り、下書きをもう一度開いてみてください。

[問題を報告する](https://github.com/Fangx-AI/FaLeMe/issues)際は、アカウント情報や認証情報、未公開の原稿を含めないでください。[詳細ガイド](docs/start.md)は中国語です。

[コントリビューション](CONTRIBUTING.md) · [MIT ライセンス](LICENSE)
