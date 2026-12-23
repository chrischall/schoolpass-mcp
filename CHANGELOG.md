# Changelog

## [1.4.1](https://github.com/chrischall/schoolpass-mcp/compare/v1.4.0...v1.4.1) (2026-12-23)


### Bug Fixes

* **deps:** bump @chrischall/mcp-utils to 3.17.1 ([#151](https://github.com/chrischall/schoolpass-mcp/issues/151)) ([490d265](https://github.com/chrischall/schoolpass-mcp/commit/490d2657cee8fd0dde7b45614843de9607c8ca03))
* **deps:** bump the production-dependencies group with 2 updates ([#147](https://github.com/chrischall/schoolpass-mcp/issues/147)) ([aaa2369](https://github.com/chrischall/schoolpass-mcp/commit/aaa23694949965ec424df5891caa33de1ee62291))

## [1.4.0](https://github.com/chrischall/schoolpass-mcp/compare/v1.3.0...v1.4.0) (2026-12-21)


### Features

* **drivers:** edit pickup drivers and who gets notifications ([#143](https://github.com/chrischall/schoolpass-mcp/issues/143)) ([56b25d8](https://github.com/chrischall/schoolpass-mcp/commit/56b25d8835bb07ac4d83bcb177f4ef37f759ce97))


### Bug Fixes

* **client:** pace requests and back off when the service is rate limiting ([#145](https://github.com/chrischall/schoolpass-mcp/issues/145)) ([621750a](https://github.com/chrischall/schoolpass-mcp/commit/621750ab4c2f8d3da75fca1b91044232d38d392b))

## [1.3.0](https://github.com/chrischall/schoolpass-mcp/compare/v1.2.0...v1.3.0) (2026-12-16)


### Features

* **changes:** refuse same-day activity changes after the school submission cutoff ([#141](https://github.com/chrischall/schoolpass-mcp/issues/141)) ([00ceb1f](https://github.com/chrischall/schoolpass-mcp/commit/00ceb1ff0a081d659d8f400bd2536d0308042ce5))


### Bug Fixes

* adopt mcp-utils 3.13 shared kit (brief view, mint hints, bridge port) ([#135](https://github.com/chrischall/schoolpass-mcp/issues/135)) ([e111931](https://github.com/chrischall/schoolpass-mcp/commit/e11193184466bb8ef479082b04fe98ea3bf2eb36))
* **deps:** bump mcp-utils to 3.13.1 and address 3.13 kit review follow-ups ([#138](https://github.com/chrischall/schoolpass-mcp/issues/138)) ([6396eee](https://github.com/chrischall/schoolpass-mcp/commit/6396eeee436aa497d11eb6593ca546026e7d1b0c))
* **deps:** bump mcp-utils to 3.14.0 ([#142](https://github.com/chrischall/schoolpass-mcp/issues/142)) ([1beb93b](https://github.com/chrischall/schoolpass-mcp/commit/1beb93b0b68ce15329f6938d4f2421a0510b6708))

## [1.2.0](https://github.com/chrischall/schoolpass-mcp/compare/v1.1.2...v1.2.0) (2026-12-03)


### Features

* activity changes, multi-date submit and bulk series cancel ([#133](https://github.com/chrischall/schoolpass-mcp/issues/133)) ([0e2e44f](https://github.com/chrischall/schoolpass-mcp/commit/0e2e44f9864cce2398d2405cfad043f5d3e2e9da))


### Bug Fixes

* **deps:** bump cross-spawn from 7.0.6 to 7.1.2 in the security group across 1 directory ([#131](https://github.com/chrischall/schoolpass-mcp/issues/131)) ([2fb1770](https://github.com/chrischall/schoolpass-mcp/commit/2fb17707ec1119009273e6b6862e69af9f7f0afb))

## [1.1.2](https://github.com/chrischall/schoolpass-mcp/compare/v1.1.1...v1.1.2) (2026-11-20)


### Bug Fixes

* **deps:** bump @chrischall/mcp-utils from 3.4.0 to 3.7.1 in the production-dependencies group ([#121](https://github.com/chrischall/schoolpass-mcp/issues/121)) ([d5a85bf](https://github.com/chrischall/schoolpass-mcp/commit/d5a85bfac16c8ffae81b8eeb42a0a21cfc0917ab))
* **deps:** bump @chrischall/mcp-utils from 3.7.1 to 3.9.0 in the production-dependencies group ([#123](https://github.com/chrischall/schoolpass-mcp/issues/123)) ([3f6f96b](https://github.com/chrischall/schoolpass-mcp/commit/3f6f96b7c34fea3172e94bd655715c3fe5b8098f))
* **submit:** reject early dismissals after the school's pickup cutoff before confirmation ([#125](https://github.com/chrischall/schoolpass-mcp/issues/125)) ([4a7f88e](https://github.com/chrischall/schoolpass-mcp/commit/4a7f88eed4ac7ee187b0d0f4a37d6a1758755422))

## [1.1.1](https://github.com/chrischall/schoolpass-mcp/compare/v1.1.0...v1.1.1) (2026-11-04)


### Bug Fixes

* **brief:** align the brief view with the fleet contract ([#118](https://github.com/chrischall/schoolpass-mcp/issues/118)) ([a413876](https://github.com/chrischall/schoolpass-mcp/commit/a41387636ec019056bc57cc0a922d6d90809b43d))

## [1.1.0](https://github.com/chrischall/schoolpass-mcp/compare/v1.0.10...v1.1.0) (2026-11-04)


### Features

* context-group hints, a brief view on the calendar, a student subject enum ([#115](https://github.com/chrischall/schoolpass-mcp/issues/115)) ([01275d1](https://github.com/chrischall/schoolpass-mcp/commit/01275d11b1d9f111c785fa127cffe96f3ce5e523))


### Bug Fixes

* **deps:** bump @chrischall/mcp-utils from 3.3.1 to 3.4.0 in the production-dependencies group ([#114](https://github.com/chrischall/schoolpass-mcp/issues/114)) ([3d7845a](https://github.com/chrischall/schoolpass-mcp/commit/3d7845a04d4768dde791fa9a71379b1cf40e86dc))
* **deps:** bump the production-dependencies group with 2 updates ([#112](https://github.com/chrischall/schoolpass-mcp/issues/112)) ([aafb3be](https://github.com/chrischall/schoolpass-mcp/commit/aafb3be28bf0eb6653e397d668d645614161e91e))
* **students:** say the student_id enum offers names only, integer ids still accepted ([#117](https://github.com/chrischall/schoolpass-mcp/issues/117)) ([96b826b](https://github.com/chrischall/schoolpass-mcp/commit/96b826bea305a9e56c67473b269126c9917ef330))


### Documentation

* **mint:** add sample prompts for the public catalog ([#109](https://github.com/chrischall/schoolpass-mcp/issues/109)) ([abbac9b](https://github.com/chrischall/schoolpass-mcp/commit/abbac9babde3c4ae299c1d0a6dd1a0e2048f5d9c))

## [1.0.10](https://github.com/chrischall/schoolpass-mcp/compare/v1.0.9...v1.0.10) (2026-10-16)


### Bug Fixes

* **changes:** check a student belongs to this parent before reading their calendar ([#106](https://github.com/chrischall/schoolpass-mcp/issues/106)) ([628dcc4](https://github.com/chrischall/schoolpass-mcp/commit/628dcc4258e534b49c157463d03e37dc02a66c9d))
* **deps:** bump the production-dependencies group with 2 updates ([#104](https://github.com/chrischall/schoolpass-mcp/issues/104)) ([fee30e2](https://github.com/chrischall/schoolpass-mcp/commit/fee30e2c93c798d11cac4112b519e960fd9e16eb))

## [1.0.9](https://github.com/chrischall/schoolpass-mcp/compare/v1.0.8...v1.0.9) (2026-10-09)


### Bug Fixes

* annotate tools truthfully and sync manifests with the served tools ([#101](https://github.com/chrischall/schoolpass-mcp/issues/101)) ([5fdeed7](https://github.com/chrischall/schoolpass-mcp/commit/5fdeed78825c07b2460be0f38f09ec183992a7cd))
* declare the plugin MCP config under the mcpServers key Claude Code reads ([#102](https://github.com/chrischall/schoolpass-mcp/issues/102)) ([f31af12](https://github.com/chrischall/schoolpass-mcp/commit/f31af12c13421dfddf2a1e9a6e2d55190ca1f6a1))
* **deps:** update @chrischall/mcp-utils to 3.0.0 ([#100](https://github.com/chrischall/schoolpass-mcp/issues/100)) ([6a8964b](https://github.com/chrischall/schoolpass-mcp/commit/6a8964ba2105806defde90515c194ddafa5ad9d5))
* fence SchoolPass third-party text as untrusted in tool results ([#98](https://github.com/chrischall/schoolpass-mcp/issues/98)) ([9cae7c3](https://github.com/chrischall/schoolpass-mcp/commit/9cae7c3abb440ab5ff9568b16d1bbc288cdf5a91))
* resolve low-severity audit findings ([#96](https://github.com/chrischall/schoolpass-mcp/issues/96)) ([8798f1d](https://github.com/chrischall/schoolpass-mcp/commit/8798f1defbde3df7231944c6c6cb481426d36fca))

## [1.0.8](https://github.com/chrischall/schoolpass-mcp/compare/v1.0.7...v1.0.8) (2026-10-07)


### Bug Fixes

* **deps:** bump dotenv from 18.0.4 to 18.0.5 in the production-dependencies group ([#88](https://github.com/chrischall/schoolpass-mcp/issues/88)) ([249ea2b](https://github.com/chrischall/schoolpass-mcp/commit/249ea2bf8fa3bff55f16885632b1d01471f74322))
* **deps:** let confirmed writes proceed on clients that never show the confirmation prompt ([#91](https://github.com/chrischall/schoolpass-mcp/issues/91)) ([c573dd0](https://github.com/chrischall/schoolpass-mcp/commit/c573dd09b56fd4cac5bf4dd5d8b2753b2026c3b4))


### Documentation

* document MCP_CONFIRM_ELICITATION ([#93](https://github.com/chrischall/schoolpass-mcp/issues/93)) ([fb8802d](https://github.com/chrischall/schoolpass-mcp/commit/fb8802deb67c9d27b0bb0e03566dbfd4e20da81e))
* note MCP_CONFIRM_ELICITATION=off in the dismissal tool's skill entry ([#95](https://github.com/chrischall/schoolpass-mcp/issues/95)) ([b8afd59](https://github.com/chrischall/schoolpass-mcp/commit/b8afd59423adac0d6088c7256fc217c4e57872ae))

## [1.0.7](https://github.com/chrischall/schoolpass-mcp/compare/v1.0.6...v1.0.7) (2026-10-05)


### Bug Fixes

* **deps:** require @chrischall/mcp-utils 2.14.0 and MCP SDK 2.3.0 ([#84](https://github.com/chrischall/schoolpass-mcp/issues/84)) ([0ceb61c](https://github.com/chrischall/schoolpass-mcp/commit/0ceb61c862e108a46b88d33ee490abcea3fbf5ff))

## [1.0.6](https://github.com/chrischall/schoolpass-mcp/compare/v1.0.5...v1.0.6) (2026-10-03)


### Bug Fixes

* **client:** report a CDN/WAF block page as an edge block, not a rejected token or login ([#82](https://github.com/chrischall/schoolpass-mcp/issues/82)) ([caf9730](https://github.com/chrischall/schoolpass-mcp/commit/caf97301cd8b5229b703f8a7364d296b32efd871))
* **deps:** adopt @chrischall/mcp-utils 2.12.0 IsoDate and date helpers ([#81](https://github.com/chrischall/schoolpass-mcp/issues/81)) ([9ef328b](https://github.com/chrischall/schoolpass-mcp/commit/9ef328b0d6ffe6ed993ea7c3276ede93e0953b4e))
* **deps:** bump @chrischall/mcp-utils to 2.13.0 ([#83](https://github.com/chrischall/schoolpass-mcp/issues/83)) ([5cff962](https://github.com/chrischall/schoolpass-mcp/commit/5cff9629599b9d509fc88cd465427c748791c1d5))
* keep credentials and report edge_blocked on CDN/WAF blocks (mcp-utils 2.10.0) ([#79](https://github.com/chrischall/schoolpass-mcp/issues/79)) ([98c53e4](https://github.com/chrischall/schoolpass-mcp/commit/98c53e431b06dfb50863986062423ef23442bd68))
* keep write approvals valid across a hosted restart (mcp-utils 2.11.0) ([#80](https://github.com/chrischall/schoolpass-mcp/issues/80)) ([b02ee11](https://github.com/chrischall/schoolpass-mcp/commit/b02ee11cdbd197df6cbd60fb1832b5b9f3dd1ef4))
* report CDN/WAF blocks as edge_blocked, not a rejected credential (mcp-utils 2.9.0) ([#77](https://github.com/chrischall/schoolpass-mcp/issues/77)) ([3011d66](https://github.com/chrischall/schoolpass-mcp/commit/3011d66af5a85e28e3c1a7961ded2b5136c39271))

## [1.0.5](https://github.com/chrischall/schoolpass-mcp/compare/v1.0.4...v1.0.5) (2026-09-28)


### Bug Fixes

* **deps:** bump the production-dependencies group with 3 updates ([#75](https://github.com/chrischall/schoolpass-mcp/issues/75)) ([19178ce](https://github.com/chrischall/schoolpass-mcp/commit/19178ce83ab8117bf18da5d8cdb2b94b09daf9dd))

## [1.0.4](https://github.com/chrischall/schoolpass-mcp/compare/v1.0.3...v1.0.4) (2026-09-25)


### Bug Fixes

* **deps:** bump dotenv from 18.0.0 to 18.0.2 in the production-dependencies group ([#70](https://github.com/chrischall/schoolpass-mcp/issues/70)) ([62028ab](https://github.com/chrischall/schoolpass-mcp/commit/62028abf49af834d3eeb5b291958fc10ab16c475))

## [1.0.3](https://github.com/chrischall/schoolpass-mcp/compare/v1.0.2...v1.0.3) (2026-09-23)


### Bug Fixes

* **auth:** name token-refresh errors SchoolPassRefreshError like the other SchoolPass errors ([#67](https://github.com/chrischall/schoolpass-mcp/issues/67)) ([ccd5861](https://github.com/chrischall/schoolpass-mcp/commit/ccd586116c7589730cea1fd0017c2cafc245dc5b))
* **auth:** recover from a revoked refresh token instead of failing every call ([#63](https://github.com/chrischall/schoolpass-mcp/issues/63)) ([bd0e507](https://github.com/chrischall/schoolpass-mcp/commit/bd0e507b6ab4c9f10b89a3b5150e7b1746b33e6a))
* **changes:** gate dismissal-change cancel as destructive and never fail a submitted change ([#66](https://github.com/chrischall/schoolpass-mcp/issues/66)) ([407a7ca](https://github.com/chrischall/schoolpass-mcp/commit/407a7ca81b0ce43195ef6f004c34a5bac5485661))

## [1.0.2](https://github.com/chrischall/schoolpass-mcp/compare/v1.0.1...v1.0.2) (2026-09-23)


### Bug Fixes

* **deps:** bump dotenv from 17.4.2 to 18.0.0 ([#58](https://github.com/chrischall/schoolpass-mcp/issues/58)) ([fc30159](https://github.com/chrischall/schoolpass-mcp/commit/fc3015950452a551f5a839defdf14c921c9eab62))
* **deps:** require zod ^4.6.5 to match @chrischall/mcp-utils 2.4.0 ([#62](https://github.com/chrischall/schoolpass-mcp/issues/62)) ([b9f17cb](https://github.com/chrischall/schoolpass-mcp/commit/b9f17cb5a7c4143a439029ac319c1ac8522e6011))
* **deps:** upgrade @chrischall/mcp-utils to 2.4.0 and @fetchproxy/* to 3.2.0 ([#60](https://github.com/chrischall/schoolpass-mcp/issues/60)) ([b464fce](https://github.com/chrischall/schoolpass-mcp/commit/b464fcee3724afc9d3e5a1d510a4cf0e3eb5bac0))

## [1.0.1](https://github.com/chrischall/schoolpass-mcp/compare/v1.0.0...v1.0.1) (2026-09-21)


### Bug Fixes

* **tools:** say which writes are destructive ([#53](https://github.com/chrischall/schoolpass-mcp/issues/53)) ([f1aee11](https://github.com/chrischall/schoolpass-mcp/commit/f1aee11c52b33a912d9601ccece31c2d7d0cf0e1))

## [1.0.0](https://github.com/chrischall/schoolpass-mcp/compare/v0.4.2...v1.0.0) (2026-09-20)


### ⚠ BREAKING CHANGES

* **mcp:** migrate server to SDK v2 and take mcp-utils 1.0.0 ([#50](https://github.com/chrischall/schoolpass-mcp/issues/50))

### Features

* **mcp:** migrate server to SDK v2 and take mcp-utils 1.0.0 ([#50](https://github.com/chrischall/schoolpass-mcp/issues/50)) ([bd9d1ec](https://github.com/chrischall/schoolpass-mcp/commit/bd9d1ec3d8bbefa1c1469adb8fc55b33beb37767))


### Bug Fixes

* **release:** drop bump-minor-pre-major so a breaking change cuts a major ([#52](https://github.com/chrischall/schoolpass-mcp/issues/52)) ([45672ca](https://github.com/chrischall/schoolpass-mcp/commit/45672ca4a71281f0c2afc0ee72f9b87845bc9d83))

## [0.4.2](https://github.com/chrischall/schoolpass-mcp/compare/v0.4.1...v0.4.2) (2026-09-10)


### Bug Fixes

* **deps:** @chrischall/mcp-utils 0.26.1 ([#45](https://github.com/chrischall/schoolpass-mcp/issues/45)) ([06b24e4](https://github.com/chrischall/schoolpass-mcp/commit/06b24e49d0c3baf16a8131090c5a35b5be8ce1f6))
* **deps:** bump hono from 4.13.4 to 4.13.7 ([#43](https://github.com/chrischall/schoolpass-mcp/issues/43)) ([63a0f70](https://github.com/chrischall/schoolpass-mcp/commit/63a0f70e59a494d99c007bba25ddd331f3475a34))
* **deps:** declare the peer floors mcp-utils 0.26.1 requires ([#46](https://github.com/chrischall/schoolpass-mcp/issues/46)) ([632a696](https://github.com/chrischall/schoolpass-mcp/commit/632a696dd06762f4d1f6f46a9d4592718c940cc1))

## [0.4.1](https://github.com/chrischall/schoolpass-mcp/compare/v0.4.0...v0.4.1) (2026-09-04)


### Documentation

* **skill:** document the `view` response-shape parameter ([#34](https://github.com/chrischall/schoolpass-mcp/issues/34)) ([10f542b](https://github.com/chrischall/schoolpass-mcp/commit/10f542bcce809fa43c74e018be2ad20946d4375b))

## [0.4.0](https://github.com/chrischall/schoolpass-mcp/compare/v0.3.1...v0.4.0) (2026-09-04)


### Features

* **tools:** compact by default — strip media URLs, and minify every response ([#30](https://github.com/chrischall/schoolpass-mcp/issues/30)) ([c58c831](https://github.com/chrischall/schoolpass-mcp/commit/c58c83197261382b9048d8225ed21276e3703717))

## [0.3.1](https://github.com/chrischall/schoolpass-mcp/compare/v0.3.0...v0.3.1) (2026-08-28)


### Bug Fixes

* **egress:** declare every host the server dials in mint.yaml ([#18](https://github.com/chrischall/schoolpass-mcp/issues/18)) ([38bfafd](https://github.com/chrischall/schoolpass-mcp/commit/38bfafd07f90a7e5ccc7b61e2f602caff9295855))

## [0.3.0](https://github.com/chrischall/schoolpass-mcp/compare/v0.2.0...v0.3.0) (2026-08-27)


### Features

* cache the signed-in session so a restart skips the login ([#10](https://github.com/chrischall/schoolpass-mcp/issues/10)) ([7cdfbcd](https://github.com/chrischall/schoolpass-mcp/commit/7cdfbcd00ba9ea063fa2b9d862474d473fbd2a7e))


### Bug Fixes

* make the dismissal-change tools prove and target the right thing ([#8](https://github.com/chrischall/schoolpass-mcp/issues/8)) ([3b8a3dd](https://github.com/chrischall/schoolpass-mcp/commit/3b8a3ddc6f99d2a81b74f52dba6ea7eb234b5e3a))
* read the injected env when building the session cache ([#13](https://github.com/chrischall/schoolpass-mcp/issues/13)) ([0a93508](https://github.com/chrischall/schoolpass-mcp/commit/0a93508ca896fb266c33d0197f3fa4f31c6b20f1))
* refresh the stale dismissal docblock and stop verify-write logging PII ([#6](https://github.com/chrischall/schoolpass-mcp/issues/6)) ([23ff0f1](https://github.com/chrischall/schoolpass-mcp/commit/23ff0f1ad32108aadba8fb3ad8a98b3a55c9a809))


### Documentation

* list the cache env vars in server.json and .env.example ([#17](https://github.com/chrischall/schoolpass-mcp/issues/17)) ([d5fd1b9](https://github.com/chrischall/schoolpass-mcp/commit/d5fd1b9aac0da1ba5b4f4d59400ee3ce72ece336))
* **readme:** npm test now typechecks before running vitest ([#16](https://github.com/chrischall/schoolpass-mcp/issues/16)) ([abf5fac](https://github.com/chrischall/schoolpass-mcp/commit/abf5fac336ff45886988e8e518ddf05adc19076b))
* **skill:** declare the name this skill actually publishes under ([#9](https://github.com/chrischall/schoolpass-mcp/issues/9)) ([f1e9ce3](https://github.com/chrischall/schoolpass-mcp/commit/f1e9ce3dd9c6a4107322957196cdddf615b4db51))

## [0.2.0](https://github.com/chrischall/schoolpass-mcp/compare/v0.1.0...v0.2.0) (2026-08-25)


### Features

* submit and cancel dismissal changes (confirm-gated) ([#2](https://github.com/chrischall/schoolpass-mcp/issues/2)) ([12962e4](https://github.com/chrischall/schoolpass-mcp/commit/12962e45ae4d6b2ef957331c9fe536ae99e309ee))

## 0.1.0 (2026-08-24)


### Features

* SchoolPass parent MCP server and curl skill ([a61c087](https://github.com/chrischall/schoolpass-mcp/commit/a61c0875907463915fd143abaaaa3385aef7f993))
