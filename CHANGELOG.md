# Changelog

## [v0.3.0](https://github.com/na3shkw/x-save-notion-userscript/compare/v0.2.0...v0.3.0) - 2026-12-31

### New Features 🎉
- 記事の保存と保存先ページを開く機能を追加し、X の新画面に対応 by @na3shkw in https://github.com/na3shkw/x-save-notion-userscript/pull/7
### Other Changes
- GitHub Actions の workflow lockfile を導入 by @na3shkw in https://github.com/na3shkw/x-save-notion-userscript/pull/4
- リリース時に package-lock.json のバージョンも更新する by @na3shkw in https://github.com/na3shkw/x-save-notion-userscript/pull/8
- package-lock.json のバージョンだけを更新するコマンドに変更 by @na3shkw in https://github.com/na3shkw/x-save-notion-userscript/pull/9

## [v0.2.0](https://github.com/na3shkw/x-save-notion-userscript/compare/v0.1.0...v0.2.0) - 2026-05-07
### Other Changes
- 保存機能の強化と Notion API 2025-09-03 対応 by @na3shkw in https://github.com/na3shkw/x-save-notion-userscript/pull/2

## [v0.1.0](https://github.com/na3shkw/x-save-notion-userscript/commits/v0.1.0) - 2026-05-06
### New Features 🎉
- X のポストをワンクリックで Notion データベースに保存するユーザースクリプトを追加
  - タイムライン・詳細画面への「保存」ボタン追加
  - テキスト・著者・日時・画像・引用ポストの保存対応
  - 画像の Notion アップロード（失敗時は外部 URL 参照にフォールバック）
  - 保存済みポストの重複チェック（✅ 表示）
  - ページ上のモーダルから設定変更可能
- Tampermonkey の自動更新に対応（`@updateURL` / `@downloadURL` を設定）
### Other Changes
- tagpr による自動リリースフローを追加（GitHub Actions）
- GitHub Releases へのユーザースクリプトアセット添付を追加
