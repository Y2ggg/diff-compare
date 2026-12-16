# Third-Party Notices

DiffCompare is licensed under the [MIT License](LICENSE). It is built with open-source software; the components that are **bundled into the distributed application** are listed below, together with their licenses. Full license texts are in [`licenses/`](licenses).

## Bundled in the application

| Component | Version | License | Copyright / Author | License text |
| --- | --- | --- | --- | --- |
| [Electron](https://www.electronjs.org/) (incl. Chromium & Node.js) | 45.7.0 | MIT (Chromium/Node and other components under their own licenses) | Electron contributors; GitHub Inc. | [`licenses/electron-MIT.txt`](licenses/electron-MIT.txt); Electron also ships `LICENSE` and `LICENSES.chromium.html` inside the app bundle |
| [React](https://react.dev/) / React DOM | 19.3.1 | MIT | Meta Platforms, Inc. and affiliates | [`licenses/react-MIT.txt`](licenses/react-MIT.txt) |
| [Lucide](https://lucide.dev/) (`lucide-react`) | 1.92.0 | ISC | Lucide Icons and Contributors | [`licenses/lucide-react-ISC.txt`](licenses/lucide-react-ISC.txt) |
| [Inter](https://rsms.me/inter/) (variable font) | 5.3.2 (via `@fontsource-variable/inter`) | SIL Open Font License 1.1 | The Inter Project Authors | [`licenses/Inter-OFL-1.1.txt`](licenses/Inter-OFL-1.1.txt) |
| [JetBrains Mono](https://www.jetbrains.com/lp/mono/) (variable font) | 5.3.1 (via `@fontsource-variable/jetbrains-mono`) | SIL Open Font License 1.1 | The JetBrains Mono Project Authors | [`licenses/JetBrainsMono-OFL-1.1.txt`](licenses/JetBrainsMono-OFL-1.1.txt) |
| [jsdiff](https://github.com/kpdecker/jsdiff) | 9.0.0 | BSD-3-Clause | Kevin Decker and contributors | [`licenses/diff-BSD-3-Clause.txt`](licenses/diff-BSD-3-Clause.txt) |
| [iconv-lite](https://github.com/ashtuchkin/iconv-lite) | 0.7.3 | MIT | Alexander Shtuchkin | [`licenses/iconv-lite-MIT.txt`](licenses/iconv-lite-MIT.txt) |
| [jschardet](https://github.com/aadsm/jschardet) | 4.1.0 | 0BSD | Dan Blanchard; António Afonso | [`licenses/jschardet-0BSD.txt`](licenses/jschardet-0BSD.txt) |
| [safer-buffer](https://github.com/mfbx9da4/safer-buffer) (via iconv-lite) | 2.1.2 | MIT | Nikita Skovoroda | [`licenses/safer-buffer-MIT.txt`](licenses/safer-buffer-MIT.txt) |

The packaged `.app` also ships Electron's own `LICENSE` and `LICENSES.chromium.html` as required by Electron and Chromium. This file and the `licenses/` directory are copied into `DiffCompare.app/Contents/Resources/` by `npm run package`.

The project website under `site/` also redistributes subset copies of Inter Variable and JetBrains Mono Variable. Their SIL Open Font License 1.1 texts are reproduced in `site/assets/fonts/`.

## Build and development tools (not redistributed)

The repository also uses the following tools at build / test time. They are not included in the application bundle, but their licenses apply to the development environment. See each package in `node_modules/` for the full text.

- [Vite](https://vite.dev/) (MIT), [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react) (MIT), [SWC](https://swc.rs/) (Apache-2.0), [esbuild](https://esbuild.github.io/) (MIT)
- [TypeScript](https://www.typescriptlang.org/) (Apache-2.0), [Vitest](https://vitest.dev/) (MIT), [Playwright](https://playwright.dev/) (Apache-2.0), [@electron/packager](https://github.com/electron/packager) (BSD-2-Clause)
- [@fontsource-variable](https://fontsource.org/) packaging (OFL-1.1, matching the bundled font licenses above)
- Type definitions from [DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped) (MIT): `@types/node`, `@types/react`, `@types/react-dom`

## Trademarks

- **Beyond Compare** is a trademark of Scooter Software, Inc. DiffCompare is an independent project, not affiliated with or endorsed by Scooter Software; the name is referenced only to describe the kind of tool this project is.
- Other product names, logos and trademarks mentioned in this repository or its documentation are the property of their respective owners.

## Reporting a licensing issue

If you believe a component is missing from this notice, please open an issue or contact the maintainers. We are happy to correct omissions.
