# Third-party notices

The [InkMine MIT License](LICENSE) covers original project code. Third-party code, fonts and brand assets retain their own terms. Keep the applicable notices with redistributed copies.

## Included in this repository

| Component | Location and terms |
| --- | --- |
| Forge Standard Library | [`lib/forge-std`](lib/forge-std/README.md) offers a choice of the [MIT License](lib/forge-std/LICENSE-MIT) or [Apache License 2.0](lib/forge-std/LICENSE-APACHE). Copyright Contributors to Forge Standard Library. |
| Randamu bls-solidity | [`src/drand`](src/drand/) uses the [MIT License](src/drand/LICENSE). Copyright (c) 2025 Randamu. The [Quicknet verifier](src/drand/QuicknetVerifier.sol) adapts the upstream [QuicknetRegistry example](https://github.com/randa-mu/bls-solidity/tree/11af179a8287d978659aae07adb66aa60f64b8a6) for stateless verification. |
| ethers browser library | [`frontend/vendor/ethers.umd.min.js`](frontend/vendor/ethers.umd.min.js) includes upstream dependencies. The [MIT notices below](#ethers-browser-bundle) apply to the checked-in browser file. The [root lockfile](package-lock.json) separately records npm installation versions. |
| IBM Plex Mono | [Font](frontend/assets/ibmplexmono.woff2) and [SIL Open Font License 1.1](frontend/assets/ibmplexmono-OFL.txt). Copyright © 2017 IBM Corp. with Reserved Font Name “Plex”. |
| Space Grotesk | [Font](frontend/assets/spacegrotesk.woff2) and [SIL Open Font License 1.1](frontend/assets/spacegrotesk-OFL.txt). Copyright 2020 The Space Grotesk Project Authors. |

### Brand assets

The [Ink logo](frontend/assets/ink-logo-white.svg) and [avatar](frontend/assets/ink-avatar-purple.svg) come from the [Ink brand kit](https://docs.inkonchain.com/work-with-ink/brand-kit). The [USDC SVG](frontend/assets/usdc.svg) comes from [Cryptocurrency Icons](https://github.com/spothq/cryptocurrency-icons/blob/master/svg/color/usdc.svg).

The project license grants no rights to third-party names, trademarks or logos. Check the source terms and permissions for each graphic, including token icons, before reuse. The presence of a mark does not imply endorsement.

## Optional email sign-in

The [email wallet build](web-auth/build.mjs) produces a separate browser bundle for the test site. The [package manifest](web-auth/package.json) and [lockfile](web-auth/package-lock.json) identify the installed dependencies. The Privy React SDK ships under Apache-2.0. React, React DOM, viem and the esbuild build tool ship under MIT. Transitive dependencies have additional terms.

**Portions © 2025 Reown, Inc. All Rights Reserved**

The email bundle includes code under the Reown Community License Agreement and the WalletConnect Community License Agreement. The installed copies for this build are in `web-auth/node_modules/@reown/appkit/LICENSE.md` and `web-auth/node_modules/@walletconnect/core/LICENSE.md`. Review sections 2 and 3 of each agreement for distribution, attribution, branding and commercial use.

The Sepolia build links to `licenses.txt` from About. [The generator](web-auth/licenses.mjs) uses the files that contribute bytes to the bundle to collect local license texts, both community agreements and available notices. The build keeps upstream legal comments in the JavaScript too. Include the text file and the About attribution when distributing the site.

Four installed versions declare a license without a separate license file. The generated notices include their declared terms and the standard license text. These are `uint8arrays@3.1.1` and `encode-utf8@1.0.3` under MIT, and `@solana-program/system@0.16.0` and `@solana-program/token@0.16.1` under Apache-2.0. Review upstream notices again when updating dependencies.

## ethers browser bundle

The following copyright notices and MIT permission terms apply to ethers, `@adraffy/ens-normalize`, `aes-js`, `@noble/curves` and `@noble/hashes` in the vendored browser distribution.

```text
MIT License

ethers
Copyright (c) 2016-2025 Richard Moore

@adraffy/ens-normalize
Copyright (c) 2021 Andrew Raffensperger

aes-js
Copyright (c) 2022 Richard Moore

@noble/curves and @noble/hashes
Copyright (c) 2022 Paul Miller (https://paulmillr.com)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
