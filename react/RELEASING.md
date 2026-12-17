# React package release first pass

The package exports built CJS, ESM and declaration files from `dist/` and declares
React 18 / MergeMint SDK peers. Before publishing, add the `react/v*` tag workflow,
validate tag/package-version equality, build the local SDK before React, add a
30 kB gzip size gate, and configure npm trusted publishing or the repository's
existing release credentials. No npm publication was performed by this change.
