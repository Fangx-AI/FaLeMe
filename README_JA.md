<div align="center">

<h1><img src="assets/logo.png" width="46" align="absmiddle" alt="FaLeMe"> FaLeMe · 发了么</h1>

**複数のアカウントを運用するクリエイター向けの Windows アプリ**

書き上げた原稿と画像をまとめて取り込み、投稿前にアカウント、画像の順番、本文を一画面で確認できます。

[**画面で見る手順**](docs/start.md)　·　[**サンプル原稿**](demo/river)　·　[**フィードバック**](https://github.com/Fangx-AI/FaLeMe/issues/new/choose)

[简体中文](README.md)　/　[English](README_EN.md)　/　日本語

</div>

[![川辺の風景の画像3枚と練習用アカウント、取り込んだ原稿を表示した編集画面](assets/editor.png)](assets/editor.png)

*サンプルを取り込んだ実際の編集画面です。ローカルの練習用アカウントを選択しています。*

> **Windows テスト版 · 1.1.0-preview.3**　このリポジトリにはサンプル、オフラインの確認用スクリプト、操作ガイドが含まれます。アプリ本体は非公開テスト中で、ダウンロードはできません。各サービスへの実際のログイン、投稿、投稿結果の確認は未検証です。

## アプリなしでサンプルを試す

Node.js が入った環境で、リポジトリのルートから次のコマンドを実行します。追加パッケージやアカウントは不要です。

```sh
node scripts/check.mjs
```

<img src="demo/river/01-sunset.png" width="31%" alt="夕日"> <img src="demo/river/02-dusk.png" width="31%" alt="夕暮れ"> <img src="demo/river/03-night.png" width="31%" alt="夜景">

タイトル「江边的蓝调时刻」、種類 `image`、上の順に画像3枚のファイル名が表示されます。自分の原稿を確認するときは、コマンドの末尾にフォルダーのパスを指定してください。UTF-8 の TXT または Markdown を1つと、画像または動画を同じ階層に置きます。画像と動画は別々のフォルダーに分けてください。スクリプトは外部への送信や下書きの保存を行いません。

## Windows テスト版で確認する

1. [作業画面](assets/workspace.png)で「导入成稿文件夹」を押し、`demo/river` を選択します。4ファイルを確認すると、下書きがパソコンに保存されます。
2. [チャンネル管理](assets/channels.png)で「本地演练」を選び、編集画面で練習用アカウントを指定します。一覧のアイコンだけでは、各サービスへの投稿可否は判断できません。
3. 画像3枚とタイトル、本文を確認します。投稿せずに作業画面に戻り、下書きをもう一度開いてみてください。

[問題を報告する](https://github.com/Fangx-AI/FaLeMe/issues)際は、アカウント情報や認証情報、未公開の原稿を含めないでください。[詳細ガイド](docs/start.md)は中国語です。

[コントリビューション](CONTRIBUTING.md) · [MIT ライセンス](LICENSE)
