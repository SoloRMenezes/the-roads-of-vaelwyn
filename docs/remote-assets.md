# Remote assets

The Mac launcher serves published runtime assets from the GitHub Pages build.
The browser downloads them as needed. Local source packs, review assets and
screenshots are never uploaded or required to play.

Unpublished paths still use local files. To test changes to an already published
asset under the same name, start the launcher with
`VAELWYN_LOCAL_ASSETS=1 ./"Play Vaelwyn.command"`.
This mode requires the local runtime assets. Internet access is required in
remote mode.

`remote-assets.json` lists published paths. The publish tool refreshes it after
a successful push. If another machine publishes, run
`git fetch origin gh-pages && node tools/update-remote-assets.cjs origin/gh-pages`.
Commit the refreshed manifest with the source changes.

The source archives and asset-review files are separate from the playable build.
They remain on disk until deliberately removed or moved. Some may be needed for
future edits and are not backed up by the published build.
