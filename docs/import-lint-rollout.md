# Import lint rollout — first pass

Add `eslint-plugin-import` and `eslint-plugin-no-unused-exports` after checking
compatibility with this repository's ESLint 10 configuration. Start import/order
with builtins, external, internal, parent, sibling and index groups at warning
severity. Detect unused exports at warning severity while package entrypoints are
allowlisted; exports consumed outside a workspace must not be removed blindly.

Remaining: dependency/lockfile updates, flat-config plugin wiring, violation
review, and CI integration. The current `lint:js` uses `--max-warnings=0`; an
initial warning rollout needs a dedicated non-blocking CI step or a temporary
warning budget before enabling these rules.
