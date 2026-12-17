# Deprecated frontend retirement — first pass

`frontend/` is the canonical application under ADR-0001. Before deleting
`mergemint-frontend/`, inventory references in CI, scripts, Docker contexts,
imports and documentation and redirect them to `frontend/`. Then remove the
tracked legacy directory and README deprecation note in one reviewed change.
This initial commit records the removal scope; no files have been deleted yet.
