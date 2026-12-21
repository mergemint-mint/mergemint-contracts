# Changelog

## [0.2.0](https://github.com/mergemint-mint/mergemint-contracts/compare/sdk-v0.1.2...sdk-v0.2.0) (2026-12-21)


### Added

* **sdk:** add pauseContract and unpauseContract methods ([2f18ef5](https://github.com/mergemint-mint/mergemint-contracts/commit/2f18ef5965adcedcd8f4480ae430c6c245fb303b))
* **sdk:** add pauseContract and unpauseContract methods ([2f7b337](https://github.com/mergemint-mint/mergemint-contracts/commit/2f7b337be45effd3e397ea3c3ad186a1145401b2))


### Fixed

* **sdk:** return generated bounty id from mock createBounty ([c325f3e](https://github.com/mergemint-mint/mergemint-contracts/commit/c325f3e9ddf120843ebe105bcf8bcf508464c90d))
* **sdk:** return generated bounty id from mock createBounty (Closes [#1386](https://github.com/mergemint-mint/mergemint-contracts/issues/1386), [#1385](https://github.com/mergemint-mint/mergemint-contracts/issues/1385), [#1379](https://github.com/mergemint-mint/mergemint-contracts/issues/1379), [#1377](https://github.com/mergemint-mint/mergemint-contracts/issues/1377)) ([8d96e8b](https://github.com/mergemint-mint/mergemint-contracts/commit/8d96e8b9c03d6c32c3e9f04916ee720a47efcd65))

## [0.1.2](https://github.com/mergemint-mint/mergemint-contracts/compare/sdk-v0.1.1...sdk-v0.1.2) (2026-12-17)


### Fixed

* start stricter TypeScript compiler options ([#1467](https://github.com/mergemint-mint/mergemint-contracts/issues/1467)) ([d1b5fdd](https://github.com/mergemint-mint/mergemint-contracts/commit/d1b5fddf67821d7de661e527d0268b2129e07ee6))

## [0.1.1](https://github.com/mergemint-mint/mergemint-contracts/compare/sdk-v0.1.0...sdk-v0.1.1) (2026-11-30)


### Fixed

* [#1278](https://github.com/mergemint-mint/mergemint-contracts/issues/1278) Replace placeholder `MAINNET` RPC URL in `sdk/src/index.ts` a ([96d8b7f](https://github.com/mergemint-mint/mergemint-contracts/commit/96d8b7f395d3b1f6f8d16fc33a6e5dbf61d5ac03))
* [#1279](https://github.com/mergemint-mint/mergemint-contracts/issues/1279) Fix Soroban XDR `Option<T>` encoding in `optionVecAddressToSc ([1e56bbc](https://github.com/mergemint-mint/mergemint-contracts/commit/1e56bbc9c54da17f03421d775a44b7e2d2cd4bf6))
* [#1280](https://github.com/mergemint-mint/mergemint-contracts/issues/1280) Fix `milestoneToScVal` key ordering and add `deadline` field ([7edb066](https://github.com/mergemint-mint/mergemint-contracts/commit/7edb06645a2ac136b5fa3ed507f8e731a863e3aa))
* [#1281](https://github.com/mergemint-mint/mergemint-contracts/issues/1281) Enforce 32-byte hex validation in `hexToBytesN` and StrKey ch ([70ac1d2](https://github.com/mergemint-mint/mergemint-contracts/commit/70ac1d2bfaf4b44252c1123eded02332eefaa2b3))
* [#1282](https://github.com/mergemint-mint/mergemint-contracts/issues/1282) Map all 60 `ContractError` variants in `sdk/src/errors.ts` `p ([c9d9430](https://github.com/mergemint-mint/mergemint-contracts/commit/c9d94305b347ed188be8c2670a9ca2af6ee8411d))
* [#1283](https://github.com/mergemint-mint/mergemint-contracts/issues/1283) Add SDK client and mock methods for all missing Soroban contr ([e380c7b](https://github.com/mergemint-mint/mergemint-contracts/commit/e380c7b81ffb0f63efcf8a52652354e24bd5b931))
* [#1285](https://github.com/mergemint-mint/mergemint-contracts/issues/1285) Align `react/src/index.ts` `useBounties` pagination with curs ([6a5526d](https://github.com/mergemint-mint/mergemint-contracts/commit/6a5526dd928bf80dae3ab5ed2b2c9717161e41ea))
* [#1287](https://github.com/mergemint-mint/mergemint-contracts/issues/1287) Add cross-language Soroban XDR golden fixture tests and bundl ([4d18b94](https://github.com/mergemint-mint/mergemint-contracts/commit/4d18b942ffb4aadf82a244a9ce9b0369b6ae9eee))
* **ci:** repair failing workflow checks ([93c7d2d](https://github.com/mergemint-mint/mergemint-contracts/commit/93c7d2d442ebb907796181d3743f753b9e695c6f))
* **ci:** resolve license, sdk test, size-limit and docker build failures ([7eb25bd](https://github.com/mergemint-mint/mergemint-contracts/commit/7eb25bdcfa772401196e7cb0d658b5ed679b245f))
